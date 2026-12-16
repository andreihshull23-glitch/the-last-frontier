// Campaign rules: the single owner of persistent state.
//
// Ownership:
//   campaign fields  -> "what is true now" (cash, reputation, the armory, the drifter, the chapter)
//   campaign.ledger  -> "what happened" (story events, deaths, bounties)
// Nothing outside this module mutates a campaign.
//
// What death costs: the drifter (and their trait), the kit they wore, the loot
// and supplies they carried. What it never costs: banked cash, the armory
// (guns and upgrades), town investments, and story progress.

import {
  CHAPTERS, JOBS, GEAR, SUPPLIES, INVESTMENTS, TRAITS, PERKS, CLINIC_PRICE, GUNS, UPGRADES, AMMO, CARRY, ITEMS, SHOPS, TELEGRAMS,
  FIRST_NAMES, LAST_NAMES, BIOS, OUTLAW_FIRST, OUTLAW_NICK, OUTLAW_LAST, ENEMIES, DRIFTER_LOOKS, DESCENT, START_GUN, GUN_ORDER, HERO, LOGS, COMMS, SYSTEMS, WARDEN, ROUTE, RELICS, ATM,
  CONTRABAND, CONTRABAND_DROP, SECTIONS, WORKSHOP, NETWORK, INVESTIGATIONS, RUN_LINES, relicPool,
  ECHO_STAGES, MEMORY, RUN_EVENTS,
  SHORTCUTS, SHORTCUT_RULES, OVERRIDE, PLUGINS, pluginMods,
} from './content.js';
import { DECK_AREAS } from './content.js';
import { makeRng, mixSeed } from './rng.js';

export const SAVE_FORMAT = 'last-frontier-save';
export const SAVE_VERSION = 4;
export const REP_MIN = -5;
export const REP_MAX = 5;
export const BOUNTY_REWARD = 60;
export const TOWN_SEED = 20251;

// Only people become outlaws who carry off a dead drifter's kit; machines do not loot.
const HUMAN_KILLERS = new Set(['bandit', 'gunman', 'dynamiter', 'brute', 'bounty', 'trooper']);
const PRUNABLE = new Set(['JOB_DONE', 'DRIFTER_ARRIVED', 'INVESTED', 'DRIFTER_FLED']);
const LEDGER_CAP = 1200;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fail = (reason, price) => (price === undefined ? { ok: false, reason } : { ok: false, reason, price });
/** Cannot afford it: say what it costs and how much is missing. */
const short = (c, price) => ({ ok: false, reason: `¢${price - c.cash} short`, price });

function shell() {
  return {
    seed: 1, rolls: 0, createdAt: Date.now(), cash: 0, prosperity: 0, rep: { meridian: 0, riders: 0 },
    investments: [], armory: { guns: [], upgrades: [] }, chapter: 0,
    character: null, candidates: null, fallen: [], bounty: null, plugins: [], deaths: 0,
    ledger: [], ledgerSeq: 0, pendingChoice: null, activeExpedition: null, expeditionCount: 0, jobsDone: 0, jobsOnce: [], logs: [],
    // contraband and what the deck grew from it (see the section "contraband" below)
    stash: [], found: {}, sections: [], mods: [], investigations: [], intel: 0, boons: [], revealed: [], scouted: [], runs: [],
    // the echo's growth and what each stratum remembers (see the section "the echo and the tower's memory")
    echo: { seen: 0, syncs: 0 }, memory: {},
    // the gun Rook takes down beside the sidearm (null: the first gun in the pool)
    loadout: null,
  };
}

export function newCampaign(seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0) {
  const c = shell();
  c.seed = seed >>> 0;
  c.cash = 60;
  record(c, 'CAMPAIGN_STARTED');
  rollCandidates(c);
  return c;
}

// ---------------------------------------------------------------- ledger

export function record(c, type, data = {}) {
  c.ledgerSeq += 1;
  c.ledger.push({ n: c.ledgerSeq, type, at: c.expeditionCount, data });
  if (c.ledger.length > LEDGER_CAP) {
    const i = c.ledger.findIndex((e) => PRUNABLE.has(e.type));
    if (i >= 0) c.ledger.splice(i, 1);
  }
}
export const has = (c, type) => c.ledger.some((e) => e.type === type);
export const eventsOf = (c, type) => c.ledger.filter((e) => e.type === type);

/** The wire, newest first. */
export function telegrams(c, limit = 30) {
  const out = [];
  for (let i = c.ledger.length - 1; i >= 0 && out.length < limit; i--) {
    const e = c.ledger[i];
    const fn = TELEGRAMS[e.type];
    if (fn) out.push({ n: e.n, at: e.at, text: fn(e.data || {}) });
  }
  return out;
}

// ---------------------------------------------------------------- drifters

export function maxHp(ch) {
  return 100 + pluginMods(fittedPlugins(ch)).maxHp;
}

// ---------------------------------------------------------------- plug-ins: scavenged, jury-rigged, fitted by Doc
// `c.plugins` is every plug-in Rook owns (fitted or on Doc's tray); `ch.traits` the fitted ones, at most
// `pluginSlots(c)`; `ch.trait` is kept as the first of them for code and saves from before there were slots.

/** The plug-ins fitted on the runner (old saves and configs: the one `trait`). */
export const fittedPlugins = (ch) => (Array.isArray(ch?.traits) ? ch.traits.filter((t) => TRAITS[t]) : ch?.trait && TRAITS[ch.trait] ? [ch.trait] : []);
function setFitted(ch, list) {
  const before = maxHp(ch);
  ch.traits = [...list];
  ch.trait = ch.traits[0] ?? null;
  ch.hp = clamp(Math.round(ch.hp * (maxHp(ch) / before)), 1, maxHp(ch));
}
function condHolds(c, o) {
  if (o.invest !== undefined && !(c.investments || []).includes(o.invest)) return false;
  if (o.chapter !== undefined && (c.chapter || 0) < o.chapter) return false;
  if (o.mod !== undefined && !(c.mods || []).includes(o.mod)) return false;
  return true;
}
/** How many plug-ins Rook can have fitted: one, and one more for each PLUGINS.slots.extra that holds. */
export const pluginSlots = (c) => PLUGINS.slots.base + PLUGINS.slots.extra.filter((o) => condHolds(c, o)).length;
/** Owned and not fitted: on Doc's tray, waiting. */
export const trayPlugins = (c) => (c.plugins || []).filter((id) => TRAITS[id] && !fittedPlugins(c.character).includes(id));
/** How many jack spikes Rook can carry (the Junction tap adds one). */
export const spikeCap = (ch) => OVERRIDE.cap + pluginMods(fittedPlugins(ch)).cap;

export function rollCandidates(c, n = 3) {
  c.rolls += 1;
  const rng = makeRng(mixSeed(c.seed, c.rolls * 7919));
  const taken = new Set([...c.fallen.map((f) => f.name), c.character?.name].filter(Boolean));
  // the first plug-in is whatever Doc has lying about: the cheap, weak ones
  const traits = rng.shuffle(Object.keys(TRAITS).filter((k) => TRAITS[k].starter));
  const looks = rng.shuffle(DRIFTER_LOOKS.map((_, i) => i)).filter((i) => i !== c.character?.look);
  const out = [];
  for (let i = 0; i < n; i++) {
    let name = '';
    for (let tries = 0; tries < 30; tries++) {
      name = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
      if (!taken.has(name)) break;
    }
    taken.add(name);
    out.push({ name, trait: traits[i % traits.length], bio: rng.pick(BIOS), look: looks[i % looks.length] });
  }
  c.candidates = out;
  return out;
}

export function hireDrifter(c, index) {
  if (c.character?.alive) return fail('You are already set up.');
  const pick = c.candidates?.[index];
  if (!pick) return fail('That plug-in is no longer on offer.');
  const first = c.fallen.length === 0;
  // One runner for the whole campaign. The pick is their first plug-in.
  c.plugins = [...new Set([...(c.plugins || []), pick.trait])];
  c.character = {
    name: HERO.name, trait: pick.trait, traits: [pick.trait], bio: HERO.bio, look: 0, alive: true, hp: 0, gear: [], spikes: first ? OVERRIDE.start : 0,
    cartridges: first ? AMMO.cartridges.start : 60,
    shells: c.armory.guns.includes('shotgun') ? 12 : 0,
    bandages: first ? 2 : 1,
    dynamite: first ? 1 : 0,
    expeditions: 0, kills: 0, hiredAt: c.expeditionCount,
  };
  c.character.hp = maxHp(c.character);
  c.candidates = null;
  record(c, 'DRIFTER_ARRIVED', { name: pick.name });
  return { ok: true, character: c.character };
}

export const needsSuccessor = (c) => !c.character || !c.character.alive;

// ---------------------------------------------------------------- factions

export function perks(c) {
  const out = [];
  if (c.rep.meridian >= 2) out.push('company_rates');
  if (c.rep.meridian <= -2) out.push('enforcers');
  if (c.rep.riders >= 2) out.push('rider_intel');
  if (c.rep.riders >= 4) out.push('rider_cache');
  if (c.rep.riders <= -2) out.push('riders_shun');
  return out;
}
export const perkDetails = (c) => perks(c).map((id) => ({ id, ...PERKS[id] }));

function adjustRep(c, faction, delta) {
  c.rep[faction] = clamp(c.rep[faction] + delta, REP_MIN, REP_MAX);
}

export function prosperityLabel(p) {
  if (p >= 7) return 'Thriving';
  if (p >= 5) return 'Growing';
  if (p >= 3) return 'Recovering';
  if (p >= 1) return 'Holding on';
  return 'Dying';
}

// ---------------------------------------------------------------- missions

export const storyDone = (c) => c.chapter >= CHAPTERS.length;
export const currentChapter = (c) => (storyDone(c) ? null : CHAPTERS[c.chapter]);

function meets(c, req = {}) {
  if (req.repAbove) for (const [f, min] of Object.entries(req.repAbove)) if (!(c.rep[f] > min)) return false;
  return true;
}

/** Side jobs get harder and pay better as the story advances. */
function tierOf(c) { return Math.min(8, c.chapter + Math.floor(c.jobsDone / 3)); }

function describe(c, kind, def) {
  const story = kind === 'story';
  const tier = story ? 0 : tierOf(c);
  let cash = def.reward.cash ?? 0;
  if (!story) cash = Math.round(cash * (1 + tier * 0.12));
  if (def.faction === 'meridian' && perks(c).includes('company_rates')) cash = Math.round(cash * 1.25);
  let title = def.title, brief = def.brief;
  if (def.id === 'bounty' && c.bounty) {
    title = `Wanted: ${c.bounty.name}`;
    cash = BOUNTY_REWARD * c.bounty.notoriety;
    brief = `${c.bounty.name} killed ${c.bounty.victims.join(' and ')} and walks around wearing what they took. ${def.brief}`;
  }
  return {
    id: `${kind}:${def.id}`, kind, key: def.id, title, brief, hint: def.hint || '', faction: def.faction || null,
    giver: def.giver || null, cash, rep: def.reward.rep || {}, prosperity: def.reward.prosperity || 0, tier,
    chapter: story ? c.chapter + 1 : 0, final: Boolean(def.final), gen: def.level.gen, night: Boolean(def.level.night),
    objective: def.level.objective, line: def.line || null,
  };
}

/** Guns that can turn up on a ride: the common ones, plus whatever the gunsmith has been paid to build. */
export function gunPool(c) {
  return GUN_ORDER.filter((g) => g !== START_GUN && (GUNS[g].base || c.armory.guns.includes(g)));
}
/** The loadout: one gun from the pool that goes down with Rook on every trip, full. Unset or no longer valid: the first in the pool. */
export function loadoutOf(c) {
  const pool = gunPool(c);
  return pool.includes(c.loadout) ? c.loadout : pool[0] || null;
}
export function setLoadout(c, id) {
  if (!gunPool(c).includes(id)) return fail(GUNS[id] ? `Unlock the ${GUNS[id].name.toLowerCase()} first` : 'No such gun');
  c.loadout = id;
  return { ok: true };
}

