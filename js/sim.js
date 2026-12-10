// The simulation: one ride (or one visit to town). No DOM, no wall clock, no
// Math.random. `sim.state` is plain JSON; the level is static and is rebuilt
// from its spec, so snapshot()/restoreSim() round-trip a ride through a reload.
// The sim talks to the outside world only by pushing events onto `sim.events`.

import {
  TILE as TS, PX, MACRO, ENEMIES, WEAPONS, GUNS, GUN_ORDER, gunStats, AMMO, CARRY, DYNAMITE, ITEMS, SOLID, OPAQUE, BLOCKS_SHOT, ROCK,
  RELICS, PULSE, JUMP, START_GUN, SYNERGIES, ELITES, DEALS, WARDEN, CARGO, SYSTEMS, OVERRIDE,
  CONTRABAND, CONTRABAND_DROP,
  TOWER, ALERT, BLACKOUT,
  RELIC_FX, TRAITS, PLUGINS, pluginMods, pluginPool, BOSSES, relicPool,
  ECHO_STAGES, ECHO_LINES, FLOOR_SYSTEMS, FLOOR_TERMINALS, CORRUPT_LINES, RECORDS_LINES, RECORDS_RELAY, SECRETS, RUN_EVENTS, EVENT_TONE, MEMORY,
  SHORTCUTS, SHORTCUT_RULES, COMMS, LOADOUT, GUN_DROPS,
} from './content.js';
import { makeRng } from './rng.js';
import { buildNav, nearestNav, floodFrom } from './level.js';

export const SNAPSHOT_VERSION = 3;

export const PLAYER = {
  radius: 11,
  speed: 176,
  sprintMul: 1.46,
  sprintDrain: 11,
  sprintNoise: 170,
  accel: 14,
  dodgeSpeed: 470,
  dodgeTime: 0.24,
  dodgeIframes: 0.22,
  dodgeCost: 30,
  dodgeRecover: 0.12,
  stamina: 100,
  staminaRegen: 34,
  staminaDelay: 0.55,
  swapTime: 0.3,
  bandageHeal: 45,
  fieldKitHeal: 70,
  bandageTime: 2.0,
  fieldKitTime: 1.4,
  interactRange: 46,
  extractRadius: 84,
  extractTime: 6,
  heavySlow: 0.88,
  pickupRange: 40,
};

/** Seconds of in-world clock. */
export const CLOCK = { dusk: 420, night: 560, waveEvery: 35, maxWalkers: 10 };
export const ECHO = { delay: 2, shardDelay: 1.4, toPlayer: 12, toEnemy: 26, history: 3.5 };
const VISION = { day: 1500, night: 310, lantern: 150, nighteyes: 110 };
const TAU = Math.PI * 2;
const DIRS8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
function turnToward(a, b, maxStep) {
  const d = angleDiff(a, b);
  return Math.abs(d) <= maxStep ? b : a + Math.sign(d) * maxStep;
}
function segCircle(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((cx - x0) * dx + (cy - y0) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  const px = x0 + dx * t - cx, py = y0 + dy * t - cy;
  return px * px + py * py <= r * r;
}

// ------------------------------------------------------------------ setup

export function createSim(config, level) {
  const ch = config.character;
  const town = config.mode === 'town';
  // A ride starts with the sidearm and the loadout (one unlocked gun, picked on the deck); everything else is found.
  // In town you may try every gun you have unlocked.
  const carry = config.carry || null;
  const pool = config.pool || [];
  const loadout = !town && !carry && GUNS[config.loadout] && config.loadout !== START_GUN ? config.loadout : null;
  const owned = carry ? Object.keys(carry.mags) : town ? GUN_ORDER.filter((g) => g === START_GUN || pool.includes(g)) : loadout ? [START_GUN, loadout] : [START_GUN];
  const upgrades = config.armory?.upgrades || [];
  // a trip's first floor can start with relics: the Resistance Network's drop, an investigation's payoff
  const relics = carry ? carry.relics.filter((r) => RELICS[r]) : [...new Set((config.startRelics || []).filter((r) => RELICS[r]))];
  const mods0 = runMods(relics);
  const mags = {};
  for (const g of owned) mags[g] = carry ? carry.mags[g] : Math.round(gunStats(g, upgrades).mag * mods0.mag);
  const clockStart = level.clock?.start || 'day';
  const state = {
    v: SNAPSHOT_VERSION,
    config,
    mode: town ? 'town' : 'ride',
    rngState: ((config.seed ?? 1) ^ 0x5bd1e995) | 0,
    t: 0,
    clockOffset: clockStart === 'night' ? CLOCK.night - 12 : 0,
    noClock: clockStart === 'none' || town,
    phase: 'playing',
    phaseT: 0,
    nextId: 1,
    player: {
      x: level.start.x, y: level.start.y, vx: 0, vy: 0, r: PLAYER.radius,
      hp: carry ? carry.hp : ch.hp, maxHp: ch.maxHp,
      stamina: PLAYER.stamina, staminaDelay: 0,
      aim: level.start.a || 0,
      dodgeT: 0, dodgeX: 0, dodgeY: 0, iframes: 0, recoverT: 0,
      sprinting: false, sprintLock: 0, stepT: 0,
      gun: carry?.gun && mags[carry.gun] !== undefined ? carry.gun : loadout || START_GUN, mags, rest: {},
      relics, pulses: carry ? carry.pulses + mods0.pulses : PULSE.start, jumpT: 0, jumpCd: 0, jumpX: level.start.x, jumpY: level.start.y, shotCount: 0, reviveUsed: false,
      ammo: carry ? { ...carry.ammo } : loadoutAmmo({ cartridges: ch.cartridges ?? AMMO.cartridges.start, shells: ch.shells ?? 0 }, loadout),
      dynamite: carry ? carry.dynamite : ch.dynamite ?? 0, bandages: carry ? carry.bandages : ch.bandages ?? 0,
      fireCd: 0, fireBuffer: 0, fanQueue: 0, fanT: 0, reloading: false, reloadT: 0, swapT: 0, throwCd: 0,
      healT: 0, hurtT: 0, lastHitBy: null, charmUsed: false, shotT: -9,
      // jack spikes: single-use overrides (T), carried floor to floor; the Backdoor rig forges one more for a trip
      spikes: carry ? Math.max(0, carry.spikes | 0) : Math.min(spikeCap(ch), Math.max(0, ch.spikes | 0) + pluginMods(fittedOf(ch)).spikes),
    },
    enemies: [], npcs: [], bullets: [], bombs: [], pickups: [], interactables: [], lights: [], corpses: [], respawns: [],
    focusId: 0,
    interact: { id: 0, t: 0 },
    extract: { active: false, t: 0, id: 0 },
    carried: { loot: carry?.loot ? carry.loot.map((l) => ({ ...l })) : [], items: [], effects: null },
    secured: carry?.secured ? carry.secured.map((l) => ({ ...l })) : [],     // sent home by chute: safe whatever happens
    // WARDEN's read on how Rook fights, kept across Descent floors
    warden: carry?.warden ? JSON.parse(JSON.stringify(carry.warden))
      : { level: config.warden?.level || 0, focus: config.warden?.focus || null, stats: { close: 0, mid: 0, long: 0, companion: 0, dodges: 0, pulses: 0, fightT: 0, ...(config.warden?.stats || {}) } },
    // what has been done to this floor's systems: true if done here, 'carried' if it carried over from before
    sys: Object.fromEntries(Object.keys({ ...(config.consequences || {}), ...(carry?.consequences || {}) }).map((k) => [k, 'carried'])),
    hazards: [],
    jamT: 0, jammed: [],
    // the living tower: this floor's readings (carried down a trip), its alert, and any blackout
    tower: towerStart(config, level), alert: 0, alertStage: 0, blackout: null,
    // relic and plug-in timers (Relay capacitor, Ghost protocol, Kickback loop, the Saboteur's count), and the boss's system
    fx: { relay: 0, ghost: 0, kick: 0, sabotage: 0 }, bossSys: null,
    burned: 0,
    targetKilled: false,
    bountyKilled: false,
    explored: new Array(level.mw * level.mh).fill(0),
    zone: '',
    echo: { active: false, since: 0, delay: ECHO.delay, x: 0, y: 0, a: 0, visible: false, warned: false, history: [], shots: [], stage: clamp(config.echo?.stage || 1, 1, 4), mem: [] },
    nextWaveT: 0,
    buddy: config.companion ? { x: level.start.x + 26, y: level.start.y + 26, vx: 0, vy: 0, r: 11, facing: 0, cool: 1, downT: 0, hp: BUDDY.hp, path: null, pathGoal: -1, pathAge: 0, pathI: 0, moving: false } : null,
    warned: { dusk: clockStart !== 'day', night: false },
    sightT: 0,
    kills: carry ? carry.kills : 0,
    coin: carry ? carry.coin : 0,
    rooms: level.rooms ? level.rooms.map((r) => ({ id: r.id, state: r.waves.length ? 'idle' : 'cleared', wave: 0 })) : null,
    waves: level.waves ? level.waves.map(() => false) : null,
    floor: config.floor || 0,
    boss: null,
    report: null,
  };

  const sim = wrap(state, level);
  for (const sp of level.spawns) {
    const e = addEnemy(sim, sp.kind, sp.x, sp.y, sp);
    if (sp.respawn) e.respawn = sp.respawn;
  }
  if (state.sys.relay) for (const e of state.enemies) if (ENEMIES[e.kind].rooted && ENEMIES[e.kind].robot) { e.stunT = 1e6; e.offline = true; }
  for (const n of level.npcs) {
    state.npcs.push({
      id: state.nextId++, role: n.role, name: n.name, shop: n.shop || null, look: n.look, x: n.x, y: n.y, vx: 0, vy: 0, r: 11,
      facing: n.a || 0, baseFacing: n.a || 0, fixed: Boolean(n.fixed), patron: Boolean(n.patron), route: n.route || null, routeI: 0, waitT: 1 + (n.idx || 0) * 1.7,
      path: null, pathI: 0, pathGoal: -1, pathAge: 0, moving: false,
    });
  }
  for (const it of level.items) {
    const base = { id: state.nextId++, kind: it.kind, x: it.x, y: it.y, done: false, seen: false, known: false };
    if (it.kind === 'cache') Object.assign(base, { tier: it.tier, a: it.a, loot: it.loot, cartridges: it.cartridges, shells: it.shells, bandage: it.bandage, dynamite: it.dynamite, duration: 0.7 });
    else if (it.kind === 'objective') Object.assign(base, { item: it.item, role: it.role, zone: it.zone || '', duration: ITEMS[it.item].duration, known: true });
    else if (it.kind === 'exit') Object.assign(base, { variant: it.variant, duration: 0, seen: true, known: true, needsClear: Boolean(it.needsClear) });
    else if (it.kind === 'uplink') Object.assign(base, { deal: it.deal, duration: 1.2, r: 64 });
    else if (it.kind === 'infra') Object.assign(base, { sys: it.sys, duration: SYSTEMS[it.sys]?.duration || 0.6, r: 64 });
    else if (it.kind === 'log') Object.assign(base, { duration: 1.0, r: 56 });
    else if (it.kind === 'ware' || it.kind === 'gun' || it.kind === 'relic') Object.assign(base, { gun: it.gun || null, relic: it.relic || null, heal: it.heal || 0, price: it.price || 0, duration: 0, r: 54, seen: true, known: true });
    else Object.assign(base, { shop: it.shop || null, r: it.r || 60, text: it.text || '', duration: 0, seen: true, known: true });
    state.interactables.push(base);
  }
  for (const n of state.npcs) {
    if (n.role === 'keeper') continue;
    state.interactables.push({ id: state.nextId++, kind: 'talk', npc: n.id, role: n.role, name: n.name, x: n.x, y: n.y, r: 58, done: false, seen: true, known: true, duration: 0 });
  }
  for (const l of level.lights) if (l.kind === 'fire') state.lights.push({ x: l.x * PX, y: l.z * PX, kind: 'fire', r: 150, t: -1 });

  // one cache on every floor is a weapons cache: on the way to the job, on the map and the HUD from the start, a gun inside
  if (!town) {
    const caches = state.interactables.filter((i) => i.kind === 'cache');
    if (caches.length) {
      const box = pickArmory(sim, caches);
      box.armory = true; box.known = true; box.seen = true; box.tier = Math.max(box.tier, 1);
    }
    // the floor's own terminals, its secrets, what the stratum remembers; on a trip, its run events
    dressFloor(sim);
    if (config.route) planEvents(sim);
    placeShortcut(sim);
  }
  for (const e of state.enemies) if (e.target) e.known = true;
  const intel = config.intel ?? {};
  if (intel.fullMap || town) state.explored.fill(1);
  if (intel.riderIntel) {
    for (const it of state.interactables) if (it.kind === 'cache') it.known = true;
    for (const e of state.enemies) if (e.kind === 'bounty' || e.target) e.known = true;
  }
  if (!town) {
    emit(sim, 'toast', { text: config.intro || 'Go.', tone: 'story', long: true });
    if (clockStart === 'night') emit(sim, 'toast', { text: 'The district is already in lockdown. They will be moving soon.', tone: 'warn' });
    if (level.dark) emit(sim, 'toast', { text: 'No power down here. Watch the edges of the lamp.', tone: 'warn' });
    if (!carry) for (const r of relics) emit(sim, 'toast', { text: `Waiting at the lift: ${RELICS[r].name}. ${RELICS[r].desc}`, tone: 'good', long: true });
    if (loadout) emit(sim, 'toast', { text: `Loadout: the ${GUNS[loadout].name.toLowerCase()}, full, beside the sidearm. 1 and 2 switch.`, tone: 'good' });
    if (state.interactables.some((i) => i.armory)) emit(sim, 'comms', { who: 'Tess', text: carry ? 'Weapons cache on this floor too. Amber beam, marked.' : 'Weapons cache is marked on your HUD. Amber beam, on your way in. There is a gun in it.' });
    if (config.relicGift && RELICS[config.relicGift]) emit(sim, 'toast', { text: `Taken from the elite floor: ${RELICS[config.relicGift].name}. ${RELICS[config.relicGift].desc}`, tone: 'good', long: true });
    // WARDEN has a file on Rook from earlier runs, and says so
    const W = state.warden;
    if (!carry && W.focus && W.level > 0 && WARDEN.patterns[W.focus]) {
      const P = WARDEN.patterns[W.focus];
      emit(sim, 'toast', { text: `WARDEN // FILE ON RUNNER RETRIEVED: ${P.line}. ${P.reply.toUpperCase()} ON STANDBY.`, tone: 'warden', long: true });
    }
  }
  markExplored(sim);
  return sim;
}

function wrap(state, level) {
  const sim = { state, level, events: [], rng: makeRng(0), cache: buildCache(level) };
  // what the fitted plug-ins add and take away (pluginMods); runs from before slots have only `trait`
  sim.cache.plug = pluginMods(fittedOf(state.config.character));
  sim.rng.state = state.rngState;
  state.player.relics = (state.player.relics || []).filter((r) => RELICS[r]);   // a relic id this build no longer knows
  state.fx ||= { relay: 0, ghost: 0, kick: 0, sabotage: 0 }; state.bossSys ??= null;
  // runs saved before WARDEN, cargo, the tower systems, Override and Overclock existed
  state.warden ||= { level: 0, focus: null, stats: { close: 0, mid: 0, long: 0, companion: 0, dodges: 0, pulses: 0, fightT: 0 } };
  state.sys ||= {}; state.secured ||= []; state.hazards ||= []; state.jammed ||= []; state.jamT ||= 0;
  // ... and before the living tower
  state.tower ||= towerStart(state.config, level); state.alert ??= 0; state.alertStage ??= alertStage(state.alert);
  if (typeof state.blackout !== 'object') state.blackout = null;
  // ... and before the echo's stages, the floor's terminals and run events
  state.lore ||= loreStart(); state.echo.stage ??= 1; state.echo.mem ||= [];
  const P = state.player;
  // ... and before jack spikes: the Override meter and Overclock are gone, and so are their fields
  if (P.spikes === undefined) P.spikes = Number.isFinite(P.hack) ? Math.min(spikeCap(state.config.character), Math.floor(P.hack / 35)) : 0;
  delete P.hack; delete P.oc; delete P.crash;
  if (state.carried) for (const l of state.carried.loot || []) if (l.plugin && !TRAITS[l.plugin]) delete l.plugin;
  rebuildGuns(sim);
  if (state.rooms) for (const st of state.rooms) if (st.state === 'active') seal(sim, level.rooms[st.id], true);
  return sim;
}

function buildCache(level) {
  const nav = buildNav(level);
  // Sealed rooms change what is solid, so those levels get their own copy to write on.
  return { w: level.w, h: level.h, flags: level.rooms ? level.flags.slice() : level.flags, hgt: level.hgt, nav, navBase: level.rooms ? nav.slice() : nav, flow: null, flowFrom: -1, flowAge: 99 };
}

export function snapshot(sim) {
  sim.state.rngState = sim.rng.state;
  return JSON.stringify(sim.state);
}

/** `level` must be the level rebuilt from data.config.level. */
export function restoreSim(data, level) {
  const state = typeof data === 'string' ? JSON.parse(data) : data;
  if (!state || state.v !== SNAPSHOT_VERSION || !state.player || !state.config) throw new Error('Unsupported snapshot');
  return wrap(state, level);
}

// ------------------------------------------------------------------ the run: relics, guns, drops

const BASE_MODS = { damage: 1, rate: 1, mag: 1, reload: 1, speed: 1, dodge: 1, armour: 1, coin: 1, luck: 1, robot: 1, berserk: 1, magnet: 0, lifesteal: 0, pierce: 0, bounce: 0, static: 0, pulses: 0, extra: 0, revive: 0, keep: 0, heat: 0, hackTime: 1, alertMul: 1,
  // the relics that change how a run plays (see RELIC_FX), and the synergies of the three builds
  relayCap: 0, burnout: 0, echoRelay: 0, cargo: 0, chute: 0, ghost: 0, darkSight: 0, severance: 0, sabotage: 0, darkGhost: 0, strip: 0, hotwire: 0, archive: 0, loot: 1 };
const MULTIPLY = new Set(['damage', 'rate', 'mag', 'reload', 'speed', 'dodge', 'armour', 'coin', 'luck', 'robot', 'berserk', 'hackTime', 'alertMul', 'loot']);
/** Synergies the relics carried complete. */
export const synergiesOf = (relics) => Object.keys(SYNERGIES).filter((id) => SYNERGIES[id].needs.every((r) => (relics || []).includes(r)));
/** What the relics carried add up to, synergies included. */
export function runMods(relics) {
  const m = { ...BASE_MODS };
  const add = (mod) => { for (const [k, v] of Object.entries(mod)) { if (MULTIPLY.has(k)) m[k] *= v; else m[k] += v; } };
  for (const id of relics || []) if (RELICS[id]) add(RELICS[id].mod);
  for (const id of synergiesOf(relics)) add(SYNERGIES[id].mod);
  return m;
}
/** Gun stats with gunsmith upgrades and this run's relics applied. */
function rebuildGuns(sim) {
  const s = sim.state;
  const upgrades = s.config.armory?.upgrades || [];
  const m = sim.cache.mods = runMods(s.player.relics);
  sim.cache.guns = {};
  for (const id of GUN_ORDER) {
    const g = gunStats(id, upgrades);
    g.mag = Math.max(1, Math.round(g.mag * m.mag));
    g.cooldown /= m.rate;
    if (g.reloadRound) g.reloadRound /= m.reload;
    if (g.magReload) g.magReload /= m.reload;
    if (g.recharge) g.recharge = { rate: g.recharge.rate * m.reload, delay: g.recharge.delay / m.reload };
    g.pierce = (g.pierce || 0) + m.pierce;
    g.bounce = (g.bounce || 0) + m.bounce;
    sim.cache.guns[id] = g;
  }
}
/** Put a gun in the drifter's hands (or top it up if they already have one). */
export function giveGun(sim, id, quiet = false) {
  const s = sim.state, p = s.player, g = sim.cache.guns[id];
  if (!g) return false;
  const had = p.mags[id] !== undefined;
  p.mags[id] = g.mag;
  if (g.ammo) addAmmo(sim, g.ammo, g.ammo === 'shells' ? 12 : 30);
  if (!had) swapTo(sim, id);
  if (!quiet) emit(sim, 'toast', { text: had ? `${g.name}: reloaded and topped up.` : `${g.name}. ${g.desc}`, tone: 'good', long: !had });
  return true;
}
export function giveRelic(sim, id, quiet = false) {
  const s = sim.state, p = s.player, r = RELICS[id];
  if (!r || p.relics.includes(id)) return false;
  const had = synergiesOf(p.relics);
  p.relics.push(id);
  rebuildGuns(sim);
  for (const sid of synergiesOf(p.relics)) if (!had.includes(sid) && !quiet) {
    emit(sim, 'toast', { text: `SYNERGY: ${SYNERGIES[sid].name}. ${SYNERGIES[sid].desc}`, tone: 'story', long: true });
    emit(sim, 'synergy', { id: sid, x: p.x, y: p.y });
  }
  if (r.mod.pulses) p.pulses += r.mod.pulses;
  if (!quiet) emit(sim, 'toast', { text: `${r.name}. ${r.desc}`, tone: 'good', long: true });
  return true;
}
function weighted(sim, list, weight) {
  let total = 0;
  for (const x of list) total += weight(x);
  if (total <= 0) return null;
  let roll = sim.rng.next() * total;
  for (const x of list) { roll -= weight(x); if (roll <= 0) return x; }
  return list[list.length - 1];
}
/** The loadout gun comes with reserve rounds of its kind (LOADOUT.reserve), at least. */
function loadoutAmmo(ammo, gun) {
  const kind = gun && GUNS[gun].ammo;
  if (kind && LOADOUT.reserve[kind]) ammo[kind] = Math.max(ammo[kind] || 0, LOADOUT.reserve[kind]);
  return ammo;
}
/**
 * The floor's weapons cache: the cache on the walk from the lift to the job, nearest its middle.
 * The job is the primary objective, else a target to kill, else the farthest exit. Walking distances (flood over nav).
 */
function pickArmory(sim, caches) {
  const s = sim.state, L = sim.level, nav = sim.cache.nav;
  const from = floodFrom(L, nav, L.start.x, L.start.y);
  const at = (f, x, y) => { const i = navIdx(sim, x, y); return i >= 0 ? f[i] : -1; };
  const reach = caches.filter((c) => at(from, c.x, c.y) >= 0);
  if (!reach.length) return caches[0];
  const exits = s.interactables.filter((i) => i.kind === 'exit' && at(from, i.x, i.y) >= 0);
  const goal = s.interactables.find((i) => i.kind === 'objective' && i.role === 'primary') || s.interactables.find((i) => i.kind === 'objective')
    || s.enemies.find((e) => e.target) || exits.sort((a, b) => at(from, b.x, b.y) - at(from, a.x, a.y))[0];
  const D = goal ? at(from, goal.x, goal.y) : -1;
  if (D <= 0) {
    // nowhere to walk to: the cache nearest half the farthest one's distance
    const far = Math.max(...reach.map((c) => at(from, c.x, c.y)));
    return reach.reduce((a, b) => (Math.abs(at(from, b.x, b.y) - far / 2) < Math.abs(at(from, a.x, a.y) - far / 2) ? b : a));
  }
  const to = floodFrom(L, nav, goal.x, goal.y);
  const score = (c) => {
    const a = at(from, c.x, c.y), b = at(to, c.x, c.y);
    const detour = b >= 0 ? Math.max(0, a + b - D) : D;
    return Math.abs(a - D * 0.5) + 1.5 * detour + (a > D ? D : 0) + (a < D * 0.15 ? D * 0.5 : 0);
  };
  return reach.reduce((x, y) => (score(y) < score(x) ? y : x));
}
/** A gun the drifter does not have, from the ones this campaign can find. Higher tiers are rarer. */
function rollGun(sim, luck = 1) {
  const s = sim.state, p = s.player;
  const pool = (s.config.pool || []).filter((g) => GUNS[g] && p.mags[g] === undefined);
  return weighted(sim, pool, (g) => [0, 6, 3 * luck, 1.2 * luck][GUNS[g].tier || 1]);
}
function rollRelic(sim, luck = 1) {
  const p = sim.state.player;
  const pool = relicPool().filter((r) => !p.relics.includes(r));
  return weighted(sim, pool, (r) => [0, 6, 3 * luck, 1.2 * luck][RELICS[r].tier || 1]);
}
/** Leave a gun or a relic on the ground to be picked up with the use key. `price` makes it a shop ware. */
function dropItem(sim, x, y, what, price = 0) {
  const s = sim.state;
  const it = { id: s.nextId++, kind: price ? 'ware' : what.gun ? 'gun' : 'relic', x, y, done: false, seen: true, known: true, duration: 0, r: 54, gun: what.gun || null, relic: what.relic || null, heal: what.heal || 0, price };
  s.interactables.push(it);
  emit(sim, 'drop', { x, y, id: it.id });
  return it;
}
function rollDrop(sim, luck = 1) {
  sim.state.drops = (sim.state.drops || 0) + 1;
  const gun = sim.rng.chance(0.5) ? rollGun(sim, luck) : null;
  if (gun) return { gun };
  const relic = rollRelic(sim, luck);
  if (relic) return { relic };
  const g2 = rollGun(sim, luck);
  return g2 ? { gun: g2 } : null;
}
function takeItem(sim, it) {
  const s = sim.state, p = s.player;
  if (it.price > 0) {
    if (s.coin < it.price) { emit(sim, 'toast', { text: `That costs ${it.price} coin. You have ${s.coin}.`, tone: 'bad' }); return; }
    s.coin -= it.price;
  }
  if (it.gun) { giveGun(sim, it.gun); emit(sim, 'gun_taken', { gun: it.gun }); }
  else if (it.relic) giveRelic(sim, it.relic);
  else if (it.heal) { p.hp = Math.min(p.maxHp, p.hp + it.heal); emit(sim, 'healed', { amount: it.heal, x: p.x, y: p.y }); }
  it.done = true;
  emit(sim, 'item_taken', { x: it.x, y: it.y, id: it.id, bought: it.price > 0 });
}
const itemName = (it) => (it.gun ? GUNS[it.gun].name : it.relic ? RELICS[it.relic].name : 'Field dressing');
const itemBlurb = (it) => (it.gun ? GUNS[it.gun].role : it.relic ? RELICS[it.relic].desc : `Heals ${it.heal} health.`);

// ------------------------------------------------------------------ sealed rooms (the Descent)

function seal(sim, room, on) {
  const { w, flags, nav, navBase } = sim.cache, base = sim.level.flags;
  for (const [x0, y0, x1, y1] of room.seal) {
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const i = ty * w + tx;
      if (on) { flags[i] |= SOLID | BLOCKS_SHOT; nav[i] = 0; } else { flags[i] = base[i]; nav[i] = navBase[i]; }
    }
  }
  sim.cache.flowAge = 99;
}
function spawnWave(sim, room, st) {
  const s = sim.state, p = s.player;
  for (const sp of room.waves[st.wave]) {
    const e = addEnemy(sim, sp.kind, sp.x, sp.y, { target: Boolean(sp.target), facing: Math.atan2(p.y - sp.y, p.x - sp.x), warden: true });
    e.room = room.id;
    if (sp.bossTurret) e.bossTurret = true;
    e.spawnT = 0.7 + sim.rng.next() * 0.25;
    if (sp.target) e.known = true;
    emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
  }
}
const WAVE_TEXT = {
  enter: ['Movement on the rooftops. They were waiting for you.', 'Contact. More of them, coming in from the side streets.', 'Ambush. Find cover.', 'They heard you come in.'],
  objective: ['You have it. Everything in the district knows it.', 'Alarms. They are converging on you. Get out.', 'That tripped something. Here they come.'],
};
/** District waves: walking into a place, or taking the objective, brings the held-back enemies in. */
function updateWaves(sim) {
  const s = sim.state, p = s.player, L = sim.level;
  if (!s.waves || p.hp <= 0) return;
  L.waves.forEach((w, i) => {
    if (s.waves[i]) return;
    const go = w.on === 'enter' ? Math.hypot(p.x - w.x, p.y - w.y) < w.r : s.carried.items.includes(w.item);
    if (!go) return;
    s.waves[i] = true;
    // a jammed reinforcement terminal holds the wave back; it comes later, thinner
    if (s.jamT > 0) { s.jammed.push(i); emit(sim, 'toast', { text: 'Reinforcements jammed. They will be late.', tone: 'good' }); return; }
    wardenAdapt(sim);
    for (const u of towerWave(sim, thinWave(sim, w.units))) {
      const e = addEnemy(sim, u.kind, u.x, u.y, { facing: Math.atan2(p.y - u.y, p.x - u.x), warden: true });
      e.spawnT = 0.6 + sim.rng.next() * 0.5;
      alertEnemy(sim, e, p.x, p.y, false);
      emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
    }
    const lines = WAVE_TEXT[w.on];
    emit(sim, 'toast', { text: lines[sim.rng.int(0, lines.length - 1)], tone: 'bad' });
    emit(sim, 'wave', { x: w.x, y: w.y, count: w.units.length });
    comms(sim, 'wave');
    raiseAlert(sim, ALERT.gain.wave);
    if (alertStage(s.alert) >= 2) sealExit(sim);
  });
}
function updateRooms(sim) {
  const s = sim.state, p = s.player;
  if (!s.rooms) return;
  const L = sim.level, m = 44;
  for (const st of s.rooms) {
    const r = L.rooms[st.id];
    if (st.state === 'idle') {
      if (p.x > r.x0 + m && p.x < r.x1 - m && p.y > r.y0 + m && p.y < r.y1 - m) {
        st.state = 'active';
        st.wave = 0;
        wardenAdapt(sim);
        seal(sim, r, true);
        spawnWave(sim, r, st);
        if (r.role === 'boss') bossStart(sim, r);
        emit(sim, 'room_sealed', { id: r.id, boss: r.role === 'boss' });
        raiseAlert(sim, ALERT.gain.room);
        comms(sim, 'wave');
        emit(sim, 'toast', { text: r.role === 'boss' ? 'The doors slam. Something big is coming up through the floor.' : 'The doors seal. Clear the room.', tone: 'bad' });
      }
    } else if (st.state === 'active') {
      if (s.enemies.some((e) => !e.dead && e.room === r.id)) continue;
      if (s.jamT > 0 && st.wave + 1 < r.waves.length) continue;   // a jammed terminal holds the next wave back
      st.wave += 1;
      if (st.wave < r.waves.length) { spawnWave(sim, r, st); emit(sim, 'toast', { text: 'More of them.', tone: 'bad' }); continue; }
      st.state = 'cleared';
      seal(sim, r, false);
      emit(sim, 'room_cleared', { id: r.id, boss: r.role === 'boss' });
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      const luck = sim.cache.mods.luck;
      if (r.role === 'boss') {
        const a = rollRelic(sim, 3), b = rollGun(sim, 3);
        if (a) dropItem(sim, cx - 46, cy, { relic: a });
        if (b) dropItem(sim, cx + 46, cy, { gun: b });
        p.pulses += 1;
        emit(sim, 'toast', { text: 'Floor cleared. Take what it dropped, then take the lift down.', tone: 'good', long: true });
      } else {
        for (let k = 0; k < 3; k++) s.pickups.push({ id: s.nextId++, kind: 'cash', x: cx + sim.rng.range(-30, 30), y: cy + sim.rng.range(-30, 30), amount: sim.rng.int(4, 9) });
        if (sim.rng.chance(Math.min(0.6, 0.22 * luck))) s.pickups.push({ id: s.nextId++, kind: 'heart', x: cx, y: cy + 24, amount: 20 });
        if (sim.rng.chance(Math.min(0.25, 0.06 * luck) / (1 + 1.5 * (s.drops || 0)))) { const d = rollDrop(sim, luck); if (d) dropItem(sim, cx, cy - 30, d); }
        emit(sim, 'toast', { text: 'Room clear.', tone: 'good' });
      }
    }
  }
}

function emit(sim, type, data = {}) {
  sim.events.push({ type, ...data });
}

/**
 * Which elite modifier a new elite gets. Ordinary ones weigh 1 each; once WARDEN has a read on Rook, its
 * countermeasure weighs more with every level it has learned, and the learned-only kinds appear only then.
 */
function pickElite(sim) {
  const W = sim.state.warden, counter = W.focus ? WARDEN.patterns[W.focus]?.counter : null;
  const kinds = Object.keys(ELITES).filter((k) => !ELITES[k].learned || k === counter);
  return weighted(sim, kinds, (k) => (k === counter ? 1 + W.level * WARDEN.weight : 1));
}

function addEnemy(sim, kind, x, y, extra = {}) {
  const s = sim.state;
  const def = ENEMIES[kind];
  let hp = def.hp;
  if (kind === 'bounty') hp += 40 * ((extra.notoriety ?? 1) - 1);
  if (extra.target && kind === 'brute') hp = Math.round(hp * 1.4);
  const facing = extra.facing ?? sim.rng.range(0, TAU);
  const e = {
    id: s.nextId++, kind, x, y, vx: 0, vy: 0, r: def.radius, hp, maxHp: hp,
    state: extra.dormant ? 'dormant' : def.ai === 'swarm' ? 'engage' : 'idle',
    stateT: 0, postX: x, postY: y, facing, baseFacing: facing,
    lookT: sim.rng.range(0.5, 2.5), suspicion: 0, seesPlayer: false, lastSeenT: -99,
    lastX: s.player.x, lastY: s.player.y, targetX: x, targetY: y, arrivedT: 0,
    path: null, pathI: 0, pathGoal: -1, pathAge: 0, perceiveT: sim.rng.range(0, 0.1),
    atk: { phase: 'ready', t: 0, angle: 0, shots: 0, move: 0 },
    strafe: sim.rng.chance(0.5) ? 1 : -1, strafeT: sim.rng.range(0.6, 1.6),
    flared: false, retreated: false, hitT: 0, stuckT: 0,
    route: extra.route || null, routeI: 0,
    name: extra.name ?? null, notoriety: extra.notoriety ?? 0, target: Boolean(extra.target),
    known: false, dead: false, summons: 0,
  };
  if (def.boss) s.boss = e.id;
  // some ordinary enemies come out elite: a modifier, more health, better pickings
  const eliteOK = !def.boss && !e.target && def.ai !== 'none' && !def.rooted && kind !== 'bounty' && !extra.noElite;
  const learned = extra.warden ? s.warden.level * WARDEN.eliteBonus + towerElite(s) : 0;
  if (eliteOK && (extra.forceElite || sim.rng.chance((s.config.eliteChance ?? 0) + (s.eliteBonus || 0) + learned))) {
    e.elite = pickElite(sim);
    e.hp = e.maxHp = Math.round(e.maxHp * 1.5);
    if (e.elite === 'shielded') e.shield = e.shieldMax = Math.round(e.maxHp * 0.6);
  }
  s.enemies.push(e);
  return e;
}

// ------------------------------------------------------------------ queries

export function clockTime(s) {
  return s.t + s.clockOffset;
}

export function nightFactor(s) {
  if (s.noClock) return 0;
  const tt = clockTime(s);
  const bonus = s.config.sundownBonus ?? 0;
  const dusk = CLOCK.dusk + bonus, night = CLOCK.night + bonus;
  if (tt <= dusk) return 0;
  if (tt >= night) return 1;
  return (tt - dusk) / (night - dusk);
}

/** 0 in daylight, 1 in the dark (night, or underground). */
export function darkness(sim) {
  return sim.level.dark ? 1 : nightFactor(sim.state);
}

export function visionRadius(sim) {
  const s = sim.state;
  const n = darkness(sim);
  const ch = s.config.character;
  const extra = (ch.gear.includes('lantern') ? VISION.lantern : 0) + (fittedOf(ch).includes('nighteyes') ? VISION.nighteyes : 0);
  return (VISION.day + (VISION.night - VISION.day) * n + extra * n) * (inBlackout(s, s.player.x, s.player.y) ? (sim.cache.mods?.darkSight ? RELIC_FX.darkSight.vision : BLACKOUT.vision) : 1);
}

/** The echo walks: in the Hollow, with the shard, on any floor whose Hollow reading is high, or when a run event calls it up. */
export function haunted(sim) {
  const s = sim.state;
  return sim.level.theme === 'hollow' || s.carried.items.includes('shard') || Boolean(s.bossSys?.haunt) || (s.mode !== 'town' && towerHigh(s, 'hollow')) || s.echo?.forcedT > s.t;
}

const hasGear = (s, id) => s.config.character.gear.includes(id);
const isHeavy = (s) => s.carried.items.some((k) => ITEMS[k]?.heavy);

function solidAt(sim, tx, ty, air = false) {
  const { w, h, flags, hgt } = sim.cache;
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return true;
  const f = flags[ty * w + tx];
  if (!(f & SOLID)) return false;
  // in the air, anything low enough (a crate, a fence, a trough) can be cleared; rock and walls cannot
  if (air && !(f & (ROCK | OPAQUE)) && hgt[ty * w + tx] > 0 && hgt[ty * w + tx] <= JUMP.low) return false;
  return true;
}
const solidPx = (sim, x, y) => solidAt(sim, Math.floor(x / TS), Math.floor(y / TS));

function tileIdx(sim, x, y) {
  const { w, h } = sim.cache;
  const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return -1;
  return ty * w + tx;
}

/** DDA ray march. Returns the distance to the first tile matching `mask`, capped at maxDist. */
export function castRay(sim, x, y, dx, dy, maxDist, mask = OPAQUE) {
  const { w, h, flags } = sim.cache;
  let tx = Math.floor(x / TS), ty = Math.floor(y / TS);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  const tDeltaX = adx > 1e-9 ? TS / adx : Infinity;
  const tDeltaY = ady > 1e-9 ? TS / ady : Infinity;
  let tMaxX = adx > 1e-9 ? (dx > 0 ? (tx + 1) * TS - x : x - tx * TS) / adx : Infinity;
  let tMaxY = ady > 1e-9 ? (dy > 0 ? (ty + 1) * TS - y : y - ty * TS) / ady : Infinity;
  let t = 0;
  for (let guard = 0; guard < 400; guard++) {
    if (tMaxX < tMaxY) { t = tMaxX; tMaxX += tDeltaX; tx += stepX; } else { t = tMaxY; tMaxY += tDeltaY; ty += stepY; }
    if (t >= maxDist) return maxDist;
    if (tx < 0 || ty < 0 || tx >= w || ty >= h) return t;
    if (flags[ty * w + tx] & mask) return t;
  }
  return maxDist;
}

export function hasLOS(sim, x0, y0, x1, y1, mask = OPAQUE) {
  const dx = x1 - x0, dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  if (d < 1) return true;
  return castRay(sim, x0, y0, dx / d, dy / d, d, mask) >= d - 0.5;
}

export function isVisible(sim, x, y) {
  const p = sim.state.player;
  return Math.hypot(x - p.x, y - p.y) <= visionRadius(sim) && hasLOS(sim, p.x, p.y, x, y);
}

function bodyLineClear(sim, x0, y0, x1, y1, r) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
  if (len < 1) return true;
  const nx = (-dy / len) * r * 0.9, ny = (dx / len) * r * 0.9;
  const steps = Math.ceil(len / 8);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t, y = y0 + dy * t;
    if (solidPx(sim, x, y) || solidPx(sim, x + nx, y + ny) || solidPx(sim, x - nx, y - ny)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ physics

function moveBody(sim, e, dx, dy) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6));
  for (let i = 0; i < steps; i++) {
    e.x += dx / steps;
    collide(sim, e);
    e.y += dy / steps;
    collide(sim, e);
  }
}

function collide(sim, e) {
  const r = e.r;
  const x0 = Math.floor((e.x - r) / TS), x1 = Math.floor((e.x + r) / TS);
  const y0 = Math.floor((e.y - r) / TS), y1 = Math.floor((e.y + r) / TS);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!solidAt(sim, tx, ty, e.air === true)) continue;
      const left = tx * TS, top = ty * TS;
      const cx = clamp(e.x, left, left + TS), cy = clamp(e.y, top, top + TS);
      const ddx = e.x - cx, ddy = e.y - cy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        e.x += (ddx / d) * (r - d);
        e.y += (ddy / d) * (r - d);
      } else {
        const l = e.x - left, rt = left + TS - e.x, u = e.y - top, dn = top + TS - e.y;
        const m = Math.min(l, rt, u, dn);
        if (m === l) e.x = left - r;
        else if (m === rt) e.x = left + TS + r;
        else if (m === u) e.y = top - r;
        else e.y = top + TS + r;
      }
    }
  }
}

// ------------------------------------------------------------------ pathing

function navIdx(sim, x, y) {
  return nearestNav(sim.level, sim.cache.nav, tileIdx(sim, x, y), 5);
}

function astar(sim, start, goal) {
  const { w, h, nav } = sim.cache;
  if (start < 0 || goal < 0) return null;
  if (start === goal) return [goal];
  const n = w * h;
  const c = sim.cache;
  if (!c.g) {
    c.g = new Float32Array(n);
    c.came = new Int32Array(n);
    c.open = new Uint32Array(n);
    c.closed = new Uint32Array(n);
    c.run = 0;
  }
  c.run += 1;
  const run = c.run;
  const gx = goal % w, gy = Math.floor(goal / w);
  const heur = (i) => {
    const dx = Math.abs((i % w) - gx), dy = Math.abs(Math.floor(i / w) - gy);
    return (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)) * 1.001;
  };
  const hf = [], hi = [];
  const push = (f, i) => {
    let k = hf.length;
    hf.push(f); hi.push(i);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (hf[p] <= hf[k]) break;
      [hf[p], hf[k]] = [hf[k], hf[p]];
      [hi[p], hi[k]] = [hi[k], hi[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = hi[0];
    const lf = hf.pop(), li = hi.pop();
    if (hf.length) {
      hf[0] = lf; hi[0] = li;
      let k = 0;
      for (;;) {
        const a = 2 * k + 1, b = a + 1;
        let m = k;
        if (a < hf.length && hf[a] < hf[m]) m = a;
        if (b < hf.length && hf[b] < hf[m]) m = b;
        if (m === k) break;
        [hf[m], hf[k]] = [hf[k], hf[m]];
        [hi[m], hi[k]] = [hi[k], hi[m]];
        k = m;
      }
    }
    return top;
  };
  c.open[start] = run; c.g[start] = 0; c.came[start] = -1;
  push(heur(start), start);
  let expanded = 0;
  while (hf.length) {
    const cur = pop();
    if (c.closed[cur] === run) continue;
    c.closed[cur] = run;
    if (cur === goal) break;
    if (++expanded > 9000) return null;
    const cx = cur % w, cy = Math.floor(cur / w);
    for (const [dx, dy, cost] of DIRS8) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (!nav[ni]) continue;
      if (dx && dy && (!nav[cy * w + nx] || !nav[ny * w + cx])) continue;
      const ng = c.g[cur] + cost;
      if (c.open[ni] !== run || ng < c.g[ni]) {
        c.open[ni] = run; c.g[ni] = ng; c.came[ni] = cur;
        push(ng + heur(ni), ni);
      }
    }
  }
  if (c.closed[goal] !== run) return null;
  const path = [];
  for (let i = goal; i !== start && i !== -1; i = c.came[i]) path.push(i);
  return path.reverse();
}

function computeFlow(sim, from) {
  const { w, h, nav } = sim.cache;
  const n = w * h;
  const c = sim.cache;
  if (!c.flowBuf) { c.flowBuf = new Int32Array(n); c.flowQ = new Int32Array(n); }
  const dist = c.flowBuf;
  dist.fill(-1);
  if (from < 0) return null;
  const q = c.flowQ;
  let head = 0, tail = 0;
  q[tail++] = from;
  dist[from] = 0;
  while (head < tail) {
    const cur = q[head++];
    const cx = cur % w, cy = Math.floor(cur / w);
    for (const [dx, dy] of DIRS8) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] >= 0 || !nav[ni]) continue;
      if (dx && dy && (!nav[cy * w + nx] || !nav[ny * w + cx])) continue;
      dist[ni] = dist[cur] + 1;
      q[tail++] = ni;
    }
  }
  return dist;
}

function ensureFlow(sim) {
  const c = sim.cache, p = sim.state.player;
  const from = navIdx(sim, p.x, p.y);
  if (c.flow && c.flowFrom === from && c.flowAge < 2) return c.flow;
  if (c.flow && c.flowAge < 0.3) return c.flow;
  c.flow = computeFlow(sim, from);
  c.flowFrom = from;
  c.flowAge = 0;
  return c.flow;
}

function flowDir(sim, e) {
  const flow = ensureFlow(sim);
  if (!flow) return null;
  const { w, h, nav } = sim.cache;
  const here = navIdx(sim, e.x, e.y);
  if (here < 0) return null;
  const tx = here % w, ty = Math.floor(here / w);
  let best = flow[here] < 0 ? Infinity : flow[here];
  let bx = 0, by = 0;
  for (const [dx, dy] of DIRS8) {
    const nx = tx + dx, ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    const d = flow[ny * w + nx];
    if (d < 0 || d >= best) continue;
    if (dx && dy && (!nav[ty * w + nx] || !nav[ny * w + tx])) continue;
    best = d; bx = dx; by = dy;
  }
  if (!bx && !by) return null;
  return { x: (tx + bx) * TS + TS / 2 - e.x, y: (ty + by) * TS + TS / 2 - e.y };
}

function navigate(sim, e, tx, ty) {
  if (bodyLineClear(sim, e.x, e.y, tx, ty, e.r)) {
    e.path = null;
    return { x: tx - e.x, y: ty - e.y };
  }
  const goal = navIdx(sim, tx, ty);
  if (goal < 0) return null;
  if (!e.path || e.pathGoal !== goal || e.pathAge > 1.6) {
    e.path = astar(sim, navIdx(sim, e.x, e.y), goal);
    e.pathGoal = goal;
    e.pathAge = 0;
    e.pathI = 0;
  }
  if (!e.path || !e.path.length) return null;
  const { w } = sim.cache;
  const centre = (i) => [(i % w) * TS + TS / 2, Math.floor(i / w) * TS + TS / 2];
  for (let k = 0; k < 6 && e.pathI < e.path.length - 1; k++) {
    const [nx, ny] = centre(e.path[e.pathI + 1]);
    if (!bodyLineClear(sim, e.x, e.y, nx, ny, e.r)) break;
    e.pathI++;
  }
  const [wx, wy] = centre(e.path[e.pathI]);
  if (Math.hypot(wx - e.x, wy - e.y) < 8 && e.pathI < e.path.length - 1) e.pathI++;
  return { x: wx - e.x, y: wy - e.y };
}

function findSpawn(sim, minD, maxD) {
  const s = sim.state, p = s.player;
  const { w, nav } = sim.cache;
  const flow = ensureFlow(sim);
  for (let i = 0; i < 90; i++) {
    const a = sim.rng.range(0, TAU), d = sim.rng.range(minD, maxD);
    const ti = tileIdx(sim, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
    if (ti < 0 || !nav[ti]) continue;
    if (flow && flow[ti] < 0) continue;
    const x = (ti % w) * TS + TS / 2, y = Math.floor(ti / w) * TS + TS / 2;
    if (Math.hypot(x - p.x, y - p.y) < visionRadius(sim) * 1.05 && hasLOS(sim, p.x, p.y, x, y)) continue;
    return { x, y };
  }
  return null;
}

// ------------------------------------------------------------------ main step

/**
 * Advance one fixed step. `input`: mx/my (move, world space, -1..1), ax/ay (aim
 * point in world space), held flags fireHeld, sprint, interactHeld, and one-tick
 * presses fire, alt, dodge, reload, heal, throw, swap, slot (1..3), interactPressed.
 */
export function update(sim, dt, input = {}) {
  const s = sim.state;
  if (s.phase === 'ended') return;
  s.t += dt;
  sim.cache.flowAge += dt;
  if (s.phase === 'dying') {
    s.phaseT += dt;
    updateBullets(sim, dt);
    updateBombs(sim, dt);
    if (s.phaseT >= 1.8) endExpedition(sim, 'died');
    return;
  }
  updatePlayer(sim, dt, input);
  updateInteract(sim, dt, input);
  if (updateExtraction(sim, dt, input)) return;
  updateBuddy(sim, dt);
  if (s.mode === 'town') {
    updateNpcs(sim, dt);
    updateEnemies(sim, dt);
    updateBullets(sim, dt);
    updateRespawns(sim, dt);
    updateZone(sim);
    return;
  }
  if (s.t > 3) comms(sim, 'start');
  updateSystems(sim, dt);
  updateTower(sim, dt);
  updateRooms(sim);
  updateBoss(sim, dt);
  updateWaves(sim);
  updateEcho(sim, dt);
  updateRunEvents(sim);
  updateShortcut(sim);
  updateEnemies(sim, dt);
  updateBullets(sim, dt);
  updateBombs(sim, dt);
  updatePickups(sim);
  updateNight(sim);
  updateZone(sim);
  updateSight(sim, dt);
  updateLights(s, dt);
  if (s.player.hp <= 0) {
    s.phase = 'dying';
    s.phaseT = 0;
    s.extract.active = false;
    emit(sim, 'player_died', { x: s.player.x, y: s.player.y });
  }
}

// ------------------------------------------------------------------ player

function updatePlayer(sim, dt, input) {
  const s = sim.state, p = s.player, pm = sim.cache.plug;
  p.fireCd = Math.max(0, p.fireCd - dt);
  p.bloom = Math.max(0, (p.bloom || 0) - dt * 3);
  if (input.hack && s.mode !== 'town') useOverride(sim);
  p.iframes = Math.max(0, p.iframes - dt);
  p.hurtT = Math.max(0, p.hurtT - dt);
  p.recoverT = Math.max(0, p.recoverT - dt);
  p.fireBuffer = Math.max(0, p.fireBuffer - dt);
  p.swapT = Math.max(0, p.swapT - dt);
  p.throwCd = Math.max(0, p.throwCd - dt);
  p.sprintLock = Math.max(0, p.sprintLock - dt);
  if (Number.isFinite(input.ax) && Number.isFinite(input.ay)) {
    const dx = input.ax - p.x, dy = input.ay - p.y;
    if (dx * dx + dy * dy > 4) p.aim = Math.atan2(dy, dx);
  }

  let mx = input.mx || 0, my = input.my || 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const moving = ml > 0.15;

  // sprinting burns stamina and makes noise
  const canSprint = input.sprint && moving && p.dodgeT <= 0 && p.healT <= 0 && p.sprintLock <= 0 && !isHeavy(s) && (p.sprinting ? p.stamina > 0 : p.stamina > 12);
  p.sprinting = Boolean(canSprint);
  if (p.sprinting && s.mode !== 'town') {
    const drain = PLAYER.sprintDrain * pm.stamina * (hasGear(s, 'boots') ? 0.6 : 1);
    p.stamina = Math.max(0, p.stamina - drain * dt);
    p.staminaDelay = 0.35;
    p.stepT -= dt;
    if (p.stepT <= 0) { p.stepT = 0.45; noise(sim, p.x, p.y, PLAYER.sprintNoise, 'player'); }
  } else if (p.staminaDelay > 0) p.staminaDelay -= dt;
  else p.stamina = Math.min(PLAYER.stamina, p.stamina + PLAYER.staminaRegen * pm.regen * dt);

  if (p.healT > 0) {
    p.healT -= dt;
    if (p.healT <= 0) {
      const amount = Math.round((hasGear(s, 'field_kit') ? PLAYER.fieldKitHeal : PLAYER.bandageHeal) * pm.heal);
      p.hp = Math.min(p.maxHp, p.hp + amount);
      emit(sim, 'healed', { amount, x: p.x, y: p.y });
    }
  }

  if (input.dodge && p.dodgeT <= 0 && p.healT <= 0) {
    const md = sim.cache.mods;
    const cost = PLAYER.dodgeCost * pm.stamina / (md.dodge > 1 ? 1.4 : 1);
    if (p.stamina >= cost) {
      let dx = mx, dy = my;
      if (Math.hypot(dx, dy) < 0.2) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
      const dl = Math.hypot(dx, dy) || 1;
      p.dodgeX = dx / dl; p.dodgeY = dy / dl;
      p.dodgeT = PLAYER.dodgeTime;
      p.iframes = PLAYER.dodgeIframes * md.dodge;
      p.jumpT = 0;
      p.stamina -= cost;
      p.staminaDelay = PLAYER.staminaDelay;
      s.warden.stats.dodges += 1;
      emit(sim, 'dodge', { x: p.x, y: p.y, angle: Math.atan2(p.dodgeY, p.dodgeX) });
    } else emit(sim, 'tired');
  }

  if (p.dodgeT > 0) {
    p.dodgeT -= dt;
    p.vx = p.dodgeX * PLAYER.dodgeSpeed;
    p.vy = p.dodgeY * PLAYER.dodgeSpeed;
    if (p.dodgeT <= 0) { p.recoverT = PLAYER.dodgeRecover; p.vx *= 0.35; p.vy *= 0.35; }
  } else {
    let speed = PLAYER.speed * (hasGear(s, 'boots') ? 1.06 : 1) * sim.cache.mods.speed * pm.speed;
    if (p.sprinting) speed *= PLAYER.sprintMul;
    if (isHeavy(s)) speed *= PLAYER.heavySlow;
    if (cargoLoad(s) > cargoCap(s)) speed *= CARGO.heavySlow;
    if (p.healT > 0) speed *= 0.5;
    if (p.recoverT > 0) speed *= 0.6;
    const k = Math.min(1, PLAYER.accel * dt);
    p.vx += (mx * speed - p.vx) * k;
    p.vy += (my * speed - p.vy) * k;
  }
  // jump: a short hop that clears low cover and anything that travels along the ground
  p.jumpCd = Math.max(0, p.jumpCd - dt);
  if (input.jump && p.jumpT <= 0 && p.jumpCd <= 0 && p.dodgeT <= 0 && p.healT <= 0 && !isHeavy(s)) {
    p.jumpT = JUMP.time; p.jumpX = p.x; p.jumpY = p.y;
    emit(sim, 'jump', { x: p.x, y: p.y });
  }
  p.air = p.jumpT > 0;
  moveBody(sim, p, p.vx * dt, p.vy * dt);
  if (p.jumpT > 0) {
    p.jumpT -= dt;
    if (p.jumpT <= 0) {
      p.jumpT = 0; p.air = false; p.jumpCd = JUMP.cooldown;
      // come down on clear ground: slide off whatever is underfoot, or go back to where the jump began
      for (let k = 0; k < 4 && solidPx(sim, p.x, p.y); k++) collide(sim, p);
      collide(sim, p);
      if (solidPx(sim, p.x, p.y)) { p.x = p.jumpX; p.y = p.jumpY; }
      emit(sim, 'land', { x: p.x, y: p.y });
    }
  }

  // the pulse: wipes enemy fire off the screen, shoves what is close and locks machines up
  if (input.pulse && s.mode !== 'town') {
    if (p.pulses <= 0) emit(sim, 'toast', { text: 'No pulse charges.', tone: 'bad' });
    else {
      p.pulses -= 1;
      s.warden.stats.pulses += 1;
      const R = PULSE.radius;
      s.bullets = s.bullets.filter((b) => b.owner === 'player' || Math.hypot(b.x - p.x, b.y - p.y) > R);
      s.bombs = s.bombs.filter((b) => b.owner === 'player' || Math.hypot(b.x - p.x, b.y - p.y) > R);
      for (const e of s.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > R * 0.6) continue;
        const def = ENEMIES[e.kind];
        if (e.atk.phase === 'windup' && !def.boss) { e.atk.phase = 'cooldown'; e.atk.t = 0.8; }
        if (def.robot && !def.boss) e.stunT = Math.max(e.stunT || 0, PULSE.stun);
        if (e.elite === 'hardened') continue;
        if (!def.boss && !def.rooted) { e.vx += ((e.x - p.x) / (d || 1)) * PULSE.knock; e.vy += ((e.y - p.y) / (d || 1)) * PULSE.knock; }
      }
      p.iframes = Math.max(p.iframes, 0.4);
      emit(sim, 'pulse', { x: p.x, y: p.y, r: R });
    }
  }

  updateWeapon(sim, dt, input);

  if (input.heal) {
    if (p.healT > 0 || p.dodgeT > 0) {
      // already busy
    } else if (p.bandages <= 0) emit(sim, 'toast', { text: 'No dressings left.', tone: 'bad' });
    else if (p.hp >= p.maxHp) emit(sim, 'toast', { text: 'You are not hurt.' });
    else {
      p.bandages -= 1;
      p.healT = hasGear(s, 'field_kit') ? PLAYER.fieldKitTime : PLAYER.bandageTime;
      p.reloading = false;
      p.fanQueue = 0;
      emit(sim, 'bandage', { x: p.x, y: p.y });
    }
  }
}

export function currentGun(sim) {
  return sim.cache.guns[sim.state.player.gun];
}

function reloadTime(sim) {
  const s = sim.state;
  const g = currentGun(sim);
  return Math.max(0.08, g.reloadRound || 0.3) * sim.cache.plug.reload * (hasGear(s, 'bandolier') ? 0.8 : 1);
}

function reserveOf(sim) {
  const s = sim.state, g = currentGun(sim);
  if (!g.ammo) return 0; // energy cells refill by themselves
  return s.mode === 'town' ? 999 : s.player.ammo[g.ammo];
}

function startReload(sim) {
  const p = sim.state.player, g = currentGun(sim);
  if (g.recharge) return;
  if (p.reloading || reserveOf(sim) <= 0 || p.mags[p.gun] >= g.mag) return;
  p.reloading = true;
  p.reloadT = g.magReload ? g.magReload * (reloadTime(sim) / Math.max(0.08, g.reloadRound || 0.3)) : reloadTime(sim);
  emit(sim, 'reload_start', { gun: p.gun });
}

function swapTo(sim, id) {
  const p = sim.state.player;
  if (!id || id === p.gun || p.mags[id] === undefined) return;
  p.gun = id;
  p.swapT = PLAYER.swapTime;
  p.reloading = false;
  p.fanQueue = 0;
  p.fireBuffer = 0;
  emit(sim, 'swap', { gun: id });
  if (p.mags[id] <= 0) startReload(sim);
}

function updateWeapon(sim, dt, input) {
  const s = sim.state, p = s.player;
  const owned = GUN_ORDER.filter((g) => p.mags[g] !== undefined);
  if (input.slot) swapTo(sim, owned[input.slot - 1]);
  else if (input.swap) swapTo(sim, owned[(owned.indexOf(p.gun) + (input.swap > 0 ? 1 : owned.length - 1)) % owned.length]);
  const g = currentGun(sim);

  if (p.reloading) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) {
      if (g.magReload) { // the whole magazine swaps at once
        const n = Math.min(g.mag - p.mags[p.gun], reserveOf(sim));
        p.mags[p.gun] += n;
        if (s.mode !== 'town') p.ammo[g.ammo] -= n;
        emit(sim, 'reload_round', { gun: p.gun });
      } else if (p.mags[p.gun] < g.mag && reserveOf(sim) > 0) {
        p.mags[p.gun] += 1;
        if (s.mode !== 'town') p.ammo[g.ammo] -= 1;
        emit(sim, 'reload_round', { gun: p.gun });
      }
      if (p.mags[p.gun] >= g.mag || reserveOf(sim) <= 0) {
        p.reloading = false;
        emit(sim, 'reload_done', { gun: p.gun });
      } else p.reloadT = reloadTime(sim);
    }
  }
  // energy cells refill on every gun that has one, drawn or holstered, once it has rested
  for (const id of owned) {
    const q = sim.cache.guns[id];
    if (!q.recharge) continue;
    p.rest[id] = (p.rest[id] ?? 9) + dt;
    if (p.rest[id] >= q.recharge.delay && p.mags[id] < q.mag) p.mags[id] = Math.min(q.mag, p.mags[id] + q.recharge.rate * dt);
  }
  if (p.fanQueue > 0) {
    p.fanT -= dt;
    while (p.fanT <= 0 && p.fanQueue > 0) {
      if (p.mags[p.gun] <= 0) { p.fanQueue = 0; break; }
      const spread = g.fanSpread * sim.cache.plug.scatter;
      firePlayerShot(sim, g, p.aim + (sim.rng.next() * 2 - 1) * spread, g.fanDamage, 'fan');
      p.mags[p.gun] -= 1;
      p.fanQueue -= 1;
      p.fanT += g.fanInterval;
    }
    if (p.fanQueue === 0) {
      p.fireCd = g.fanRecover;
      if (p.mags[p.gun] === 0) startReload(sim);
    }
  }
  const busy = p.healT > 0 || p.dodgeT > 0 || p.fanQueue > 0 || p.swapT > 0;
  if (input.reload && !busy) startReload(sim);
  if (input.fire) p.fireBuffer = 0.14;
  else if (input.fireHeld && p.fireCd <= 0) p.fireBuffer = Math.max(p.fireBuffer, 0.03);
  if (p.fireBuffer > 0 && !busy && p.fireCd <= 0) {
    p.fireBuffer = 0;
    if (p.mags[p.gun] < 1) {
      if (input.fire) emit(sim, 'dry_fire');
      startReload(sim);
    } else {
      p.reloading = false;
      shoot(sim, g, 1);
      p.fireCd = g.cooldown;
      if (p.mags[p.gun] === 0) startReload(sim);
    }
  }
  if (input.alt && !busy && p.fireCd <= 0 && g.alt) {
    if (p.mags[p.gun] <= 0) {
      emit(sim, 'dry_fire');
      startReload(sim);
    } else if (g.alt === 'fan') {
      p.reloading = false;
      p.fanQueue = p.mags[p.gun];
      p.fanT = 0;
      emit(sim, 'fan_start');
    } else if (g.alt === 'overcharge') {
      // half the cell (at least 6 charges) in one heavy bolt that goes through things
      const n = Math.floor(Math.max(6, g.mag / 2));
      if (p.mags[p.gun] < n) emit(sim, 'dry_fire');
      else {
        p.mags[p.gun] -= n;
        p.rest[p.gun] = 0;
        firePlayerShot(sim, { ...g, pierce: 3, speed: g.speed * 1.2, range: g.range * 1.3, noise: g.noise * 1.5 }, p.aim, Math.round(g.damage * n * 0.75), 'overcharge', true);
        p.fireCd = 0.7;
        p.sprintLock = 0.3;
      }
    } else if (g.alt === 'double') {
      p.reloading = false;
      const shells = Math.min(2, p.mags[p.gun]);
      shoot(sim, g, shells);
      p.fireCd = g.cooldown * 1.5;
      if (p.mags[p.gun] === 0) startReload(sim);
    }
  }

  if (input.throw && p.throwCd <= 0 && p.healT <= 0 && p.dodgeT <= 0 && s.mode !== 'town') {
    if (p.dynamite <= 0) emit(sim, 'toast', { text: 'No charges.', tone: 'bad' });
    else {
      p.dynamite -= 1;
      p.throwCd = 0.8;
      let dx = (input.ax ?? p.x + Math.cos(p.aim) * 200) - p.x, dy = (input.ay ?? p.y + Math.sin(p.aim) * 200) - p.y;
      let d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      d = clamp(d, 70, DYNAMITE.range);
      d = Math.max(20, Math.min(d, castRay(sim, p.x, p.y, dx, dy, d, BLOCKS_SHOT) - 10));
      const dmg = DYNAMITE.damage * sim.cache.plug.blast;
      s.bombs.push({ id: s.nextId++, owner: 'player', x0: p.x, y0: p.y, x: p.x + dx * d, y: p.y + dy * d, t: 0, flight: 0.35 + d / 700, fuse: DYNAMITE.fuse, r: DYNAMITE.radius, damage: dmg, landed: false });
      emit(sim, 'throw', { x: p.x, y: p.y });
    }
  }
}