const DESCENT_DEF = {
  id: 'descent', title: DESCENT.title, brief: DESCENT.brief, hint: 'Rooms seal when you walk in. Kill everything to open them. Find the floor boss, then take the lift down.',
  level: { gen: 'descent', floor: 1 }, reward: { cash: 0 }, after: 1,
};
const bossLabel = (kind) => (kind === 'foreman' ? 'Kill Director Voss' : kind === 'overseer' ? 'Destroy the Overseer' : kind === 'warden' ? 'Destroy the Warden' : kind === 'brute' ? 'Kill the boss' : 'Kill the target');
function floorConfig(base, floor, seed, pool) {
  const F = DESCENT.floors[floor - 1];
  return {
    ...base, floor, seed: seed >>> 0, eliteChance: 0.08 + floor * 0.04, title: `${DESCENT.title}: floor ${floor}, ${F.name}`,
    level: { gen: 'descent', floor, seed: seed >>> 0, pool },
    objective: { kind: 'kill', enemy: F.boss, label: F.bossName ? `Kill ${F.bossName}` : bossLabel(F.boss), zone: '' },
  };
}
/** The next floor of a descent, carrying down what the drifter holds. Null when the last floor is done. */
export function nextFloor(c, config, report) {
  if (!config?.descent || report?.outcome !== 'extracted' || !report.done) return null;
  const floor = (config.floor || 1) + 1;
  if (floor > DESCENT.floors.length) return null;
  const seed = (Math.imul(config.seed ^ 0x9e3779b9, 2654435761) + floor * 977) >>> 0;
  return { ...floorConfig(config, floor, seed, config.pool), carry: report.carry, intro: `Floor ${floor}: ${DESCENT.floors[floor - 1].name}. The lift will not go back up until this is finished.` };
}
export const descentFloors = () => DESCENT.floors.length;

/** What can be ridden right now: the next chapter first, then the side jobs. */
export function availableMissions(c) {
  const out = [];
  const ch = currentChapter(c);
  if (ch && !c.pendingChoice) out.push(describe(c, 'story', ch));
  for (const job of Object.values(JOBS)) {
    if (c.chapter < job.after) continue;
    if (job.needsBounty && !c.bounty) continue;
    if (job.once && (c.jobsOnce || []).includes(job.id)) continue;
    if (job.needsJob && !(c.jobsOnce || []).includes(job.needsJob)) continue;
    if (!meets(c, job.requires)) continue;
    if (job.faction === 'riders' && perks(c).includes('riders_shun')) continue;
    out.push(describe(c, 'job', job));
  }
  if (c.chapter >= DESCENT_DEF.after) out.push({ ...describe(c, 'descent', DESCENT_DEF), floors: DESCENT.floors.length, best: c.descentBest || 0 });
  return out;
}

function missionDef(id) {
  const [kind, key] = String(id).split(':');
  if (kind === 'story') return { kind, def: CHAPTERS.find((k) => k.id === key) };
  if (kind === 'job') return { kind, def: JOBS[key] };
  if (kind === 'descent') return { kind, def: DESCENT_DEF };
  if (kind === 'route') return { kind, def: { id: 'route', title: ROUTE.strata[+key]?.name ?? 'The Descent', reward: {}, level: {} } };
  return { kind: null, def: null };
}

// ---------------------------------------------------------------- shops

export function ammoCap(c, field) {
  const band = c.character?.gear.includes('bandolier');
  if (field === 'cartridges') return band ? AMMO.cartridges.maxBandolier : AMMO.cartridges.max;
  if (field === 'shells') return band ? AMMO.shells.maxBandolier : AMMO.shells.max;
  if (field === 'bandages') return CARRY.bandages;
  if (field === 'dynamite') return band ? CARRY.dynamiteBandolier : CARRY.dynamite;
  if (field === 'spikes') return spikeCap(c.character);
  return 0;
}

function locked(c, def) {
  if (def.needsInvestment && !c.investments.includes(def.needsInvestment)) return `Needs: ${INVESTMENTS[def.needsInvestment].name.toLowerCase()}`;
  if (def.needsProsperity && c.prosperity < def.needsProsperity) return `Needs deck standing ${def.needsProsperity}`;
  if (def.needsGun && !c.armory.guns.includes(def.needsGun)) return `Needs the ${GUNS[def.needsGun].name.toLowerCase()}`;
  return null;
}

function shopOpen(c) {
  if (!c.character?.alive) return fail('No runner.');
  if (c.activeExpedition) return fail('You are out on a run.');
  return { ok: true };
}

/** Supplies and kit (things the drifter carries). */
export function canBuy(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  const ch = c.character;
  const gear = GEAR[id], supply = SUPPLIES[id];
  const def = gear ?? supply;
  if (!def) return fail('Nobody sells that.');
  const lock = locked(c, def);
  if (lock) return fail(lock, def.cost);
  if (gear && ch.gear.includes(id)) return fail('Already carried');
  if (supply && (ch[supply.field] || 0) >= ammoCap(c, supply.field)) return fail(`Carrying all you can (${ammoCap(c, supply.field)})`);
  if (c.cash < def.cost) return short(c, def.cost);
  return { ok: true, price: def.cost };
}