/** Fire `shells` rounds from the current gun at once (2 for the coach gun's double blast). */
function shoot(sim, g, shells) {
  const s = sim.state, p = s.player;
  const md = sim.cache.mods;
  const pellets = (g.pellets || 1) * shells + md.extra;
  p.shotCount += 1;
  // every fifth shot throws lightning, with the static field
  if (md.static && p.shotCount % 5 === 0 && !g.chain) g = { ...g, chain: 1, chainRange: 230 };
  const pm = sim.cache.plug, steady = !g.pellets ? pm.aimed : 1;
  // bloom: keep the trigger down and the shots wander; it settles in about half a second
  const spread = (g.spread + 0.012) * (shells > 1 ? 1.35 : 1) * (g.pellets ? pm.scatter : 1) * pm.spread * (p.sprinting ? 2.2 : 1) * (1 + (p.bloom || 0));
  p.bloom = Math.min(1.6, (p.bloom || 0) + (g.cooldown < 0.2 ? 0.1 : 0.35));
  for (let i = 0; i < pellets; i++) {
    const a = p.aim + (g.pellets ? (sim.rng.next() + sim.rng.next() - 1) * spread : (sim.rng.next() * 2 - 1) * spread + (i > 0 ? (i % 2 ? 0.07 : -0.07) * Math.ceil(i / 2) : 0));
    firePlayerShot(sim, g, a, Math.round(g.damage * steady), i === 0 ? p.gun : null);
  }
  p.mags[p.gun] -= shells;
  if (g.recharge) p.rest[p.gun] = 0;
  p.sprintLock = 0.3;
}

function firePlayerShot(sim, g, angle, damage, sound, heavy = false) {
  const s = sim.state, p = s.player;
  const mx = p.x + Math.cos(angle) * 16, my = p.y + Math.sin(angle) * 16;
  const ti = tileIdx(sim, mx, my);
  const blocked = ti < 0 || sim.cache.flags[ti] & BLOCKS_SHOT;
  const ox = blocked ? p.x : mx, oy = blocked ? p.y : my;
  const speed = g.speed * (g.pellets ? 0.88 + sim.rng.next() * 0.24 : 0.94 + sim.rng.next() * 0.12);
  spawnBullet(sim, { x: ox, y: oy, angle, speed, damage, owner: 'player', life: g.range / speed, kind: p.gun, stagger: sound !== 'fan' && !g.pellets,
    pierce: g.pierce || 0, robotMul: g.robotMul || 1, chain: g.chain || 0, chainRange: g.chainRange || 0, stun: g.stun || 0, heavy, pellet: Boolean(g.pellets),
    bounce: g.bounce || 0, explode: g.explode || null });
  if (sound) {
    emit(sim, 'shot', { x: mx, y: my, angle, kind: sound === 'fan' ? 'fan' : p.gun, heavy });
    if (s.mode !== 'town') noise(sim, p.x, p.y, g.noise, 'player');
    s.echo.shots.push({ t: s.t, x: ox, y: oy, a: angle });
    p.shotT = s.t;
  }
}

function spawnBullet(sim, b) {
  const s = sim.state;
  s.bullets.push({
    id: s.nextId++, x: b.x, y: b.y, px: b.x, py: b.y,
    vx: Math.cos(b.angle) * b.speed, vy: Math.sin(b.angle) * b.speed,
    damage: b.damage, owner: b.owner, life: b.life, kind: b.kind, stagger: Boolean(b.stagger), src: b.src ?? null, grazed: false,
    pierce: b.pierce || 0, robotMul: b.robotMul || 1, chain: b.chain || 0, chainRange: b.chainRange || 0, stun: b.stun || 0, heavy: Boolean(b.heavy), hit: [],
    bounce: b.bounce || 0, explode: b.explode || null, big: Boolean(b.big), ground: Boolean(b.ground), hollow: Boolean(b.hollow), pellet: Boolean(b.pellet),
  });
}

/** `fromAngle` points from the player toward where the hit came from (for hit indicators). */
function damagePlayer(sim, dmg, src, fromAngle = null) {
  const s = sim.state, p = s.player;
  if (s.phase !== 'playing' || s.mode === 'town') return;
  if (p.iframes > 0) {
    emit(sim, 'dodged', { x: p.x, y: p.y });
    kickback(sim);
    return;
  }
  const md = sim.cache.mods;
  const amount = Math.max(1, Math.round(dmg * (hasGear(s, 'duster') ? 0.8 : 1) * md.armour * (s.dealHurt || 1) * sim.cache.plug.hurt));
  p.hp = Math.max(0, p.hp - amount);
  p.hurtT = 0.3;
  p.lastHitBy = src ? { kind: src.kind, name: src.name ?? null } : null;
  if (p.hp <= 0 && hasGear(s, 'charm') && !p.charmUsed) {
    p.charmUsed = true;
    p.hp = 1;
    p.iframes = 1.2;
    emit(sim, 'toast', { text: "The rabbit's foot crumbles. You are still standing.", tone: 'warn', long: true });
  }
  if (p.hp <= 0 && md.revive && !p.reviveUsed) {
    p.reviveUsed = true;
    p.hp = Math.min(p.maxHp, 30);
    p.iframes = 1.5;
    emit(sim, 'toast', { text: 'Second wind. You are still standing.', tone: 'warn', long: true });
  }
  emit(sim, 'player_hit', { amount, x: p.x, y: p.y, fromAngle });
}

// ------------------------------------------------------------------ interaction

function nearestInteractable(sim) {
  const s = sim.state, p = s.player;
  let best = null, bestD = Infinity;
  for (const it of s.interactables) {
    if (it.done) continue;
    const range = it.kind === 'exit' ? PLAYER.extractRadius * 0.62 : it.r || PLAYER.interactRange;
    const d = Math.hypot(it.x - p.x, it.y - p.y);
    if (d < range && d < bestD) { best = it; bestD = d; }
  }
  return best;
}

/** Someone talks in your ear: once per beat per run (see COMMS). */
function comms(sim, beat) {
  const s = sim.state, line = s.config.comms?.[beat];
  if (!line || (s.commsSaid || []).includes(beat)) return;
  s.commsSaid = [...(s.commsSaid || []), beat];
  emit(sim, 'comms', { who: line[0], text: line[1] });
}

/** A black-market deal: something good now, paid for until the run ends. */
function takeDeal(sim, it) {
  const s = sim.state, p = s.player, d = DEALS[it.deal];
  if (!d) return;
  const g = d.give, t = d.take;
  if (g.relicLuck) { const r = rollRelic(sim, g.relicLuck); if (r) dropItem(sim, it.x, it.y + 40, { relic: r }); }
  if (g.coin) s.coin += g.coin;
  if (g.heal) p.hp = p.maxHp;
  if (g.pulses) p.pulses += g.pulses;
  if (g.lootMul) s.lootMul = (s.lootMul || 1) * g.lootMul;
  if (g.damage) s.dealDamage = (s.dealDamage || 1) * g.damage;
  if (t.maxHp) { p.maxHp = Math.max(40, p.maxHp - t.maxHp); p.hp = Math.min(p.hp, p.maxHp); }
  if (t.clock) s.clockOffset += t.clock;
  if (t.elite) s.eliteBonus = (s.eliteBonus || 0) + t.elite;
  if (t.hurt) s.dealHurt = (s.dealHurt || 1) * t.hurt;
  if (t.hunters) {
    const kinds = Object.keys(s.config.level?.mix || { bandit: 1 }).filter((k) => ENEMIES[k] && !ENEMIES[k].boss && k !== 'brute');
    for (let k = 0, tries = 0; k < t.hunters && tries < 60; tries++) {
      const a = sim.rng.range(0, TAU), dd = sim.rng.range(380, 620);
      const x = p.x + Math.cos(a) * dd, y = p.y + Math.sin(a) * dd;
      if (solidPx(sim, x, y)) continue;
      const e = addEnemy(sim, kinds[sim.rng.int(0, Math.max(0, kinds.length - 1))] || 'bandit', x, y, { forceElite: true });
      e.spawnT = 0.8;
      alertEnemy(sim, e, p.x, p.y, false);
      emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
      k++;
    }
  }
  s.deals = (s.deals || 0) + 1;
  emit(sim, 'toast', { text: `Deal taken: ${d.offer}. Paid for with ${d.cost}.`, tone: 'story', long: true });
  emit(sim, 'deal', { x: it.x, y: it.y });
}

function updateInteract(sim, dt, input) {
  const s = sim.state, p = s.player;
  const it = nearestInteractable(sim);
  s.focusId = it ? it.id : 0;
  if (it && it.duration === 0) {
    // press once: exits, shop counters, people, graves
    if (input.interactPressed) {
      if (it.kind === 'exit') {
        if (it.sealT > 0) emit(sim, 'toast', { text: `Containment has this exit sealed. ${Math.ceil(it.sealT)} seconds.`, tone: 'bad' });
        else if (it.needsClear && !objectiveDone(s)) emit(sim, 'toast', { text: 'The lift is locked down until the floor boss is dealt with.', tone: 'bad' });
        else if (!s.extract.active) startExtraction(sim, it);
      } else if (it.kind === 'gun' || it.kind === 'relic' || it.kind === 'ware') takeItem(sim, it);
      else emit(sim, 'town_interact', { kind: it.kind, shop: it.shop, role: it.role, name: it.name, text: it.text, id: it.id });
    }
    s.interact.id = 0;
    s.interact.t = 0;
    return;
  }
  const working = it && input.interactHeld && !s.extract.active && p.dodgeT <= 0 && p.healT <= 0 && p.fanQueue === 0;
  if (!working) { s.interact.id = 0; s.interact.t = 0; return; }
  if (s.interact.id !== it.id) { s.interact.id = it.id; s.interact.t = 0; }
  s.interact.t += dt;
  if (s.interact.t >= it.duration) {
    completeInteract(sim, it);
    s.interact.id = 0;
    s.interact.t = 0;
  }
}

function addAmmo(sim, kind, n) {
  const s = sim.state, p = s.player;
  const cap = hasGear(s, 'bandolier') ? AMMO[kind].maxBandolier : AMMO[kind].max;
  const got = Math.max(0, Math.min(n, cap - p.ammo[kind]));
  p.ammo[kind] += got;
  return got;
}

function completeInteract(sim, it) {
  const s = sim.state, p = s.player;
  it.done = true;
  const toast = (text, tone = 'good', long = false) => emit(sim, 'toast', { text, tone, long });
  if (powerLocked(s, it)) { it.done = false; toast('No power. The mag-lock will not release until the lights come back.', 'bad'); emit(sim, 'locked', { x: it.x, y: it.y, id: it.id }); return; }
  const lock = secretLocked(s, it);
  if (lock) { it.done = false; toast(lock, 'bad'); emit(sim, 'locked', { x: it.x, y: it.y, id: it.id }); return; }
  if (it.kind === 'contact') { meetContact(sim, it); return; }
  if (it.kind === 'cache' && it.secret) { toast(SECRETS[it.secret].open, 'story'); it.secret = null; }
  if (it.kind === 'uplink') { takeDeal(sim, it); return; }
  if (it.kind === 'infra') { useSystem(sim, it); return; }
  if (it.kind === 'log') {
    s.logFound = true;
    toast('An intake record. Get it home and it goes in your journal.', 'story', true);
    emit(sim, 'log_found', { x: it.x, y: it.y });
    return;
  }
  if (it.kind === 'cache') {
    const mult = sim.cache.plug.loot * (s.lootMul || 1) * (s.config.lootBonus || 1) * (sim.cache.mods.loot || 1);
    const found = it.loot.map((l) => { const value = Math.round(l.value * mult); return { name: l.name, value, bulk: CARGO.bulkOf(value) }; });
    // contraband: sometimes a cache holds something worth more than creds, in place of its first find
    const C = s.config.contraband;
    if (C?.pool?.length && found.length && sim.rng.chance(Math.min(CONTRABAND_DROP.max, (CONTRABAND_DROP.tier[Math.min(2, it.tier | 0)] || 0) * (C.mul || 1)))) {
      const id = C.pool[sim.rng.int(0, C.pool.length - 1)], d = CONTRABAND[id];
      if (d) {
        found[0] = { name: d.name, value: d.sell, bulk: d.bulk, contraband: id };
        toast(`Contraband: ${d.name}. Get it home and it is yours to sell, give away or study.`, 'story', true);
      }
    }
    if (towerLow(s, 'production')) found.push({ ...TOWER.production.scrap, bulk: 1 });   // the lines are idle: scrap lying about
    s.carried.loot.push(...found);
    const bits = found.map((l) => `${l.name} (¢${l.value})`);
    if (it.cartridges) { const n = addAmmo(sim, 'cartridges', it.cartridges); if (n) bits.push(`${n} cartridges`); }
    if (it.shells) { const n = addAmmo(sim, 'shells', it.shells); if (n) bits.push(`${n} shells`); }
    if (it.bandage && p.bandages < CARRY.bandages) { p.bandages += 1; bits.push('a bandage'); }
    // now and then a jack spike, more rarely a plug-in (a find: it still has to get home)
    const tier = Math.min(2, it.tier | 0);
    if (sim.rng.chance(OVERRIDE.cache[tier]) && gainSpikes(sim, 1)) bits.push('a jack spike');
    if (sim.rng.chance(PLUGINS.salvage.cache[tier] * (sim.cache.mods.strip ? RELIC_FX.strip.salvage : 1))) {
      const id = rollPlugin(sim);
      s.carried.loot.push(pluginFind(id));
      bits.push(`a plug-in: ${TRAITS[id].name.toLowerCase()}`);
      emit(sim, 'plugin_drop', { x: it.x, y: it.y, plugin: id });
    }
    // the better the cache, the better the odds of a gun or a relic beside it
    // finds are rare, and each one makes the next rarer on this level
    const scarce = 1 / (1 + 1.5 * (s.drops || 0));
    if (it.armory) {
      // the weapons cache: a gun for sure (a relic if there is no gun left to find)
      const g = rollGun(sim, 2), d = g ? { gun: g } : rollDrop(sim, 2);
      if (d) { const a = Math.atan2(p.y - it.y, p.x - it.x); dropItem(sim, it.x + Math.cos(a) * 30, it.y + Math.sin(a) * 30, d); bits.push(d.gun ? `a ${GUNS[d.gun].name.toLowerCase()}` : RELICS[d.relic].name.toLowerCase()); }
    } else if (it.tier >= 2 || sim.rng.chance((it.tier === 1 ? 0.14 : 0.03) * scarce)) {   // a gold cache always pays
      const d = rollDrop(sim, sim.cache.mods.luck * (1 + it.tier * 0.5));
      if (d) { const a = Math.atan2(p.y - it.y, p.x - it.x); dropItem(sim, it.x + Math.cos(a) * 30, it.y + Math.sin(a) * 30, d); bits.push(d.gun ? `a ${GUNS[d.gun].name.toLowerCase()}` : RELICS[d.relic].name.toLowerCase()); }
    }
    if (it.dynamite) {
      const cap = hasGear(s, 'bandolier') ? CARRY.dynamiteBandolier : CARRY.dynamite;
      const n = Math.min(it.dynamite, cap - p.dynamite);
      if (n > 0) { p.dynamite += n; bits.push(n > 1 ? `${n} sticks of dynamite` : 'a stick of dynamite'); }
    }
    emit(sim, 'loot', { x: it.x, y: it.y, value: found.reduce((a, l) => a + l.value, 0), text: bits.join(', '), id: it.id });
    if (cargoLoad(s) > cargoCap(s)) emit(sim, 'toast', { text: `Over capacity (${cargoLoad(s)}/${cargoCap(s)}). You are slower, and the lift will not take it all.`, tone: 'warn' });
  } else if (it.kind === 'objective') {
    const obj = s.config.objective || {};
    if (it.role === 'primary') comms(sim, 'objective');
    switch (it.item) {
      case 'stake':
      case 'relay': {
        s.burned += 1;
        s.lights.push({ x: it.x, y: it.y, kind: 'fire', r: 130, t: 12 });
        noise(sim, it.x, it.y, it.item === 'relay' ? 700 : 420, 'player');
        if (it.item === 'relay') {
          toast(`Relay overloaded (${Math.min(s.burned, obj.count ?? 3)}/${obj.count ?? 3}). Machines nearby lock up, and the rest know where you are.`);
          for (const e of s.enemies) if (!e.dead && ENEMIES[e.kind].robot && Math.hypot(e.x - it.x, e.y - it.y) < 520) e.stunT = Math.max(e.stunT || 0, 5);
        } else toast(`Survey beacon burning (${Math.min(s.burned, obj.count ?? 3)}/${obj.count ?? 3}). The smoke is tripping alarms.`);
        break;
      }
      case 'shard': {
        s.carried.items.push('shard');
        s.echo.delay = ECHO.shardDelay;
        toast('The shard is cold as a grave. Your echo is closer now.', 'bad', true);
        for (let i = 0; i < 4; i++) {
          const spot = findSpawn(sim, 300, 520);
          if (spot) addEnemy(sim, 'walker', spot.x, spot.y);
        }
        break;
      }
      case 'strongbox':
        s.carried.items.push('strongbox');
        toast('Freight case on your shoulder. It is heavy: no sprinting. Get it to the lift or the tram stop.', 'story', true);
        break;
      case 'payroll':
        s.carried.items.push('payroll');
        toast('Payroll case on your shoulder. It slows you down.', 'story');
        break;
      case 'ledger':
        s.carried.items.push('ledger');
        toast('The Site 9 ledger. Unit numbers, dates, and a column of names headed INTAKE. Get it home.', 'story', true);
        break;
      case 'borekey':
        s.carried.items.push('borekey');
        toast('The bore key. Something below heard you take it.', 'bad', true);
        for (const e of s.enemies) if (e.state === 'dormant') wake(sim, e);
        for (let i = 0; i < 3; i++) { const spot = findSpawn(sim, 260, 480); if (spot) addEnemy(sim, 'husk', spot.x, spot.y); }
        break;
      case 'medicine': {
        s.carried.items.push('medicine');
        const have = s.carried.items.filter((k) => k === 'medicine').length;
        toast(`Medicine crate ${have}/${obj.count ?? 3}.`);
        break;
      }
      default:
        s.carried.items.push(it.item);
        toast(`${ITEMS[it.item]?.label ?? 'Item'} recovered.`);
    }
    raiseAlert(sim, objectiveDone(s) ? ALERT.gain.objective : ALERT.gain.room);
    if (objectiveDone(s) && it.item !== 'shard' && it.item !== 'borekey') toast('Job done. Reach an exit: the lift you came in by, or the tram stop.', 'good');
  }
  emit(sim, 'interact_done', { kind: it.kind, item: it.item, x: it.x, y: it.y, id: it.id });
}

/** Is what the job asked for done (still needs carrying home)? */
export function objectiveDone(s) {
  const o = s.config.objective || {};
  if (o.kind === 'item') return s.carried.items.includes(o.item);
  if (o.kind === 'collect') return s.carried.items.filter((k) => k === o.item).length >= o.count;
  if (o.kind === 'burn') return s.burned >= o.count;
  if (o.kind === 'kill') return s.targetKilled;
  return false;
}

const EXIT_TEXT = {
  horse: 'Calling the lift. Stay inside the circle.',
  coach: 'Tram signalled. It is coming. Stay inside the circle.',
  lift: 'Ringing for the lift. Stay on the platform.',
  ladder: 'Climbing the vent shaft. Hold on.',
};

function startExtraction(sim, it) {
  const s = sim.state;
  s.extract = { active: true, t: 0, id: it.id };
  comms(sim, 'extract');
  noise(sim, it.x, it.y, 460, 'player');
  emit(sim, 'extract_start', { x: it.x, y: it.y, variant: it.variant });
  emit(sim, 'toast', { text: EXIT_TEXT[it.variant] || EXIT_TEXT.horse, tone: 'warn' });
}

function updateExtraction(sim, dt, input) {
  const s = sim.state, p = s.player, x = s.extract;
  if (!x.active) return false;
  const it = s.interactables.find((i) => i.id === x.id);
  if (input.interactPressed && x.t > 0.25) {
    x.active = false;
    emit(sim, 'extract_cancel', { reason: 'You stopped.' });
    return false;
  }
  if (!it || Math.hypot(it.x - p.x, it.y - p.y) > PLAYER.extractRadius) {
    x.active = false;
    emit(sim, 'extract_cancel', { reason: 'You left the circle. Start again.' });
    return false;
  }
  x.t += dt;
  if (x.t >= extractTime(s) && p.hp > 0) {
    endExpedition(sim, 'extracted');
    return true;
  }
  return false;
}

function updatePickups(sim) {
  const s = sim.state, p = s.player;
  s.pickups = s.pickups.filter((k) => {
    if (Math.hypot(k.x - p.x, k.y - p.y) > (sim.cache.mods.magnet ? 230 : PLAYER.pickupRange)) return true;
    if (k.kind === 'ammo') {
      const n = addAmmo(sim, k.ammo, k.amount);
      if (n <= 0) return true;
      emit(sim, 'pickup', { x: k.x, y: k.y, text: `+${n} ${k.ammo}`, what: 'ammo' });
      return false;
    }
    if (k.kind === 'cash') {
      const n = Math.round(k.amount * sim.cache.mods.coin);
      s.coin += n;
      emit(sim, 'pickup', { x: k.x, y: k.y, text: `+${n} coin`, what: 'cash' });
      return false;
    }
    if (k.kind === 'heart') {
      if (p.hp >= p.maxHp) return true;
      p.hp = Math.min(p.maxHp, p.hp + k.amount);
      emit(sim, 'pickup', { x: k.x, y: k.y, text: `+${k.amount} health`, what: 'heart' });
      return false;
    }
    if (k.kind === 'pulse') {
      p.pulses += 1;
      emit(sim, 'pickup', { x: k.x, y: k.y, text: '+1 pulse', what: 'pulse' });
      return false;
    }
    if (k.kind === 'spike') {
      if (!gainSpikes(sim, 1)) return true;     // carrying all Rook can
      emit(sim, 'pickup', { x: k.x, y: k.y, text: '+1 jack spike', what: 'spike' });
      return false;
    }
    if (k.kind === 'plugin') {
      if (!TRAITS[k.plugin]) return false;
      s.carried.loot.push(pluginFind(k.plugin));
      emit(sim, 'pickup', { x: k.x, y: k.y, text: `Plug-in: ${TRAITS[k.plugin].name}`, what: 'plugin' });
      emit(sim, 'toast', { text: `${TRAITS[k.plugin].name}, still warm. Bulk ${PLUGINS.bulk}: carry it home or chute it, and Doc can fit it. ${TRAITS[k.plugin].drawback}`, tone: 'story', long: true });
      return false;
    }
    if (k.kind === 'effects') {
      const victims = s.config.bounty?.victims ?? [];
      s.carried.effects = { victims };
      emit(sim, 'pickup', { x: k.x, y: k.y, text: 'Kit recovered', what: 'effects' });
      emit(sim, 'toast', { text: 'You have your kit back. Get it home.', tone: 'good' });
      return false;
    }
    return true;
  });
}

// ------------------------------------------------------------------ enemies

const HOT = { engage: 1, flare: 1, retreat: 1, dash: 1 };

function wake(sim, e) {
  if (e.state !== 'dormant') return;
  e.state = 'engage';
  e.stateT = 0;
  emit(sim, 'wake', { id: e.id, x: e.x, y: e.y });
}

function noise(sim, x, y, radius, source) {
  const s = sim.state;
  for (const e of s.enemies) {
    if (e.dead) continue;
    const ai = ENEMIES[e.kind].ai;
    if (ai === 'none') continue;
    if (Math.hypot(e.x - x, e.y - y) > radius) continue;
    if (e.state === 'dormant') { if (source === 'player') wake(sim, e); continue; }
    if (ai === 'swarm') continue;
    if (HOT[e.state]) {
      if (source === 'player') { e.lastX = x; e.lastY = y; }
      continue;
    }
    e.state = 'investigate';
    e.stateT = 0;
    e.arrivedT = 0;
    e.targetX = x + sim.rng.range(-28, 28);
    e.targetY = y + sim.rng.range(-28, 28);
    e.path = null;
    e.suspicion = Math.max(e.suspicion, 0.4);
    emit(sim, 'heard', { id: e.id });
  }
}

function alertEnemy(sim, e, x, y, shout = true) {
  const s = sim.state;
  const def = ENEMIES[e.kind];
  if (def.ai === 'none') return;
  const calm = !HOT[e.state];
  e.suspicion = 1;
  e.lastX = x; e.lastY = y;
  e.lastSeenT = s.t;
  e.path = null;
  if (def.ai === 'scout' && !e.flared) {
    e.flared = true;
    e.state = 'flare';
    e.stateT = 0;
    e.atk.t = 1.3;
    emit(sim, 'flare_windup', { id: e.id, x: e.x, y: e.y });
  } else if (calm) {
    e.state = 'engage';
    e.stateT = 0;
    if (def.boss && def.taunt) emit(sim, 'toast', { text: def.taunt, tone: 'bad', long: true });
  }
  if (calm) emit(sim, 'alert', { id: e.id, x: e.x, y: e.y });
  if (shout && calm) {
    for (const o of s.enemies) {
      if (o === e || o.dead || HOT[o.state] || o.state === 'dormant') continue;
      const oai = ENEMIES[o.kind].ai;
      if (oai === 'swarm' || oai === 'none' || ENEMIES[o.kind].faction !== def.faction) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) < 300) alertEnemy(sim, o, x, y, false);
    }
  }
}

function perceive(sim, e, def) {
  const s = sim.state, p = s.player;
  const d = Math.hypot(p.x - e.x, p.y - e.y);
  const toP = Math.atan2(p.y - e.y, p.x - e.x);
  if (e.state === 'dormant') {
    if (d < 300 && hasLOS(sim, e.x, e.y, p.x, p.y)) wake(sim, e);
    return;
  }
  if (def.ai === 'swarm') {
    e.seesPlayer = d < 440 && hasLOS(sim, e.x, e.y, p.x, p.y);
    e.lastX = p.x; e.lastY = p.y;
    e.lastSeenT = s.t;
    e.state = 'engage';
    return;
  }
  const hot = Boolean(HOT[e.state]);
  const range = def.sight * (1 - 0.4 * darkness(sim)) * (hot ? 1.3 : 1) * (p.sprinting ? 1.15 : 1) * blackoutSight(s, e);
  const sees = d < range && hasLOS(sim, e.x, e.y, p.x, p.y);
  if (sees) { s.seenX = p.x; s.seenY = p.y; }   // the tower's last known position for Rook
  e.seesPlayer = sees && hot;
  if (e.seesPlayer) e.foe = 0;
  if (!e.seesPlayer && !def.boss) seekFoe(sim, e, def);
  if (e.foe) return;
  if (sees) {
    if (hot) { e.lastX = p.x; e.lastY = p.y; e.lastSeenT = s.t; return; }
    const calm = e.state === 'idle' || e.state === 'patrol' || e.state === 'return';
    const inCone = Math.abs(angleDiff(e.facing, toP)) < 1.05 || d < 76;
    if (inCone || !calm) {
      const rate = (calm ? 1 : 2.2) * (1 + (1 - d / range) * 1.6);
      e.suspicion = Math.min(1, e.suspicion + (0.1 * rate) / 0.7);
      e.facing = turnToward(e.facing, toP, 0.5);
      if (e.suspicion >= 1) {
        alertEnemy(sim, e, p.x, p.y);
        e.seesPlayer = true;
      } else if (calm && e.suspicion > 0.45) {
        e.state = 'investigate';
        e.stateT = 0;
        e.arrivedT = 0;
        e.targetX = p.x; e.targetY = p.y;
        e.path = null;
        emit(sim, 'heard', { id: e.id });
      }
    }
  } else {
    if (e.state === 'idle' || e.state === 'patrol' || e.state === 'return') e.suspicion = Math.max(0, e.suspicion - 0.03);
    if (e.state === 'engage' && !e.foe && s.t - e.lastSeenT > (def.robot ? 6 : 2.5) && !def.boss) {
      e.state = 'search';
      e.stateT = 0;
      e.arrivedT = 0;
      e.path = null;
    }
  }
}

/**
 * Factions fight. An enemy that is not fighting Rook looks, a couple of times a second, for the nearest
 * enemy of another faction in sight and takes it on. Rook always comes first (see perceive).
 */
function seekFoe(sim, e, def) {
  const s = sim.state;
  if (e.foe) {
    const f = s.enemies.find((o) => o.id === e.foe && !o.dead);
    if (f && Math.hypot(f.x - e.x, f.y - e.y) < def.sight * 1.3 && hasLOS(sim, e.x, e.y, f.x, f.y)) { e.seesFoe = true; e.lastX = f.x; e.lastY = f.y; e.lastSeenT = s.t; return; }
    e.seesFoe = false;
    if (!f || s.t - e.lastSeenT > 3) { e.foe = 0; if (e.state === 'engage') { e.state = 'search'; e.stateT = 0; e.arrivedT = 0; e.path = null; } }
    return;
  }
  e.foeScanT = (e.foeScanT ?? sim.rng.range(0, 0.5)) - 0.1;
  if (e.foeScanT > 0) return;
  e.foeScanT = 0.5;
  let best = null, bd = def.sight;
  for (const o of s.enemies) {
    if (o.dead || o === e || o.spawnT > 0 || o.hackT > 0 || o.state === 'dormant') continue;
    const of = ENEMIES[o.kind].faction;
    if (of === def.faction || of === 'none' || def.faction === 'none') continue;
    const d = Math.hypot(o.x - e.x, o.y - e.y);
    if (d < bd && hasLOS(sim, e.x, e.y, o.x, o.y)) { bd = d; best = o; }
  }
  if (!best) return;
  e.foe = best.id; e.seesFoe = true; e.lastX = best.x; e.lastY = best.y; e.lastSeenT = s.t;
  if (!HOT[e.state]) { e.state = 'engage'; e.stateT = 0; emit(sim, 'alert', { id: e.id, x: e.x, y: e.y, infight: true }); }
}

function updateEnemies(sim, dt) {
  const s = sim.state, p = s.player;
  for (const e of s.enemies) {
    if (e.dead) continue;
    // far-off, calm enemies tick at a quarter rate
    if (!HOT[e.state] && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 > 1500 * 1500) {
      e.skip = (e.skip || 0) + 1;
      if (e.skip % 4) continue;
      updateEnemy(sim, e, dt * 4);
    } else updateEnemy(sim, e, dt);
  }
  separate(sim);
  s.enemies = s.enemies.filter((e) => !e.dead);
}

function updateEnemy(sim, e, dt) {
  const s = sim.state, p = s.player;
  const def = ENEMIES[e.kind];
  e.hitT = Math.max(0, e.hitT - dt);
  if (def.ai === 'none') return;
  if (e.spawnT > 0) { e.spawnT -= dt; return; } // still arriving
  if (e.bossTurret && inBlackout(s, e.x, e.y) && !(e.hackT > 0)) { wildTurret(sim, e, def, dt); return; }
  if (e.elite === 'hardened' && e.stunT > 0.4) e.stunT = 0.4;
  if (e.hackT > 0) { updateHacked(sim, e, def, dt); return; }
  if (e.stunT > 0) { // a machine locked up by lightning or a dead relay
    e.stunT -= dt;
    e.vx *= 0.8; e.vy *= 0.8;
    if (e.atk.phase === 'windup') { e.atk.phase = 'cooldown'; e.atk.t = 0.5; emit(sim, 'staggered', { id: e.id, x: e.x, y: e.y }); }
    return;
  }
  if (e.shieldMax) rechargeShield(sim, e, dt);
  e.stateT += dt;
  e.pathAge += dt;
  e.perceiveT -= dt;
  if (e.perceiveT <= 0) {
    e.perceiveT += 0.1;
    perceive(sim, e, def);
  }
  let move = null;
  let speed = def.speed;
  switch (e.state) {
    case 'dormant':
      break;
    case 'idle': {
      e.lookT -= dt;
      if (e.lookT <= 0) {
        e.lookT = sim.rng.range(1.6, 3.6);
        e.facing = e.baseFacing + sim.rng.range(-1.3, 1.3);
        if (e.route) {
          e.routeI = (e.routeI + 1) % e.route.length;
          [e.targetX, e.targetY] = e.route[e.routeI];
          e.state = 'patrol'; e.stateT = 0; e.path = null;
        } else if (def.ai === 'skirmish' && sim.rng.chance(0.3)) {
          const a = sim.rng.range(0, TAU), dist = sim.rng.range(30, 90);
          e.targetX = e.postX + Math.cos(a) * dist;
          e.targetY = e.postY + Math.sin(a) * dist;
          e.state = 'patrol'; e.stateT = 0; e.path = null;
        }
      }
      break;
    }
    case 'patrol':
    case 'return': {
      const home = e.state === 'return';
      const tx = home ? e.postX : e.targetX, ty = home ? e.postY : e.targetY;
      if (Math.hypot(tx - e.x, ty - e.y) < 14 || e.stateT > (e.route ? 40 : 12) || e.stuckT > 2) {
        e.state = 'idle';
        e.stateT = 0;
        e.stuckT = 0;
        if (home) e.facing = e.baseFacing;
        if (e.route && !home) { e.postX = e.x; e.postY = e.y; e.baseFacing = e.facing; e.lookT = sim.rng.range(2, 4.5); }
        break;
      }
      move = navigate(sim, e, tx, ty);
      speed = def.speed * 0.7;
      break;
    }
    case 'investigate':
    case 'search': {
      const tx = e.state === 'search' ? e.lastX : e.targetX;
      const ty = e.state === 'search' ? e.lastY : e.targetY;
      const arrived = Math.hypot(tx - e.x, ty - e.y) < 20 || e.stuckT > 1.5 || e.stateT > 14;
      if (arrived) {
        if (!e.arrivedT) e.arrivedT = s.t;
        e.lookT -= dt;
        if (e.lookT <= 0) { e.lookT = 0.7; e.facing += sim.rng.range(-1.6, 1.6); }
        if (s.t - e.arrivedT > (ENEMIES[e.kind].robot ? 9 : 3.5)) { e.state = 'return'; e.stateT = 0; e.arrivedT = 0; e.path = null; }
      } else {
        move = navigate(sim, e, tx, ty);
        speed = e.state === 'search' ? def.chase * 0.9 : def.speed;
      }
      break;
    }
    case 'flare': {
      e.atk.t -= dt;
      e.facing = turnToward(e.facing, Math.atan2(p.y - e.y, p.x - e.x), 6 * dt);
      if (e.atk.t <= 0) {
        fireFlare(sim, e);
        e.state = 'engage'; e.stateT = 0;
        e.atk.phase = 'cooldown'; e.atk.t = 0.6;
      }
      break;
    }
    case 'retreat': {
      move = { x: e.x - p.x, y: e.y - p.y };
      speed = def.chase;
      if (e.stateT > 2.2) { e.state = 'engage'; e.stateT = 0; }
      break;
    }
    case 'dash': {
      // a committed charge along a fixed line
      const w = WEAPONS.e_charge;
      e.atk.t -= dt;
      const ox = e.x, oy = e.y;
      e.vx = Math.cos(e.atk.angle) * w.dashSpeed; e.vy = Math.sin(e.atk.angle) * w.dashSpeed;
      moveBody(sim, e, e.vx * dt, e.vy * dt);
      const hitWall = Math.hypot(e.x - ox, e.y - oy) < w.dashSpeed * dt * 0.4;
      if (Math.hypot(p.x - e.x, p.y - e.y) < e.r + p.r + 6 && !e.atk.shots) {
        e.atk.shots = 1;
        damagePlayer(sim, w.damage * (def.boss ? 1.3 : 1), { kind: e.kind, name: e.name }, Math.atan2(e.y - p.y, e.x - p.x));
        p.vx += Math.cos(e.atk.angle) * 380; p.vy += Math.sin(e.atk.angle) * 380;
      }
      if (e.atk.t <= 0 || hitWall) {
        e.state = 'engage'; e.stateT = 0;
        e.atk.phase = 'cooldown'; e.atk.t = hitWall ? w.cooldown + 0.7 : w.cooldown;
        e.vx *= 0.2; e.vy *= 0.2;
        if (hitWall) emit(sim, 'stagger', { x: e.x, y: e.y });
        if (hitWall && e.wallStun) {   // the frenzied Saint: a charge into a wall leaves it open
          e.stunT = e.wallStun;
          emit(sim, 'boss_stunned', { id: e.id, x: e.x, y: e.y, t: e.wallStun });
          emit(sim, 'toast', { text: 'The Saint hits the wall and goes down. Now.', tone: 'good' });
        }
      }
      return;
    }
    case 'engage': {
      const r = engage(sim, e, def, dt);
      move = r.move;
      speed = r.speed;
      break;
    }
    default:
      e.state = 'idle';
  }

  if (move && (move.x || move.y)) {
    const len = Math.hypot(move.x, move.y) || 1;
    const k = Math.min(1, 10 * dt);
    e.vx += ((move.x / len) * speed - e.vx) * k;
    e.vy += ((move.y / len) * speed - e.vy) * k;
    if (!(e.state === 'engage' && e.seesPlayer)) e.facing = turnToward(e.facing, Math.atan2(e.vy, e.vx), 7 * dt);
  } else {
    const k = Math.max(0, 1 - 10 * dt);
    e.vx *= k;
    e.vy *= k;
  }
  const ox = e.x, oy = e.y;
  const quick = e.elite === 'swift' ? 1.35 : 1;
  moveBody(sim, e, e.vx * dt * quick, e.vy * dt * quick);
  if (move && Math.hypot(e.x - ox, e.y - oy) < speed * dt * 0.2) {
    e.stuckT += dt;
    if (e.stuckT > 0.8) e.path = null;
  } else e.stuckT = Math.max(0, e.stuckT - dt);
}

function chase(sim, e) {
  const p = sim.state.player;
  if (e.seesPlayer && bodyLineClear(sim, e.x, e.y, p.x, p.y, e.r)) return { x: p.x - e.x, y: p.y - e.y };
  if (ENEMIES[e.kind].ai === 'swarm') return flowDir(sim, e) ?? { x: p.x - e.x, y: p.y - e.y };
  return navigate(sim, e, e.lastX, e.lastY);
}

function strafe(sim, e, dx, dy, d, dt) {
  e.strafeT -= dt;
  if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = sim.rng.range(0.8, 1.8); }
  return { x: (-dy / d) * e.strafe, y: (dx / d) * e.strafe };
}

function beginWindup(sim, e, w, angle, move = 0) {
  e.atk.phase = 'windup';
  e.atk.t = w.windup * (e.frenzy || 1);   // a frenzied boss (the Saint without its beacon) winds up faster
  e.atk.angle = angle;
  e.atk.move = move;
  e.atk.w = w.kind;
  emit(sim, 'windup', { id: e.id, kind: e.kind, weapon: w.kind, x: e.x, y: e.y });
}

function engage(sim, e, def, dt) {
  const s = sim.state;
  // a fight with another faction: the same moves, aimed at that enemy instead of Rook
  let foe = null;
  if (e.foe) { foe = s.enemies.find((o) => o.id === e.foe && !o.dead && !(o.hackT > 0)) || null; if (!foe) e.foe = 0; }
  const p = foe || s.player;
  const dx = p.x - e.x, dy = p.y - e.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const toP = Math.atan2(dy, dx);
  const sees = foe ? e.seesFoe : e.seesPlayer;
  const atk = e.atk;
  let w = WEAPONS[def.weapon];
  if (def.boss && atk.w && atk.phase !== 'ready' && atk.phase !== 'cooldown') w = bossWeapon(atk.w);
  if (sees) e.facing = turnToward(e.facing, toP, 8 * dt);

  if (atk.phase === 'cooldown') {
    atk.t -= dt;
    if (atk.t <= 0) atk.phase = 'ready';
  }
  if (atk.phase === 'windup') {
    atk.t -= dt;
    // Track the target until the lock window, then hold the line: the dodge cue.
    const lockAt = w.lock ?? 0.12;
    if (sees && atk.t > lockAt) atk.angle = turnToward(atk.angle, toP, (w.kind === 'rifle' ? 3.2 : 2.2) * dt);
    if (atk.t <= 0) releaseAttack(sim, e, def, w);
    return { move: null, speed: 0 };
  }
  if (atk.phase === 'burst') {
    atk.t -= dt;
    if (atk.t <= 0) {
      if (w.kind === 'shotgun') {
        for (let i = 0; i < w.pellets; i++) fireEnemyBullet(sim, e, w, atk.angle + (i / (w.pellets - 1) - 0.5) * 2 * w.spread + (sim.rng.next() - 0.5) * 0.05);
      } else fireEnemyBullet(sim, e, w, atk.angle + (sim.rng.next() * 2 - 1) * (w.spread ?? 0));
      emit(sim, 'enemy_shot', { x: e.x, y: e.y, angle: atk.angle, weapon: w.kind, id: e.id });
      atk.shots -= 1;
      if (atk.shots <= 0) { atk.phase = 'cooldown'; atk.t = w.cooldown; }
      else { atk.t = w.burstGap; if (sees) atk.angle = turnToward(atk.angle, toP, 0.5); }
    }
    return { move: null, speed: 0 };
  }

  let move = null;
  let speed = def.chase;
  const ready = atk.phase === 'ready';
  switch (def.ai) {
    case 'skirmish': {
      const want = def.keep ?? 150;
      if (!sees || d > want) move = chase(sim, e);
      else { move = strafe(sim, e, dx, dy, d, dt); speed = def.speed * 0.6; }
      if (ready && sees && d < w.range * 0.92) beginWindup(sim, e, w, toP);
      break;
    }
    case 'ranged': {
      if (!sees || d > 470) move = chase(sim, e);
      else if (d < 240) { move = { x: -dx, y: -dy }; speed = def.speed; }
      else { move = strafe(sim, e, dx, dy, d, dt); speed = def.speed * 0.55; }
      if (ready && sees && d < w.range) beginWindup(sim, e, w, toP);
      break;
    }
    case 'scout': {
      if (!sees || d > 340) move = chase(sim, e);
      else if (d < 200) move = { x: -dx, y: -dy };
      else move = strafe(sim, e, dx, dy, d, dt);
      if (ready && sees && d < w.range) beginWindup(sim, e, w, toP);
      break;
    }
    case 'lobber': {
      if (!sees || d > w.range * 0.95) move = chase(sim, e);
      else if (d < 210) { move = { x: -dx, y: -dy }; speed = def.chase; }
      else { move = strafe(sim, e, dx, dy, d, dt); speed = def.speed * 0.5; }
      if (ready && sees && d < w.range && d > 110) beginWindup(sim, e, w, toP);
      break;
    }
    case 'charger': {
      move = chase(sim, e);
      if (ready && sees && d < w.range && d > 60 && bodyLineClear(sim, e.x, e.y, p.x, p.y, e.r)) beginWindup(sim, e, w, toP);
      else if (ready && d < 56) beginWindup(sim, e, WEAPONS.claw, toP);
      break;
    }
    case 'swarm': {
      move = chase(sim, e);
      if (ready && d < w.range + p.r) beginWindup(sim, e, w, toP);
      break;
    }
    case 'boss': {
      // call for help as the fight turns
      const frac = e.hp / e.maxHp;
      if ((frac < 0.66 && e.summons === 0) || (frac < 0.33 && e.summons === 1)) {
        e.summons += 1;
        let n = 0;
        for (let i = 0; i < 2; i++) {
          const spot = findSpawn(sim, 330, 600);
          if (!spot) continue;
          alertEnemy(sim, addEnemy(sim, e.summons === 1 ? 'guard' : 'enforcer', spot.x, spot.y), p.x, p.y, false);
          n++;
        }
        emit(sim, 'boss_phase', { phase: e.summons, x: e.x, y: e.y });
        emit(sim, 'toast', { text: e.kind === 'foreman' ? (n ? 'Voss calls units down. More are coming.' : 'Voss is leaking coolant, and angrier for it.') : (n ? 'The Overseer calls units off the line. More are coming.' : 'The Overseer is sparking, and faster for it.'), tone: 'bad' });
      }
      if (!sees || d > 300) move = chase(sim, e);
      else if (d < 120) { move = strafe(sim, e, dx, dy, d, dt); speed = def.speed; }
      else { move = strafe(sim, e, dx, dy, d, dt); speed = def.speed * 0.7; }
      if (ready && sees) {
        const roll = sim.rng.next();
        const clear = bodyLineClear(sim, e.x, e.y, p.x, p.y, e.r);
        if (d > 330) beginWindup(sim, e, bossWeapon(roll < 0.35 ? 'dynamite' : roll < 0.6 ? 'fan' : roll < 0.8 ? 'ring' : 'charge'), toP);
        else if (d > 130) beginWindup(sim, e, bossWeapon(roll < 0.3 ? 'shotgun' : roll < 0.5 ? 'fan' : roll < 0.68 ? 'ring' : roll < 0.84 && clear ? 'charge' : 'dynamite'), toP);
        else beginWindup(sim, e, bossWeapon(roll < 0.6 || !clear ? 'shotgun' : 'charge'), toP);
      }
      break;
    }
    default:
      break;
  }
  return { move, speed };
}

const BOSS_WEAPONS = {
  shotgun: { kind: 'shotgun', range: 300, windup: 0.62, cooldown: 1.25, pellets: 7, spread: 0.3, damage: 9, speed: 720, life: 0.42, noise: 500, burst: 2, burstGap: 0.42 },
  dynamite: { kind: 'dynamite', range: 520, windup: 0.7, cooldown: 2.0, flight: 0.9, fuse: 0.6, radius: 96, damage: 32, noise: 700, count: 3 },
  charge: { kind: 'charge', range: 420, windup: 0.8, cooldown: 1.9, dash: 0.7, dashSpeed: 430, damage: 30, reach: 34 },
  ring: { kind: 'ring', range: 700, windup: 0.7, cooldown: 1.5, count: 18, damage: 11, speed: 340, life: 2.2, noise: 500, big: true },
  fan: { kind: 'fan', range: 700, windup: 0.6, cooldown: 1.3, count: 9, arc: 1.3, damage: 11, speed: 420, life: 1.9, noise: 500, big: true },
};
function bossWeapon(kind) { return BOSS_WEAPONS[kind] || BOSS_WEAPONS.shotgun; }

function releaseAttack(sim, e, def, w) {
  const s = sim.state, p = s.player;
  const atk = e.atk;
  atk.phase = 'cooldown';
  atk.t = w.cooldown;
  if (e.blindAim) atk.angle += sim.rng.range(-e.blindAim, e.blindAim);   // the Overseer in a blackout fires blind
  switch (w.kind) {
    case 'shotgun':
      if (w.burst) { atk.phase = 'burst'; atk.shots = w.burst; atk.t = 0; return; }
      for (let i = 0; i < w.pellets; i++) fireEnemyBullet(sim, e, w, atk.angle + (i / (w.pellets - 1) - 0.5) * 2 * w.spread + (sim.rng.next() - 0.5) * 0.05);
      break;
    case 'rifle':
    case 'pulse':
      fireEnemyBullet(sim, e, w, atk.angle);
      break;
    case 'fan':
      for (let i = 0; i < w.count; i++) fireEnemyBullet(sim, e, w, atk.angle + (i / (w.count - 1) - 0.5) * w.arc);
      break;
    case 'ring':
      for (let i = 0; i < w.count; i++) fireEnemyBullet(sim, e, w, atk.angle + (i / w.count) * TAU);
      break;
    case 'pistol':
      fireEnemyBullet(sim, e, w, atk.angle + (sim.rng.next() * 2 - 1) * w.spread);
      break;
    case 'revolver':
    case 'smg':
      atk.phase = 'burst'; atk.shots = w.burst; atk.t = 0;
      return;
    case 'dynamite': {
      const n = w.count || 1;
      for (let i = 0; i < n; i++) {
        // lead the target a little; extra sticks land around it
        const lead = 0.35;
        let tx = p.x + p.vx * lead, ty = p.y + p.vy * lead;
        if (i > 0) { const a = sim.rng.range(0, TAU), r = sim.rng.range(70, 130); tx += Math.cos(a) * r; ty += Math.sin(a) * r; }
        let dx = tx - e.x, dy = ty - e.y;
        let d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        d = Math.min(d, w.range * 1.1, castRay(sim, e.x, e.y, dx, dy, d + 20, BLOCKS_SHOT) - 8);
        s.bombs.push({ id: s.nextId++, owner: 'enemy', src: { kind: e.kind, name: e.name }, x0: e.x, y0: e.y, x: e.x + dx * d, y: e.y + dy * d, t: 0, flight: w.flight + i * 0.12, fuse: w.fuse, r: w.radius, damage: w.damage, landed: false });
      }
      emit(sim, 'throw', { x: e.x, y: e.y, enemy: true });
      return;
    }
    case 'charge':
      e.state = 'dash';
      e.stateT = 0;
      atk.phase = 'dash';
      atk.t = w.dash;
      atk.shots = 0;
      emit(sim, 'charge', { id: e.id, x: e.x, y: e.y, angle: atk.angle });
      return;
    case 'claw': {
      const d = Math.hypot(p.x - e.x, p.y - e.y);
      const off = Math.abs(angleDiff(atk.angle, Math.atan2(p.y - e.y, p.x - e.x)));
      emit(sim, 'claw', { x: e.x, y: e.y, angle: atk.angle, id: e.id });
      if (d < w.reach + p.r + (e.r - 11) && off < w.arc) damagePlayer(sim, w.damage * (def.ai === 'charger' ? 1.5 : 1), { kind: e.kind, name: e.name }, Math.atan2(e.y - p.y, e.x - p.x));
      return;
    }
    default:
      return;
  }
  emit(sim, 'enemy_shot', { x: e.x, y: e.y, angle: atk.angle, weapon: w.kind, id: e.id });
  noise(sim, e.x, e.y, w.noise ?? 300, 'enemy');
}

function fireEnemyBullet(sim, e, w, angle) {
  const fac = ENEMIES[e.kind].faction;
  const B = sim.state.buddy;
  if (e.elite === 'hunter' && B && !(B.downT > 0) && Math.hypot(B.x - e.x, B.y - e.y) < (w.range || 400)) angle = Math.atan2(B.y - e.y, B.x - e.x) + (angle - Math.atan2(sim.state.player.y - e.y, sim.state.player.x - e.x));
  spawnBullet(sim, {
    x: e.x + Math.cos(angle) * (e.r + 3), y: e.y + Math.sin(angle) * (e.r + 3), angle,
    speed: w.speed, damage: w.damage, owner: 'enemy', life: w.life ?? w.range / w.speed, kind: w.kind, big: w.big, ground: w.kind === 'ring' && !w.hollow, hollow: Boolean(w.hollow),
    src: { kind: e.kind, name: e.name, id: e.id, faction: fac },
  });
}

function fireFlare(sim, e) {
  const s = sim.state, p = s.player;
  s.lights.push({ x: e.x, y: e.y, kind: 'flare', r: 320, t: 5 });
  emit(sim, 'flare', { x: e.x, y: e.y });
  raiseAlert(sim, ALERT.gain.flare);   // a controller: its flare raises the tower's alert
  const fac = ENEMIES[e.kind].faction;
  emit(sim, 'toast', { text: fac === 'meridian' ? 'A flare! Every Meridian unit nearby knows where you are.' : 'A flare! The Saints nearby know where you are.', tone: 'bad' });
  for (const o of s.enemies) {
    if (o === e || o.dead || o.state === 'dormant') continue;
    const ai = ENEMIES[o.kind].ai;
    if (ai === 'swarm' || ai === 'none' || ENEMIES[o.kind].faction !== fac) continue;
    if (Math.hypot(o.x - e.x, o.y - e.y) > 1300) continue;
    alertEnemy(sim, o, p.x, p.y, false);
  }
  for (let i = 0; i < 2; i++) {
    const spot = findSpawn(sim, 330, 620);
    if (!spot) continue;
    const r = addEnemy(sim, fac === 'meridian' ? (i ? 'grunt' : 'guard') : 'bandit', spot.x, spot.y);
    alertEnemy(sim, r, p.x, p.y, false);
  }
}

/**
 * A shielded elite's shield comes back once it is out of the fight: nobody seen and nothing hitting it for
 * SHIELD_REST seconds. It then refills over SHIELD_REFILL seconds. Fighting it, or being seen by it, stops the refill.
 */
const SHIELD_REST = 4, SHIELD_REFILL = 2.5;
function rechargeShield(sim, e, dt) {
  const s = sim.state;
  if (e.shieldLockT > 0) { e.shieldLockT -= dt; return; }   // an override stripped it: no refill for a while
  if (e.shield >= e.shieldMax) return;
  const busy = e.state === 'engage' || e.state === 'flare' || e.state === 'dash' || e.state === 'retreat';
  const quiet = s.t - Math.max(e.lastSeenT ?? -99, e.shieldHurtT ?? -99);
  if (busy || quiet < SHIELD_REST) return;
  const was = e.shield;
  e.shield = Math.min(e.shieldMax, e.shield + (e.shieldMax / SHIELD_REFILL) * dt);
  if (was <= 0) emit(sim, 'shield_up', { x: e.x, y: e.y, id: e.id });
}

function damageEnemy(sim, e, dmg, ang, stagger = false, byId = 0) {
  const s = sim.state, p = s.player;
  const def = ENEMIES[e.kind];
  if (def.ai === 'none') {
    // a practice target: knock it over, stand it up again later
    e.dead = true;
    s.respawns.push({ kind: e.kind, x: e.x, y: e.y, t: e.respawn || 3, respawn: e.respawn || 3 });
    emit(sim, 'target_hit', { x: e.x, y: e.y, angle: ang });
    return;
  }
  if (e.link) dmg *= TOWER.link.armour;   // a support unit's link soaks some of it
  if (s.bossSys && s.bossSys.id === e.id) dmg *= bossDamageMul(sim, e);
  if (e.shieldMax) e.shieldHurtT = s.t;
  if (e.shield > 0) {
    const soak = Math.min(e.shield, dmg);
    e.shield -= soak; dmg -= soak;
    emit(sim, 'shield_hit', { x: e.x, y: e.y, id: e.id, broke: e.shield <= 0 });
  }
  e.hp -= dmg;
  e.hitT = 0.12;
  emit(sim, 'enemy_hit', { x: e.x, y: e.y, angle: ang, kind: e.kind, amount: Math.round(dmg), id: e.id });
  if (e.hp <= 0) { killEnemy(sim, e, ang); return; }
  if (e.state === 'dormant') wake(sim, e);
  if (!def.boss && def.ai !== 'charger' && !def.rooted) { const kb = 80 + Math.min(70, dmg * 1.4); e.vx += Math.cos(ang) * kb; e.vy += Math.sin(ang) * kb; }   // knocked back, harder for bigger hits
  if (stagger && !def.boss && e.kind !== 'bounty' && def.ai !== 'charger' && e.atk.phase === 'windup') {
    e.atk.phase = 'cooldown';
    e.atk.t = 0.45;
    emit(sim, 'stagger', { x: e.x, y: e.y });
  }
  if (e.state === 'flare') e.atk.t += 0.25;
  if (byId) {
    const by = s.enemies.find((o) => o.id === byId && !o.dead);
    if (by && !e.seesPlayer && !def.boss) { e.foe = by.id; e.seesFoe = true; e.lastX = by.x; e.lastY = by.y; e.lastSeenT = s.t; if (!HOT[e.state]) { e.state = 'engage'; e.stateT = 0; } }
  } else if (!HOT[e.state]) alertEnemy(sim, e, p.x, p.y);
  else { e.lastX = p.x; e.lastY = p.y; e.lastSeenT = s.t; e.foe = 0; }
  if (def.ai === 'ranged' && !def.robot && !byId && !e.retreated && e.hp < e.maxHp * 0.35) {   // people fall back; machines do not
    e.retreated = true;
    e.state = 'retreat';
    e.stateT = 0;
  }
}

export function killEnemy(sim, e, ang) {
  const s = sim.state, p = s.player;
  const def = ENEMIES[e.kind];
  const flaring = e.state === 'flare';
  e.dead = true;
  e.hp = 0;
  s.kills += 1;
  if (def.role === 'support') severLinks(sim, e);
  s.corpses.push({ x: e.x, y: e.y, kind: e.kind, a: ang, t: s.t, facing: e.facing });
  if (s.corpses.length > 40) s.corpses.shift();
  emit(sim, 'enemy_killed', { x: e.x, y: e.y, kind: e.kind, angle: ang, name: e.name, id: e.id, boss: Boolean(def.boss) });
  if (e.kind === 'bounty') {
    s.bountyKilled = true;
    s.pickups.push({ id: s.nextId++, kind: 'effects', x: e.x, y: e.y });
    emit(sim, 'toast', { text: `${e.name || 'The ganger'} is dead. Take back what they took.`, tone: 'good' });
  }
  if (e.target) {
    s.targetKilled = true;
    emit(sim, 'toast', { text: def.boss ? (def.down || 'Target down. Reach an exit.') : 'Target down. Reach an exit.', tone: 'good', long: true });
  }
  if (def.cash) {
    const jit = () => sim.rng.range(-9, 9);
    s.pickups.push({ id: s.nextId++, kind: 'cash', x: e.x + jit(), y: e.y + jit(), amount: sim.rng.int(def.cash[0], def.cash[1]) });
    const md = sim.cache.mods;
    if (md.lifesteal && p.hp > 0) p.hp = Math.min(p.maxHp, p.hp + md.lifesteal);
    if (p.hp < p.maxHp && sim.rng.chance(Math.min(0.3, 0.05 * md.luck))) s.pickups.push({ id: s.nextId++, kind: 'heart', x: e.x + jit(), y: e.y + jit(), amount: 15 });
    if (sim.rng.chance(Math.min(0.1, 0.015 * md.luck))) s.pickups.push({ id: s.nextId++, kind: 'pulse', x: e.x + jit(), y: e.y + jit() });
    if (def.boss && !e.room) { const d = rollDrop(sim, 3); if (d) dropItem(sim, e.x, e.y + 34, d); }
    if (sim.rng.chance(Math.min(0.9, 0.62 * md.luck))) {
      const shells = Object.keys(p.mags).some((g) => GUNS[g].ammo === 'shells') && sim.rng.chance(0.4);
      s.pickups.push({ id: s.nextId++, kind: 'ammo', ammo: shells ? 'shells' : 'cartridges', x: e.x + jit(), y: e.y + jit(), amount: shells ? sim.rng.int(3, 5) : sim.rng.int(6, 11) });
    }
  }
  enemyGunDrop(sim, e);
  salvageMachine(sim, e);
  if (e.elite) {
    const jit = () => sim.rng.range(-14, 14);
    for (let k = 0; k < 3; k++) s.pickups.push({ id: s.nextId++, kind: 'cash', x: e.x + jit(), y: e.y + jit(), amount: sim.rng.int(4, 9) });
    if (sim.rng.chance(0.3 / (1 + 1.5 * (s.drops || 0)))) { const d = rollDrop(sim, 1.5); if (d) dropItem(sim, e.x, e.y + 30, d); }
    if (e.elite === 'volatile') {
      s.bombs.push({ id: s.nextId++, owner: 'enemy', src: { kind: e.kind, name: 'a volatile ' + def.name }, x0: e.x, y0: e.y, x: e.x, y: e.y, t: 0, flight: 0.01, fuse: 0.75, r: 92, damage: 24, landed: false });
    }
  }
  if (flaring) emit(sim, 'toast', { text: 'Scout down before the flare went up.', tone: 'good' });
  if (e.named || e.prize) markedDown(sim, e);
  if (s.boss === e.id) s.boss = null;
}

/** People who carry guns drop one now and then (GUN_DROPS): one Rook does not have, from the pool; at most `perFloor`. */
function enemyGunDrop(sim, e) {
  const s = sim.state, p = s.player, d = GUN_DROPS.drops[e.kind];
  if (!d || s.mode === 'town' || (s.gunDrops || 0) >= GUN_DROPS.perFloor) return;
  const pool = s.config.pool || [];
  const lying = (g) => s.interactables.some((i) => i.kind === 'gun' && !i.done && i.gun === g);
  const g = d.guns.find((k) => GUNS[k] && pool.includes(k) && p.mags[k] === undefined && !lying(k));
  if (!g || !sim.rng.chance(Math.min(1, d.chance * (e.elite ? GUN_DROPS.elite : 1)))) return;
  s.gunDrops = (s.gunDrops || 0) + 1;
  dropItem(sim, e.x, e.y + 26, { gun: g });
  const who = ENEMIES[e.kind].name;
  emit(sim, 'toast', { text: `${who[0].toUpperCase() + who.slice(1)} dropped a ${GUNS[g].name.toLowerCase()}. Walk over and take it.`, tone: 'good' });
}

function separate(sim) {
  const s = sim.state, p = s.player;
  const list = s.enemies;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.dead || ENEMIES[a.kind].ai === 'none') continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.dead || ENEMIES[b.kind].ai === 'none') continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 < 1e-4) continue;
      const d = Math.sqrt(d2);
      const push = (min - d) / 2;
      a.x -= (dx / d) * push; a.y -= (dy / d) * push;
      b.x += (dx / d) * push; b.y += (dy / d) * push;
      collide(sim, a);
      collide(sim, b);
    }
    const dx = a.x - p.x, dy = a.y - p.y;
    const min = a.r + p.r - 2;
    const d2 = dx * dx + dy * dy;
    if (d2 < min * min && d2 > 1e-4 && a.state !== 'dash') {
      const d = Math.sqrt(d2);
      a.x += (dx / d) * (min - d);
      a.y += (dy / d) * (min - d);
      collide(sim, a);
    }
  }
}

function updateRespawns(sim, dt) {
  const s = sim.state;
  s.respawns = s.respawns.filter((r) => {
    r.t -= dt;
    if (r.t > 0) return true;
    const e = addEnemy(sim, r.kind, r.x, r.y, {});
    e.respawn = r.respawn;
    return false;
  });
}

// ------------------------------------------------------------------ bullets and bombs