export function buy(c, id) {
  const check = canBuy(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  if (GEAR[id]) c.character.gear.push(id);
  else {
    const s = SUPPLIES[id];
    c.character[s.field] = Math.min(ammoCap(c, s.field), (c.character[s.field] || 0) + s.qty);
  }
  return { ok: true };
}

/** Guns and upgrades (the armory: permanent). */
export function canBuyGun(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  const g = GUNS[id];
  if (!g || !g.cost) return fail('Not for sale.');
  if (g.base) return fail('Turns up on every run');
  if (c.armory.guns.includes(id)) return fail('Unlocked');
  if (g.after && c.chapter < g.after) return fail(`Not built yet: finish "${CHAPTERS[g.after - 1].title}"`, g.cost);
  if (c.cash < g.cost) return short(c, g.cost);
  return { ok: true, price: g.cost };
}
export function buyGun(c, id) {
  const check = canBuyGun(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  c.armory.guns.push(id);
  return { ok: true };
}
/** Plug-ins the runner owns, fitted or not. */
export const ownedPlugins = (c) => [...(c.plugins || [])];
/** Opal's rig shop: only the cheap, weak ones (`shop`). Everything good is salvage. */
export function canBuyPlugin(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  const t = TRAITS[id];
  if (!t) return fail('No such plug-in');
  if (!t.shop) return fail('Salvage only');
  if ((c.plugins || []).includes(id)) return fail('Owned');
  if (c.cash < t.cost) return short(c, t.cost);
  return { ok: true, price: t.cost };
}
export function buyPlugin(c, id) {
  const check = canBuyPlugin(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  c.plugins = [...(c.plugins || []), id];
  return { ok: true };
}
/** Doc fits a plug-in from the tray, for PLUGINS.fit, if there is a free socket. */
export function canFitPlugin(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  const ch = c.character;
  if (!(c.plugins || []).includes(id) || !TRAITS[id]) return fail('Not owned');
  const fitted = fittedPlugins(ch);
  if (fitted.includes(id)) return fail('Fitted');
  if (fitted.length >= pluginSlots(c)) return fail(pluginSlots(c) === 1 ? 'Your one socket is taken: pull it first' : 'Every socket is taken: pull one first', PLUGINS.fit);
  if (c.cash < PLUGINS.fit) return short(c, PLUGINS.fit);
  return { ok: true, price: PLUGINS.fit };
}
export function fitPlugin(c, id) {
  const check = canFitPlugin(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  setFitted(c.character, [...fittedPlugins(c.character), id]);
  return { ok: true };
}
/** Pull a fitted plug-in out (Opal, or Doc): it goes back on the tray, to refit later. */
export function canPullPlugin(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  if (!fittedPlugins(c.character).includes(id)) return fail('Not fitted');
  if (c.cash < PLUGINS.pull) return short(c, PLUGINS.pull);
  return { ok: true, price: PLUGINS.pull };
}
export function pullPlugin(c, id) {
  const check = canPullPlugin(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  setFitted(c.character, fittedPlugins(c.character).filter((t) => t !== id));
  return { ok: true };
}

export function canBuyUpgrade(c, id) {
  const open = shopOpen(c);
  if (!open.ok) return open;
  const u = UPGRADES[id];
  if (!u) return fail('Unknown work');
  if (c.armory.upgrades.includes(id)) return fail('Fitted');
  if (u.blueprint && !(c.mods || []).includes(id)) return fail('Needs a researched blueprint', u.cost);
  if (u.gun !== START_GUN && !GUNS[u.gun].base && !c.armory.guns.includes(u.gun)) return fail(`Unlock the ${GUNS[u.gun].name.toLowerCase()} first`, u.cost);
  if (!u.blueprint && !c.investments.includes('workshop')) return fail("Needs: Tess's workbench (Customs Hall)", u.cost);
  if (c.cash < u.cost) return short(c, u.cost);
  return { ok: true, price: u.cost };
}
export function buyUpgrade(c, id) {
  const check = canBuyUpgrade(c, id);
  if (!check.ok) return check;
  c.cash -= check.price;
  c.armory.upgrades.push(id);
  return { ok: true };
}

export function canInvest(c, id) {
  const inv = INVESTMENTS[id];
  if (!inv) return fail('Unknown project');
  if (c.investments.includes(id)) return fail('Done');
  if (inv.needsProsperity && c.prosperity < inv.needsProsperity) return fail(`Needs deck standing ${inv.needsProsperity}`, inv.cost);
  if (inv.needsJob && !(c.jobsOnce || []).includes(inv.needsJob)) return fail(`Needs: ${JOBS[inv.needsJob]?.title ?? 'a job first'}`, inv.cost);
  if (inv.needsInvestment && !c.investments.includes(inv.needsInvestment)) return fail(`Needs: ${INVESTMENTS[inv.needsInvestment].name.toLowerCase()}`, inv.cost);
  if (c.cash < inv.cost) return short(c, inv.cost);
  return { ok: true, price: inv.cost };
}
export function invest(c, id) {
  const check = canInvest(c, id);
  if (!check.ok) return check;
  const inv = INVESTMENTS[id];
  c.cash -= inv.cost;
  c.investments.push(id);
  c.prosperity += inv.prosperity;
  record(c, 'INVESTED', { id, name: inv.name });
  return { ok: true };
}

export const clinicPrice = (c) => (c.investments.includes('clinic') ? 0 : CLINIC_PRICE);
export function treat(c) {
  const ch = c.character;
  if (!ch?.alive) return fail('Nobody to treat.');
  if (ch.hp >= maxHp(ch)) return fail('Already in good health');
  const price = clinicPrice(c);
  if (c.cash < price) return short(c, price);
  c.cash -= price;
  ch.hp = maxHp(ch);
  return { ok: true, price };
}

/** The Site 9 ledger: print it, or sell it back. */
export function chooseLedger(c, choice) {
  if (c.pendingChoice !== 'ledger') return fail('There is nothing to decide.');
  if (choice === 'expose') {
    adjustRep(c, 'riders', 3);
    adjustRep(c, 'meridian', -3);
    c.prosperity += 1;
    record(c, 'EVIDENCE_EXPOSED');
  } else if (choice === 'sell') {
    c.cash += 300;
    adjustRep(c, 'meridian', 2);
    adjustRep(c, 'riders', -2);
    record(c, 'EVIDENCE_SOLD');
  } else return fail('Unknown choice');
  c.pendingChoice = null;
  return { ok: true };
}

// ---------------------------------------------------------------- configs for the sim

function characterConfig(c, extra = {}) {
  const ch = c.character;
  return {
    name: ch.name, trait: fittedPlugins(ch)[0] ?? null, traits: fittedPlugins(ch), look: ch.look ?? 0, hp: ch.hp, maxHp: maxHp(ch), gear: [...ch.gear],
    cartridges: ch.cartridges, shells: ch.shells, bandages: ch.bandages, dynamite: ch.dynamite, spikes: Math.min(spikeCap(ch), ch.spikes | 0), ...extra,
  };
}

/** The walkable town. Rebuilt whenever the campaign changes what stands in it. */
export function townConfig(c, arrive = 'trail') {
  const ch = c.character;
  const chapter = currentChapter(c);
  return {
    mode: 'town',
    seed: TOWN_SEED,
    level: {
      gen: 'town', seed: TOWN_SEED, arrive, investments: [...c.investments], prosperity: c.prosperity, sections: [...(c.sections || [])], areas: deckAreas(c),
      fallen: c.fallen.slice(-9).map((f) => ({ name: f.name, epitaph: `Killed by ${f.killedBy}. ${f.expeditions} run${f.expeditions === 1 ? '' : 's'}.` })),
    },
    objective: null,
    character: ch?.alive ? characterConfig(c) : { name: 'Nobody', trait: null, traits: [], look: 0, hp: 100, maxHp: 100, gear: [], cartridges: 0, shells: 0, bandages: 0, dynamite: 0, spikes: 0 },
    armory: { guns: [...c.armory.guns], upgrades: [...c.armory.upgrades] },
    pool: gunPool(c),
    giver: chapter && !c.pendingChoice ? chapter.giver : null,
    chapter: c.chapter,
    companion: c.investments.includes('deputy'),
    shopVerbs: Object.fromEntries(Object.entries(SHOPS).map(([k, v]) => [k, v.verb])),
    intel: {},
  };
}

export function beginExpedition(c, missionId, seed) {
  if (c.activeExpedition) return fail('A run is already under way.');
  const ch = c.character;
  if (!ch?.alive) return fail('No runner.');
  const { kind, def } = missionDef(missionId);
  const offer = availableMissions(c).find((m) => m.id === missionId);
  if (!def || !offer) return fail('That job is not on offer.');
  const id = `x${c.expeditionCount + 1}-${(seed >>> 0).toString(36)}`;
  c.activeExpedition = { id, missionId, seed: seed >>> 0, startedAt: Date.now() };
  const config = runConfig(c, kind, def, offer.title, offer.tier, id, missionId, seed);
  if (kind === 'descent') return { ok: true, config: { ...floorConfig({ ...config, descent: true }, 1, seed, config.pool), intro: def.hint } };
  return { ok: true, config };
}

/** Everything a run needs to know about the campaign: the level, the runner, the deck's perks, WARDEN's file. */
function runConfig(c, kind, def, title, tier, id, missionId, seed) {
  const ch = c.character;
  const p = perks(c);
  const open = def.level.gen === 'canyon' && def.level.theme !== 'hollow';
  const bounty = c.bounty ? { name: c.bounty.name, notoriety: c.bounty.notoriety, victims: [...c.bounty.victims] } : null;
  const objective = { ...def.level.objective };
  if (objective.kind === 'kill') objective.label = objective.enemy === 'foreman' ? 'Kill Director Voss' : objective.enemy === 'overseer' ? 'Destroy the Overseer' : objective.enemy === 'bounty' ? `Kill ${bounty?.name ?? 'the outlaw'}` : 'Kill the Saint';
  const config = {
    mode: 'ride', expeditionId: id, missionId, seed: seed >>> 0, title,
    intro: def.hint || def.brief,
    comms: COMMS[kind === 'story' ? def.id : kind === 'descent' ? 'descent' : 'job'] || null,
    level: {
      ...def.level, seed: seed >>> 0, tier,
      threat: +((def.level.threat ?? 1) * (kind === 'job' ? 1 + tier * 0.07 : 1)).toFixed(3),
      bounty: bounty && (open || objective.enemy === 'bounty') ? { name: bounty.name, notoriety: bounty.notoriety } : null,
      enforcers: p.includes('enforcers') && open,
    },
    objective,
    character: characterConfig(c, {
      bandages: Math.min(CARRY.bandages, ch.bandages + (p.includes('rider_cache') ? 1 : 0) + (c.investments.includes('clinic') ? 1 : 0)),
      dynamite: Math.min(ammoCap(c, 'dynamite'), ch.dynamite + (p.includes('rider_cache') ? 1 : 0) + (fittedPlugins(ch).includes('powder') ? 1 : 0)),
    }),
    armory: { guns: [...c.armory.guns], upgrades: [...c.armory.upgrades] },
    pool: gunPool(c),
    // the gun that goes down beside the sidearm; only the first floor of a trip gives it (later floors carry what Rook holds)
    loadout: loadoutOf(c),
    perks: p,
    intel: { fullMap: c.investments.includes('telegraph'), riderIntel: p.includes('rider_intel') },
    bounty,
    sundownBonus: c.investments.includes('watchtower') ? 90 : 0,
    companion: c.investments.includes('deputy'),
    // elites grow more common as the story goes on
    eliteChance: Math.min(0.2, 0.05 + 0.018 * tierOf(c)),
    // WARDEN's file on Rook, from earlier runs
    warden: c.warden ? JSON.parse(JSON.stringify(c.warden)) : null,
    // what earlier runs did to the tower's systems and has not worn off yet
    consequences: Object.fromEntries((c.aftermath || []).map((a) => [a.id, true])),
    // how far the echo has grown, and how far the story has gone (run events read it)
    echo: { stage: echoStage(c) }, chapterNo: c.chapter,
  };
  return config;
}

// ---------------------------------------------------------------- the route: one stratum per trip

/** How deep Rook may start a trip: the strata whose way down has been opened by beating the one above. */
export const strataOpen = (c) => Math.min(ROUTE.strata.length - 1, c.depth || 0);
export const ROUTE_NAMES = ROUTE.strata.map((S) => S.name);
export const stratumOf = (chapterId) => ROUTE.strata.findIndex((S) => S.chapters.includes(chapterId));

/** The chapter that comes next, if it lives in stratum `st` and nothing is waiting on a decision. */
export function routeChapter(c, st, storyDone = []) {
  if (c.pendingChoice) return null;
  if (storyDone.some((id) => CHAPTERS.find((k) => k.id === id)?.choice)) return null;
  const ch = CHAPTERS[c.chapter + storyDone.length];
  return ch && ROUTE.strata[st]?.chapters.includes(ch.id) ? ch : null;
}

function routeJobs(c, st, route) {
  return ROUTE.strata[st].pool.map((id) => JOBS[id]).filter((job) => {
    if (!job) return false;
    if (job.needsBounty && !c.bounty) return false;
    const once = [...(c.jobsOnce || []), ...(route.jobsDone || [])];
    if (job.once && once.includes(job.id)) return false;
    if (job.needsJob && !once.includes(job.needsJob)) return false;
    return true;
  });
}

/** The doors at a lift stop: the story floor if one is due, a fight, an elite floor or a safehouse; then the boss. */
export function routeOptions(c, route) {
  const S = ROUTE.strata[route.st];
  const pay = ROUTE.pay;
  if (route.f >= S.picks) {
    const F = DESCENT.floors[S.boss - 1];
    return [{ kind: 'boss', id: 'boss', tag: 'Boss', title: `${F.name}: ${F.bossName ? F.bossName : bossLabel(F.boss).replace(/^(Kill|Destroy) /, '')}`, brief: `The way down is held. Rooms seal behind you. Beat what holds it and the lift opens to ${route.st + 1 < ROUTE.strata.length ? ROUTE.strata[route.st + 1].name : 'the bottom'}.`, reward: `¢${pay.boss}, and the next stratum opens` }, ...shortcutDoors(c, route)];
  }
  const rng = makeRng(mixSeed(route.seed, 1000 + route.f * 37));
  const out = [];
  const ch = routeChapter(c, route.st, route.storyDone);
  if (ch) out.push({ kind: 'story', id: `story:${ch.id}`, tag: `Chapter ${c.chapter + route.storyDone.length + 1}`, title: ch.title, brief: ch.goal, reward: `the story moves on, ¢${ch.reward?.cash ?? 0}` });
  const jobs = routeJobs(c, route.st, route);
  const pick = () => jobs.splice(rng.int(0, jobs.length - 1), 1)[0];
  if (jobs.length) { const j = pick(); out.push({ kind: 'fight', id: `job:${j.id}`, tag: j.once ? 'Side job' : 'Fight', title: j.title, brief: j.brief, reward: `¢${pay.floor + (j.reward?.cash ?? 0) / 2 | 0}` }); }
  if (out.length < 3 && route.f > 0 && !route.restUsed) out.push({ kind: 'rest', id: 'rest', tag: 'Safehouse', title: 'An Unlisted safehouse', brief: 'No fight. Patch up, restock, catch your breath. Once per trip.', reward: `+${ROUTE.rest.heal} health, a dressing, ammunition, a pulse` });
  if (out.length < 3 && jobs.length) { const j = pick(); out.push({ kind: 'elite', id: `job:${j.id}`, tag: 'Elite', title: `${j.title}, under guard`, brief: `Harder: more of them, more of them elite. ${j.brief}`, reward: `¢${Math.round((pay.floor + (j.reward?.cash ?? 0) / 2) * 1.6)}, and a relic` }); }
  if (out.length < 2 && jobs.length) { const j = pick(); out.push({ kind: 'fight', id: `job:${j.id}`, tag: 'Fight', title: j.title, brief: j.brief, reward: `¢${pay.floor}` }); }
  // the Resistance Network keeps a safehouse open on the way down
  if ((route.assist || []).includes('safehouse') && route.f > 0 && !route.restUsed && !out.some((o) => o.kind === 'rest')) {
    out.push({ kind: 'rest', id: 'rest', tag: 'Safehouse', title: 'A Network safehouse', brief: 'The Unlisted kept this one open for you. Patch up, restock. Once per trip.', reward: `+${ROUTE.rest.heal} health, a dressing, ammunition, a pulse` });
  }
  // the shortcuts opened on earlier trips (the section "shortcuts" below)
  out.push(...shortcutDoors(c, route));
  // straight down a shaft, Rook is fresh: no safehouse at the stop after it
  return route.skipped && route.f === 1 ? out.filter((o) => o.kind !== 'rest') : out;
}

/** Start a trip down into stratum `st`. Returns the first lift stop's doors. */
export function beginRoute(c, st, seed) {
  if (c.activeExpedition) return fail('A run is already under way.');
  if (!c.character?.alive) return fail('No runner.');
  if (st > strataOpen(c) || st < 0) return fail('The lift does not go that deep yet.');
  const id = `x${c.expeditionCount + 1}-${(seed >>> 0).toString(36)}`;
  c.activeExpedition = { id, missionId: `route:${st}`, seed: seed >>> 0, startedAt: Date.now() };
  const route = { st, f: 0, seed: seed >>> 0, storyDone: [], jobsDone: [], cleared: 0, boss: false, restUsed: false, elite: 0, events: [], marks: [], echo: 0, synced: 0, intel: 0 };
  // what the stratum remembers of earlier trips, for the first lift stop
  route.memory = [...new Set(memoryOf(c, st))].filter((k) => MEMORY.notes[k]);
  // what the Unlisted do for the trip, the one-time relics investigations left, and what the last trip down here saw
  route.assist = networkAssists(c);
  route.relics = [...(c.boons || [])];
  c.boons = [];
  if (route.assist.includes('relic')) {
    const pool = relicPool().filter((k) => RELICS[k].tier === 1 && !route.relics.includes(k));
    if (pool.length) route.relics.push(pool[makeRng(mixSeed(seed, 0x7e11c)).int(0, pool.length - 1)]);
  }
  const sc = (c.scouted || []).find((x) => x.st === st);
  if (sc) {
    const F = DESCENT.floors[ROUTE.strata[st].boss - 1];
    route.scout = `Scouted on your last trip: you went down on floor ${sc.floor}, to ${sc.by}. The boss floor is ${F.name}, held by ${F.bossName || bossLabel(F.boss).replace(/^(Kill|Destroy) /, '')}.`;
    c.scouted = c.scouted.filter((x) => x.st !== st);
  }
  return { ok: true, route, options: routeOptions(c, route) };
}

/** The run config for one floor of a trip, carrying down what Rook holds. */
export function routeFloor(c, route, option, carry = null) {
  const S = ROUTE.strata[route.st];
  const seed = (mixSeed(route.seed, route.f * 977 + 13) >>> 0);
  const id = c.activeExpedition?.id;
  const n = route.f + 1, total = S.picks + 1;
  const where = `${S.name} · floor ${n} of ${total}`;
  let config;
  if (option.kind === 'boss' || option.gives === 'boss') {
    const base = runConfig(c, 'descent', DESCENT_DEF, '', 0, id, c.activeExpedition.missionId, seed);
    config = { ...floorConfig({ ...base, descent: true }, S.boss, seed, base.pool), intro: `${where}. The boss floor. Rooms seal behind you.` };
    config.title = `${where}: ${config.title.split(': ').slice(-1)[0]}`;
  } else {
    const [kind, key] = option.id.split(':');
    const def = kind === 'story' ? CHAPTERS.find((k) => k.id === key) : JOBS[key];
    config = runConfig(c, kind === 'story' ? 'story' : 'job', def, `${where}: ${def.title}`, route.st + 1, id, c.activeExpedition.missionId, seed);
    config.intro = `${where}. ${def.hint || def.brief}`;
    if (option.kind === 'elite') {
      config.level = { ...config.level, threat: +(config.level.threat * ROUTE.elite.threat).toFixed(3) };
      config.eliteChance = Math.min(0.6, config.eliteChance + ROUTE.elite.eliteChance);
      config.lootBonus = ROUTE.elite.loot;
      // a stratum's elite floors bring its own heavier units (ROUTE.strata[].eliteMix), if the floor has a mix at all
      if (S.eliteMix && config.level.mix) config.level = { ...config.level, mix: { ...config.level.mix, ...Object.fromEntries(Object.entries(S.eliteMix).map(([k, n]) => [k, (config.level.mix[k] || 0) + n])) } };
    }
    config.storyChapter = kind === 'story' ? key : null;
    config.jobId = kind === 'job' ? key : null;
  }
  config.route = JSON.parse(JSON.stringify(route));
  config.floorKind = option.kind;
  // contraband in this stratum's caches, more of it on an elite floor
  config.contraband = { pool: contrabandPool(route.st), mul: option.kind === 'elite' ? CONTRABAND_DROP.elite : 1 };
  // the whole map: the Network's stolen plans, or an investigation that mapped this stratum
  if ((route.assist || []).includes('maps') || (c.revealed || []).includes(route.st)) config.intel = { ...config.intel, fullMap: true };
  if (!carry && route.relics?.length) config.startRelics = [...route.relics];
  // the stratum's tower readings for its first floor; later floors carry theirs down (carry.tower)
  if (S.tower) config.tower = { ...S.tower };
  // what the stratum remembers of earlier trips, and the echo a stage on where the Hollow keeps coming back
  config.memory = memoryOf(c, route.st);
  config.echo = { stage: echoStage(c, route.st) };
  // a sealed shortcut this floor may hold, or the boss floor by a shortcut's service lift
  shortcutFloor(c, route, option, config);
  if (carry) {
    config.carry = JSON.parse(JSON.stringify(carry));
    // an elite floor's prize: a relic Rook does not have, carried down to this floor
    if (route.relicDue) {
      const have = new Set(config.carry.relics || []);
      const pool = relicPool().filter((k) => !have.has(k));
      if (pool.length) { const k = pool[makeRng(seed ^ 0x51ed).int(0, pool.length - 1)]; config.carry.relics = [...(config.carry.relics || []), k]; config.relicGift = k; }
      config.route.relicDue = false;
    }
  }
  return config;
}

/** After a floor: the route with that floor counted, or null if it was not finished (or Rook went down). */
export function advanceRoute(c, config, report) {
  if (!config?.route || report?.outcome !== 'extracted' || !report.done) return null;
  const r = JSON.parse(JSON.stringify(config.route));
  r.f += 1; r.cleared += 1;
  if (config.storyChapter) r.storyDone.push(config.storyChapter);
  if (config.jobId && JOBS[config.jobId]?.once) r.jobsDone.push(config.jobId);
  if (config.floorKind === 'elite') { r.elite += 1; r.relicDue = true; }
  if (config.floorKind === 'boss') r.boss = true;
  r.systems = [...new Set([...(r.systems || []), ...(report.systems || [])])];
  Object.assign(r, tripLog(r, report), shortcutLog(r, report));
  return r;
}

/** A safehouse stop: patch up and restock, then on to the next door. */
export function restRoute(route, carry, maxHpValue) {
  const r = JSON.parse(JSON.stringify(route)), k = JSON.parse(JSON.stringify(carry || {}));
  const R0 = ROUTE.rest;
  r.restUsed = true; r.f += 1;
  k.hp = Math.min(maxHpValue, (k.hp || 0) + R0.heal);
  k.bandages = Math.min(CARRY.bandages, (k.bandages || 0) + R0.bandages);
  if (k.ammo) { k.ammo.cartridges = (k.ammo.cartridges || 0) + R0.cartridges; k.ammo.shells = (k.ammo.shells || 0) + R0.shells; }
  k.pulses = (k.pulses || 0) + R0.pulses;
  return { route: r, carry: k };
}

// ---------------------------------------------------------------- shortcuts: ways through a stratum that stay open
// SHORTCUTS and SHORTCUT_RULES in content.js. The sim seals one on a floor now and then (`config.shortcutSeal`)
// and reports what Rook found and opened (`report.shortcut`); the trip carries that (`route.shortcutsFound`,
// `route.shortcutsOpened`); settlement opens them for good (`c.shortcuts`, `{ id, n }`) or keeps them as leads
// (`c.shortcutLeads`). Open ones are doors at the lift stops: one a trip (`route.shortcut`).

/** Is shortcut `id` open? */
export const shortcutOpen = (c, id) => (c.shortcuts || []).some((x) => x.id === id);
/** The open shortcuts (of stratum `st`, or all), with their data and the trip that opened them. */
export const openShortcuts = (c, st = null) => (c.shortcuts || []).filter((x) => SHORTCUTS[x.id] && (st == null || SHORTCUTS[x.id].st === st))
  .map((x) => ({ ...SHORTCUTS[x.id], id: x.id, n: x.n }));
const uniq = (a) => [...new Set(a)];

function shortcutReward(k, st) {
  const R = SHORTCUT_RULES;
  if (k.gives === 'skip') return 'Straight to floor 2. Floor 1\'s pay and finds are given up';
  if (k.gives === 'cache') return `Ammunition, a dressing, and a find (¢${R.cache.find[st] ?? R.cache.find[0]}) to carry up`;
  if (k.gives === 'rest') return `+${ROUTE.rest.heal} health, a dressing, ammunition, a pulse`;
  return `¢${ROUTE.pay.boss}, and the next stratum opens. The alert starts at ${R.boss.alert}`;
}

/** The doors the open shortcuts add at this lift stop (none once the trip has used one). */
function shortcutDoors(c, route) {
  if (route.shortcut) return [];
  const S = ROUTE.strata[route.st], boss = route.f >= S.picks;
  const out = [];
  for (const k of openShortcuts(c, route.st)) {
    const g = k.gives;
    if (boss !== (g === 'boss')) continue;
    if (g === 'skip' && (route.f !== 0 || S.picks < 2)) continue;
    if ((g === 'cache' || g === 'rest') && route.f === 0) continue;
    out.push({ kind: 'shortcut', id: `shortcut:${k.id}`, shortcut: k.id, gives: g, tag: 'Shortcut', title: k.door.title, brief: k.door.brief, reward: shortcutReward(k, route.st) });
  }
  return out;
}

/**
 * Take a shortcut door that is a lift stop of its own (skip, cache, rest). Returns the route and carry for the
 * next stop, and its doors. A boss shortcut is a floor: it goes through routeFloor like any door.
 */
export function takeShortcut(c, route, carry, option, maxHpValue) {
  const def = SHORTCUTS[option?.shortcut];
  if (!def || !shortcutOpen(c, option.shortcut) || def.st !== route.st || route.shortcut || def.gives === 'boss') return fail('That way is shut.');
  if (def.gives === 'skip' && route.f !== 0) return fail('That shaft only goes from the top of the stratum.');
  if (def.gives !== 'skip' && !carry) return fail('Not from here.');
  let r = JSON.parse(JSON.stringify(route)), k = carry ? JSON.parse(JSON.stringify(carry)) : null;
  if (def.gives === 'skip') { r.f += 1; r.skipped = true; }
  else if (def.gives === 'rest') { const restUsed = r.restUsed; ({ route: r, carry: k } = restRoute(r, k, maxHpValue)); r.restUsed = restUsed; }
  else {
    const R = SHORTCUT_RULES.cache;
    r.f += 1;
    k.bandages = Math.min(CARRY.bandages, (k.bandages || 0) + R.bandages);
    if (k.ammo) { k.ammo.cartridges = (k.ammo.cartridges || 0) + R.cartridges; k.ammo.shells = (k.ammo.shells || 0) + R.shells; }
    k.loot = [...(k.loot || []), { name: `Stores from ${def.name.replace(/^The /, 'the ')}`, value: R.find[route.st] ?? R.find[0], bulk: R.bulk }];
  }
  r.shortcut = option.shortcut;
  return { ok: true, route: r, carry: k, options: routeOptions(c, r) };
}

/** A floor's config: a sealed shortcut that may be found on it, or the boss floor by a shortcut's service lift. */
function shortcutFloor(c, route, option, config) {
  if (option.gives === 'boss' && SHORTCUTS[option.shortcut]) {
    config.floorKind = 'boss';
    config.route.shortcut = option.shortcut;
    config.shortcutBoss = { id: option.shortcut, parts: 1, alert: SHORTCUT_RULES.boss.alert };
    config.intro = `${config.intro} You come up by ${SHORTCUTS[option.shortcut].name.replace(/^The /, 'the ')}.`;
    return;
  }
  if (option.kind === 'boss') return;
  const leads = c.shortcutLeads || [], found = route.shortcutsFound || [];
  const pool = Object.keys(SHORTCUTS).filter((id) => SHORTCUTS[id].st === route.st && !shortcutOpen(c, id) && !found.includes(id));
  if (!pool.length) return;
  config.shortcutSeal = { pool, leads: pool.filter((id) => leads.includes(id)) };
}

/** The trip's shortcut log, with one more floor's report in it. */
export function shortcutLog(route, report) {
  const r = route || {}, sc = report?.shortcut || {};
  return {
    shortcutsFound: uniq([...(r.shortcutsFound || []), ...(sc.found || [])]).filter((id) => SHORTCUTS[id]),
    shortcutsOpened: uniq([...(r.shortcutsOpened || []), ...(sc.opened || [])]).filter((id) => SHORTCUTS[id]),
  };
}

/** Settlement: what the trip opened stays open, whatever became of Rook; what it only found is a lead. Returns the ids opened. */
function settleShortcuts(c, trip, report, summary) {
  if (report.outcome === 'missing') return [];
  const log = shortcutLog(trip || report.route, report);
  const opened = log.shortcutsOpened.filter((id) => !shortcutOpen(c, id));
  c.shortcuts = [...(c.shortcuts || []), ...opened.map((id) => ({ id, n: c.expeditionCount }))];
  for (const id of opened) summary.lines.push({ label: 'Shortcut open', value: `${SHORTCUTS[id].name}: it stays open`, tone: 'good' });
  const leads = c.shortcutLeads || [];
  const fresh = log.shortcutsFound.filter((id) => !shortcutOpen(c, id) && !leads.includes(id));
  for (const id of fresh) summary.lines.push({ label: 'Shortcut found', value: `${SHORTCUTS[id].name}: still sealed. It will turn up again`, tone: 'muted' });
  c.shortcutLeads = uniq([...leads, ...fresh]).filter((id) => !shortcutOpen(c, id));
  return opened;
}

/** fromSavePayload: the shortcuts and leads, checked. */
function loadShortcuts(c, raw) {
  const list = Array.isArray(raw.shortcuts) ? raw.shortcuts : [];
  const seen = new Set();
  c.shortcuts = list.filter((x) => x && SHORTCUTS[x.id] && !seen.has(x.id) && seen.add(x.id))
    .map((x) => ({ id: x.id, n: Number.isFinite(x.n) ? Math.max(0, Math.round(x.n)) : 0 }));
  c.shortcutLeads = uniq((Array.isArray(raw.shortcutLeads) ? raw.shortcutLeads : []).filter((id) => typeof id === 'string' && SHORTCUTS[id] && !seen.has(id)));
}

// ---------------------------------------------------------------- contraband, the deck's sections, investigations

export const RUNS_CAP = 30;
/** The contraband that turns up in stratum `st`'s caches (all of it when there is no stratum). */
export const contrabandPool = (st) => Object.keys(CONTRABAND).filter((k) => st == null || st < 0 || CONTRABAND[k].strata.includes(st));
/** The stash, counted: one row per kind held, in CONTRABAND order. */
export const stashCounts = (c) => Object.keys(CONTRABAND).map((id) => ({ id, n: (c.stash || []).filter((x) => x === id).length, ...CONTRABAND[id] })).filter((r) => r.n > 0);
export const sectionOpen = (c, id) => (c.sections || []).includes(id);
/** What the Resistance Network does for Rook's trips at this much intel. */
export const networkAssists = (c) => Object.keys(NETWORK).filter((k) => (c.intel || 0) >= NETWORK[k].intel);
const NETWORK_MIN = Math.min(...Object.values(NETWORK).map((n) => n.intel));

function openSection(c, id, lines) {
  if (!SECTIONS[id] || sectionOpen(c, id)) return false;
  c.sections = [...(c.sections || []), id];
  record(c, 'SECTION_OPENED', { id, name: SECTIONS[id].name, where: SECTIONS[id].where });
  lines?.push({ label: `New on the deck: ${SECTIONS[id].name}`, value: `at ${SECTIONS[id].where}`, tone: 'good' });
  return true;
}
function addIntel(c, n) {
  c.intel = (c.intel || 0) + n;
  if (c.intel >= NETWORK_MIN) openSection(c, 'network');
}

/** Settlement: salvaged plug-ins that reached the deck go on Doc's tray (spares sell to Doc). */
function trayPlugs(c, ids, summary) {
  for (const id of ids) {
    if ((c.plugins || []).includes(id)) {
      c.cash += PLUGINS.value;
      summary.lines.push({ label: `A spare ${TRAITS[id].name.toLowerCase()}`, value: `Doc buys it for parts: +¢${PLUGINS.value}`, tone: 'good' });
      continue;
    }
    c.plugins = [...(c.plugins || []), id];
    summary.lines.push({ label: `Plug-in salvaged: ${TRAITS[id].name}`, value: 'On Doc\'s tray, to fit', tone: 'good' });
    record(c, 'PLUGIN_SALVAGED', { name: TRAITS[id].name });
  }
}

/** Settlement: contraband that reached the deck goes in the stash; the first opens the Trading Post. */
function stashContraband(c, ids, summary) {
  for (const id of ids) {
    c.stash = [...(c.stash || []), id];
    c.found = { ...(c.found || {}), [id]: ((c.found || {})[id] || 0) + 1 };
  }
  summary.lines.push({ label: 'Contraband to your stash', value: ids.map((id) => CONTRABAND[id].name).join(', '), tone: 'good' });
  openSection(c, 'trade', summary.lines);
}

/** What researching one of these would turn up next: an investigation, a workshop mod, or nothing new. */
export function researchOutcome(c, id) {
  if (id === 'blueprint') {
    const mod = WORKSHOP.find((m) => !(c.mods || []).includes(m));
    return mod ? { kind: 'mod', key: mod, title: `Workshop mod: ${UPGRADES[mod].name}`, reward: UPGRADES[mod].desc } : null;
  }
  const key = Object.keys(INVESTIGATIONS).find((k) => INVESTIGATIONS[k].needs === id && !(c.investigations || []).includes(k));
  return key ? { kind: 'investigation', key, title: INVESTIGATIONS[key].title, reward: INVESTIGATIONS[key].reward } : null;
}

export function canUseContraband(c, id, use) {
  const def = CONTRABAND[id];
  if (!def) return fail('No such thing.');
  if (c.activeExpedition) return fail('You are out on a run.');
  if (!(c.stash || []).includes(id)) return fail('Not in your stash.');
  if (!def.uses.includes(use)) return fail(use === 'sell' ? 'Nobody will buy it' : use === 'give' ? 'The Unlisted have no use for it' : 'Nothing to learn from it');
  if (use === 'research' && !researchOutcome(c, id)) return fail('Nothing new in it');
  return { ok: true, price: use === 'sell' ? def.sell : undefined };
}

/** Sell a piece of contraband, give it to the Unlisted, or have it researched. */
export function useContraband(c, id, use) {
  const ok = canUseContraband(c, id, use);
  if (!ok.ok) return ok;
  const def = CONTRABAND[id];
  const i = c.stash.indexOf(id);
  c.stash = [...c.stash.slice(0, i), ...c.stash.slice(i + 1)];
  if (use === 'sell') {
    c.cash += def.sell;
    return { ok: true, message: `Hattie takes the ${def.name} for ¢${def.sell} and does not ask.` };
  }
  if (use === 'give') {
    const had = networkAssists(c);
    addIntel(c, def.intel || 0);
    adjustRep(c, 'riders', 1);
    const now = networkAssists(c).filter((k) => !had.includes(k)).map((k) => NETWORK[k].name);
    return { ok: true, message: `The Unlisted take the ${def.name}. Intel +${def.intel || 0}, Unlisted +1.${now.length ? ` The Network can now offer: ${now.join(', ')}.` : ''}` };
  }
  const out = researchOutcome(c, id);
  if (out.kind === 'mod') {
    c.mods = [...(c.mods || []), out.key];
    openSection(c, 'workshop');
    return { ok: true, message: `Tess reads the blueprint twice and starts clearing a bench. New at the workshop: ${UPGRADES[out.key].name}.`, research: out };
  }
  const I = INVESTIGATIONS[out.key];
  c.investigations = [...(c.investigations || []), out.key];
  if (I.needs === 'memory') openSection(c, 'archive');
  const P = I.payoff || {};
  const got = [];
  if (P.log && (c.logs || []).length < LOGS.length) { c.logs = [...(c.logs || []), (c.logs || []).length]; got.push(`intake record "${LOGS[c.logs.length - 1].title}" in the journal`); }
  if (P.reveal !== undefined && !(c.revealed || []).includes(P.reveal)) { c.revealed = [...(c.revealed || []), P.reveal]; got.push(`${ROUTE.strata[P.reveal].name} mapped`); }
  if (P.relic && RELICS[P.relic]) { c.boons = [...(c.boons || []), P.relic]; got.push(`${RELICS[P.relic].name} on your next trip`); }
  if (P.scrub) { c.warden = null; got.push("WARDEN's file wiped"); }
  if (P.cash) { c.cash += P.cash; got.push(`¢${P.cash}`); }
  if (P.intel) { addIntel(c, P.intel); got.push(`intel +${P.intel}`); }
  if (P.mod && UPGRADES[P.mod] && !(c.mods || []).includes(P.mod)) { c.mods = [...(c.mods || []), P.mod]; openSection(c, 'workshop'); got.push(`workshop mod: ${UPGRADES[P.mod].name}`); }
  record(c, 'INVESTIGATED', { id: out.key, title: I.title });
  return { ok: true, message: `Archive entry opened: ${I.title}.${got.length ? ` ${got.join('; ')}.` : ''}`, research: out };
}

// ---------------------------------------------------------------- the echo and the tower's memory

/** What stratum `st` remembers of Rook's earlier trips (MEMORY), oldest first. */
export const memoryOf = (c, st) => [...(c.memory?.[ROUTE.strata[st]?.id] || [])];
/**
 * How far the echo has grown (ECHO_STAGES): chapters done, one for every three floors it has walked with
 * Rook, and one more on a stratum where the Hollow keeps coming back (`hollow_device`, MEMORY.hollowAt times).
 */
export function echoStage(c, st = -1) {
  const hollow = st >= 0 && memoryOf(c, st).filter((k) => k === 'hollow_device').length >= MEMORY.hollowAt;
  const pts = (c.chapter || 0) + Math.floor((c.echo?.seen || 0) / 3) + (hollow ? 1 : 0);
  let k = 1;
  ECHO_STAGES.at.forEach((a, i) => { if (pts >= a) k = i + 1; });
  return Math.min(4, k);
}
/** What one floor tells the tower's memory (MEMORY): the systems Rook broke, how Rook left, what the Hollow saw. */
function floorMarks(report) {
  const out = (report.systems || []).map((k) => MEMORY.from[k]).filter(Boolean);
  const up = report.outcome === 'extracted';
  if (up && report.lockdown) out.push('lockdown_escaped');
  if (up && report.exitVariant === 'ladder') out.push('route_used');
  if ((report.corrupt || 0) + (report.synced || 0) > 0) out.push('hollow_device');
  if (report.synced) out.push('echo_synced');
  return out;
}
/** A trip's running log, with one more floor's report in it: run events, memory marks, the echo, contacts' intel. */
export function tripLog(route, report) {
  const r = route || {};
  return {
    events: [...new Set([...(r.events || []), ...(report?.events || [])])],
    marks: [...new Set([...(r.marks || []), ...floorMarks(report || {})])],
    echo: (r.echo || 0) + (report?.echoSeen ? 1 : 0),
    synced: (r.synced || 0) + (report?.synced || 0),
    intel: (r.intel || 0) + (report?.intel || 0),
  };
}
/** Settlement: the stratum remembers the trip, the echo grows, and what contacts told the Network counts. */
function rememberTrip(c, r, summary) {
  const S = ROUTE.strata[r.st];
  if (!S) return;
  if (r.marks?.length) {
    c.memory = { ...(c.memory || {}), [S.id]: [...memoryOf(c, r.st), ...r.marks].slice(-MEMORY.cap) };
    const said = r.marks.filter((k) => k !== 'echo_synced').map((k) => k.replace(/_/g, ' '));
    summary.lines.push({ label: `${S.name} will remember`, value: said.join(', ') || 'your echo', tone: 'muted' });
  }
  const before = echoStage(c);
  c.echo = { seen: (c.echo?.seen || 0) + (r.echo || 0), syncs: (c.echo?.syncs || 0) + (r.synced || 0) };
  const after = echoStage(c);
  if (after > before) summary.lines.push({ label: 'Your echo', value: `${ECHO_STAGES.names[after]}: it does more than follow you now`, tone: 'story' });
  if (r.intel > 0) { addIntel(c, r.intel); summary.lines.push({ label: 'Told to the Network', value: `+${r.intel} intel`, tone: 'good' }); }
}

/** The Run Archive's line for a trip. */
export function runLine(entry) {
  const t = RUN_LINES.find((x) => x.test(entry));
  return t ? t.text(entry) : '';
}

// ---------------------------------------------------------------- the QuikCred kiosk

/** What is in the kiosk: ready to take out, and still locked (with the trip it frees up after). */
export function vaultInfo(c) {
  const now = c.expeditionCount || 0, v = c.vault || [];
  return { ready: v.filter((d) => d.until <= now).reduce((a, d) => a + d.amount, 0), locked: v.filter((d) => d.until > now).map((d) => ({ amount: d.amount, trips: d.until - now })) };
}
export const depositFee = (amount) => (amount > 0 ? Math.max(ATM.minFee, Math.ceil(amount * ATM.fee)) : 0);
export function deposit(c, amount) {
  amount = Math.floor(Math.min(c.cash, amount));
  if (amount <= ATM.minFee) return fail('Not enough to be worth the fee.');
  const fee = depositFee(amount);
  c.cash -= amount;
  c.vault = [...(c.vault || []), { amount: amount - fee, until: (c.expeditionCount || 0) + ATM.lock }];
  return { ok: true, message: `Deposited ¢${amount - fee} (¢${fee} fee). Locked for ${ATM.lock} trips.` };
}
export function withdraw(c) {
  const { ready } = vaultInfo(c);
  if (!ready) return fail('Nothing has cleared yet.');
  const now = c.expeditionCount || 0;
  c.vault = (c.vault || []).filter((d) => d.until > now);
  c.cash += ready;
  return { ok: true, message: `Withdrew ¢${ready}.` };
}

/** The customs clerk can scrub WARDEN's file on Rook: the next run starts with nothing on record. */
export function canScrubWarden(c) {
  if (!c.warden || (!c.warden.level && !c.warden.focus)) return fail('WARDEN has nothing on file.');
  if (c.cash < WARDEN.scrub) return fail(`Costs ¢${WARDEN.scrub}.`);
  return { ok: true };
}
export function scrubWarden(c) {
  const ok = canScrubWarden(c);
  if (!ok.ok) return ok;
  c.cash -= WARDEN.scrub;
  c.warden = null;
  return { ok: true, message: 'Winslow feeds a bad sector into the registry where your file was. WARDEN has nothing on you. For now.' };
}

/** Undo beginExpedition when the ride could not start. */
export function abortExpedition(c, expeditionId) {
  if (!c.activeExpedition || c.activeExpedition.id !== expeditionId) return fail('No such run.');
  c.activeExpedition = null;
  return { ok: true };
}

function killerLabel(killer) {
  if (!killer) return 'the tower';
  if (killer.kind === 'bounty') return killer.name ?? 'a ganger';
  if (killer.kind === 'echo') return 'their own echo';
  if (ENEMIES[killer.kind]?.hollow) return 'something in the dark';
  if (killer.kind === 'dynamite') return 'their own charge';
  if (killer.kind === 'foreman') return 'Director Voss';
  if (killer.kind === 'overseer') return 'the Overseer';
  const def = ENEMIES[killer.kind];
  return def ? `a ${def.name}` : 'the tower';
}

export function rollOutlawName(c) {
  const rng = makeRng(mixSeed(c.seed, 104729 + c.expeditionCount * 31 + c.fallen.length));
  return `${rng.pick(OUTLAW_FIRST)} "${rng.pick(OUTLAW_NICK)}" ${rng.pick(OUTLAW_LAST)}`;
}

/**
 * Settle a ride exactly once. `report` comes from the sim (or resolveMissing).
 * A report for any ride other than the active one is refused, so a repeated or
 * stale call can never pay out twice.
 */
export function resolveExpedition(c, report) {
  const active = c.activeExpedition;
  if (!active || !report || report.expeditionId !== active.id) return fail('This run has already been settled.');
  const { kind, def } = missionDef(active.missionId);
  const ch = c.character;
  const before = { cash: c.cash, rep: { ...c.rep }, prosperity: c.prosperity, chapter: c.chapter };
  const offer = def ? describe(c, kind, def) : null;
  const summary = {
    ok: true, outcome: report.outcome, missionId: active.missionId, title: offer?.title ?? 'Unknown job', story: kind === 'story',
    drifter: ch?.name ?? 'You', lines: [], lost: [], obituary: null, bounty: null, done: false, outro: null, choice: null, ending: null,
  };
  c.activeExpedition = null;
  c.expeditionCount += 1;

  const carried = report.carried ?? {};
  // contraband is not sold at the lift: it goes to the stash. Everything else is a find, sold on the deck.
  const isGoods = (l) => Boolean(l.contraband && CONTRABAND[l.contraband]);
  // a salvaged plug-in is not sold either: it goes on Doc's tray (a spare sells to Doc)
  const isPlug = (l) => Boolean(!isGoods(l) && l.plugin && TRAITS[l.plugin]);
  const allLoot = carried.loot ?? [];
  const loot = allLoot.filter((l) => !isGoods(l) && !isPlug(l)), goods = allLoot.filter(isGoods), plugs = allLoot.filter(isPlug);
  const lostName = (l) => (isGoods(l) ? `${l.name} (contraband)` : isPlug(l) ? l.name : `${l.name} (¢${l.value})`);
  const stashed = [], salvaged = [];
  // finds sent home by cargo chute are paid whatever became of the runner
  const securedAll = report.secured ?? [];
  const secured = securedAll.filter((l) => !isGoods(l) && !isPlug(l));
  stashed.push(...securedAll.filter(isGoods).map((l) => l.contraband));
  salvaged.push(...securedAll.filter(isPlug).map((l) => l.plugin));
  if (secured.length) {
    const v = secured.reduce((a, l) => a + (l.value | 0), 0);
    c.cash += v;
    summary.lines.push({ label: `Sent home by chute: ${secured.length} find${secured.length === 1 ? '' : 's'}`, value: `+¢${v}`, tone: 'good' });
  }
  let trip = null;
  const chaptersDone = [];
  // WARDEN files what it learned; it starts the next run a little behind where this one ended
  if (report.warden && report.outcome !== 'missing') {
    const w = report.warden, before = c.warden;
    const level = Math.max(0, (w.level || 0) - WARDEN.forget);
    const stats = Object.fromEntries(Object.entries(w.stats || {}).map(([k, v]) => [k, Math.round(v * WARDEN.keep)]));
    c.warden = w.focus || level ? { level, focus: w.focus || null, stats, runs: (before?.runs || 0) + 1 } : before;
    if (w.focus && WARDEN.patterns[w.focus]) {
      const P = WARDEN.patterns[w.focus];
      summary.lines.push({ label: "WARDEN's file on you", value: `${P.line.toLowerCase()}; ${P.reply} on standby (threat ${level}/${WARDEN.max})`, tone: level ? 'bad' : 'muted' });
    }
  }
  // what this run did to the tower's systems lasts a few more runs; older effects wear off
  if (report.outcome !== 'missing') {
    c.aftermath = (c.aftermath || []).map((a) => ({ ...a, runs: a.runs - 1 })).filter((a) => a.runs > 0);
    for (const id of report.aftermath || []) {
      const P = SYSTEMS[id]?.persist;
      if (!P) continue;
      c.aftermath = [...c.aftermath.filter((a) => a.id !== id), { id, runs: P.runs }];
      summary.lines.push({ label: SYSTEMS[id].label, value: P.note, tone: 'muted' });
    }
  }
  if (report.cargo && report.outcome === 'extracted') {
    const left = (report.cargo.offer || []).filter((o) => !o.take);
    if (left.length) summary.lines.push({ label: `Left at the lift (no room)`, value: left.map((o) => o.name.replace('Salvage: ', '')).join(', '), tone: 'muted' });
  }
  if (kind === 'descent') {
    // paid by the floor, whether or not the drifter made it back up
    const finished = report.outcome === 'extracted' && report.done;
    const cleared = finished ? (report.floor || 1) : Math.max(0, (report.floor || 1) - 1);
    const pay = cleared * DESCENT.reward.cashPerFloor + (finished && cleared >= DESCENT.floors.length ? DESCENT.reward.cashFinish : 0);
    if (pay > 0) { c.cash += pay; summary.lines.push({ label: `The Descent: ${cleared} floor${cleared === 1 ? '' : 's'} cleared`, value: `+¢${pay}`, tone: 'good' }); }
    else summary.lines.push({ label: 'The Descent', value: 'No floor cleared', tone: 'muted' });
    c.descentBest = Math.max(c.descentBest || 0, cleared);
    summary.floors = cleared;
    if (finished && cleared >= DESCENT.floors.length) {
      summary.done = true;
      summary.outro = 'You rode the lift back up from the heart of the Hollow. Nobody on the deck has done that before. The shaft is still open, and it is never quite the same twice.';
      record(c, 'DESCENT_DONE', {});
    }
  }

  if (kind === 'route' && report.route) {
    // a trip down one stratum: count the floor Rook finished on, if they came up with it done
    const cfg = { route: report.route, storyChapter: report.storyChapter, jobId: report.jobId, floorKind: report.floorKind };
    const r = advanceRoute(c, cfg, report) || { ...report.route, ...tripLog(report.route, report) };
    const S = ROUTE.strata[r.st];
    const up = report.outcome === 'extracted';
    trip = r;
    summary.route = { stratum: S.name, cleared: r.cleared, floors: S.picks + 1, boss: r.boss };
    // chapters finished on the way count even if Rook went down after
    for (const cid of r.storyDone) {
      const def2 = CHAPTERS.find((k) => k.id === cid);
      if (!def2 || CHAPTERS[c.chapter]?.id !== cid) continue;
      c.chapter += 1;
      record(c, def2.event, def2.event === 'FOREMAN_DEAD' ? { exposed: has(c, 'EVIDENCE_EXPOSED') } : {});
      summary.outro = def2.outro || summary.outro;
      if (def2.choice) { c.pendingChoice = def2.choice; summary.choice = def2.choice; }
      if (def2.final) summary.ending = has(c, 'EVIDENCE_EXPOSED') ? 'exposed' : 'sold';
      for (const [f, d] of Object.entries(def2.reward?.rep ?? {})) adjustRep(c, f, d);
      c.prosperity += def2.reward?.prosperity ?? 0;
      summary.lines.push({ label: `Chapter: ${def2.title}`, value: up ? `+¢${def2.reward?.cash ?? 0}` : 'Done, though you went down', tone: 'good' });
      chaptersDone.push(def2.title);
      if (up) c.cash += def2.reward?.cash ?? 0;
      summary.done = true;
    }
    for (const jid of r.jobsDone) { c.jobsOnce = [...new Set([...(c.jobsOnce || []), jid])]; record(c, 'JOB_DONE', { id: jid, title: JOBS[jid]?.title }); }
    c.jobsDone += Math.max(0, r.cleared - r.storyDone.length - (r.boss ? 1 : 0));
    if (up) {
      const pay = r.cleared * ROUTE.pay.floor + r.elite * ROUTE.pay.floor + (r.boss ? ROUTE.pay.boss : 0) + (r.boss && r.st === ROUTE.strata.length - 1 ? ROUTE.pay.finish : 0);
      if (pay) { c.cash += pay; summary.lines.push({ label: `${S.name}: ${r.cleared} floor${r.cleared === 1 ? '' : 's'} cleared${r.boss ? ', boss down' : ''}`, value: `+¢${pay}`, tone: 'good' }); }
    }
    if (r.boss) {
      const was = c.depth || 0;
      c.depth = Math.max(was, Math.min(ROUTE.strata.length, r.st + 1));
      if (c.depth > was && r.st + 1 < ROUTE.strata.length) summary.lines.push({ label: 'The way down is open', value: ROUTE.strata[r.st + 1].name, tone: 'good' });
      if (r.st === ROUTE.strata.length - 1) { summary.done = true; summary.outro = summary.outro || 'You rode the lift up from under the foundations. Nobody on the deck has done that before.'; record(c, 'DESCENT_DONE', {}); }
      summary.done = true;
    }
    c.descentBest = Math.max(c.descentBest || 0, (c.depth || 0));
    if (report.outcome !== 'missing') rememberTrip(c, r, summary);
  }
  // shortcuts opened (or found) on the trip, whatever became of Rook
  const opened = settleShortcuts(c, trip, report, summary);

  if (report.outcome === 'extracted' || report.outcome === 'fled') {
    const kept = report.outcome === 'extracted';
    if (kept) { stashed.push(...goods.map((l) => l.contraband)); salvaged.push(...plugs.map((l) => l.plugin)); }
    // an intake record found and carried home goes in the journal: the next one in the story
    if (kept && report.logFound && (c.logs || []).length < LOGS.length) {
      c.logs = [...(c.logs || []), c.logs?.length ?? 0];
      summary.lines.push({ label: `Intake record: ${LOGS[c.logs.length - 1].title}`, value: 'In your journal', tone: 'good' });
    }
    const lootTotal = kept ? Math.round(loot.reduce((s, l) => s + (l.value | 0), 0) * (c.investments.includes('coachline') ? 1.2 : 1)) : 0;
    if (lootTotal > 0) {
      c.cash += lootTotal;
      summary.lines.push({ label: `Sold ${loot.length} find${loot.length === 1 ? '' : 's'}`, value: `+¢${lootTotal}` });
    }
    if (kept && def && report.done && kind !== 'descent' && kind !== 'route') {
      const bountyJob = def.id === 'bounty';
      const payout = bountyJob ? 0 : offer.cash;
      c.cash += payout;
      for (const [f, d] of Object.entries(def.reward.rep ?? {})) adjustRep(c, f, d);
      c.prosperity += def.reward.prosperity ?? 0;
      summary.done = true;
      if (!bountyJob) summary.lines.push({ label: `${kind === 'story' ? 'Chapter' : 'Job'}: ${offer.title}`, value: `+¢${payout}`, tone: 'good' });
      if (kind === 'story') {
        chaptersDone.push(def.title);
        c.chapter += 1;
        record(c, def.event, def.event === 'FOREMAN_DEAD' ? { exposed: has(c, 'EVIDENCE_EXPOSED') } : {});
        summary.outro = def.outro || null;
        if (def.choice) { c.pendingChoice = def.choice; summary.choice = def.choice; }
        if (def.final) summary.ending = has(c, 'EVIDENCE_EXPOSED') ? 'exposed' : 'sold';
      } else {
        c.jobsDone += 1;
        if (def.once) c.jobsOnce = [...new Set([...(c.jobsOnce || []), def.id])];
        record(c, 'JOB_DONE', { id: def.id, title: offer.title });
      }
    } else if (def && kind !== 'descent' && kind !== 'route') {
      summary.lines.push({ label: `${kind === 'story' ? 'Chapter' : 'Job'}: ${summary.title}`, value: kept ? 'Not finished' : 'Abandoned', tone: 'muted' });
    }
    if (kept && carried.effects && c.bounty) {
      let refund = 0;
      const back = [];
      for (const g of c.bounty.gear) {
        if (!GEAR[g]) continue;
        if (ch.gear.includes(g)) refund += Math.floor(GEAR[g].cost / 2);
        else { ch.gear.push(g); back.push(GEAR[g].name); }
      }
      const reward = BOUNTY_REWARD * c.bounty.notoriety + refund + (c.bounty.cash || 0);
      c.cash += reward;
      record(c, 'BOUNTY_CLAIMED', { outlaw: c.bounty.name, victims: c.bounty.victims.join(' AND ') });
      summary.lines.push({ label: `Bounty on ${c.bounty.name}`, value: `+¢${reward}`, tone: 'good' });
      if (back.length) summary.lines.push({ label: 'Recovered kit', value: back.join(', ') });
      c.bounty = null;
    } else if (report.bountyKilled && c.bounty) {
      record(c, 'BOUNTY_SLAIN_UNCLAIMED', { outlaw: c.bounty.name });
      summary.lines.push({ label: `${c.bounty.name} is dead`, value: 'Kit left behind', tone: 'muted' });
      c.bounty = null;
    }
    if (!kept) {
      summary.lost = allLoot.map(lostName);
      record(c, 'DRIFTER_FLED', { name: ch.name });
    }
    const cons = report.consumables ?? {};
    ch.hp = clamp(Math.round(report.playerHp ?? ch.hp), 1, maxHp(ch));
    ch.cartridges = clamp(cons.cartridges ?? ch.cartridges, 0, ammoCap(c, 'cartridges'));
    ch.shells = clamp(cons.shells ?? ch.shells, 0, ammoCap(c, 'shells'));
    ch.bandages = clamp(cons.bandages ?? ch.bandages, 0, CARRY.bandages);
    ch.dynamite = clamp(cons.dynamite ?? ch.dynamite, 0, ammoCap(c, 'dynamite'));
    ch.spikes = clamp(cons.spikes ?? ch.spikes ?? 0, 0, ammoCap(c, 'spikes'));
    ch.expeditions += 1;
    ch.kills += report.kills ?? 0;
  } else if (report.outcome === 'died') {
    const killer = report.killedBy ?? null;
    const label = killerLabel(killer);
    if (report.bountyKilled && c.bounty) {
      record(c, 'BOUNTY_SLAIN_UNCLAIMED', { outlaw: c.bounty.name });
      c.bounty = null;
    }
    summary.lost = [...allLoot.map(lostName), ...ch.gear.map((g) => GEAR[g]?.name ?? g)];
    // the creds Rook took down stay down there; what is in the kiosk, and what this trip sent up, is safe
    const carriedCash = Math.max(0, Math.min(c.cash, before.cash));
    if (carriedCash > 0) { summary.lost.push(`¢${carriedCash} on you`); c.cash -= carriedCash; }
    // The runner does not die for good: the clinic's recovery team drags them back to the deck.
    // What the run turned up is gone, and so is the kit they wore.
    c.deaths = (c.deaths || 0) + 1;
    summary.down = { killedBy: label, times: c.deaths, lostKit: ch.gear.map((g) => GEAR[g]?.name ?? g), lostCash: carriedCash };
    record(c, 'DRIFTER_DIED', { name: ch.name, killer: label });
    // the stratum is scouted: the next trip down it starts knowing a little more
    if (trip) c.scouted = [...(c.scouted || []).filter((x) => x.st !== trip.st), { st: trip.st, floor: trip.f + 1, by: label }];
    if (killer && HUMAN_KILLERS.has(killer.kind) && killer.kind !== 'foreman') {
      if (c.bounty) {
        c.bounty.gear = [...new Set([...c.bounty.gear, ...ch.gear])];
        c.bounty.victims.push(ch.name);
        c.bounty.notoriety += 1;
        c.bounty.cash = (c.bounty.cash || 0) + carriedCash;
        record(c, 'BOUNTY_GREW', { outlaw: c.bounty.name, victim: ch.name });
      } else {
        const name = killer.kind === 'bounty' && killer.name ? killer.name : rollOutlawName(c);
        c.bounty = { name, gear: [...ch.gear], victims: [ch.name], notoriety: 1, cash: carriedCash };
        record(c, 'BOUNTY_POSTED', { outlaw: name, victim: ch.name });
      }
      summary.bounty = { ...c.bounty };
    } else if (report.hollow) record(c, 'LOST_TO_HOLLOW', { name: ch.name });
    ch.hp = maxHp({ ...ch, gear: [] });
    ch.gear = [];
    ch.cartridges = 60; ch.shells = 0; ch.bandages = 1; ch.dynamite = 0; ch.spikes = 0;
    ch.kills += report.kills ?? 0;
    ch.expeditions += 1;
  } else {
    // 'missing': the page closed mid-ride with no snapshot to resume from. The drifter
    // limps home: loot and the supplies they carried are gone, kit and life are kept.
    summary.lost = allLoot.map(lostName);
    summary.lines.push({ label: 'Supplies carried', value: 'Lost', tone: 'bad' });
    ch.hp = Math.max(1, Math.round(maxHp(ch) / 2));
    ch.cartridges = Math.min(ch.cartridges, 24); ch.shells = Math.min(ch.shells, 6); ch.bandages = 0; ch.dynamite = 0; ch.spikes = 0;
    record(c, 'DRIFTER_FLED', { name: ch.name });
  }

  // contraband that made it home (carried up, or sent by chute) goes in the stash
  if (stashed.length) stashContraband(c, stashed, summary);
  // plug-ins that made it home go on Doc's tray; a spare (one Rook already owns) Doc buys for parts
  if (salvaged.length) trayPlugs(c, salvaged, summary);
  // the Run Archive at the Wall: every trip, whatever became of it
  const entry = {
    n: c.expeditionCount, outcome: report.outcome, st: trip ? trip.st : -1, where: trip ? ROUTE.strata[trip.st].name : summary.title,
    cleared: trip ? trip.cleared : summary.floors ?? (summary.done ? 1 : 0), boss: Boolean(trip?.boss), chapters: chaptersDone,
    systems: [...new Set([...(trip?.systems || []), ...(report.systems || [])])].filter((k) => SYSTEMS[k]),
    contraband: [...stashed.map((id) => CONTRABAND[id].name), ...salvaged.map((id) => TRAITS[id].name)], lost: report.outcome === 'extracted' ? 0 : goods.length + plugs.length,
    killedBy: summary.down?.killedBy ?? null,
    events: (trip?.events || []).filter((k) => RUN_EVENTS[k]), synced: trip?.synced || 0,
    shortcuts: opened,
  };
  entry.line = runLine(entry);
  c.runs = [...(c.runs || []), entry].slice(-RUNS_CAP);
  summary.archive = entry;

  summary.delta = {
    cash: c.cash - before.cash,
    prosperity: c.prosperity - before.prosperity,
    rep: { meridian: c.rep.meridian - before.rep.meridian, riders: c.rep.riders - before.rep.riders },
    chapter: c.chapter - before.chapter,
  };
  return summary;
}

/** Settle a ride that was interrupted with nothing to resume. */
export function resolveMissing(c) {
  if (!c.activeExpedition) return null;
  return resolveExpedition(c, { expeditionId: c.activeExpedition.id, outcome: 'missing', carried: { loot: [], items: [] } });
}

// ---------------------------------------------------------------- saving

export function toSavePayload(c) {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: Date.now(), campaign: c };
}

/** Validate, repair and (for version 1 saves) migrate a stored payload. */
export function fromSavePayload(payload) {
  if (!payload || typeof payload !== 'object') return fail('No save data');
  if (payload.format !== SAVE_FORMAT) return fail('Not an UNLISTED save');
  if (typeof payload.version !== 'number' || payload.version > SAVE_VERSION) return fail('Save is from a newer version');
  const raw = payload.campaign;
  if (!raw || typeof raw !== 'object') return fail('Save has no campaign');
  const old = payload.version < 2;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const c = shell();
  c.seed = num(raw.seed, c.seed) >>> 0;
  c.rolls = num(raw.rolls, 0);
  c.createdAt = num(raw.createdAt, Date.now());
  c.cash = Math.max(0, Math.round(num(raw.cash, 0)));
  c.prosperity = Math.max(0, Math.round(num(raw.prosperity, 0)));
  c.rep = {
    meridian: clamp(Math.round(num(raw.rep?.meridian, 0)), REP_MIN, REP_MAX),
    riders: clamp(Math.round(num(raw.rep?.riders, 0)), REP_MIN, REP_MAX),
  };
  const inv = Array.isArray(raw.investments) ? raw.investments.map((id) => (old && id === 'gunsmith' ? 'workshop' : id)) : [];
  c.investments = [...new Set(inv.filter((id) => INVESTMENTS[id]))];
  c.ledger = Array.isArray(raw.ledger)
    ? raw.ledger.filter((e) => e && typeof e.type === 'string').map((e) => ({ n: num(e.n, 0), type: e.type, at: num(e.at, 0), data: e.data && typeof e.data === 'object' ? e.data : {} }))
    : [];
  c.ledgerSeq = Math.max(num(raw.ledgerSeq, 0), ...c.ledger.map((e) => e.n), 0);
  c.expeditionCount = Math.max(0, Math.round(num(raw.expeditionCount, 0)));
  c.jobsDone = Math.max(0, Math.round(num(raw.jobsDone, 0)));
  c.logs = Array.isArray(raw.logs) ? raw.logs.filter((n) => Number.isInteger(n) && n >= 0 && n < LOGS.length) : [];
  c.jobsOnce = Array.isArray(raw.jobsOnce) ? raw.jobsOnce.filter((j) => JOBS[j]?.once) : [];
  // the route, WARDEN's file, the tower's aftermath, the kiosk
  c.depth = clamp(Math.round(num(raw.depth, 0)), 0, ROUTE.strata.length);
  c.warden = raw.warden && typeof raw.warden === 'object' && WARDEN.patterns[raw.warden.focus]
    ? { level: clamp(Math.round(num(raw.warden.level, 0)), 0, WARDEN.max), focus: raw.warden.focus, runs: Math.round(num(raw.warden.runs, 0)),
      stats: Object.fromEntries(Object.entries(raw.warden.stats || {}).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => [k, Math.max(0, v)])) }
    : null;
  c.aftermath = Array.isArray(raw.aftermath) ? raw.aftermath.filter((a) => SYSTEMS[a?.id]?.persist).map((a) => ({ id: a.id, runs: clamp(Math.round(num(a.runs, 1)), 1, 9) })) : [];
  c.vault = Array.isArray(raw.vault) ? raw.vault.filter((v) => Number.isFinite(v?.amount) && v.amount > 0).map((v) => ({ amount: Math.round(v.amount), until: Math.round(num(v.until, 0)) })) : [];
  // contraband, the deck's sections, investigations, the Run Archive
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
  const stratum = (v) => Number.isInteger(v) && v >= 0 && v < ROUTE.strata.length;
  c.stash = strs(raw.stash).filter((id) => CONTRABAND[id]).slice(-60);
  c.found = raw.found && typeof raw.found === 'object'
    ? Object.fromEntries(Object.entries(raw.found).filter(([k, v]) => CONTRABAND[k] && Number.isFinite(v) && v > 0).map(([k, v]) => [k, Math.round(v)])) : {};
  c.sections = [...new Set(strs(raw.sections).filter((k) => SECTIONS[k]))];
  c.mods = [...new Set(strs(raw.mods).filter((m) => UPGRADES[m]?.blueprint))];
  c.investigations = [...new Set(strs(raw.investigations).filter((k) => INVESTIGATIONS[k]))];
  c.intel = Math.max(0, Math.round(num(raw.intel, 0)));
  c.boons = strs(raw.boons).filter((r) => RELICS[r]).slice(0, 4);
  c.revealed = [...new Set((Array.isArray(raw.revealed) ? raw.revealed : []).filter(stratum))];
  c.scouted = (Array.isArray(raw.scouted) ? raw.scouted : []).filter((x) => x && stratum(x.st))
    .map((x) => ({ st: x.st, floor: clamp(Math.round(num(x.floor, 1)), 1, 9), by: String(x.by ?? 'the tower') }));
  const OUTCOMES = ['extracted', 'fled', 'died', 'missing'];
  c.runs = (Array.isArray(raw.runs) ? raw.runs : []).filter((r) => r && OUTCOMES.includes(r.outcome)).slice(-RUNS_CAP).map((r) => ({
    n: Math.max(0, Math.round(num(r.n, 0))), outcome: r.outcome, st: stratum(r.st) ? r.st : -1, where: String(r.where ?? ''),
    cleared: Math.max(0, Math.round(num(r.cleared, 0))), boss: Boolean(r.boss), chapters: strs(r.chapters), systems: strs(r.systems).filter((k) => SYSTEMS[k]),
    contraband: strs(r.contraband), lost: Math.max(0, Math.round(num(r.lost, 0))), killedBy: typeof r.killedBy === 'string' ? r.killedBy : null, line: String(r.line ?? ''),
    // entries from before run events keep their old shape
    ...(Array.isArray(r.events) ? { events: strs(r.events).filter((k) => RUN_EVENTS[k]), synced: Math.max(0, Math.round(num(r.synced, 0))) } : {}),
    ...(Array.isArray(r.shortcuts) ? { shortcuts: strs(r.shortcuts).filter((k) => SHORTCUTS[k]) } : {}),
  }));
  loadShortcuts(c, raw);
  // the echo's growth, and what each stratum remembers
  c.echo = { seen: Math.max(0, Math.round(num(raw.echo?.seen, 0))), syncs: Math.max(0, Math.round(num(raw.echo?.syncs, 0))) };
  c.memory = Object.fromEntries(ROUTE.strata.map((S) => [S.id, strs(raw.memory?.[S.id]).filter((k) => MEMORY.notes[k]).slice(-MEMORY.cap)]).filter(([, v]) => v.length));
  // a TIN rebuilt before the side jobs existed stays rebuilt
  if (c.investments.includes('deputy') && !c.jobsOnce.includes('tin_voice')) c.jobsOnce.push('tin_core', 'tin_servos', 'tin_voice');
  c.descentBest = Math.max(0, Math.round(num(raw.descentBest, 0)));
  c.deaths = Math.max(0, Math.round(num(raw.deaths, 0)));
  c.plugins = Array.isArray(raw.plugins) ? [...new Set(raw.plugins.filter((t) => TRAITS[t]))] : [];
  c.fallen = Array.isArray(raw.fallen) ? raw.fallen.filter((f) => f && typeof f.name === 'string').map((f) => ({ ...f, killedBy: String(f.killedBy ?? 'the tower'), expeditions: num(f.expeditions, 0) })) : [];
  c.armory = {
    guns: Array.isArray(raw.armory?.guns) ? [...new Set(raw.armory.guns.filter((g) => GUNS[g] && g !== 'revolver'))] : [],
    upgrades: Array.isArray(raw.armory?.upgrades) ? [...new Set(raw.armory.upgrades.filter((u) => UPGRADES[u]))] : [],
  };
  // the loadout: a gun id, never the sidearm; one that is not in the pool falls back to the first in it (loadoutOf)
  c.loadout = typeof raw.loadout === 'string' && GUNS[raw.loadout] && raw.loadout !== START_GUN ? raw.loadout : null;
  if (old) {
    // The first build told the story through contracts. Map what was done onto chapters.
    const did = (t) => c.ledger.some((e) => e.type === t);
    c.chapter = did('SHARD_DELIVERED') ? 6 : did('EVIDENCE_EXPOSED') || did('EVIDENCE_SOLD') ? 3 : did('EVIDENCE_SECURED') ? 3 : did('SHIPMENT_DELIVERED') ? 1 : 0;
    c.pendingChoice = raw.pendingChoice === 'evidence' ? 'ledger' : null;
    if (raw.character?.gear?.includes?.('long_colt')) c.armory.upgrades.push('long_barrel');
  } else {
    let ch = Math.round(num(raw.chapter, 0));
    // Version 3 added two chapters: "Cut the Strings" after Site 9 and "The Foundry" after the Hollow.
    if (payload.version < 3) ch += (ch >= 3 ? 1 : 0) + (ch >= 5 ? 1 : 0);
    // Version 4 put The Foundry before What They Dug Up. A save between the two had the Hollow done and the
    // foundry not: it goes on with the foundry (the Hollow comes round again after, now in the story's order).
    if (payload.version < 4 && ch === 6) ch = 5;
    c.chapter = clamp(ch, 0, CHAPTERS.length);
    c.pendingChoice = raw.pendingChoice === 'ledger' ? 'ledger' : null;
  }
  if (raw.bounty && typeof raw.bounty.name === 'string') {
    c.bounty = {
      name: raw.bounty.name,
      gear: Array.isArray(raw.bounty.gear) ? raw.bounty.gear.filter((g) => GEAR[g]) : [],
      victims: Array.isArray(raw.bounty.victims) ? raw.bounty.victims.map(String) : [],
      notoriety: clamp(Math.round(num(raw.bounty.notoriety, 1)), 1, 9),
      cash: Math.max(0, Math.round(num(raw.bounty.cash, 0))),
    };
  }
  const ch = raw.character;
  if (ch && typeof ch.name === 'string' && (TRAITS[ch.trait] || Array.isArray(ch.traits) || ch.trait === null)) {
    c.character = {
      name: ch.name, trait: null, traits: [], bio: typeof ch.bio === 'string' ? ch.bio : '',
      look: clamp(Math.round(num(ch.look, Math.abs(c.seed) % DRIFTER_LOOKS.length)), 0, DRIFTER_LOOKS.length - 1),
      alive: ch.alive !== false, hp: 0,
      gear: Array.isArray(ch.gear) ? [...new Set(ch.gear.filter((g) => GEAR[g]))] : [],
      cartridges: 0, shells: 0, bandages: 0, dynamite: 0, spikes: 0,
      expeditions: Math.max(0, Math.round(num(ch.expeditions, 0))),
      kills: Math.max(0, Math.round(num(ch.kills, 0))),
      hiredAt: num(ch.hiredAt, 0),
    };
    const cc = c.character;
    // plug-ins: saves from before slots fitted one (`trait`); fit what fits, the rest wait on Doc's tray (c.plugins)
    const want = [...new Set(Array.isArray(ch.traits) ? ch.traits.filter((t) => TRAITS[t]) : TRAITS[ch.trait] ? [ch.trait] : [])];
    cc.traits = want.slice(0, pluginSlots(c)); cc.trait = cc.traits[0] ?? null;
    for (const t of want) if (!c.plugins.includes(t)) c.plugins.push(t);
    cc.hp = cc.alive ? clamp(Math.round(num(ch.hp, maxHp(cc))), 1, maxHp(cc)) : 0;
    if (cc.alive) {
      cc.cartridges = clamp(Math.round(num(ch.cartridges, 0)), old ? 48 : 0, ammoCap(c, 'cartridges'));
      cc.shells = clamp(Math.round(num(ch.shells, 0)), 0, ammoCap(c, 'shells'));
      cc.bandages = clamp(Math.round(num(ch.bandages, 0)), 0, CARRY.bandages);
      cc.dynamite = clamp(Math.round(num(ch.dynamite, 0)), 0, ammoCap(c, 'dynamite'));
      // jack spikes: saves from the Override meter's day have none; they start with one
      cc.spikes = clamp(Math.round(num(ch.spikes, 1)), 0, ammoCap(c, 'spikes'));
    }
  }
  if (Array.isArray(raw.candidates)) {
    c.candidates = raw.candidates.filter((k) => k && typeof k.name === 'string' && TRAITS[k.trait]).slice(0, 3)
      .map((k, i) => ({ ...k, look: clamp(Math.round(num(k.look, i * 3)), 0, DRIFTER_LOOKS.length - 1) }));
    if (!c.candidates.length) c.candidates = null;
  }
  const ax = raw.activeExpedition;
  if (!old && ax && typeof ax.id === 'string' && missionDef(ax.missionId).def) {
    c.activeExpedition = { id: ax.id, missionId: ax.missionId, seed: num(ax.seed, 0) >>> 0, startedAt: num(ax.startedAt, Date.now()) };
  }
  if (needsSuccessor(c) && !c.candidates) rollCandidates(c);
  for (const t of fittedPlugins(c.character)) if (!c.plugins.includes(t)) c.plugins.push(t);
  return { ok: true, campaign: c, savedAt: num(payload.savedAt, 0), migrated: old };
}

// ---- Mercy Deck grows -----------------------------------------------------------------------------
// Which of the deck's areas (DECK_AREAS) are open. Derived from fields the campaign already keeps,
// so there is nothing new to save: a reload gives the same deck.
function areaCondHolds(c, o) {
  if (!o) return true;
  if (o.any && !o.any.some((x) => areaCondHolds(c, x))) return false;
  if (o.chapter !== undefined && (c.chapter || 0) < o.chapter) return false;
  if (o.depth !== undefined && (c.depth || 0) < o.depth) return false;
  if (o.section !== undefined && !sectionOpen(c, o.section)) return false;
  if (o.intel !== undefined && (c.intel || 0) < o.intel) return false;
  if (o.runs !== undefined && (c.runs || []).length < o.runs) return false;
  if (o.deaths !== undefined && (c.deaths || 0) < o.deaths) return false;
  if (o.invest !== undefined && !(c.investments || []).includes(o.invest)) return false;
  return true;
}
/** The open areas, in DECK_AREAS order. */
export const deckAreas = (c) => Object.keys(DECK_AREAS).filter((id) => areaCondHolds(c, DECK_AREAS[id].opens));
export const deckAreaOpen = (c, id) => deckAreas(c).includes(id);

export { ITEMS };