function updateBullets(sim, dt) {
  const s = sim.state;
  const keep = [];
  for (const b of s.bullets) {
    b.px = b.x;
    b.py = b.y;
    const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 8));
    let alive = true;
    for (let i = 0; i < steps; i++) {
      const nx = b.x + (b.vx * dt) / steps, ny = b.y + (b.vy * dt) / steps;
      if (bulletHits(sim, b, b.x, b.y, nx, ny)) { alive = false; break; }
      const ti = tileIdx(sim, nx, ny);
      if (ti < 0 || sim.cache.flags[ti] & BLOCKS_SHOT) {
        emit(sim, 'impact', { x: nx, y: ny, angle: Math.atan2(b.vy, b.vx), owner: b.owner });
        if (b.explode) burst(sim, b);
        else if (b.bounce > 0 && ti >= 0) {
          // work out which face was hit by trying each axis on its own
          const hx = tileIdx(sim, nx, b.y), hy = tileIdx(sim, b.x, ny);
          const bx = hx < 0 || (sim.cache.flags[hx] & BLOCKS_SHOT), by = hy < 0 || (sim.cache.flags[hy] & BLOCKS_SHOT);
          if (bx || !by) b.vx = -b.vx;
          if (by || !bx) b.vy = -b.vy;
          b.bounce -= 1;
          b.damage *= 1.2;
          b.life = Math.max(b.life, 0.5);
          b.hit = [];
          continue;
        }
        alive = false;
        break;
      }
      b.x = nx;
      b.y = ny;
    }
    b.life -= dt;
    if (alive && b.life > 0) keep.push(b);
  }
  s.bullets = keep;
}

/** A shell bursts: reuse the dynamite blast, with no fuse. */
function burst(sim, b) {
  const s = sim.state;
  s.bombs.push({ id: s.nextId++, owner: 'player', x0: b.x, y0: b.y, x: b.x, y: b.y, t: 1, flight: 0, fuse: 0, r: b.explode.r, damage: b.explode.damage, landed: true });
}

function bulletHits(sim, b, x0, y0, x1, y1) {
  const s = sim.state;
  const md = sim.cache.mods;
  const boost = md.damage * (s.dealDamage || 1) * (s.player.hp < s.player.maxHp / 2 ? md.berserk : 1);
  if (b.owner === 'player' || b.owner === 'echo') {
    for (const e of s.enemies) {
      if (e.dead || b.hit.includes(e.id) || e.hackT > 0) continue;
      if (segCircle(x0, y0, x1, y1, e.x, e.y, e.r + 3)) {
        const robot = ENEMIES[e.kind].robot;
        const ang = Math.atan2(b.vy, b.vx);
        if (e.spawnT > 0) continue;
        if (b.explode) { burst(sim, b); return true; }
        const echo = b.owner === 'echo';
        const dealt = echo ? ECHO.toEnemy * (md.archive ? RELIC_FX.archive.damage : 1) : b.damage * boost * (robot ? b.robotMul * md.robot : 1);
        if (b.owner === 'player') noteHit(sim, b, e, dealt);
        damageEnemy(sim, e, dealt, ang, b.stagger || (echo && md.echoRelay > 0));
        if (echo) echoLanded(sim, e);
        if (b.stun && robot && !e.dead && !ENEMIES[e.kind].boss) e.stunT = Math.max(e.stunT || 0, b.stun);
        if (b.chain) { // lightning jumps to the nearest enemies in reach, at 60% strength
          let from = e;
          const done = [e.id];
          for (let k = 0; k < b.chain; k++) {
            let next = null, best = b.chainRange;
            for (const o of s.enemies) {
              if (o.dead || done.includes(o.id) || ENEMIES[o.kind].ai === 'none') continue;
              const d = Math.hypot(o.x - from.x, o.y - from.y);
              if (d < best && hasLOS(sim, from.x, from.y, o.x, o.y, BLOCKS_SHOT)) { best = d; next = o; }
            }
            if (!next) break;
            emit(sim, 'arc', { x0: from.x, y0: from.y, x1: next.x, y1: next.y });
            const r2 = ENEMIES[next.kind].robot;
            damageEnemy(sim, next, b.damage * 0.6 * boost * (r2 ? b.robotMul * md.robot : 1), Math.atan2(next.y - from.y, next.x - from.x), false);
            if (b.stun && r2 && !next.dead && !ENEMIES[next.kind].boss) next.stunT = Math.max(next.stunT || 0, b.stun);
            done.push(next.id);
            from = next;
          }
        }
        if (b.pierce > 0) { b.pierce -= 1; b.hit.push(e.id); b.damage *= 0.8; continue; }
        return true;
      }
    }
  }
  if (b.owner === 'echo' && echoHitsNode(sim, b, x0, y0, x1, y1)) return true;
  if (b.owner === 'enemy' && b.src?.faction) {
    for (const o of s.enemies) {
      if (o.dead || o.spawnT > 0 || o.id === b.src.id || o.hackT > 0) continue;
      const of = ENEMIES[o.kind].faction;
      if (of === b.src.faction || of === 'none') continue;
      if (segCircle(x0, y0, x1, y1, o.x, o.y, o.r + 2)) { damageEnemy(sim, o, b.damage * 1.6, Math.atan2(b.vy, b.vx), false, b.src.id); return true; }
    }
  }
  if (b.owner === 'enemy' && s.buddy && s.buddy.downT <= 0 && segCircle(x0, y0, x1, y1, s.buddy.x, s.buddy.y, s.buddy.r)) { hurtBuddy(sim, b.damage); return true; }
  if ((b.owner === 'enemy' || b.owner === 'echo') && s.phase === 'playing') {
    const p = s.player;
    if (!(b.ground && p.jumpT > 0) && segCircle(x0, y0, x1, y1, p.x, p.y, b.big ? p.r + 4 : p.r)) {
      if (p.iframes > 0) {
        if (!b.grazed) { b.grazed = true; emit(sim, 'dodged', { x: p.x, y: p.y }); kickback(sim); }
        return false;
      }
      damagePlayer(sim, b.owner === 'echo' ? ECHO.toPlayer : b.damage, b.owner === 'echo' ? { kind: 'echo' } : b.src, Math.atan2(-b.vy, -b.vx));
      return true;
    }
  }
  return false;
}

function updateBombs(sim, dt) {
  const s = sim.state, p = s.player;
  const keep = [];
  for (const b of s.bombs) {
    b.t += dt;
    if (!b.landed && b.t >= b.flight) {
      b.landed = true;
      emit(sim, 'bomb_land', { x: b.x, y: b.y, owner: b.owner });
    }
    if (b.t < b.flight + b.fuse) { keep.push(b); continue; }
    emit(sim, 'explosion', { x: b.x, y: b.y, r: b.r, owner: b.owner });
    noise(sim, b.x, b.y, DYNAMITE.noise, b.owner === 'player' ? 'player' : 'enemy');
    s.lights.push({ x: b.x, y: b.y, kind: 'blast', r: 260, t: 0.35 });
    const falloff = (d) => 1 - 0.65 * clamp(d / b.r, 0, 1);
    if (b.owner === 'player') {
      for (const e of s.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d > b.r + e.r || !hasLOS(sim, b.x, b.y, e.x, e.y, BLOCKS_SHOT)) continue;
        damageEnemy(sim, e, b.damage * falloff(d), Math.atan2(e.y - b.y, e.x - b.x), true);
        if (!e.dead && !ENEMIES[e.kind].boss) { e.vx += ((e.x - b.x) / (d || 1)) * 260; e.vy += ((e.y - b.y) / (d || 1)) * 260; }
      }
    }
    const dp = Math.hypot(p.x - b.x, p.y - b.y);
    if (dp < b.r + p.r && hasLOS(sim, b.x, b.y, p.x, p.y, BLOCKS_SHOT)) {
      const dmg = (b.owner === 'player' ? DYNAMITE.selfDamage : b.damage) * falloff(dp);
      damagePlayer(sim, dmg, b.owner === 'player' ? { kind: 'dynamite', name: 'your own dynamite' } : b.src, Math.atan2(b.y - p.y, b.x - p.x));
    }
  }
  s.bombs = keep;
}

// ------------------------------------------------------------------ the Hollow

// ------------------------------------------------------------------ Deputy Tin
// A rebuilt company machine that follows the drifter and shoots at whatever is fighting them.
// Enemies ignore it; stray bullets and blasts can knock it offline for a while.
// speed: 7.2 m/s, past Rook's walk (5.5) and a little under the sprint (8), which TIN makes up at 1.5x once 10 m
// behind; a 1.2 m machine at the old 9.4 m/s had to blur its legs to look as if it was walking
export const BUDDY = { hp: 60, speed: 230, range: 520, damage: 7, cooldown: 0.85, offline: 14, follow: 70 };
function updateBuddy(sim, dt) {
  const s = sim.state, b = s.buddy, p = s.player;
  if (!b) return;
  b.pathAge += dt;
  if (b.downT > 0) {
    b.downT -= dt; b.moving = false;
    if (b.downT <= 0) { b.hp = BUDDY.hp; emit(sim, 'buddy_up', { x: b.x, y: b.y }); }
    return;
  }
  // heel at the drifter's left hand, out of the line of the camera and the gun
  // Pick the heel point a few times a second, not every frame: a point that moves with every twitch
  // of the aim forces a new path search each frame and makes the machine dither.
  b.goalT = (b.goalT ?? 0) - dt;
  if (b.goalT <= 0 || b.gx === undefined || Math.hypot(b.gx - p.x, b.gy - p.y) > 150) {
    b.goalT = 0.4;
    let gx = p.x + Math.cos(p.aim - Math.PI / 2) * 70 - Math.cos(p.aim) * 26, gy = p.y + Math.sin(p.aim - Math.PI / 2) * 70 - Math.sin(p.aim) * 26;
    if (navIdx(sim, gx, gy) < 0 || !hasLOS(sim, p.x, p.y, gx, gy, SOLID)) { gx = p.x - Math.cos(p.aim) * 40; gy = p.y - Math.sin(p.aim) * 40; }
    b.gx = gx; b.gy = gy;
  }
  const hx = b.gx, hy = b.gy;
  const d = Math.hypot(hx - b.x, hy - b.y);
  if (d > 1100) { // left behind: catch up out of sight
    const q = navIdx(sim, p.x, p.y);
    if (q >= 0) { b.x = p.x - Math.cos(p.aim) * 30; b.y = p.y - Math.sin(p.aim) * 30; collide(sim, b); b.path = null; }
  }
  let target = null, best = BUDDY.range;
  if (s.mode !== 'town') {
    for (const e of s.enemies) {
      if (e.dead || ENEMIES[e.kind].ai === 'none' || !HOT[e.state]) continue;
      const de = Math.hypot(e.x - b.x, e.y - b.y);
      if (de < best && hasLOS(sim, b.x, b.y, e.x, e.y, BLOCKS_SHOT)) { best = de; target = e; }
    }
  }
  // start walking when well out of place, keep walking until nearly there: no flip-flopping at the edge
  const was = b.moving;
  b.moving = false;
  if (d > BUDDY.follow * (target ? 2.2 : was ? 0.3 : 1.0)) {
    const dir = navigate(sim, b, hx, hy);
    if (dir) {
      const l = Math.hypot(dir.x, dir.y) || 1;
      const sp = BUDDY.speed * (d > 320 ? 1.5 : 1);
      moveBody(sim, b, (dir.x / l) * sp * dt, (dir.y / l) * sp * dt);
      b.moving = true;
      if (!target) b.facing = turnToward(b.facing, Math.atan2(dir.y, dir.x), dt * 9);
    }
  } else if (!target) b.facing = turnToward(b.facing, p.aim, dt * 4);
  b.cool -= dt;
  if (target) {
    const a = Math.atan2(target.y - b.y, target.x - b.x);
    b.facing = turnToward(b.facing, a, dt * 10);
    if (b.cool <= 0 && Math.abs(angleDiff(b.facing, a)) < 0.2) {
      b.cool = BUDDY.cooldown;
      const ang = a + (sim.rng.next() - 0.5) * 0.07;
      spawnBullet(sim, { x: b.x + Math.cos(ang) * 14, y: b.y + Math.sin(ang) * 14, angle: ang, speed: 1100, damage: BUDDY.damage, owner: 'player', life: BUDDY.range / 1100, kind: 'buddy' });
      emit(sim, 'buddy_shot', { x: b.x, y: b.y, angle: ang });
    }
  }
}
function hurtBuddy(sim, dmg) {
  const b = sim.state.buddy;
  if (!b || b.downT > 0) return;
  b.hp -= dmg;
  if (b.hp <= 0) { b.downT = BUDDY.offline; emit(sim, 'buddy_down', { x: b.x, y: b.y }); emit(sim, 'toast', { text: 'TIN is offline. It will reboot.', tone: 'bad' }); }
}

function updateEcho(sim, dt = 1 / 60) {
  const s = sim.state, p = s.player, E = s.echo;
  E.history.push([s.t, p.x, p.y, p.aim]);
  while (E.history.length && E.history[0][0] < s.t - ECHO.history) E.history.shift();
  const on = haunted(sim);
  if (on && !E.active) {
    E.active = true;
    E.since = s.t;
    emit(sim, 'echo_start');
    if (!E.warned) {
      E.warned = true;
      emit(sim, 'toast', { text: 'The air goes thin. Something walks where you walked, and shoots where you shot.', tone: 'bad', long: true });
    }
  } else if (!on && E.active) {
    E.active = false;
    emit(sim, 'echo_end');
  }
  const ready = E.active && s.t - E.since >= E.delay;
  E.visible = false;
  if (ready) {
    const target = s.t - E.delay;
    for (let i = E.history.length - 1; i >= 0; i--) {
      const h = E.history[i];
      if (h[0] <= target) { E.x = h[1]; E.y = h[2]; E.a = h[3]; E.visible = true; break; }
    }
  }
  if (E.visible) echoActs(sim);     // its stages: deviations, memories, interference (the section "the echo grows")
  syncPlates(sim, dt);
  const keep = [];
  for (const shot of E.shots) {
    if (shot.t <= s.t - E.delay) {
      if (ready && shot.t >= E.since) {
        spawnBullet(sim, { x: shot.x, y: shot.y, angle: shot.a, speed: 1000, damage: ECHO.toEnemy, owner: 'echo', life: 0.55, kind: 'echo' });
        emit(sim, 'echo_shot', { x: shot.x, y: shot.y, angle: shot.a });
      }
    } else if (shot.t > s.t - ECHO.history) keep.push(shot);
  }
  E.shots = keep;
}

function updateNight(sim) {
  const s = sim.state;
  if (s.noClock) return;
  const tt = clockTime(s);
  const bonus = s.config.sundownBonus ?? 0;
  const dusk = CLOCK.dusk + bonus, night = CLOCK.night + bonus;
  if (!s.warned.dusk && tt >= dusk - 40) {
    s.warned.dusk = true;
    emit(sim, 'toast', { text: 'Lockdown in under a minute. Finish up and get out.', tone: 'warn' });
    comms(sim, 'lockdown');
  }
  if (!s.warned.night && tt >= night) {
    s.warned.night = true;
    s.nextWaveT = s.t + 6;
    emit(sim, 'toast', { text: 'Lockdown. The lights go red, and something is moving.', tone: 'bad' });
    emit(sim, 'nightfall');
    s.alert = Math.max(s.alert, ALERT.gain.lockdown); alertCheck(sim);
  }
  if (s.warned.night && s.t >= s.nextWaveT) {
    s.nextWaveT = s.t + CLOCK.waveEvery;
    const alive = s.enemies.filter((e) => e.kind === 'walker' && !e.dead).length;
    const want = Math.min(CLOCK.maxWalkers - alive, 2 + Math.floor((tt - night) / 90));
    let spawned = 0;
    for (let i = 0; i < want; i++) {
      const spot = findSpawn(sim, 360, 660);
      if (!spot) continue;
      addEnemy(sim, 'walker', spot.x, spot.y);
      spawned += 1;
    }
    if (spawned) emit(sim, 'walkers', { count: spawned });
  }
}

function markExplored(sim) {
  const s = sim.state, p = s.player, L = sim.level;
  const cx = Math.floor(p.x / (TS * MACRO)), cy = Math.floor(p.y / (TS * MACRO));
  const r = darkness(sim) > 0.6 ? 2 : 4;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= L.mw || y >= L.mh) continue;
    if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1) s.explored[y * L.mw + x] = 1;
  }
}

function updateZone(sim) {
  const s = sim.state, p = s.player;
  let name = '';
  let indoor = false;
  for (const z of sim.level.zones) {
    if (p.x >= z.x0 && p.x < z.x1 && p.y >= z.y0 && p.y < z.y1) {
      // the smallest zone wins: a building inside a compound
      if (!name || z.indoor) { name = z.name; indoor = Boolean(z.indoor); }
      if (indoor) break;
    }
  }
  if (name !== s.zone) {
    s.zone = name;
    if (name) emit(sim, 'enter_zone', { name, indoor });
  }
}

function updateSight(sim, dt) {
  const s = sim.state;
  s.sightT -= dt;
  if (s.sightT > 0) return;
  s.sightT = 0.25;
  markExplored(sim);
  const R = Math.min(visionRadius(sim), 900);
  const p = s.player;
  for (const it of s.interactables) {
    if (it.seen) continue;
    if (Math.hypot(it.x - p.x, it.y - p.y) < R && hasLOS(sim, p.x, p.y, it.x, it.y)) { it.seen = true; it.known = true; }
  }
  const spy = hasGear(s, 'spyglass');
  for (const e of s.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    e.spotted = (spy && d < 1440) || (d < R && hasLOS(sim, p.x, p.y, e.x, e.y));
    if (e.spotted && (e.target || e.kind === 'bounty')) e.known = true;
    if (!e.spotted && s.blackout && sim.cache.mods.darkSight && inBlackout(s, e.x, e.y)) e.spotted = true;   // Dark-adapted optics
  }
}

function updateLights(s, dt) {
  s.lights = s.lights.filter((l) => {
    if (l.t < 0) return true;
    l.t -= dt;
    return l.t > 0;
  });
}

// ------------------------------------------------------------------ townsfolk

function updateNpcs(sim, dt) {
  const s = sim.state, p = s.player;
  for (const n of s.npcs) {
    const dp = Math.hypot(p.x - n.x, p.y - n.y);
    const near = dp < 110;
    n.moving = false;
    if (near) {
      n.facing = turnToward(n.facing, Math.atan2(p.y - n.y, p.x - n.x), 5 * dt);
    } else if (n.fixed || !n.route) {
      n.facing = turnToward(n.facing, n.baseFacing, 3 * dt);
    } else if (n.waitT > 0) {
      n.waitT -= dt;
    } else {
      const [tx, ty] = n.route[n.routeI];
      if (Math.hypot(tx - n.x, ty - n.y) < 16) {
        n.routeI = (n.routeI + 1) % n.route.length;
        n.waitT = sim.rng.range(1.5, 5);
      } else {
        n.pathAge += dt;
        const mv = navigate(sim, n, tx, ty);
        if (mv) {
          const len = Math.hypot(mv.x, mv.y) || 1;
          const sp = 58;
          n.vx += ((mv.x / len) * sp - n.vx) * Math.min(1, 8 * dt);
          n.vy += ((mv.y / len) * sp - n.vy) * Math.min(1, 8 * dt);
          n.facing = turnToward(n.facing, Math.atan2(n.vy, n.vx), 6 * dt);
          moveBody(sim, n, n.vx * dt, n.vy * dt);
          n.moving = true;
        }
      }
    }
    if (!n.moving) { n.vx = 0; n.vy = 0; }
    // do not let anyone stand inside the player
    if (dp < n.r + p.r && dp > 0.01 && !n.fixed) { n.x += ((n.x - p.x) / dp) * (n.r + p.r - dp); n.y += ((n.y - p.y) / dp) * (n.r + p.r - dp); collide(sim, n); }
  }
  for (const it of s.interactables) {
    if (it.kind !== 'talk') continue;
    const n = s.npcs.find((q) => q.id === it.npc);
    if (n) { it.x = n.x; it.y = n.y; }
  }
}

// ------------------------------------------------------------------ ending

function endExpedition(sim, outcome) {
  const s = sim.state, p = s.player;
  if (s.phase === 'ended') return;
  s.phase = 'ended';
  s.extract.active = false;
  const inMags = (ammo) => GUN_ORDER.reduce((a, g) => a + (p.mags[g] !== undefined && GUNS[g].ammo === ammo ? p.mags[g] : 0), 0);
  const cargo = cargoManifest(sim);
  // extracted: only what fits goes up the lift (the default choice; the cargo screen can change it)
  const goes = outcome === 'extracted' ? cargo.offer.filter((o) => o.take) : s.carried.loot.map((l) => ({ ...l }));
  const coin = s.coin > 1 ? [{ name: 'Loose coin, at the fence rate', value: Math.floor(s.coin / 2), bulk: 0 }] : [];
  s.report = {
    expeditionId: s.config.expeditionId,
    missionId: s.config.missionId,
    outcome,
    done: objectiveDone(s),
    carried: { loot: [...goes.map(findCopy), ...coin], items: [...s.carried.items], effects: s.carried.effects },
    cargo: { ...cargo, coin },
    secured: s.secured.map((l) => ({ ...l })),
    aftermath: Object.keys(s.sys).filter((k) => s.sys[k] === true && SYSTEMS[k]?.persist),
    systems: Object.keys(s.sys).filter((k) => s.sys[k] === true),     // every system Rook used on this floor (the Run Archive)
    warden: { level: s.warden.level, focus: s.warden.focus, stats: { ...s.warden.stats } },
    tower: { ...s.tower }, alert: Math.round(s.alert),
    floor: s.floor,
    route: s.config.route || null, floorKind: s.config.floorKind || null, storyChapter: s.config.storyChapter || null, jobId: s.config.jobId || null,
    logFound: Boolean(s.logFound), deals: s.deals || 0,
    carry: { hp: p.hp, mags: { ...p.mags }, gun: p.gun, relics: [...p.relics], pulses: p.pulses, ammo: { ...p.ammo }, bandages: p.bandages, dynamite: p.dynamite, coin: s.coin, kills: s.kills,
      spikes: p.spikes, loot: s.carried.loot.map((l) => ({ ...l })), secured: s.secured.map((l) => ({ ...l })), warden: s.warden,
      consequences: Object.fromEntries(Object.keys(s.sys).filter((k) => s.sys[k] === true && SYSTEMS[k]?.persist).map((k) => [k, true])),
      tower: { ...s.tower } },
    relics: [...p.relics], guns: Object.keys(p.mags),
    burned: s.burned,
    targetKilled: s.targetKilled,
    killedBy: outcome === 'died' ? p.lastHitBy : null,
    playerHp: p.hp,
    consumables: { cartridges: p.ammo.cartridges + inMags('cartridges'), shells: p.ammo.shells + inMags('shells'), bandages: p.bandages, dynamite: p.dynamite, spikes: p.spikes },
    kills: s.kills,
    time: Math.round(s.t),
    bountyKilled: s.bountyKilled,
    hollow: haunted(sim),
    // the echo, the floor's terminals and run events (rules.js: tripLog, the tower's memory)
    events: [...(s.lore?.fired || [])], echoSeen: Boolean(s.echo.seenFloor), synced: s.lore?.synced || 0, corrupt: s.lore?.corrupt || 0, intel: s.lore?.intel || 0,
    exitVariant: outcome === 'extracted' ? s.interactables.find((i) => i.id === s.extract.id)?.variant || null : null, lockdown: Boolean(s.warned.night),
    shortcut: shortcutReport(s),
  };
  emit(sim, 'ended', { outcome });
}

/** Leave without finishing (used by "give up" in the pause menu): counts as fleeing empty-handed. */
export function abandon(sim) {
  const s = sim.state;
  s.carried = { loot: [], items: [], effects: null };
  endExpedition(sim, 'fled');
}


// ------------------------------------------------------------------ WARDEN, cargo, the tower's systems, jack spikes, plug-in salvage

const itemBulk = (k) => ITEMS[k]?.bulk ?? (ITEMS[k]?.heavy ? 4 : 1);
/** How much Rook can take home. */
export const cargoCap = (s) => CARGO.capacity + (s.config.character.gear.includes('bandolier') ? CARGO.rig : 0) + runMods(s.player.relics).cargo;
/** What Rook is carrying: finds plus job items. Guns and relics in use weigh nothing until salvaged at the lift. */
export const cargoLoad = (s) => s.carried.loot.reduce((a, l) => a + (l.bulk ?? 1), 0) + s.carried.items.reduce((a, k) => a + itemBulk(k), 0);

/**
 * At the lift: everything that could go home (finds, and found guns and relics sold for salvage), with the
 * default choice already made: job items first, then the best value for the space, until the cargo is full.
 * The player can change the choice on the cargo screen before the run is settled.
 */
function cargoManifest(sim) {
  const s = sim.state, p = s.player, cap = cargoCap(s);
  const reserved = s.carried.items.reduce((a, k) => a + itemBulk(k), 0);
  const offer = s.carried.loot.map((l) => findCopy({ ...l, bulk: l.bulk ?? 1 }));
  for (const g of Object.keys(p.mags)) {
    if (g === START_GUN) continue;
    offer.push({ name: `Salvage: ${GUNS[g].name}`, value: CARGO.salvage.gun[GUNS[g].tier || 1], bulk: CARGO.salvage.gunBulk, salvage: true });
  }
  for (const r of p.relics.filter((k) => RELICS[k])) offer.push({ name: `Salvage: ${RELICS[r].name}`, value: CARGO.salvage.relic[RELICS[r].tier || 1], bulk: CARGO.salvage.relicBulk, salvage: true });
  let room = Math.max(0, cap - reserved);
  const order = offer.map((o, i) => i).sort((a, b) => offer[b].value / offer[b].bulk - offer[a].value / offer[a].bulk || a - b);
  for (const i of order) if (offer[i].bulk <= room) { offer[i].take = true; room -= offer[i].bulk; }
  return { capacity: cap, reserved, offer };
}

/** The plug-ins fitted on a runner (`traits`), or the one `trait` of a run from before there were slots. */
export const fittedOf = (ch) => (Array.isArray(ch?.traits) ? ch.traits.filter((t) => TRAITS[t]) : ch?.trait && TRAITS[ch.trait] ? [ch.trait] : []);
/** How many jack spikes a runner can carry: OVERRIDE.cap, and one more with the Junction tap. */
export const spikeCap = (ch) => OVERRIDE.cap + pluginMods(fittedOf(ch)).cap;
/** Give Rook jack spikes, up to the cap. Returns how many were taken. */
function gainSpikes(sim, n = 1) {
  const p = sim.state.player, room = Math.max(0, spikeCap(sim.state.config.character) - (p.spikes | 0));
  const k = Math.min(room, n);
  p.spikes = (p.spikes | 0) + k;
  return k;
}
/** A find as it travels (a carry, the cargo screen, the report): what it is, and if it is contraband or a plug-in. */
const findCopy = (l) => ({ name: l.name, value: l.value, bulk: l.bulk, ...(l.contraband ? { contraband: l.contraband } : {}), ...(l.plugin ? { plugin: l.plugin } : {}) });
/** A salvaged plug-in, as a find: it has to be carried home (or sent up a chute) and fitted by Doc on the deck. */
export const pluginFind = (id) => ({ name: `Plug-in: ${TRAITS[id].name}`, value: PLUGINS.value, bulk: PLUGINS.bulk, plugin: id });
function rollPlugin(sim) {
  const pool = pluginPool();
  let t = sim.rng.next() * pool.reduce((a, k) => a + TRAITS[k].salvage, 0);
  for (const k of pool) { t -= TRAITS[k].salvage; if (t <= 0) return k; }
  return pool[pool.length - 1];
}
/**
 * A dead Meridian machine: now and then a jack spike in its port, and more rarely a plug-in worth pulling
 * (OVERRIDE.salvage, PLUGINS.salvage: heavy machines, elites and bosses give more; the Scrapper's Strip-down doubles it).
 */
function salvageMachine(sim, e) {
  const s = sim.state, def = ENEMIES[e.kind];
  if (s.mode === 'town' || !def.robot || def.hollow || e.hackT > 0) return;
  const heavy = def.rooted || (def.hp || 0) >= 150;
  const size = def.boss ? 'boss' : e.elite ? 'elite' : heavy ? 'heavy' : 'robot';
  const mul = sim.cache.mods.strip ? RELIC_FX.strip.salvage : 1;
  const jit = () => sim.rng.range(-12, 12);
  if (sim.rng.chance(Math.min(1, OVERRIDE.salvage[size] * mul))) s.pickups.push({ id: s.nextId++, kind: 'spike', x: e.x + jit(), y: e.y + jit() });
  if (sim.rng.chance(Math.min(1, PLUGINS.salvage[size] * mul))) {
    const id = rollPlugin(sim);
    s.pickups.push({ id: s.nextId++, kind: 'plugin', plugin: id, x: e.x + jit(), y: e.y + jit() });
    emit(sim, 'plugin_drop', { x: e.x, y: e.y, plugin: id });
    emit(sim, 'toast', { text: `Something still works in the wreck: ${TRAITS[id].name}. Pick it up and get it home to Doc.`, tone: 'good' });
  }
}

/** A player shot landed: WARDEN takes notes (range band, or the companion's share). */
function noteHit(sim, b, e, dmg) {
  const s = sim.state, p = s.player, st = s.warden.stats;
  if (b.kind === 'buddy') st.companion += dmg;
  else {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    st[d < 170 ? 'close' : d < 400 ? 'mid' : 'long'] += dmg;
  }
}

/** Which of WARDEN's patterns best describes how Rook has been fighting, or null with too little to go on. */
export function wardenRead(s) {
  const st = s.warden.stats, total = st.close + st.mid + st.long + st.companion;
  const minutes = Math.max(1, s.t / 60);
  const scores = {
    close: total >= 150 ? st.close / total - 0.45 : -1,
    long: total >= 150 ? st.long / total - 0.4 : -1,
    companion: total >= 150 ? st.companion / total - 0.3 : -1,
    evasive: st.dodges >= 6 ? st.dodges / minutes / 10 - 0.4 : -1,
    pulse: st.pulses >= 2 ? 0.15 + st.pulses * 0.05 : -1,
  };
  let best = null, top = 0;
  for (const [k, v] of Object.entries(scores)) if (v > top) { top = v; best = k; }
  return best;
}

/** WARDEN updates its read before it sends anything: a wave, a sealed room. */
function wardenAdapt(sim) {
  const s = sim.state, W = s.warden;
  // with the network down WARDEN cannot see Rook, so it learns nothing on this floor
  if (networkDown(s)) {
    if (!s.wardenBlind) { s.wardenBlind = true; emit(sim, 'toast', { text: 'WARDEN // NO SIGNAL ON THIS FLOOR. It cannot learn what it cannot see.', tone: 'good' }); }
    return;
  }
  const read = wardenRead(s);
  if (!read) return;
  const changed = read !== W.focus, up = W.level < WARDEN.max;
  W.focus = read;
  if (up) W.level += 1;
  if (changed || up) {
    const P = WARDEN.patterns[read];
    emit(sim, 'toast', { text: `WARDEN // PATTERN LOGGED: ${P.line}. DEPLOYING ${P.reply.toUpperCase()}.`, tone: 'warden', long: changed });
    emit(sim, 'warden', { level: W.level, focus: read });
  }
}

/** A wrecked fabricator means fewer machines in what comes next: every other machine is not sent. */
function thinWave(sim, units) {
  if (!sim.state.sys.fabricator && !towerLow(sim.state, 'production')) return units;
  let k = 0;
  return units.filter((u) => !ENEMIES[u.kind]?.robot || (k++ % 2 === 1));
}

/** Timers for the systems: jammed reinforcements arriving late, burning wreckage, a generator's alarm. */
function updateSystems(sim, dt) {
  const s = sim.state, p = s.player, L = sim.level;
  if (s.jamT > 0) {
    s.jamT -= dt;
    if (s.jamT <= 0 && s.jammed.length) {
      // the held waves arrive together, at half strength
      for (const i of s.jammed) {
        const w = L.waves[i];
        thinWave(sim, w.units).filter((u, k) => k % 2 === 0).forEach((u) => {
          const e = addEnemy(sim, u.kind, u.x, u.y, { facing: Math.atan2(p.y - u.y, p.x - u.x), warden: true });
          e.spawnT = 0.6 + sim.rng.next() * 0.5;
          alertEnemy(sim, e, p.x, p.y, false);
          emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
        });
      }
      s.jammed = [];
      emit(sim, 'toast', { text: 'The jam is cleared. The late reinforcements are here.', tone: 'bad' });
      emit(sim, 'wave', { x: p.x, y: p.y, count: 0 });
    }
  }
  if (s.genT > 0) {
    s.genT -= dt;
    if (s.genT <= 0) {
      // the generator's alarm brings a response team to it
      const kinds = [...new Set(s.enemies.filter((e) => !ENEMIES[e.kind].boss && !ENEMIES[e.kind].rooted && ENEMIES[e.kind].ai !== 'none').map((e) => e.kind))];
      for (let k = 0; k < 4 && kinds.length; k++) {
        const kind = kinds[sim.rng.int(0, kinds.length - 1)];
        const a = sim.rng.range(0, TAU), x = s.genX + Math.cos(a) * 90, y = s.genY + Math.sin(a) * 90;
        if (navIdx(sim, x, y) < 0) continue;
        const e = addEnemy(sim, kind, x, y, { warden: true });
        e.spawnT = 0.8; alertEnemy(sim, e, p.x, p.y, false);
        emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
      }
      emit(sim, 'toast', { text: 'A response team, sent to the generator.', tone: 'bad' });
    }
  }
  // burning wreckage hurts whoever stands in it
  s.hazards = s.hazards.filter((h) => (h.t -= dt) > 0);
  for (const h of s.hazards) {
    h.tick = (h.tick ?? 0) - dt;
    if (h.tick > 0) continue;
    h.tick = 0.5;
    if (Math.hypot(p.x - h.x, p.y - h.y) < h.r && !p.air) damagePlayer(sim, h.dps * 0.5, { kind: 'fire', name: 'the fire' });
    for (const e of s.enemies) if (!e.dead && !e.hackT && Math.hypot(e.x - h.x, e.y - h.y) < h.r) damageEnemy(sim, e, h.dps * 0.5 * 1.6, Math.atan2(e.y - h.y, e.x - h.x));
  }
}

/** Using one of the tower's systems by hand (hold the use key). */
function useSystem(sim, it) {
  const s = sim.state, p = s.player;
  const toast = (text, tone = 'warn', long = true) => emit(sim, 'toast', { text, tone, long });
  if (DISRUPT.has(it.sys)) systemDisrupted(sim, it.sys);
  switch (it.sys) {
    case 'beacon': case 'conduit': case 'node': bossPartDown(sim, it, 'hand'); break;
    case 'relay': {
      s.sys.relay = true;
      shiftTower(sim, TOWER.shifts.relay);
      startBlackout(sim, 'full', it.x, it.y);
      raiseAlert(sim, ALERT.gain.system);
      for (const e of s.enemies) {
        if (e.dead || !ENEMIES[e.kind].robot || ENEMIES[e.kind].boss) continue;
        if (ENEMIES[e.kind].rooted) { e.stunT = 1e6; e.offline = true; } else e.stunT = Math.max(e.stunT || 0, 6);
      }
      // the emergency protocol: two elite units, sent straight at whoever did it
      for (let k = 0; k < 2; k++) {
        const spot = findSpawn(sim, 260, 480);
        if (!spot) continue;
        const kinds = ['enforcer', 'guard'].filter((x) => ENEMIES[x]);
        const e = addEnemy(sim, kinds[k % kinds.length], spot.x, spot.y, { forceElite: true, warden: true });
        e.spawnT = 0.8; alertEnemy(sim, e, p.x, p.y, false);
        emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
      }
      s.lights.push({ x: it.x, y: it.y, kind: 'fire', r: 110, t: 8 });
      toast('Relay down. Turrets dead, the lights with them. EMERGENCY PROTOCOL: two units inbound.');
      emit(sim, 'system', { sys: 'relay', x: it.x, y: it.y });
      break;
    }
    case 'generator': {
      s.sys.generator = true;
      shiftTower(sim, TOWER.shifts.generator);
      raiseAlert(sim, ALERT.gain.system);
      if (powerOut(s)) endBlackout(sim, 'The generator kicks in. Power back.');
      s.explored.fill(1);
      for (const x of s.interactables) if (x.kind === 'cache' || x.kind === 'infra' || x.kind === 'log') x.known = true;
      for (const e of s.enemies) if (!e.dead) e.known = true;
      s.genT = 9; s.genX = it.x; s.genY = it.y;
      noise(sim, it.x, it.y, 600, 'player');
      toast('Generator running. The floor plan is yours: every cache, every unit. The alarm is theirs: a team is coming to it.');
      emit(sim, 'system', { sys: 'generator', x: it.x, y: it.y });
      break;
    }
    case 'fabricator': {
      s.sys.fabricator = true;
      shiftTower(sim, TOWER.shifts.fabricator);
      raiseAlert(sim, ALERT.gain.system);
      s.hazards.push({ x: it.x, y: it.y, r: 140, t: 25, dps: 16 });
      s.lights.push({ x: it.x, y: it.y, kind: 'fire', r: 170, t: 25 });
      for (const e of s.enemies) if (!e.dead && ENEMIES[e.kind].robot && Math.hypot(e.x - it.x, e.y - it.y) < 220) damageEnemy(sim, e, 60, Math.atan2(e.y - it.y, e.x - it.x), true);
      noise(sim, it.x, it.y, 700, 'player');
      toast('Fabricator wrecked. No more machines from this one; half the machines in every wave to come stay home. It will burn for a while: keep clear.');
      emit(sim, 'system', { sys: 'fabricator', x: it.x, y: it.y });
      break;
    }
    case 'hatch': openHatch(sim, it); break;
    case 'junction':
      startBlackout(sim, 'full', it.x, it.y);
      noise(sim, it.x, it.y, 520, 'player');
      raiseAlert(sim, ALERT.gain.system);
      emit(sim, 'system', { sys: 'junction', x: it.x, y: it.y });
      break;
    case 'checkpoint': breachCheckpoint(sim, it, false); break;
    case 'chute': {
      const order = s.carried.loot.map((l, i) => i).sort((a, b) => s.carried.loot[b].value / (s.carried.loot[b].bulk ?? 1) - s.carried.loot[a].value / (s.carried.loot[a].bulk ?? 1) || a - b);
      let room = CARGO.chute + sim.cache.mods.chute;
      const send = new Set();
      for (const i of order) { const b = s.carried.loot[i].bulk ?? 1; if (b <= room) { send.add(i); room -= b; } }
      if (!send.size) { it.done = false; toast('Nothing to send. The chute takes finds from caches.', 'muted', false); return; }
      const sent = s.carried.loot.filter((l, i) => send.has(i));
      s.carried.loot = s.carried.loot.filter((l, i) => !send.has(i));
      s.secured.push(...sent);
      toast(`Sent home by chute: ${sent.map((l) => l.name).join(', ')} (¢${sent.reduce((a, l) => a + l.value, 0)}). Safe, whatever happens now.`, 'good');
      emit(sim, 'system', { sys: 'chute', x: it.x, y: it.y });
      break;
    }
    case 'terminal':
      // by hand: the routing board comes out, reinforcements jammed a while, and the whole floor heard it
      s.jamT = Math.max(s.jamT || 0, OVERRIDE.jamHand);
      shiftTower(sim, TOWER.shifts.terminalOverride);
      raiseAlert(sim, ALERT.gain.system);
      noise(sim, it.x, it.y, 560, 'player');
      toast(`Routing board out. Reinforcements jammed for ${OVERRIDE.jamHand} seconds, and everyone heard it come out.`, 'warn');
      emit(sim, 'system', { sys: 'terminal', x: it.x, y: it.y });
      break;
    // the floor's own terminals (the section "the echo grows")
    case 'sync': it.done = false; toast(`${FLOOR_SYSTEMS.sync.desc} It needs your echo: the Hollow high, or the shard.`, 'muted'); break;
    case 'corrupt': useCorrupt(sim, it); break;
    case 'records': useRecords(sim, it); break;
    case 'shortcut': useShortcut(sim, it); break;
    default: break;
  }
}
function openHatch(sim, it) {
  const s = sim.state;
  it.done = true;
  s.sys.hatch = true;
  shiftTower(sim, TOWER.shifts.hatch);
  raiseAlert(sim, ALERT.gain.system);
  s.interactables.push({ id: s.nextId++, kind: 'exit', variant: 'ladder', x: it.x, y: it.y, r: 70, done: false, seen: true, known: true, duration: 0 });
  noise(sim, it.x, it.y, 620, 'player');
  emit(sim, 'toast', { text: 'Hatch open: a maintenance shaft, a second way out. Everyone heard it.', tone: 'warn', long: true });
  emit(sim, 'system', { sys: 'hatch', x: it.x, y: it.y });
}

/** The compatible thing nearest the crosshair, within reach and in sight. */
function overrideTarget(sim) {
  const s = sim.state, p = s.player;
  let best = null, score = Infinity;
  const reach = sim.cache.plug.reach;     // the Junction tap: further, on tower systems
  const consider = (x, y, what) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > OVERRIDE.range * (what.it ? reach : 1)) return;
    const off = Math.abs(angleDiff(p.aim, Math.atan2(y - p.y, x - p.x)));
    if (off > OVERRIDE.cone + 30 / Math.max(30, d)) return;
    if (!hasLOS(sim, p.x, p.y, x, y, BLOCKS_SHOT)) return;
    const sc = off * 300 + d * 0.3;
    if (sc < score) { score = sc; best = what; }
  };
  for (const e of s.enemies) {
    if (e.dead || e.spawnT > 0 || e.hackT > 0) continue;
    const def = ENEMIES[e.kind];
    if (def.boss || def.ai === 'none') continue;
    if (def.robot && e.elite !== 'hardened' && !e.offline) consider(e.x, e.y, { type: def.rooted ? 'turret' : 'robot', e });
    else if (e.shield > 0) consider(e.x, e.y, { type: 'shield', e });
  }
  for (const it of s.interactables) {
    if (it.kind !== 'infra' || it.surged || it.done) continue;
    const type = overrideType(it);
    if (type) consider(it.x, it.y, { type, it });
  }
  return best;
}

/** For the HUD: what a jack spike would hit now, and whether Rook has one (`cost` is always one spike). */
export function overridePreview(sim) {
  const s = sim.state;
  if (s.mode === 'town' || s.phase !== 'playing') return null;
  const t = overrideTarget(sim);
  if (!t) return null;
  const at = t.e || t.it;
  return { type: t.type, x: at.x, y: at.y, cost: 1, ok: (s.player.spikes | 0) > 0 };
}

/**
 * The chance a spent spike pulls back out intact: the network down (TOWER.network.keep), the Skeleton key
 * (`keep`), and certain inside the Relay capacitor's window. Drawn from sim.rng only when it is not 0 or 1.
 */
export function spikeKeep(sim) {
  const s = sim.state, md = sim.cache.mods;
  if (md.relayCap && s.fx?.relay > 0) return 1;
  return 1 - (1 - (networkDown(s) ? TOWER.network.keep : 0)) * (1 - Math.min(0.9, md.keep || 0));
}

/** Override (T): jam a spike into what is under the crosshair and turn it against WARDEN. One spike, spent. */
function useOverride(sim) {
  const s = sim.state, p = s.player, md = sim.cache.mods;
  const toast = (text, tone) => emit(sim, 'toast', { text, tone });
  const t = overrideTarget(sim);
  if (!t) { toast('Nothing in your sights takes a spike. Machines, shields, terminals and plant.', 'muted'); emit(sim, 'hack_fail', {}); return; }
  if (!((p.spikes | 0) > 0)) { toast('No jack spikes left. Do it by hand, or find another way.', 'bad'); emit(sim, 'hack_fail', {}); return; }
  const keep = spikeKeep(sim);
  const kept = keep >= 1 || (keep > 0 && sim.rng.chance(keep));
  if (kept) { if (md.relayCap && s.fx?.relay > 0) s.fx.relay = 0; toast('The spike pulls back out whole. Keep it.', 'good'); }
  else p.spikes -= 1;
  const at = t.e || t.it;
  switch (t.type) {
    case 'turret': case 'robot': {
      const e = t.e;
      e.hackT = OVERRIDE.ally[t.type] * md.hackTime; e.stunT = 0; e.atk.phase = 'ready'; e.allyCd = 0.4; e.hotwired = Boolean(md.hotwire);
      toast(`${ENEMIES[e.kind].name} overridden. It works for you for ${Math.round(e.hackT)} seconds.`, 'good');
      break;
    }
    case 'shield':
      t.e.shield = 0; t.e.shieldLockT = 8;
      emit(sim, 'shield_hit', { x: t.e.x, y: t.e.y, id: t.e.id, broke: true });
      toast('Shield stripped. It stays down for a while.', 'good');
      break;
    case 'machine': {
      t.it.surged = true;
      const S = OVERRIDE.surge;
      for (const e of s.enemies) {
        if (e.dead || e.hackT > 0) continue;
        const d = Math.hypot(e.x - t.it.x, e.y - t.it.y);
        if (d > S.r) continue;
        damageEnemy(sim, e, S.damage, Math.atan2(e.y - t.it.y, e.x - t.it.x), true);
        if (!ENEMIES[e.kind].boss && e.elite !== 'hardened') e.stunT = Math.max(e.stunT || 0, S.stun);
      }
      emit(sim, 'surge', { x: t.it.x, y: t.it.y, r: S.r });
      toast('Power surge through the plant. Anything close got the voltage.', 'good');
      break;
    }
    case 'terminal':
      t.it.done = true;
      s.jamT = OVERRIDE.jam;
      shiftTower(sim, TOWER.shifts.terminalOverride);
      lowerAlert(sim, ALERT.lower.jam);
      toast(`Reinforcements jammed for ${OVERRIDE.jam} seconds. Whatever WARDEN sends in that time comes late, and thinner.`, 'good');
      break;
    case 'hatch': openHatch(sim, t.it); break;
    case 'junction': t.it.surged = true; startBlackout(sim, 'partial', t.it.x, t.it.y); break;
    case 'checkpoint': breachCheckpoint(sim, t.it, true); break;
    case 'beacon': case 'conduit': case 'node': bossPartDown(sim, t.it, 'override'); break;
    case 'shortcut': openShortcut(sim, t.it, 'override'); break;
    default: break;
  }
  if (t.it) systemDisrupted(sim, t.it.sys, kept);
  emit(sim, 'hacked', { type: t.type, id: t.e?.id ?? null, x: at.x, y: at.y, spikes: p.spikes, kept });
}

/** A hacked machine fights for Rook until the override wears off, then turns back, dazed. */
function updateHacked(sim, e, def, dt) {
  const s = sim.state;
  e.hackT -= dt;
  e.vx *= 0.8; e.vy *= 0.8;
  if (e.hackT <= 0) {
    e.hackT = 0; e.stunT = 1.2;
    emit(sim, 'hack_end', { id: e.id, x: e.x, y: e.y });
    // Hotwire: the machine burns out with the spike instead of turning back
    if (e.hotwired) { e.hotwired = false; killEnemy(sim, e, e.facing || 0); }
    return;
  }
  let target = null, best = def.sight || 420;
  for (const o of s.enemies) {
    if (o === e || o.dead || o.hackT > 0 || o.spawnT > 0 || ENEMIES[o.kind].ai === 'none') continue;
    const d = Math.hypot(o.x - e.x, o.y - e.y);
    if (d < best && hasLOS(sim, e.x, e.y, o.x, o.y, BLOCKS_SHOT)) { best = d; target = o; }
  }
  e.allyCd = (e.allyCd ?? 0) - dt;
  if (!target) return;
  const a = Math.atan2(target.y - e.y, target.x - e.x);
  e.facing = turnToward(e.facing, a, dt * 8);
  if (e.allyCd <= 0 && Math.abs(angleDiff(e.facing, a)) < 0.25) {
    e.allyCd = def.rooted ? 0.4 : 0.6;
    const w = WEAPONS[def.weapon] || {};
    const ang = a + (sim.rng.next() - 0.5) * 0.06;
    spawnBullet(sim, { x: e.x + Math.cos(ang) * 16, y: e.y + Math.sin(ang) * 16, angle: ang, speed: 1000, damage: Math.max(12, (w.damage || 8) * 1.8), owner: 'player', life: best / 1000 + 0.1, kind: 'buddy' });
    emit(sim, 'buddy_shot', { x: e.x, y: e.y, angle: ang, ally: e.id });
  }
}

// ------------------------------------------------------------------ HUD helpers

const EXIT_LABEL = { horse: 'Call the lift home', coach: 'Signal the freight tram', lift: 'Call the lift', ladder: 'Climb the vent shaft' };

export function focusPrompt(sim) {
  const s = sim.state;
  if (s.extract.active) {
    const it = s.interactables.find((i) => i.id === s.extract.id);
    return { kind: 'extracting', label: 'Press again to cancel', progress: s.extract.t / extractTime(s), x: it?.x ?? 0, y: it?.y ?? 0 };
  }
  const it = s.interactables.find((i) => i.id === s.focusId);
  if (!it) return null;
  let label;
  if (it.kind === 'cache') label = it.armory ? 'Open the weapons cache' : 'Search the cache';
  else if (it.kind === 'gun' || it.kind === 'relic') label = `Take: ${itemName(it)} (${itemBlurb(it)})`;
  else if (it.kind === 'ware') label = `Buy ${itemName(it)} for ${it.price} coin (${itemBlurb(it)})`;
  else if (it.kind === 'exit') label = EXIT_LABEL[it.variant] || 'Leave';
  else if (it.kind === 'objective') label = ITEMS[it.item]?.verb ?? 'Take';
  else if (it.kind === 'shop') label = s.config.shopVerbs?.[it.shop] ?? 'Trade';
  else if (it.kind === 'talk') label = `Talk to ${it.name}`;
  else if (it.kind === 'board') label = 'Read the job board';
  else if (it.kind === 'ride') label = 'Take the lift out';
  else if (it.kind === 'grave') label = 'Read the Wall: the Run Archive';
  else if (it.kind === 'shutter') label = `Shut. ${it.text}`;
  else if (it.kind === 'uplink') label = `Black-market uplink. Hold to take ${DEALS[it.deal]?.offer}; it costs ${DEALS[it.deal]?.cost}`;
  else if (it.kind === 'log') label = 'Download the intake record';
  else if (it.kind === 'infra') label = sysDef(it.sys)?.verb ?? 'Use';   // the tower card says the rest
  else if (it.kind === 'contact') label = `Talk to ${it.name}`;
  else label = 'Use';
  if (it.kind === 'infra' && it.sys === 'shortcut') label = it.survey ? `Survey ${SHORTCUTS[it.short]?.name.replace(/^The /, 'the ')}` : shortcutLocked(s, it) ? `SEALED: ${SHORTCUTS[it.short]?.name}` : `Open ${SHORTCUTS[it.short]?.name.replace(/^The /, 'the ')}`;
  if (it.kind === 'exit' && it.sealT > 0) label = `Sealed by containment (${Math.ceil(it.sealT)}s)`;
  if (powerLocked(s, it)) label = `LOCKED, no power: ${label}`;
  if (secretLocked(s, it)) label = `LOCKED: ${SECRETS[it.secret].label}`;
  else if (it.kind === 'cache' && it.secret) label = `Open the ${SECRETS[it.secret].label.toLowerCase()}`;
  return {
    kind: it.kind, label, hold: it.duration > 0,
    progress: s.interact.id === it.id && it.duration ? s.interact.t / it.duration : 0,
    x: it.x, y: it.y,
  };
}

export function objectiveList(sim) {
  const s = sim.state;
  const o = s.config.objective;
  if (!o) return [];
  const list = [];
  const where = o.zone ? ` (${o.zone})` : '';
  if (o.kind === 'item') list.push({ text: `${ITEMS[o.item].label}${where}`, done: s.carried.items.includes(o.item) });
  else if (o.kind === 'collect') {
    const have = s.carried.items.filter((k) => k === o.item).length;
    list.push({ text: `${ITEMS[o.item].label}s ${Math.min(have, o.count)}/${o.count}`, done: have >= o.count });
  } else if (o.kind === 'burn') list.push({ text: `${o.item === 'relay' ? 'Overload signal relays' : 'Burn survey beacons'} ${Math.min(s.burned, o.count)}/${o.count}`, done: s.burned >= o.count });
  else if (o.kind === 'kill') list.push({ text: `${o.label || 'Kill the target'}${where}`, done: s.targetKilled });
  list.push({ text: objectiveDone(s) ? 'Reach an exit' : 'Then reach an exit', done: false, dim: !objectiveDone(s) });
  const bounty = s.config.bounty;
  if (bounty && o.enemy !== 'bounty' && s.enemies.some((e) => e.kind === 'bounty') || (bounty && s.bountyKilled && o.enemy !== 'bounty')) {
    list.push({ text: `Optional: kill ${bounty.name}`, done: s.bountyKilled, optional: true });
  }
  if (s.bountyKilled) list.push({ text: 'Carry your kit home', done: Boolean(s.carried.effects), optional: o.enemy !== 'bounty' });
  for (const [id, text] of [[s.lore?.named, 'Optional: the one the terminal named'], [s.lore?.prize, 'Optional: the marked runner']]) {
    const e = id && s.enemies.find((q) => q.id === id);
    if (e) list.push({ text, done: e.dead, optional: true });
  }
  return list;
}

export function unsecuredValue(s) {
  return s.carried.loot.reduce((a, l) => a + l.value, 0) + (s.coin || 0);
}

export function bossState(sim) {
  const s = sim.state;
  if (!s.boss) return null;
  const e = s.enemies.find((q) => q.id === s.boss);
  if (!e || !HOT[e.state]) return null;
  const S = s.bossSys && s.bossSys.id === e.id && !s.bossSys.over ? s.bossSys : null, B = S ? BOSSES[S.kind] : null;
  if (!B) return { name: ENEMIES[e.kind].title || 'Target', hp: e.hp, maxHp: e.maxHp };
  const total = S.parts.length, live = bossParts(sim).length;
  const shielded = S.kind === 'overseer' && bossShielded(sim);
  const phase = (S.kind === 'overseer' && live && !shielded ? 'SHIELD OFF · NO POWER' : B.phases[Math.min(B.phases.length - 1, B.count - live)]) + (S.blind ? ' · BLIND' : '');
  return { name: B.title || ENEMIES[e.kind].title || 'Target', hp: e.hp, maxHp: e.maxHp, phase, colour: B.colour, live, total, sys: SYSTEMS[B.sys]?.label, shielded };
}

// ------------------------------------------------------------------ the living tower: readings, alert, blackout, support links
// See TOWER, ALERT and BLACKOUT in content.js. Other systems can read `s.tower` (e.g. `s.tower.hollow`) and
// call shiftTower, raiseAlert, lowerAlert and startBlackout.

const TK = TOWER.keys;
/** A floor's readings: carried down from the floor above, else the stratum's, else the defaults for the theme. */
function towerStart(config, level) {
  const theme = TOWER.themes[level.theme] || (level.dark ? TOWER.themes.mine : null) || {};
  const t = { ...TOWER.base, ...theme, ...(config.tower || {}), ...(config.carry?.tower || {}) };
  return Object.fromEntries(TK.map((k) => [k, clamp(Math.round(Number(t[k]) || 0), 0, 100)]));
}
/** No power anywhere: a full blackout. */
export const powerOut = (s) => s.blackout?.kind === 'full';
/** A reading as the rules see it: a full blackout takes power to 0. */
export function towerValue(s, k) {
  if (k === 'power' && powerOut(s)) return 0;
  return s.tower?.[k] ?? TOWER.base[k];
}
const towerLow = (s, k) => towerValue(s, k) < TOWER.low;
const towerHigh = (s, k) => towerValue(s, k) >= (k === 'hollow' ? TOWER.hollow.high : TOWER.high);
/** WARDEN's network is down: cheaper overrides, no adapting, no support links. */
export const networkDown = (s) => towerLow(s, 'network') || powerOut(s);
/** Is this spot dark: anywhere in a full blackout, inside the radius of a partial one. */
export function inBlackout(s, x, y) {
  const B = s.blackout;
  return Boolean(B) && (B.kind === 'full' || Math.hypot(x - B.x, y - B.y) < B.r);
}
const blackoutSight = (s, e) => (!s.blackout ? 1 : s.blackout.kind === 'full' ? BLACKOUT.full.sight : inBlackout(s, e.x, e.y) ? BLACKOUT.partial.sight : 1);
const towerElite = (s) => (towerHigh(s, 'security') ? TOWER.security.elite : 0) + (alertStage(s.alert || 0) >= 1 ? ALERT.elevated.elite : 0);
/** Powered loot (the weapons cache, the cargo chute) will not open in a full blackout. */
export const powerLocked = (s, it) => powerOut(s) && ((it.kind === 'cache' && it.armory) || (it.kind === 'infra' && it.sys === 'chute'));
/** How long the lift takes to answer: longer at CRITICAL. */
export const extractTime = (s) => PLAYER.extractTime * (alertStage(s.alert || 0) >= 3 ? ALERT.critical.extract : 1);

function towerBand(s, k) {
  const N = TOWER.notes[k];
  if (N.low && towerLow(s, k)) return 'low';
  if (N.high && towerHigh(s, k)) return 'high';
  return 'ok';
}
/** Change the tower's readings; crossing a threshold is announced. */
export function shiftTower(sim, delta) {
  const s = sim.state;
  if (!delta || !s.tower) return;
  const before = TK.map((k) => towerBand(s, k));
  for (const [k, v] of Object.entries(delta)) if (k in s.tower) s.tower[k] = clamp(s.tower[k] + v, 0, 100);
  TK.forEach((k, i) => {
    const b = towerBand(s, k);
    if (b === before[i]) return;
    emit(sim, 'tower', { key: k, band: b, value: towerValue(s, k) });
    emit(sim, 'toast', { text: TOWER.notes[k][b], tone: b === 'ok' ? 'muted' : 'warn' });
  });
}

/** The alert's stage: 0 LOW, 1 ELEVATED, 2 HIGH, 3 CRITICAL. */
export function alertStage(a) {
  let i = 0;
  ALERT.stages.forEach((S, k) => { if (a >= S.at) i = k; });
  return i;
}
/** Something the tower noticed. Relics can scale it (`alertMul`). */
export function raiseAlert(sim, n) {
  const s = sim.state;
  if (s.mode === 'town' || !(n > 0)) return;
  s.alert = clamp((s.alert || 0) + n * alertGain(sim), 0, 100);
  alertCheck(sim);
}
/** How hard the alert rises: the `alertMul` mod, Ghost protocol after a system is worked, Lights out in the dark. */
function alertGain(sim) {
  const s = sim.state, md = sim.cache.mods || {};
  if (md.darkGhost && inBlackout(s, s.player.x, s.player.y)) return 0;
  return (md.alertMul ?? 1) * (sim.cache.plug?.alertMul ?? 1) * (md.ghost && s.fx?.ghost > 0 ? RELIC_FX.ghost.mul : 1);
}
/** The hook for anything that calms the tower down. */
export function lowerAlert(sim, n) {
  const s = sim.state;
  if (!(n > 0)) return;
  s.alert = clamp((s.alert || 0) - n, 0, 100);
  alertCheck(sim);
}
function alertCheck(sim) {
  const s = sim.state, st = alertStage(s.alert || 0), was = s.alertStage || 0;
  if (st === was) return;
  s.alertStage = st;
  const S = ALERT.stages[st], up = st > was;
  emit(sim, 'alert_stage', { stage: st, id: S.id, name: S.name, label: S.label, up });
  emit(sim, 'toast', { text: up ? S.say : `TOWER ALERT // ${S.name}. ${S.label}.`, tone: up ? 'bad' : 'good' });
  if (up && st >= 2) converge(sim);
  if (st >= 3 && !s.squadSent) hunterSquad(sim);
}
/** HIGH: calm units walk to where Rook was last seen. */
function converge(sim) {
  const s = sim.state, p = s.player;
  const x = s.seenX ?? p.x, y = s.seenY ?? p.y;
  for (const e of s.enemies) {
    const def = ENEMIES[e.kind];
    if (e.dead || HOT[e.state] || e.state === 'dormant' || e.spawnT > 0 || e.hackT > 0 || e.foe) continue;
    if (def.ai === 'swarm' || def.ai === 'none' || def.rooted || def.boss || e.target) continue;
    e.state = 'investigate'; e.stateT = 0; e.arrivedT = 0; e.path = null;
    e.targetX = x + sim.rng.range(-40, 40); e.targetY = y + sim.rng.range(-40, 40);
    e.suspicion = Math.max(e.suspicion, 0.5);
  }
  emit(sim, 'converge', { x, y });
}
/** CRITICAL: one squad, once per floor, from whichever side holds the floor. */
function hunterSquad(sim) {
  const s = sim.state, p = s.player, kinds = ALERT.critical.squad;
  s.squadSent = true;
  const count = {};
  for (const e of s.enemies) if (!e.dead) { const f = ENEMIES[e.kind].faction; if (kinds[f]) count[f] = (count[f] || 0) + 1; }
  let fac = 'meridian', best = -1;
  for (const f of Object.keys(kinds)) if ((count[f] || 0) > best) { best = count[f] || 0; fac = f; }
  kinds[fac].forEach((kind, k) => {
    const spot = findSpawn(sim, 380, 680);
    if (!spot || !ENEMIES[kind]) return;
    const e = addEnemy(sim, kind, spot.x, spot.y, { warden: true, forceElite: k === 0 });
    e.spawnT = 0.8; e.hunter = true;
    alertEnemy(sim, e, p.x, p.y, false);
    emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
  });
  emit(sim, 'hunter_squad', { faction: fac });
}
/** HIGH: a wave arriving seals the exit nearest Rook for a few seconds. */
function sealExit(sim) {
  const s = sim.state, p = s.player;
  let best = null, bd = Infinity;
  for (const it of s.interactables) {
    if (it.kind !== 'exit' || it.done) continue;
    const d = Math.hypot(it.x - p.x, it.y - p.y);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return;
  best.sealT = ALERT.high.seal;
  if (s.extract.active && s.extract.id === best.id) { s.extract.active = false; emit(sim, 'extract_cancel', { reason: 'Containment sealed the exit. Wait it out.' }); }
  emit(sim, 'exit_sealed', { id: best.id, x: best.x, y: best.y, t: best.sealT });
  emit(sim, 'toast', { text: `CONTAINMENT. The nearest exit is sealed for ${ALERT.high.seal} seconds.`, tone: 'bad' });
}

/** What the tower adds to a wave: security and the alert send more, production more machines, the Hollow walkers. */
function towerWave(sim, units) {
  const s = sim.state;
  if (!units.length) return units;
  const out = [...units], at = units[0];
  const extra = (towerHigh(s, 'security') ? 1 : 0) + (alertStage(s.alert || 0) >= 1 ? ALERT.elevated.extra : 0);
  const pool = units.filter((u) => ENEMIES[u.kind] && !ENEMIES[u.kind].boss);
  for (let k = 0; k < extra && pool.length; k++) out.push({ ...pool[sim.rng.int(0, pool.length - 1)] });
  if (towerHigh(s, 'production')) { const m = units.find((u) => ENEMIES[u.kind]?.robot && !ENEMIES[u.kind].rooted && !ENEMIES[u.kind].boss); if (m) out.push({ ...m }); }
  if (towerHigh(s, 'hollow')) { const n = sim.rng.int(TOWER.hollow.walkers[0], TOWER.hollow.walkers[1]); for (let k = 0; k < n; k++) out.push({ kind: 'walker', x: at.x, y: at.y }); }
  // HIGH: once a floor, a Meridian wave brings WARDEN's heavy with it
  const H = ALERT.high.heavy;
  if (H && ENEMIES[H] && !s.heavySent && alertStage(s.alert || 0) >= 2 && units.some((u) => ENEMIES[u.kind]?.faction === ENEMIES[H].faction && !ENEMIES[u.kind].boss)) {
    s.heavySent = true; out.push({ kind: H, x: at.x, y: at.y });
  }
  return out;
}

/** Blackout: `partial` around (x, y), or `full` floor-wide. With the Hollow high it comes out corrupted. */
export function startBlackout(sim, kind, x, y) {
  const s = sim.state, B = BLACKOUT[kind], p = s.player;
  if (!B) return false;
  if (kind === 'partial' && powerOut(s)) return false;     // it is already dark everywhere
  const corrupt = towerHigh(s, 'hollow');
  s.blackout = { kind, t: B.time, max: B.time, x, y, r: kind === 'full' ? 0 : B.r, corrupt };
  powerMachines(sim);
  updateLinks(sim);
  emit(sim, 'blackout', { kind, x, y, r: s.blackout.r, t: B.time, corrupt });
  emit(sim, 'toast', { text: kind === 'full'
    ? `BLACKOUT. Power is out floor-wide for ${B.time} seconds: turrets dead, the network down, the mag-locks shut. You see less too.`
    : `Local blackout for ${B.time} seconds. Lights, turrets and eyes are out around the junction.`, tone: 'warn', long: true });
  if (corrupt) {
    const n = sim.rng.int(BLACKOUT.corrupt.walkers[0], BLACKOUT.corrupt.walkers[1]);
    // they climb out of the dead lines near where the power went
    for (let k = 0, tries = 0; k < n && tries < 40; tries++) {
      const a = sim.rng.range(0, TAU), d = sim.rng.range(110, 240);
      const ti = navIdx(sim, x + Math.cos(a) * d, y + Math.sin(a) * d);
      if (ti < 0) continue;
      const sx = (ti % sim.cache.w) * TS + TS / 2, sy = Math.floor(ti / sim.cache.w) * TS + TS / 2;
      const e = addEnemy(sim, 'walker', sx, sy);
      e.spawnT = 0.8;
      alertEnemy(sim, e, p.x, p.y, false);
      emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
      k++;
    }
    emit(sim, 'toast', { text: 'The dark is not empty. Something from the Hollow came up the dead lines.', tone: 'bad' });
  }
  return true;
}
export function endBlackout(sim, text) {
  const s = sim.state, B = s.blackout;
  if (!B) return;
  s.blackout = null;
  powerMachines(sim);
  updateLinks(sim);
  emit(sim, 'power_restored', { kind: B.kind, x: B.x, y: B.y });
  emit(sim, 'toast', { text: text || (towerLow(s, 'power') ? 'Power back, on emergency level. The turrets stay dark.' : 'Power restored.'), tone: 'muted' });
}
/** Rooted machines (turrets) run on the floor's power: offline with it low, or in the dark. */
function powerMachines(sim) {
  const s = sim.state, low = towerLow(s, 'power');
  for (const e of s.enemies) {
    const def = ENEMIES[e.kind];
    if (e.dead || !def.rooted || !def.robot || e.hackT > 0 || e.bossTurret) continue;   // the Overseer's turrets run on its own power
    const off = low || inBlackout(s, e.x, e.y);
    if (off && !e.offline) { e.offline = true; e.powerOff = true; e.stunT = 1e6; }
    else if (!off && e.powerOff) { e.offline = false; e.powerOff = false; e.stunT = 0; }
  }
}
/** Support units link up allies of their own side; the network, a blackout or the unit's death breaks it. */
function updateLinks(sim) {
  const s = sim.state, L = TOWER.link;
  for (const e of s.enemies) if (e.link) e.link = 0;
  if (networkDown(s)) return;
  for (const sup of s.enemies) {
    const def = ENEMIES[sup.kind];
    if (def.role !== 'support' || sup.dead || sup.spawnT > 0 || sup.hackT > 0 || sup.stunT > 0 || sup.state === 'dormant' || inBlackout(s, sup.x, sup.y)) continue;
    const near = [];
    for (const o of s.enemies) {
      const od = ENEMIES[o.kind];
      if (o === sup || o.dead || o.link || o.hackT > 0 || o.spawnT > 0 || od.role === 'support' || od.boss || od.ai === 'none' || od.faction !== def.faction) continue;
      const d = Math.hypot(o.x - sup.x, o.y - sup.y);
      if (d < L.range) near.push([d, o]);
    }
    near.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
    for (const [, o] of near.slice(0, L.max)) o.link = sup.id;
  }
}
/** The checkpoint: breached by hand (loud, security up, a service exit), or spoofed by Override (quiet, alert down). */
function breachCheckpoint(sim, it, spoof) {
  const s = sim.state;
  it.done = true;
  let n = 0;
  for (const x of s.interactables) if (x.kind === 'cache' && !x.done && !x.known) { x.known = true; n++; }
  if (spoof) {
    shiftTower(sim, TOWER.shifts.checkpointOverride);
    lowerAlert(sim, ALERT.lower.spoof);
    emit(sim, 'toast', { text: `Checkpoint spoofed. Its records are yours: ${n} more caches on the map. Security stands down a notch.`, tone: 'good', long: true });
  } else {
    shiftTower(sim, TOWER.shifts.checkpoint);
    raiseAlert(sim, ALERT.gain.system);
    noise(sim, it.x, it.y, 520, 'player');
    // floors of sealed rooms have one way out; elsewhere the checkpoint guards a service exit
    const exit = !s.rooms;
    if (exit) s.interactables.push({ id: s.nextId++, kind: 'exit', variant: 'ladder', x: it.x, y: it.y, r: 70, done: false, seen: true, known: true, duration: 0 });
    emit(sim, 'toast', { text: `Checkpoint breached: ${n} more caches on the map${exit ? ', and the service exit behind it is open' : ''}. Security tightens.`, tone: 'warn', long: true });
  }
  emit(sim, 'system', { sys: 'checkpoint', x: it.x, y: it.y, spoof });
}

/** Per step: the alert's slow rise, sealed exits, the blackout's clock, turrets and links a few times a second. */
function updateTower(sim, dt) {
  const s = sim.state;
  s.alert = clamp((s.alert || 0) + ALERT.rise * dt * alertGain(sim), 0, 100);
  for (const k of ['relay', 'ghost', 'kick']) if (s.fx[k] > 0) s.fx[k] = Math.max(0, s.fx[k] - dt);
  if (s.warned.night) s.alert = Math.max(s.alert, ALERT.gain.lockdown);   // the lockdown holds it at HIGH
  alertCheck(sim);
  for (const it of s.interactables) {
    if (!(it.sealT > 0)) continue;
    it.sealT -= dt;
    if (it.sealT <= 0) { it.sealT = 0; emit(sim, 'exit_open', { id: it.id, x: it.x, y: it.y }); }
  }
  if (s.blackout) { s.blackout.t -= dt; if (s.blackout.t <= 0) endBlackout(sim); }
  s.towerT = (s.towerT || 0) - dt;
  if (s.towerT > 0) return;
  s.towerT = 0.25;
  powerMachines(sim);
  updateLinks(sim);
}

const OVERRIDE_TYPE = { terminal: 'terminal', generator: 'machine', fabricator: 'machine', hatch: 'hatch', junction: 'junction', checkpoint: 'checkpoint', beacon: 'beacon', conduit: 'conduit', node: 'node' };
const overrideType = (it) => (it.sys === 'shortcut' ? shortcutOverride(it) : OVERRIDE_TYPE[it.sys] || null);

const POWERED = new Set(['relay', 'terminal', 'junction', 'checkpoint', 'chute', 'fabricator', 'conduit']);
const NETWORKED = new Set(['relay', 'terminal', 'junction', 'conduit']);
/** A tower object's status, in the tower's colours: connected, restricted, manual, corrupted, offline. */
export function infraStatus(sim, it) {
  const s = sim.state;
  let k = FLOOR_SYSTEMS[it.sys] ? floorStatus(s, it) : null;
  if (k) { /* the floor's own terminals */ }
  else if (it.sys === 'shortcut') k = it.done ? (it.survey ? 'offline' : 'connected') : shortcutLocked(s, it) ? 'restricted' : 'manual';
  else if (it.done || (it.surged && it.sys !== 'junction') || (POWERED.has(it.sys) && inBlackout(s, it.x, it.y))) k = 'offline';
  else if (it.sys === 'node') k = 'corrupted';
  else if (it.sys === 'beacon') k = 'restricted';
  else if (towerHigh(s, 'hollow') && it.sys !== 'chute') k = 'corrupted';
  else if (it.sys === 'checkpoint' || it.sys === 'hatch') k = 'restricted';
  else if (NETWORKED.has(it.sys) && !networkDown(s)) k = 'connected';
  else k = 'manual';
  return { id: k, ...TOWER.status[k] };
}

/** For the HUD: the tower card for what is in the sights (an override target) or what Rook stands at. */
export function towerCard(sim) {
  const s = sim.state, p = s.player;
  if (s.mode === 'town' || s.phase !== 'playing') return null;
  const t = overrideTarget(sim);
  const focus = s.interactables.find((i) => i.id === s.focusId && i.kind === 'infra' && !i.done);
  const it = t?.it || (!t ? focus : null), e = t?.e || null;
  const afford = (cost) => cost !== null && (p.spikes | 0) > 0;
  if (it) {
    const S = sysDef(it.sys) || {}, st = infraStatus(sim, it), type = !it.surged && !it.done ? overrideType(it) : null;
    const cost = type ? 1 : null;
    const sc = it.sys === 'shortcut' ? shortcutCard(s, it) : null;
    return { name: sc?.name || S.label || 'System', status: st.name, colour: st.colour, cost, ok: afford(cost), line: sc?.line || S.desc || '', use: !it.done, hold: it.duration > 0, x: it.x, y: it.y, aimed: Boolean(t) };
  }
  if (e) {
    const def = ENEMIES[e.kind], cost = 1, up = !networkDown(s);
    const k = def.hollow ? 'corrupted' : (e.link || def.robot || def.role === 'support') && up ? 'connected' : 'restricted';
    const line = def.role === 'support' && up ? `Support: links up to ${TOWER.link.max} allies; they take ${Math.round((1 - TOWER.link.armour) * 100)}% less.` : OVERRIDE.lines?.[t.type] || '';
    return { name: def.name.replace(/^./, (c) => c.toUpperCase()), status: TOWER.status[k].name, colour: TOWER.status[k].colour, cost, ok: afford(cost), line, use: false, hold: false, x: e.x, y: e.y, aimed: true };
  }
  return null;
}

/** For the HUD: the readings, the alert and its stage, the blackout, and short tags for what is in force. */
export function towerState(sim) {
  const s = sim.state, p = s.player, St = TOWER.status;
  const values = Object.fromEntries(TK.map((k) => [k, Math.round(towerValue(s, k))]));
  const tags = [];
  const B = s.blackout;
  if (B) tags.push({ text: `${B.corrupt ? 'CORRUPTED ' : ''}${B.kind === 'full' ? 'BLACKOUT' : 'LOCAL BLACKOUT'} ${Math.ceil(B.t)}s`, colour: B.corrupt ? St.corrupted.colour : '#ff4a4a' });
  if (towerLow(s, 'power') && !powerOut(s)) tags.push({ text: 'POWER LOW', colour: St.restricted.colour });
  if (networkDown(s)) tags.push({ text: 'NO NETWORK', colour: St.offline.colour });
  if (towerHigh(s, 'security')) tags.push({ text: 'SECURITY HIGH', colour: St.restricted.colour });
  if (towerLow(s, 'production')) tags.push({ text: 'PRODUCTION LOW', colour: St.manual.colour });
  else if (towerHigh(s, 'production')) tags.push({ text: 'PRODUCTION HIGH', colour: St.restricted.colour });
  if (towerHigh(s, 'hollow')) tags.push({ text: 'HOLLOW', colour: St.corrupted.colour });
  if (s.echo?.visible) tags.push({ text: `ECHO // ${ECHO_STAGES.names[echoStage(s)].toUpperCase()}`, colour: St.corrupted.colour });
  const stage = alertStage(s.alert || 0);
  return { values, alert: s.alert || 0, stage, S: ALERT.stages[stage], blackout: B, tags, dark: inBlackout(s, p.x, p.y) && !sim.cache.mods.darkSight, extractTime: extractTime(s) };
}

// ------------------------------------------------------------------ relics that change the play, and the stratum bosses' systems
// See RELIC_FX, TRAITS (plug-ins) and BOSSES in content.js. `echoRelay` is a mod flag the echo can read.

/** Systems whose use counts as disrupting the tower (Relay capacitor, Ghost protocol, the Saboteur). */
const DISRUPT = new Set(['relay', 'generator', 'fabricator', 'hatch', 'junction', 'checkpoint', 'terminal', 'beacon', 'conduit', 'node']);
/** A tower system was worked or overridden: start the timers the relics run on. */
function systemDisrupted(sim, sys, free = false) {
  const s = sim.state, md = sim.cache.mods;
  if (md.relayCap && !free) s.fx.relay = RELIC_FX.relayCap.time;
  if (md.ghost) s.fx.ghost = RELIC_FX.ghost.time;
  if (md.sabotage) {
    lowerAlert(sim, RELIC_FX.sabotage.lower);
    s.fx.sabotage = (s.fx.sabotage || 0) + 1;
    if (s.fx.sabotage % RELIC_FX.sabotage.every === 0 && gainSpikes(sim, 1)) emit(sim, 'toast', { text: 'Saboteur: a spike, pulled out of the panel on the way past.', tone: 'good' });
  }
  if (md.relayCap || md.ghost || md.sabotage) emit(sim, 'relic_fx', { what: 'disrupt', sys });
}
/** Kickback loop: a hit dodged gives the stamina back (not more than twice a second). */
function kickback(sim) {
  const s = sim.state, p = s.player;
  if (!fittedOf(s.config.character).includes('kickback') || s.mode === 'town' || s.fx.kick > 0) return;
  s.fx.kick = TRAITS.kickback.fx.every;
  p.stamina = Math.min(PLAYER.stamina, p.stamina + PLAYER.dodgeCost);
  emit(sim, 'kickback', { x: p.x, y: p.y });
}
/** A support unit died: its links drop, and with the Severance hook the linked units seize up. */
function severLinks(sim, sup) {
  const s = sim.state, linked = s.enemies.filter((o) => o.link === sup.id && !o.dead);
  for (const o of linked) o.link = 0;
  if (!sim.cache.mods.severance || !linked.length) return;
  for (const o of linked) {
    if (!ENEMIES[o.kind].boss) o.stunT = Math.max(o.stunT || 0, RELIC_FX.severance.stun);
    emit(sim, 'arc', { x0: sup.x, y0: sup.y, x1: o.x, y1: o.y });
  }
  gainSpikes(sim, RELIC_FX.severance.spikes);
  emit(sim, 'severed', { x: sup.x, y: sup.y, count: linked.length });
}
/** One of the echo's replayed shots landed: the Echo relay staggers, the Archivist makes it stick. */
function echoLanded(sim, e) {
  const md = sim.cache.mods;
  if (md.echoRelay && !e.dead && !ENEMIES[e.kind].boss) e.stunT = Math.max(e.stunT || 0, RELIC_FX.echoRelay.stun + (md.archive ? RELIC_FX.archive.stun : 0));
}
/** The echo's shots cut the Warden's Hollow nodes (Rook's own do not). */
function echoHitsNode(sim, b, x0, y0, x1, y1) {
  const S = sim.state.bossSys;
  if (!S || S.over || !BOSSES[S.kind].haunt) return false;
  for (const it of bossParts(sim)) {
    if (!segCircle(x0, y0, x1, y1, it.x, it.y, 18)) continue;
    it.hp = (it.hp ?? BOSSES[S.kind].hp) - ECHO.toEnemy * (sim.cache.mods.archive ? RELIC_FX.archive.damage : 1);
    emit(sim, 'node_hit', { x: it.x, y: it.y, id: it.id });
    if (it.hp <= 0) bossPartDown(sim, it, 'echo');
    return true;
  }
  return false;
}
/** The Overseer's turrets in a blackout: blind, and firing at nothing in particular. */
function wildTurret(sim, e, def, dt) {
  e.wildT = (e.wildT ?? 0) - dt;
  if (e.wildT > 0) return;
  e.wildT = BOSSES.overseer.wild;
  const w = WEAPONS[def.weapon] || WEAPONS.e_rifle;
  const a = sim.rng.range(0, TAU);
  e.facing = a;
  for (let k = -1; k <= 1; k++) fireEnemyBullet(sim, e, w, a + k * 0.25);
  emit(sim, 'enemy_shot', { x: e.x, y: e.y, angle: a, weapon: w.kind, id: e.id });
}

/** The boss's system parts that are still working. */
function bossParts(sim) {
  const S = sim.state.bossSys;
  if (!S) return [];
  return sim.state.interactables.filter((it) => S.parts.includes(it.id) && !it.done);
}
/** The Overseer's shield holds while a conduit is live and powered. */
function bossShielded(sim) {
  const s = sim.state;
  return bossParts(sim).some((it) => !inBlackout(s, it.x, it.y));
}
/** What the boss's system does to the damage it takes. */
function bossDamageMul(sim, e) {
  const s = sim.state, S = s.bossSys, B = BOSSES[S.kind];
  if (S.over) return 1;
  if (S.kind === 'overseer' && bossShielded(sim)) {
    if (s.t - (S.shieldFxT ?? -9) > 0.25) { S.shieldFxT = s.t; emit(sim, 'shield_hit', { x: e.x, y: e.y, id: e.id, broke: false, boss: true }); }
    return B.shield;
  }
  if (S.kind === 'brute' && e.stunT > 0 && S.down > 0) return B.stunned;
  if (S.kind === 'warden' && !bossParts(sim).length) return B.exposed;
  return 1;
}
/** The boss room seals: find the boss and its system, and say what to do about it. */
function bossStart(sim, room) {
  const s = sim.state;
  const e = s.enemies.find((q) => !q.dead && q.room === room.id && q.target && BOSSES[q.kind]);
  if (!e) return;
  const B = BOSSES[e.kind];
  const inside = (it) => it.x >= room.x0 && it.x <= room.x1 && it.y >= room.y0 && it.y <= room.y1;
  const parts = s.interactables.filter((it) => it.kind === 'infra' && it.sys === B.sys && inside(it)).map((it) => it.id);
  s.boss = e.id;
  s.bossSys = { kind: e.kind, id: e.id, room: room.id, parts, down: parts.filter((id) => s.interactables.find((i) => i.id === id)?.done).length, callT: B.call ? B.call.every * 0.6 : 0, tetherT: 0, blind: false, haunt: Boolean(B.haunt), over: false };
  shortcutBossStart(sim, e, s.bossSys);
  for (const id of parts) { const it = s.interactables.find((i) => i.id === id); it.known = it.seen = true; if (B.hp) it.hp = B.hp; }
  emit(sim, 'boss_system', { kind: e.kind, sys: B.sys, count: parts.length, phase: 0 });
  emit(sim, 'toast', { text: B.lines.start, tone: 'warden', long: true });
}
/** Per step during a boss fight: the beacon's calls, the blackout's blindness, the nodes' healing, the tethers. */
function updateBoss(sim, dt) {
  const s = sim.state, S = s.bossSys;
  if (!S || S.over) return;
  const e = s.enemies.find((q) => q.id === S.id && !q.dead);
  if (!e) { bossEnd(sim); return; }
  if (e.spawnT > 0) return;
  const B = BOSSES[S.kind], live = bossParts(sim), p = s.player;
  if (S.kind === 'brute' && live.length) {
    S.callT -= dt;
    if (S.callT <= 0) {
      S.callT = B.call.every;
      const at = live[0];
      for (let k = 0, tries = 0; k < B.call.n && tries < 30; tries++) {
        const a = sim.rng.range(0, TAU), d = sim.rng.range(60, 150);
        const ti = navIdx(sim, at.x + Math.cos(a) * d, at.y + Math.sin(a) * d);
        if (ti < 0) continue;
        const q = addEnemy(sim, B.call.kinds[k % B.call.kinds.length], (ti % sim.cache.w) * TS + TS / 2, Math.floor(ti / sim.cache.w) * TS + TS / 2, { noElite: true });
        q.room = S.room; q.spawnT = 0.8;
        alertEnemy(sim, q, p.x, p.y, false);
        emit(sim, 'beam_in', { x: q.x, y: q.y, id: q.id });
        k++;
      }
      raiseAlert(sim, B.call.alert);
      s.lights.push({ x: at.x, y: at.y, kind: 'flare', r: 320, t: 3 });
      emit(sim, 'flare', { x: at.x, y: at.y, boss: true });
      emit(sim, 'toast', { text: 'The beacon flares. More Saints come over the barricade.', tone: 'bad' });
    }
  }
  if (S.kind === 'overseer') {
    const blind = inBlackout(s, e.x, e.y);
    if (blind !== S.blind) {
      S.blind = blind;
      e.blindAim = blind ? B.blind : 0;
      emit(sim, 'boss_system', { kind: S.kind, blind, phase: S.down });
      if (blind) emit(sim, 'toast', { text: B.lines.blind, tone: 'warn' });
    }
  }
  if (S.kind === 'warden' && live.length) {
    e.hp = Math.min(e.maxHp, e.hp + B.heal * live.length * dt);
    S.hollowT = (S.hollowT ?? 0) + dt;
    if (S.hollowT >= 1) { S.hollowT -= 1; shiftTower(sim, { hollow: B.hollow * live.length }); }
  }
  // the tethers, drawn as lightning from each live part to the boss a few times a second
  S.tetherT -= dt;
  if (S.tetherT <= 0) {
    S.tetherT = 0.4;
    for (const it of live) if (!inBlackout(s, it.x, it.y)) emit(sim, 'tether', { x0: it.x, y0: it.y, x1: e.x, y1: e.y, colour: B.colour, kind: S.kind });
  }
}
/** One of the boss's parts is broken (by hand, by Override, by the echo): the fight changes phase. */
function bossPartDown(sim, it, how) {
  const s = sim.state, S = s.bossSys;
  it.done = true;
  emit(sim, 'system', { sys: it.sys, x: it.x, y: it.y, how });
  if (!S || S.over || !S.parts.includes(it.id)) return;
  const B = BOSSES[S.kind];
  S.down += 1;
  const e = s.enemies.find((q) => q.id === S.id && !q.dead);
  const live = bossParts(sim).length;
  if (e && S.kind === 'brute') { e.frenzy = B.frenzy; e.wallStun = B.stun; }
  if (e && S.kind === 'warden') { e.stunT = Math.max(e.stunT || 0, B.stagger); e.atk.phase = 'cooldown'; e.atk.t = 0.6; emit(sim, 'staggered', { id: e.id, x: e.x, y: e.y }); }
  if (S.kind === 'overseer' && !live && e) emit(sim, 'shield_hit', { x: e.x, y: e.y, id: e.id, broke: true, boss: true });
  emit(sim, 'boss_phase', { phase: S.down, kind: S.kind, x: it.x, y: it.y, label: B.phases[Math.min(B.phases.length - 1, B.count - live)], free: !live });
  emit(sim, 'toast', { text: B.lines.down[Math.min(B.lines.down.length - 1, S.down - 1)], tone: 'good', long: !live });
}
/** The boss is down: its system dies with it. */
function bossEnd(sim) {
  const s = sim.state, S = s.bossSys;
  S.over = true; S.haunt = false;
  for (const it of bossParts(sim)) it.done = true;
  for (const e of s.enemies) if (!e.dead && e.bossTurret) killEnemy(sim, e, 0);
  emit(sim, 'boss_system', { kind: S.kind, over: true });
}

// ------------------------------------------------------------------ the echo grows; the floor's own terminals, run events, secrets
// See ECHO_STAGES, FLOOR_SYSTEMS, CORRUPT_LINES, SECRETS, RUN_EVENTS and MEMORY in content.js. rules.js passes
// `config.echo.stage` (from the campaign), `config.memory` (the stratum's) and `config.route.events` (this trip's).
// All of it lives in `s.lore` and `s.echo`, plain JSON, and draws only on sim.rng.

/** A tower system, or one of the floor's own terminals (sync plates, corrupted and records terminals). */
export const sysDef = (k) => SYSTEMS[k] || FLOOR_SYSTEMS[k] || (k === 'shortcut' ? SHORTCUT_RULES.sys : null);
const pickOf = (sim, list) => list[sim.rng.int(0, list.length - 1)];
const memOf = (s) => s.config.memory || [];
const hollowMemory = (s) => memOf(s).filter((m) => m === 'hollow_device').length >= MEMORY.hollowAt;
const loreStart = () => ({ plan: [], fired: [], corrupt: 0, records: 0, synced: 0, codes: [], lines: [], recs: [], named: 0, prize: 0, intel: 0 });
/** The echo's stage on this floor (1 to 4). */
export const echoStage = (s) => clamp(s.echo?.stage || 1, 1, 4);

/** A clear, reachable spot at least `minD` from the lift, away from everything else on the floor and out of doorways. */
function clearSpot(sim, flood, minD, room = 2, away = 150) {
  const s = sim.state, L = sim.level, { w, h, nav } = sim.cache;
  for (let i = 0; i < 300; i++) {
    const tx = sim.rng.int(room + 1, w - room - 2), ty = sim.rng.int(room + 1, h - room - 2), ti = ty * w + tx;
    if (!nav[ti] || flood[ti] < 0) continue;
    let ok = true;
    for (let dy = -room; dy <= room && ok; dy++) for (let dx = -room; dx <= room; dx++) if (!nav[ti + dy * w + dx]) { ok = false; break; }
    if (!ok) continue;
    if (L.rooms && L.rooms.some((r) => r.seal.some(([x0, y0, x1, y1]) => tx >= x0 - 3 && tx <= x1 + 3 && ty >= y0 - 3 && ty <= y1 + 3))) continue;
    const x = tx * TS + TS / 2, y = ty * TS + TS / 2;
    if (Math.hypot(x - L.start.x, y - L.start.y) < minD) continue;
    if (s.interactables.some((o) => Math.hypot(o.x - x, o.y - y) < away)) continue;
    return { x, y };
  }
  return null;
}
function addFloorSystem(sim, sys, at, extra = {}) {
  const s = sim.state;
  const it = { id: s.nextId++, kind: 'infra', sys, x: at.x, y: at.y, done: false, seen: false, known: false, duration: sysDef(sys)?.duration ?? 0.6, r: 64, ...extra };
  s.interactables.push(it);
  return it;
}
/** An unopened cache nobody has pointed out yet; the farthest from Rook if `far`. */
function freeCache(s, far = false) {
  const p = s.player;
  const list = s.interactables.filter((i) => i.kind === 'cache' && !i.done && !i.armory && !i.secret && !i.known);
  if (!far || !list.length) return list[0] || null;
  return list.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) > Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
}

/**
 * A floor's own dressing, after the generator has built it: records and corrupted terminals, sync plates
 * where the echo is likely, a secret or two, the cache the echo remembers, and what the stratum remembers.
 */
function dressFloor(sim) {
  const s = sim.state, cfg = s.config, L = sim.level;
  s.lore = loreStart();
  const flood = floodFrom(L, sim.cache.nav, L.start.x, L.start.y);
  const mem = memOf(s), first = !cfg.carry, hollow = towerValue(s, 'hollow');
  // the stratum remembers what Rook did to it
  if (first && mem.includes('relay_destroyed')) s.tower.security = clamp(s.tower.security + MEMORY.relay.security, 0, 100);
  if (first && mem.includes('lockdown_escaped')) { s.alert = Math.max(s.alert, MEMORY.lockdown.alert); s.alertStage = alertStage(s.alert); }
  if (mem.includes('production_disabled')) {
    for (const f of s.interactables.filter((i) => i.kind === 'infra' && i.sys === 'fabricator')) {
      const ti = navIdx(sim, f.x + 40, f.y + 36);
      if (ti >= 0 && ENEMIES.grunt) addEnemy(sim, 'grunt', (ti % sim.cache.w) * TS + TS / 2, Math.floor(ti / sim.cache.w) * TS + TS / 2, { noElite: true }).guard = true;
    }
    if (!s.rooms && !s.interactables.some((i) => i.kind === 'infra' && i.sys === 'hatch')) { const at = clearSpot(sim, flood, 300); if (at) addFloorSystem(sim, 'hatch', at); }
  }
  // a records terminal on most floors; always one after a relay job here, to say what changed
  if (mem.includes('relay_destroyed') || sim.rng.chance(0.7)) { const at = clearSpot(sim, flood, 240, 1); if (at) addFloorSystem(sim, 'records', at); }
  // corrupted terminals: more where the Hollow is high, and where it keeps coming back
  const nCor = (hollow >= TOWER.hollow.high ? 2 : hollow >= 30 ? 1 : sim.rng.chance(0.3) ? 1 : 0) + (hollowMemory(s) ? 1 : 0);
  const effects = sim.rng.shuffle(FLOOR_TERMINALS.corrupt.effects);
  for (let k = 0; k < nCor; k++) { const at = clearSpot(sim, flood, 260, 1, 140); if (at) addFloorSystem(sim, 'corrupt', at, { effect: effects[k % effects.length] }); }
  // sync plates, where the echo is likely to walk
  const echoLikely = L.theme === 'hollow' || hollow >= 44 || cfg.objective?.item === 'shard' || hollowMemory(s);
  const sync = echoLikely && sim.rng.chance(0.85) ? placeSync(sim, flood) : null;
  // secrets: an ordinary cache made into a locked one
  const lockUp = (kind, near) => {
    const pool = s.interactables.filter((i) => i.kind === 'cache' && !i.armory && !i.secret && !i.done);
    if (!pool.length) return null;
    // near the plates for the sealed vault; otherwise the farthest from the lift, off the obvious path
    const at = near || L.start, sign = near ? 1 : -1;
    const c = pool.reduce((a, b) => (sign * (Math.hypot(b.x - at.x, b.y - at.y) - Math.hypot(a.x - at.x, a.y - at.y)) < 0 ? b : a));
    c.secret = kind; c.tier = 2;
    c.loot = [...(c.loot || []), { name: 'Restricted stock', value: sim.rng.int(24, 40) }];
    return c;
  };
  for (const t of s.interactables.filter((i) => i.sys === 'corrupt' && i.effect === 'code')) if (!lockUp('code')) t.effect = 'reveal';
  if (sync?.reward === 'sealed' && !lockUp('sealed', { x: sync.bx, y: sync.by })) sync.reward = 'cache';
  if (!L.dark && s.interactables.some((i) => i.kind === 'infra' && (i.sys === 'junction' || i.sys === 'relay')) && sim.rng.chance(0.5)) lockUp('power');
  // the cache the echo remembers
  if (echoStage(s) >= 3) { const c = s.interactables.filter((i) => i.kind === 'cache' && !i.armory && !i.secret); if (c.length) pickOf(sim, c).remembered = true; }
}
function placeSync(sim, flood) {
  const s = sim.state, T = FLOOR_TERMINALS.sync, { nav } = sim.cache;
  for (let tries = 0; tries < 10; tries++) {
    const a = clearSpot(sim, flood, 300, 2, 180);
    if (!a) return null;
    const a0 = sim.rng.range(0, TAU);
    for (let k = 0; k < 8; k++) {
      const ang = a0 + (k / 8) * TAU, bx = a.x + Math.cos(ang) * T.gap, by = a.y + Math.sin(ang) * T.gap, ti = tileIdx(sim, bx, by);
      if (ti < 0 || !nav[ti] || flood[ti] < 0 || !bodyLineClear(sim, a.x, a.y, bx, by, 14)) continue;
      if (s.interactables.some((o) => Math.hypot(o.x - bx, o.y - by) < 90)) continue;
      const rewards = T.rewards.filter((r) => r !== 'exit' || !s.rooms);
      return addFloorSystem(sim, 'sync', a, { bx, by, reward: pickOf(sim, rewards), syncT: 0 });
    }
  }
  return null;
}

/** Put every cache and system on the map (secret ones too, if `secret`). Returns how many were new. */
function revealFloor(sim, secret = true) {
  let n = 0;
  for (const x of sim.state.interactables) {
    if (x.done || x.known || !(x.kind === 'cache' || x.kind === 'infra' || x.kind === 'log')) continue;
    if (x.secret && !secret) continue;
    x.known = true; x.seen = true; n++;
  }
  return n;
}
function nextLine(sim, list, used) {
  const free = list.map((_, i) => i).filter((i) => !used.includes(i));
  const i = free.length ? pickOf(sim, free) : sim.rng.int(0, list.length - 1);
  used.push(i);
  return list[i];
}

/** Why a secret cache will not open yet (null once it will): the power on, no code, the plates not synced. */
export function secretLocked(s, it) {
  if (it.kind !== 'cache' || !it.secret || !SECRETS[it.secret]) return null;
  if (it.secret === 'power' && (powerOut(s) || inBlackout(s, it.x, it.y))) return null;
  if (it.secret === 'code' && s.lore?.codes.includes(it.id)) return null;
  return SECRETS[it.secret].lock;
}

// ---- the echo's stages

/** What the echo does beyond replaying Rook, by stage: deviate (2), remember (3), interfere (4). */
function echoActs(sim) {
  const s = sim.state, E = s.echo, st = echoStage(s), S = ECHO_STAGES;
  E.seenFloor = true;
  E.mem ||= [];
  if (E.dev) {
    if (s.t < E.dev.until) { if (E.dev.hold) { E.x = E.dev.x; E.y = E.dev.y; } E.a = E.dev.a; return; }
    E.dev = null;
  }
  if (st >= 3 && echoRemembers(sim)) return;
  if (st >= 2) {
    if (!E.devT) E.devT = s.t + sim.rng.range(S.deviate.every[0], S.deviate.every[1]);
    else if (s.t >= E.devT) { E.devT = s.t + sim.rng.range(S.deviate.every[0], S.deviate.every[1]); echoDeviates(sim); if (E.dev) return; }
  }
  if (st >= 4 && (E.ints || 0) < S.interfere.max) {
    if (!E.intT) E.intT = s.t + sim.rng.range(S.interfere.every[0], S.interfere.every[1]);
    else if (s.t >= E.intT) E.intT = s.t + (echoInterferes(sim) ? sim.rng.range(S.interfere.every[0], S.interfere.every[1]) : 3);
  }
}
function echoDeviates(sim) {
  const s = sim.state, E = s.echo, D = ECHO_STAGES.deviate;
  let foe = null, best = D.shotRange;
  for (const e of s.enemies) {
    if (e.dead || e.spawnT > 0 || e.hackT > 0 || ENEMIES[e.kind].ai === 'none') continue;
    const d = Math.hypot(e.x - E.x, e.y - E.y);
    if (d < best && hasLOS(sim, E.x, E.y, e.x, e.y, BLOCKS_SHOT)) { best = d; foe = e; }
  }
  const kind = pickOf(sim, foe ? ['pause', 'look', 'shoot', 'shoot'] : ['pause', 'look']);
  let a = E.a;
  if (kind === 'shoot') {
    a = Math.atan2(foe.y - E.y, foe.x - E.x);
    spawnBullet(sim, { x: E.x + Math.cos(a) * 14, y: E.y + Math.sin(a) * 14, angle: a, speed: 1000, damage: ECHO.toEnemy, owner: 'echo', life: best / 1000 + 0.1, kind: 'echo' });
    emit(sim, 'echo_shot', { x: E.x, y: E.y, angle: a });
  } else if (kind === 'look') {
    let it = null, bd = 420;
    for (const o of s.interactables) { const d = Math.hypot(o.x - E.x, o.y - E.y); if (!o.done && d < bd && d > 20) { bd = d; it = o; } }
    const at = it || foe;
    a = at ? Math.atan2(at.y - E.y, at.x - E.x) : E.a + Math.PI;
  }
  E.dev = { kind, hold: kind !== 'look', x: E.x, y: E.y, a, until: s.t + D.time };
  emit(sim, 'echo_deviate', { kind, x: E.x, y: E.y });
  if (!E.devSaid) { E.devSaid = true; emit(sim, 'toast', { text: ECHO_LINES.deviate[kind === 'pause' ? 0 : kind === 'look' ? 1 : 2], tone: 'story' }); }
}
function echoRemembers(sim) {
  const s = sim.state, E = s.echo, M = ECHO_STAGES.memory;
  for (const it of s.interactables) {
    const cat = it.kind === 'log' ? 'log' : it.kind === 'cache' && it.remembered && !it.done ? 'cache' : it.kind === 'infra' && (it.sys === 'corrupt' || it.sys === 'sync') ? it.sys : null;
    if (!cat || E.mem.includes(it.id) || Math.hypot(it.x - E.x, it.y - E.y) > M.range) continue;
    E.mem.push(it.id);
    it.known = true; it.seen = true;
    if (cat === 'cache') it.tier = Math.max(it.tier, 1);
    E.dev = { kind: 'memory', hold: true, x: E.x, y: E.y, a: Math.atan2(it.y - E.y, it.x - E.x), until: s.t + M.time };
    emit(sim, 'echo_memory', { x: it.x, y: it.y, id: it.id, cat });
    emit(sim, 'toast', { text: pickOf(sim, ECHO_LINES.memory[cat]), tone: 'story', long: true });
    return true;
  }
  return false;
}
function echoInterferes(sim) {
  const s = sim.state, E = s.echo, I = ECHO_STAGES.interfere;
  let best = null, bd = I.range;
  const consider = (what, x, y, o) => { const d = Math.hypot(x - E.x, y - E.y); if (d < bd) { bd = d; best = { what, o }; } };
  for (const it of s.interactables) {
    if (it.done) continue;
    if (it.kind === 'infra' && (it.sys === 'hatch' || it.sys === 'terminal')) consider(it.sys, it.x, it.y, it);
    else if (it.kind === 'cache' && !it.known) consider('cache', it.x, it.y, it);
  }
  for (const e of s.enemies) {
    const def = ENEMIES[e.kind];
    if (!e.dead && def.rooted && def.robot && !def.boss && !(e.hackT > 0) && !e.offline) consider('turret', e.x, e.y, e);
  }
  if (!best) return false;
  const o = best.o;
  if (best.what === 'hatch') openHatch(sim, o);
  else if (best.what === 'terminal') { o.done = true; s.jamT = Math.max(s.jamT || 0, OVERRIDE.jam); }
  else if (best.what === 'turret') { o.hackT = I.turret; o.stunT = 0; o.atk.phase = 'ready'; o.allyCd = 0.4; emit(sim, 'hacked', { type: 'turret', id: o.id, x: o.x, y: o.y }); }
  else { o.known = true; o.seen = true; if (o.secret === 'sealed') o.secret = null; }
  E.ints = (E.ints || 0) + 1;
  E.dev = { kind: 'interfere', hold: true, x: E.x, y: E.y, a: Math.atan2(o.y - E.y, o.x - E.x), until: s.t + 1.6 };
  emit(sim, 'echo_interfere', { what: best.what, x: o.x, y: o.y, ex: E.x, ey: E.y });
  emit(sim, 'toast', { text: ECHO_LINES.interfere[best.what], tone: 'story', long: true });
  return true;
}

// ---- sync plates: Rook on one, the echo (Rook a moment ago) on the other

function syncPlates(sim, dt) {
  const s = sim.state, p = s.player, E = s.echo, T = FLOOR_TERMINALS.sync;
  for (const it of s.interactables) {
    if (it.kind !== 'infra' || it.sys !== 'sync' || it.done) continue;
    const onA = Math.hypot(p.x - it.x, p.y - it.y) < T.r, onB = Math.hypot(p.x - it.bx, p.y - it.by) < T.r;
    if (!onA && !onB) { it.syncT = 0; continue; }
    const eA = E.visible && Math.hypot(E.x - it.x, E.y - it.y) < T.r, eB = E.visible && Math.hypot(E.x - it.bx, E.y - it.by) < T.r;
    if ((onA && eB) || (onB && eA)) {
      it.syncT = (it.syncT || 0) + dt;
      if (it.syncT >= T.hold) completeSync(sim, it);
    } else {
      it.syncT = 0;
      if (!E.active && !it.hinted) { it.hinted = true; emit(sim, 'toast', { text: 'The plate is dead under your feet. It needs two of you: raise the Hollow, or carry the shard.', tone: 'muted' }); }
    }
  }
}
function completeSync(sim, it) {
  const s = sim.state;
  it.done = true;
  s.lore.synced += 1;
  let reward = it.reward, text;
  const vault = s.interactables.find((i) => i.secret === 'sealed' && !i.done);
  if (reward === 'sealed' && !vault) reward = 'cache';
  const hidden = reward === 'cache' ? freeCache(s, false) : null;
  if (reward === 'cache' && !hidden) reward = 'archive';
  if (reward === 'sealed') { vault.secret = null; vault.known = vault.seen = true; text = `${SECRETS.sealed.open} It is on your map.`; }
  else if (reward === 'cache') { hidden.tier = 2; hidden.known = hidden.seen = true; text = 'A cache that was on no manifest shows up on your map. Its lock already knows you.'; }
  else if (reward === 'exit') {
    s.interactables.push({ id: s.nextId++, kind: 'exit', variant: 'ladder', x: it.bx, y: it.by, r: 70, done: false, seen: true, known: true, duration: 0 });
    text = 'A service shaft unseals under the second plate: another way out.';
  } else if (!s.logFound) { s.logFound = true; text = 'A restricted archive opens to the two of you: an intake record. Get it home and it goes in your journal.'; }
  else {
    const pool = s.config.contraband?.pool?.length ? s.config.contraband.pool : ['memory'];
    const id = pickOf(sim, pool), d = CONTRABAND[id];
    s.carried.loot.push({ name: d.name, value: d.sell, bulk: d.bulk, contraband: id });
    text = `A restricted archive opens to the two of you. Inside: ${d.name}.`;
  }
  emit(sim, 'sync', { x: it.x, y: it.y, bx: it.bx, by: it.by, reward });
  emit(sim, 'toast', { text: `SYNC. The circuit closes. ${text}`, tone: 'good', long: true });
}

// ---- corrupted and records terminals

function useCorrupt(sim, it) {
  const s = sim.state, C = FLOOR_TERMINALS.corrupt, p = s.player;
  s.lore.corrupt += 1;
  emit(sim, 'toast', { text: nextLine(sim, CORRUPT_LINES, s.lore.lines), tone: 'story', long: true });
  shiftTower(sim, { hollow: C.hollow });
  let effect = it.effect, text;
  const lock = s.interactables.find((i) => i.secret === 'code' && !i.done);
  const foes = s.enemies.filter((e) => !e.dead && !e.target && !e.named && !e.prize && !ENEMIES[e.kind].boss && ENEMIES[e.kind].ai !== 'none' && !ENEMIES[e.kind].rooted);
  if ((effect === 'code' && !lock) || (effect === 'bonus' && !foes.length)) effect = 'reveal';
  if (effect === 'code') { s.lore.codes.push(lock.id); lock.known = lock.seen = true; text = 'Under the noise, a string of digits. They fit the code-locked locker, now on your map.'; }
  else if (effect === 'bonus') {
    const e = foes.reduce((a, b) => (Math.hypot(b.x - it.x, b.y - it.y) > Math.hypot(a.x - it.x, a.y - it.y) ? b : a));
    e.named = true; e.known = true; s.lore.named = e.id;
    text = 'It names one of them, and marks it. Put that one down and the Hollow pays you for it.';
  } else if (effect === 'summon') {
    const n = sim.rng.int(C.walkers[0], C.walkers[1]);
    for (let k = 0, tries = 0; k < n && tries < 40; tries++) {
      const a = sim.rng.range(0, TAU), d = sim.rng.range(120, 240);
      const ti = navIdx(sim, it.x + Math.cos(a) * d, it.y + Math.sin(a) * d);
      if (ti < 0) continue;
      const e = addEnemy(sim, 'walker', (ti % sim.cache.w) * TS + TS / 2, Math.floor(ti / sim.cache.w) * TS + TS / 2);
      e.spawnT = 0.8; alertEnemy(sim, e, p.x, p.y, false);
      emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
      k++;
    }
    gainSpikes(sim, C.spikes);
    text = 'Something answered from the lines, and climbed up them. It left a spike in the port, still warm.';
  } else text = `It draws you the floor in the wrong colours: ${revealFloor(sim)} things marked on your map.`;
  emit(sim, 'corrupt', { x: it.x, y: it.y, effect });
  emit(sim, 'toast', { text, tone: effect === 'summon' ? 'bad' : 'good', long: true });
}
function useRecords(sim, it) {
  const s = sim.state;
  s.lore.records += 1;
  const relay = memOf(s).includes('relay_destroyed') && !s.lore.relayRead;
  if (relay) s.lore.relayRead = true;
  emit(sim, 'toast', { text: relay ? RECORDS_RELAY : nextLine(sim, RECORDS_LINES, s.lore.recs), tone: 'story', long: true });
  // what the systems nearby are wired to
  const near = s.interactables.filter((x) => x.kind === 'infra' && x !== it && !x.done && x.sys !== 'records')
    .sort((a, b) => Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y) || a.id - b.id).slice(0, FLOOR_TERMINALS.records.reveal);
  for (const x of near) { x.known = true; x.seen = true; }
  it.linked = near.map((x) => x.id);
  const secret = s.interactables.find((x) => x.secret && !x.done && !x.known);
  if (secret) { secret.known = true; secret.seen = true; }
  emit(sim, 'records', { x: it.x, y: it.y, ids: it.linked });
  const names = near.map((x) => sysDef(x.sys)?.label).filter(Boolean);
  emit(sim, 'toast', { text: `${names.length ? `Wired to: ${names.join(', ')}. On your map.` : 'Nothing nearby is wired to it.'}${secret ? ` And a ${SECRETS[secret.secret].label.toLowerCase()} that is on no manifest.` : ''}`, tone: 'good' });
}

/** An enemy a corrupted terminal named, or a run event's marked runner: it pays when it goes down. */
function markedDown(sim, e) {
  const s = sim.state;
  for (let k = 0; k < 4; k++) s.pickups.push({ id: s.nextId++, kind: 'cash', x: e.x + sim.rng.range(-16, 16), y: e.y + sim.rng.range(-16, 16), amount: sim.rng.int(6, 12) });
  const d = rollDrop(sim, 2);
  if (d) dropItem(sim, e.x, e.y + 30, d);
  emit(sim, 'toast', { text: e.named ? 'The one the terminal named is down. Something below is pleased.' : 'The marked runner is down. Take what they carried.', tone: 'good' });
}

// ---- run events

function eventOK(sim, def, planning) {
  const s = sim.state, cfg = s.config, c = def.if || {};
  const st = cfg.route?.st ?? -1;
  if (!planning && s.phase !== 'playing') return false;
  if (c.st && (st < c.st[0] || st > c.st[1])) return false;
  if (c.chapter && (cfg.chapterNo || 0) < c.chapter) return false;
  if (c.hollow != null && towerValue(s, 'hollow') < c.hollow) return false;
  if (c.calm != null && towerValue(s, 'hollow') >= c.calm) return false;
  if (c.network === true && networkDown(s)) return false;
  if (c.network === false && !networkDown(s)) return false;
  if (c.power && (powerOut(s) || towerLow(s, 'power') || sim.level.dark)) return false;
  if (c.clock && s.noClock) return false;
  if (c.rooms === false && s.rooms) return false;
  if (c.boss === false && cfg.floorKind === 'boss') return false;
  if (c.memory && !memOf(s).includes(c.memory)) return false;
  if (c.echo === false && haunted(sim)) return false;
  if (c.contraband && !cfg.contraband?.pool?.length) return false;
  if (c.cache && !freeCache(s)) return false;
  if (c.after && !(cfg.route?.events || []).includes(c.after)) return false;
  if (c.alert != null && !planning && alertStage(s.alert || 0) < c.alert) return false;
  return true;
}
/** On a floor of a trip: one or two events whose conditions hold, never two of one category, none seen this trip. */
function planEvents(sim) {
  const s = sim.state, seen = new Set(s.config.route?.events || []);
  const pool = Object.keys(RUN_EVENTS).filter((id) => !seen.has(id) && eventOK(sim, RUN_EVENTS[id], true));
  const n = 1 + (sim.rng.chance(0.4) ? 1 : 0);
  for (let k = 0; k < n && pool.length; k++) {
    // the first is one that happens as the floor starts, so every floor of a trip has something early
    const starts = k === 0 ? pool.filter((x) => RUN_EVENTS[x].when === 'start') : [];
    const id = weighted(sim, starts.length ? starts : pool, (x) => RUN_EVENTS[x].weight ?? 1);
    const def = RUN_EVENTS[id];
    s.lore.plan.push({ id, at: def.when === 'mid' ? Math.round(sim.rng.range(45, 95)) : 4 + k * 4, state: 'due' });
    for (let i = pool.length - 1; i >= 0; i--) if (RUN_EVENTS[pool[i]].cat === def.cat) pool.splice(i, 1);
  }
}
/** A planned event fires when its time comes, if what it needs still holds; otherwise it quietly does not. */
function updateRunEvents(sim) {
  const s = sim.state;
  for (const ev of s.lore?.plan || []) {
    if (ev.state !== 'due' || s.t < ev.at) continue;
    const def = RUN_EVENTS[ev.id];
    if (def && eventOK(sim, def, false)) { applyEvent(sim, ev.id); ev.state = 'fired'; } else ev.state = 'dropped';
  }
}
function eventKinds(sim) {
  const s = sim.state;
  const ok = (k) => ENEMIES[k] && !ENEMIES[k].boss && !ENEMIES[k].rooted && ENEMIES[k].ai !== 'none' && ENEMIES[k].ai !== 'swarm' && k !== 'bounty';
  const live = [...new Set(s.enemies.filter((e) => !e.dead && ok(e.kind)).map((e) => e.kind))].sort();
  return live.length ? live : Object.keys(s.config.level?.mix || { guard: 1 }).filter(ok);
}
function applyEvent(sim, id) {
  const s = sim.state, p = s.player, def = RUN_EVENTS[id], D = def.do;
  const extra = [];
  if (D.cache) {
    const c = freeCache(s, true);
    if (c) {
      c.tier = Math.max(c.tier, D.cache.tier || 0); c.known = c.seen = true;
      const pool = s.config.contraband?.pool || [];
      if (D.cache.contraband && pool.length) { const k = pickOf(sim, pool), d = CONTRABAND[k]; c.loot = [{ name: d.name, value: d.sell, bulk: d.bulk, contraband: k }, ...(c.loot || []).slice(1)]; }
    }
  }
  if (D.exit) {
    const at = clearSpot(sim, floodFrom(sim.level, sim.cache.nav, p.x, p.y), 200, 2, 220);
    if (at) s.interactables.push({ id: s.nextId++, kind: 'exit', variant: 'ladder', x: at.x, y: at.y, r: 70, done: false, seen: true, known: true, duration: 0 });
  }
  if (D.prize) {
    const kinds = eventKinds(sim), spot = findSpawn(sim, 420, 900);
    if (kinds.length && spot) { const e = addEnemy(sim, pickOf(sim, kinds), spot.x, spot.y, { forceElite: true }); e.prize = true; e.known = true; s.lore.prize = e.id; }
  }
  if (D.alert) raiseAlert(sim, D.alert);
  if (D.tower) shiftTower(sim, D.tower);
  if (D.wave) {
    const kinds = eventKinds(sim);
    for (let k = 0; k < D.wave.n && kinds.length; k++) {
      const spot = findSpawn(sim, 380, 680);
      if (!spot) continue;
      const e = addEnemy(sim, pickOf(sim, kinds), spot.x, spot.y, { warden: true, forceElite: k < (D.wave.elite || 0) });
      e.spawnT = 0.8; alertEnemy(sim, e, p.x, p.y, false);
      emit(sim, 'beam_in', { x: e.x, y: e.y, id: e.id });
    }
  }
  if (D.walkers) for (let k = 0; k < D.walkers; k++) {
    const spot = findSpawn(sim, 300, 560);
    if (!spot) continue;
    alertEnemy(sim, addEnemy(sim, 'walker', spot.x, spot.y), p.x, p.y, false);
  }
  if (D.blackout) startBlackout(sim, D.blackout, p.x, p.y);
  if (D.contact) spawnContact(sim, D.contact);
  if (D.echo) s.echo.forcedT = s.t + D.echo;
  if (D.spikes) gainSpikes(sim, D.spikes);
  if (D.supply) { p.bandages = Math.min(CARRY.bandages, p.bandages + 1); addAmmo(sim, 'cartridges', 24); }
  if (D.reveal) revealFloor(sim, false);
  if (D.map) s.explored.fill(1);
  if (D.clock && !s.noClock) s.clockOffset += D.clock;
  if (D.line) extra.push(nextLine(sim, CORRUPT_LINES, s.lore.lines));
  s.lore.fired.push(id);
  emit(sim, 'run_event', { id, cat: def.cat, name: def.name, x: p.x, y: p.y });
  if (def.say) emit(sim, 'comms', { who: def.say[0], text: def.say[1] });
  emit(sim, 'toast', { text: `${def.cat.toUpperCase()} // ${def.name}.`, tone: EVENT_TONE[def.cat] || 'story' });
  for (const t of extra) emit(sim, 'toast', { text: t, tone: 'story', long: true });
}
function spawnContact(sim, C) {
  const s = sim.state, p = s.player;
  const at = findSpawn(sim, 240, 520) || clearSpot(sim, floodFrom(sim.level, sim.cache.nav, p.x, p.y), 160, 1, 100);
  if (!at) return;
  const facing = Math.atan2(p.y - at.y, p.x - at.x);
  const npc = { id: s.nextId++, role: 'contact', name: C.name, shop: null, look: C.look, x: at.x, y: at.y, vx: 0, vy: 0, r: 11, facing, baseFacing: facing, fixed: true, patron: false, route: null, routeI: 0, waitT: 0, path: null, pathI: 0, pathGoal: -1, pathAge: 0, moving: false };
  s.npcs.push(npc);
  s.interactables.push({ id: s.nextId++, kind: 'contact', npc: npc.id, name: C.name, reward: C.reward, line: C.line, x: at.x, y: at.y, r: 58, done: false, seen: true, known: true, duration: 0.6 });
}
function meetContact(sim, it) {
  const s = sim.state, p = s.player;
  emit(sim, 'toast', { text: `${it.name}: “${it.line}”`, tone: 'story', long: true });
  if (it.reward === 'dressing') {
    p.bandages = Math.min(CARRY.bandages, p.bandages + 1);
    p.hp = Math.min(p.maxHp, p.hp + 25);
    emit(sim, 'healed', { amount: 25, x: p.x, y: p.y });
  } else if (it.reward === 'intel') {
    revealFloor(sim);
    s.lore.intel += 1;
    emit(sim, 'toast', { text: 'Every cache and system on the floor is on your map, and the Network knows one more thing.', tone: 'good' });
  } else if (it.reward === 'relic') {
    const r = rollRelic(sim, 2);
    if (r) dropItem(sim, it.x + 30, it.y, { relic: r });
  }
  emit(sim, 'contact', { x: it.x, y: it.y, reward: it.reward });
}
/** Sync plates and corrupted terminals are the Hollow's (offline when spent, or the plates with no echo); records the network's. */
function floorStatus(s, it) {
  if (it.done || (it.sys === 'records' && inBlackout(s, it.x, it.y))) return 'offline';
  if (it.sys === 'sync') return s.echo?.active ? 'corrupted' : 'offline';
  if (it.sys === 'corrupt') return 'corrupted';
  return networkDown(s) ? 'manual' : 'connected';
}

// ------------------------------------------------------------------ shortcuts: sealed ways through a stratum
// See SHORTCUTS and SHORTCUT_RULES in content.js. rules.js passes `config.shortcutSeal` (the stratum's shortcuts
// still sealed, and the leads among them) on a route floor, or `config.shortcutBoss` on a boss floor reached by a
// shortcut's service lift. `s.shortcut` is plain JSON and draws only on sim.rng; the report says what was found
// and opened (`report.shortcut`), and rules.js keeps it.

/** Rarely, one sealed shortcut on the floor (likelier when it is a lead); or the boss's system cut short. */
function placeShortcut(sim) {
  const s = sim.state, cfg = s.config, L = sim.level, R = SHORTCUT_RULES;
  if (cfg.shortcutBoss) {
    // the boss may still be waiting in the boss room's wave: its system's parts are already placed
    const sysOf = new Set(Object.values(BOSSES).map((B) => B.sys));
    const parts = s.interactables.filter((it) => it.kind === 'infra' && sysOf.has(it.sys) && !it.done).slice(0, cfg.shortcutBoss.parts || 1);
    for (const it of parts) { it.done = true; it.cut = true; }
    s.alert = Math.max(s.alert || 0, cfg.shortcutBoss.alert || 0);
    s.alertStage = alertStage(s.alert);
    s.shortcut = { id: cfg.shortcutBoss.id, boss: true, cut: parts.length };
    return;
  }
  const seal = cfg.shortcutSeal;
  if (!seal?.pool?.length) return;
  const lead = seal.leads?.length > 0;
  if (!sim.rng.chance(lead ? R.lead : R.chance)) return;
  const id = lead ? pickOf(sim, seal.leads) : pickOf(sim, seal.pool), def = SHORTCUTS[id];
  if (!def) return;
  const flood = floodFrom(L, sim.cache.nav, L.start.x, L.start.y);
  const at = clearSpot(sim, flood, 320, 1, 160);
  if (!at) return;
  const survey = Boolean(def.survey && !lead);
  const it = addFloorSystem(sim, 'shortcut', at, { short: id, lock: def.lock, survey, duration: survey ? 1.2 : def.lock === 'override' ? R.pry.hold : R.hold });
  // a power seal needs something on the floor that can cut the power
  if (def.lock === 'power' && !survey && !s.interactables.some((i) => i.kind === 'infra' && (i.sys === 'junction' || i.sys === 'relay'))) {
    const j = clearSpot(sim, flood, 200, 1, 160);
    if (j) addFloorSystem(sim, 'junction', j, { duration: SYSTEMS.junction?.duration ?? 0.6 });
  }
  s.shortcut = { id, it: it.id, lead, survey, said: false, found: false, opened: false };
}

/** Why the seal will not give yet (null once it will). Override-sealed ones only open to Override. */
export function shortcutLocked(s, it) {
  if (it.sys !== 'shortcut') return null;
  const R = SHORTCUT_RULES;
  if (it.survey) return null;
  if (it.lock === 'lockdown') return s.warned?.night || alertStage(s.alert || 0) >= R.lockdownStage ? null : R.locked.lockdown;
  if (it.lock === 'power') return powerOut(s) || inBlackout(s, it.x, it.y) ? null : R.locked.power;
  return null;    // an override seal: a spike opens it quietly, or it can be pried by hand (slow, loud)
}
/** A spike opens only an override seal, and never one Rook is seeing for the first time on a survey. */
const shortcutOverride = (it) => (it.lock === 'override' && !it.survey ? 'shortcut' : null);

/** Worked by hand: a survey, a locked seal, or the shortcut opening. */
function useShortcut(sim, it) {
  const s = sim.state, S = s.shortcut;
  if (it.survey) {
    if (S) S.found = true;
    emit(sim, 'toast', { text: `${SHORTCUTS[it.short]?.name}: ${SHORTCUT_RULES.survey}`, tone: 'story', long: true });
    emit(sim, 'system', { sys: 'shortcut', x: it.x, y: it.y });
    return;
  }
  const lock = shortcutLocked(s, it);
  if (lock) { it.done = false; emit(sim, 'toast', { text: lock, tone: 'bad' }); emit(sim, 'locked', { x: it.x, y: it.y, id: it.id }); return; }
  if (it.lock === 'override') raiseAlert(sim, SHORTCUT_RULES.pry.alert);    // pried by hand: everyone heard the seal go
  openShortcut(sim, it, 'hand');
}
function openShortcut(sim, it, how) {
  const s = sim.state, def = SHORTCUTS[it.short];
  it.done = true;
  if (s.shortcut) { s.shortcut.opened = true; s.shortcut.found = true; }
  raiseAlert(sim, SHORTCUT_RULES.alert);
  noise(sim, it.x, it.y, 520, 'player');
  emit(sim, 'toast', { text: `${def?.name}: open. It stays open, for every trip down this stratum after this one.`, tone: 'good', long: true });
  if (def?.open) emit(sim, 'comms', { who: def.open[0], text: def.open[1] });
  emit(sim, 'system', { sys: 'shortcut', x: it.x, y: it.y, how });
  emit(sim, 'shortcut_open', { id: it.short, x: it.x, y: it.y });
}

/** Per step: the first sight of a sealed shortcut gets a line in Rook's ear. */
function updateShortcut(sim) {
  const s = sim.state, S = s.shortcut;
  if (!S || S.said || S.boss) return;
  const it = s.interactables.find((i) => i.id === S.it);
  if (!it?.seen) return;
  S.said = true;
  const line = COMMS.shortcut?.[S.lead ? 'lead' : 'found'];
  if (line) emit(sim, 'comms', { who: line[0], text: line[1] });
}

/** The boss room seals: the parts the service lift cut are already down (the Saint is in a frenzy from the start). */
function shortcutBossStart(sim, e, S) {
  const s = sim.state;
  if (!s.shortcut?.boss || !S.down) return;
  const B = BOSSES[S.kind];
  if (S.kind === 'brute') { e.frenzy = B.frenzy; e.wallStun = B.stun; }
  emit(sim, 'toast', { text: `${S.down === 1 ? 'One part of its system is' : `${S.down} parts of its system are`} already down: the service lift saw to that.`, tone: 'good' });
}

/** For the report: what was found and opened on this floor. */
function shortcutReport(s) {
  const S = s.shortcut;
  if (!S || S.boss) return null;
  const it = s.interactables.find((i) => i.id === S.it);
  return { found: S.found || it?.seen ? [S.id] : [], opened: S.opened ? [S.id] : [] };
}
/** The tower card's name and line for a sealed shortcut. */
function shortcutCard(s, it) {
  const def = SHORTCUTS[it.short];
  const how = it.lock === 'override' ? SHORTCUT_RULES.locked.override : shortcutLocked(s, it) || 'The seal will give now.';
  return { name: def?.name || SHORTCUT_RULES.sys.label, line: it.survey ? `${def?.sealed} Survey it now; open it on a later trip.` : `${def?.sealed} ${how}` };
}
