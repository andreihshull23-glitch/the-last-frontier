// Unit tests for the campaign rules, the level generators and the expedition sim.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/rules.js';
import { CHAPTERS, JOBS, INVESTMENTS, GUNS, GUN_ORDER, ENEMIES, TALK, RELICS, DESCENT, START_GUN, TRAITS } from '../js/content.js';
import { generateLevel } from '../js/gen/index.js';
import { validateLevel } from '../js/level.js';
import { buildNav, floodFrom, nearestNav } from '../js/level.js';
import { createSim, update, snapshot, restoreSim, abandon, giveGun, giveRelic, runMods, sysDef, objectiveList, focusPrompt, startBlackout } from '../js/sim.js';
import * as CONTENT from '../js/content.js';

function campaign(seed = 7) {
  const c = R.newCampaign(seed);
  const r = R.hireDrifter(c, 0);
  assert.ok(r.ok !== false, 'hire works');
  return c;
}
function ride(c, mission, seed = 11) {
  const b = R.beginExpedition(c, mission, seed);
  assert.ok(b.ok, b.reason);
  const level = generateLevel(b.config.level);
  return { config: b.config, level, sim: createSim(b.config, level) };
}
const run = (sim, seconds, input = {}) => { for (let i = 0; i < seconds * 60 && sim.state.phase !== 'ended'; i++) update(sim, 1 / 60, input); };

test('every chapter and job generates a valid level for many seeds', () => {
  const specs = [...Object.values(CHAPTERS), ...Object.values(JOBS)].map((d) => d.level).filter(Boolean);
  for (const spec of specs) for (let seed = 1; seed <= 4; seed++) {
    const L = generateLevel({ ...spec, seed, tier: 1 });
    assert.deepEqual(validateLevel(L), [], `${spec.gen} seed ${seed}`);
  }
});

test('the town generates and holds its shops', () => {
  const c = campaign();
  const cfg = R.townConfig(c);
  const L = generateLevel(cfg.level);
  assert.ok(L.npcs.length >= 8);
  const sim = createSim(cfg, L);
  run(sim, 2, { mx: 1 });
  assert.equal(sim.state.phase !== 'ended', true);
});

test('the sim is deterministic and resumes from a snapshot', () => {
  const play = () => { const c = campaign(); const { sim } = ride(c, R.availableMissions(c)[0].id); return sim; };
  const a = play(), b = play();
  const input = { mx: 1, my: 0.3, ax: 1, ay: 0, fireHeld: true, fire: true };
  run(a, 4, input); run(b, 4, input);
  assert.equal(JSON.stringify(snapshot(a)), JSON.stringify(snapshot(b)));
  const snap = JSON.parse(JSON.stringify(snapshot(a)));
  const c = restoreSim(snap, a.level);
  run(a, 2, input); run(c, 2, input);
  assert.equal(JSON.stringify(snapshot(a)), JSON.stringify(snapshot(c)));
});

test('an expedition settles exactly once; going down costs the kit, not the runner', () => {
  const c = campaign();
  c.cash = 900;
  assert.ok(R.buy(c, 'bandage').ok !== false);
  assert.ok(R.buy(c, 'duster').ok !== false);
  c.jobsOnce = ['tin_core', 'tin_servos', 'tin_voice'];
  const invested = R.invest(c, 'deputy');
  assert.ok(invested.ok !== false, invested.reason);
  assert.ok(R.deposit(c, 100).ok, 'some creds into the kiosk');
  const vaulted = R.vaultInfo(c).locked.reduce((a, d) => a + d.amount, 0);
  const name = c.character.name, plugin = c.character.trait;
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  assert.ok(sim.state.buddy, 'the rebuilt unit comes along');
  sim.state.player.hp = 0;
  run(sim, 4);
  assert.equal(sim.state.report.outcome, 'died');
  const s1 = R.resolveExpedition(c, sim.state.report);
  assert.ok(s1.down, 'the summary says the runner went down');
  assert.equal(c.cash, 0, 'the creds on Rook are lost');
  assert.equal(R.vaultInfo(c).locked.reduce((a, d) => a + d.amount, 0), vaulted, 'the kiosk keeps its creds');
  assert.ok(c.investments.includes('deputy'));
  assert.ok(c.character.alive, 'the same runner carries on');
  assert.equal(c.character.name, name);
  assert.equal(c.character.trait, plugin, 'the fitted plug-in stays');
  assert.deepEqual(c.character.gear, [], 'the kit they wore is gone');
  assert.equal(c.deaths, 1);
  assert.equal(R.needsSuccessor(c), false);
  const again = R.resolveExpedition(c, sim.state.report);
  assert.equal(again.ok, false, 'second settlement does nothing');
  assert.equal(c.deaths, 1);
});

test('plug-ins: Opal sells only the cheap ones, Doc fits for a fee, one socket until the splice bench', () => {
  const { PLUGINS, INVESTMENTS } = CONTENT;
  const c = campaign();
  const first = c.character.trait;
  assert.ok(TRAITS[first].starter, 'the first plug-in is one of the drawer');
  assert.deepEqual(R.ownedPlugins(c), [first]);
  assert.deepEqual(R.fittedPlugins(c.character), [first]);
  assert.equal(R.pluginSlots(c), 1, 'one socket to start');
  // Opal's shop: only the cheap ones
  const good = Object.keys(TRAITS).find((t) => !TRAITS[t].shop && t !== first);
  assert.equal(R.canBuyPlugin(c, good).reason, 'Salvage only');
  const cheap = Object.keys(TRAITS).find((t) => TRAITS[t].shop && t !== first);
  assert.equal(R.canBuyPlugin(c, cheap).ok, false, 'costs creds');
  c.cash = 1000;
  assert.ok(R.buyPlugin(c, cheap).ok);
  assert.equal(R.buyPlugin(c, cheap).ok, false, 'already owned');
  assert.equal(c.character.trait, first, 'buying does not fit it');
  assert.deepEqual(R.trayPlugins(c), [cheap], 'it waits on the tray');
  // one socket: pull the first, then fit
  assert.equal(R.canFitPlugin(c, cheap).ok, false, 'the one socket is taken');
  const cash0 = c.cash;
  assert.ok(R.pullPlugin(c, first).ok);
  assert.equal(c.cash, cash0 - PLUGINS.pull);
  assert.deepEqual(R.fittedPlugins(c.character), []);
  assert.ok(R.fitPlugin(c, cheap).ok);
  assert.equal(c.cash, cash0 - PLUGINS.pull - PLUGINS.fit, 'Doc charges to fit');
  assert.equal(c.character.trait, cheap);
  assert.equal(R.fitPlugin(c, 'nope').ok, false);
  // the splice bench: a second socket (it needs the clinic restocked first)
  assert.equal(R.canInvest(c, 'splice').ok, false);
  assert.ok(R.invest(c, 'clinic').ok);
  assert.ok(R.invest(c, 'splice').ok, INVESTMENTS.splice.name);
  assert.equal(R.pluginSlots(c), 2);
  assert.ok(R.fitPlugin(c, first).ok);
  assert.deepEqual(R.fittedPlugins(c.character).sort(), [first, cheap].sort());
  // the run takes both
  const b = R.beginExpedition(c, R.availableMissions(c)[0].id, 5);
  assert.deepEqual([...b.config.character.traits].sort(), [first, cheap].sort());
  R.resolveExpedition(c, { expeditionId: c.activeExpedition.id, outcome: 'missing' });
  // a save keeps them
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(c))));
  assert.deepEqual(back.campaign.plugins.sort(), [first, cheap].sort());
  assert.deepEqual(R.fittedPlugins(back.campaign.character).sort(), [first, cheap].sort());
});

test('every plug-in has a drawback, and the drawback is on while it is fitted', async () => {
  const { pluginMods } = CONTENT;
  const { createSim: make } = await import('../js/sim.js');
  for (const [id, t] of Object.entries(TRAITS)) {
    assert.ok(t.drawback && Object.keys(t.minus || {}).length, `${id} has a drawback`);
    const m = pluginMods([id]);
    const worse = Object.entries(t.minus).every(([k, v]) => (k === 'maxHp' ? m.maxHp < (t.fx?.maxHp || 0) + 1 : k === 'heal' || k === 'speed' || k === 'regen' ? m[k] < 1 : m[k] > 1));
    assert.ok(worse, `${id}: the drawback makes things worse`);
  }
  // the Subdermal plating: more health, a slower walk
  const c = campaign();
  c.cash = 2000; c.plugins.push('leather');
  R.pullPlugin(c, c.character.trait); R.fitPlugin(c, 'leather');
  assert.equal(R.maxHp(c.character), 100 + TRAITS.leather.fx.maxHp);
  const slow = ride(c, R.availableMissions(c)[0].id).sim;
  assert.ok(Math.abs(slow.cache.plug.speed - TRAITS.leather.minus.speed) < 1e-9, 'the drawback is in the run');
  // the Salvage scanner pings: the alert rises faster
  const plain = armed([]);
  const before = plain.s.alert;
  const { raiseAlert } = await import('../js/sim.js');
  raiseAlert(plain.sim, 10);
  const base = plain.s.alert - before;
  plain.sim.cache.plug = pluginMods(['scavenger']);
  const b2 = plain.s.alert; raiseAlert(plain.sim, 10);
  assert.ok(plain.s.alert - b2 > base * 1.1, 'the scanner raises the alert faster');
  void make;
});

test('a plug-in salvaged off a machine is a find: carried home it lands on Doc\'s tray, lost if Rook goes down', async () => {
  const { PLUGINS } = CONTENT;
  const { killEnemy } = await import('../js/sim.js');
  const salvage = (outcome) => {
    const c = campaign();
    const { sim } = ride(c, R.availableMissions(c)[0].id);
    const s = sim.state, p = s.player;
    PLUGINS.salvage.robot = 1;     // make it certain for the test
    const [robot] = lineUp(sim, ['guard']);
    killEnemy(sim, robot, 0);
    PLUGINS.salvage.robot = 0.035;
    const drop = s.pickups.find((k) => k.kind === 'plugin');
    assert.ok(drop && TRAITS[drop.plugin], 'a plug-in dropped');
    assert.ok(sim.events.some((e) => e.type === 'plugin_drop'));
    drop.x = p.x; drop.y = p.y;
    run(sim, 0.1, {});
    const find = s.carried.loot.find((l) => l.plugin === drop.plugin);
    assert.ok(find && find.bulk === PLUGINS.bulk, 'picked up: a find with bulk');
    if (outcome === 'died') { p.hp = 0; run(sim, 4); }
    else {
      const ex = s.interactables.find((i) => i.kind === 'exit');
      p.x = ex.x; p.y = ex.y;
      run(sim, 0.2, { interactPressed: true });
      run(sim, 8, { interactHeld: true });
    }
    assert.equal(s.report.outcome, outcome);
    const owned0 = R.ownedPlugins(c).includes(drop.plugin);
    const r = R.resolveExpedition(c, s.report);
    return { c, id: drop.plugin, r, owned0 };
  };
  const home = salvage('extracted');
  if (!home.owned0) {
    assert.ok(R.trayPlugins(home.c).includes(home.id), 'carried home: on Doc\'s tray');
    home.c.cash = 500;
    R.pullPlugin(home.c, home.c.character.trait);
    assert.ok(R.fitPlugin(home.c, home.id).ok, 'Doc fits it');
    assert.ok(R.fittedPlugins(home.c.character).includes(home.id));
  } else assert.ok(home.r.lines.some((l) => /Doc buys it/.test(l.value)), 'a spare sells to Doc');
  const lost = salvage('died');
  if (!lost.owned0) assert.ok(!R.ownedPlugins(lost.c).includes(lost.id), 'went down with it: gone');
  assert.ok(lost.r.lost.some((n) => /Plug-in/.test(n)), 'listed as lost');
});

test('giving up brings the drifter home alive', () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  run(sim, 1);
  abandon(sim);
  assert.equal(sim.state.phase, 'ended');
  R.resolveExpedition(c, sim.state.report);
  assert.ok(c.character.alive);
  assert.equal(c.activeExpedition ?? null, null);
});

test('Deputy Tin follows, fights, and only ever goes offline', () => {
  const c = campaign();
  c.cash = 600; c.jobsOnce = ['tin_core', 'tin_servos', 'tin_voice']; R.invest(c, 'deputy');
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state, e = s.enemies.find((x) => !x.dead);
  // stand the drifter near an enemy and wake it
  s.player.x = e.x - 180; s.player.y = e.y; s.player.maxHp = s.player.hp = 1e6;
  s.buddy.x = s.player.x; s.buddy.y = s.player.y + 20;
  let shots = 0;
  for (let i = 0; i < 60 * 12; i++) {
    update(sim, 1 / 60, { ax: 1, ay: 0, fire: i % 30 === 0, fireHeld: true });
    shots += sim.events.filter((ev) => ev.type === 'buddy_shot').length;
    sim.events.length = 0;
  }
  assert.ok(shots > 0 || s.enemies.every((x) => x.dead || x.state !== 'engage'), 'the deputy shoots at what fights you');
  assert.ok(s.buddy.hp > 0 || s.buddy.downT > 0);
});

function armed(guns) {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state;
  s.player.maxHp = s.player.hp = 1e6;
  // only the guns asked for, after the sidearm (the loadout would take slot 2)
  for (const g of Object.keys(s.player.mags)) if (g !== START_GUN) delete s.player.mags[g];
  s.player.gun = START_GUN;
  for (const g of guns) giveGun(sim, g, true);
  update(sim, 1 / 60, { slot: 1 });
  for (let i = 0; i < 30; i++) update(sim, 1 / 60, {});
  sim.events.length = 0;
  return { sim, s };
}
/** Line three enemies up in front of the drifter on open ground and return them. */
function lineUp(sim, kinds) {
  const s = sim.state, p = s.player;
  const live = s.enemies.filter((e) => !e.dead);
  for (const e of live) { e.x = 60; e.y = 60; }
  return kinds.map((kind, i) => {
    const e = live[i];
    e.kind = kind; e.hp = e.maxHp = 1000; e.r = ENEMIES[kind].radius; e.elite = null; e.shield = 0;
    e.x = p.x + 90 + i * 40; e.y = p.y;
    return e;
  });
}

test('guns are gated by the story and each behaves differently', () => {
  const c = campaign(); c.cash = 5000;
  assert.equal(R.canBuyGun(c, 'pulse').ok, false, 'no energy weapons before the relays are down');
  assert.equal(R.canBuyGun(c, 'smg').ok, false, 'common guns are not sold: they turn up on rides');
  assert.deepEqual(R.gunPool(c), ['rifle', 'shotgun', 'smg']);
  c.chapter = 4;
  assert.ok(R.buyGun(c, 'pulse').ok);
  assert.ok(R.gunPool(c).includes('pulse'), 'an unlocked gun joins the pool');

  // the Long Tom goes through a line of targets; the repeater stops in the first
  for (const [gun, expectHit] of [['longrifle', 3], ['rifle', 1]]) {
    const { sim, s } = armed([gun]);
    const es = lineUp(sim, ['bandit', 'bandit', 'bandit']);
    const aim = { ax: s.player.x + 500, ay: s.player.y };
    update(sim, 1 / 60, { ...aim, slot: 2 });
    for (let i = 0; i < 50; i++) update(sim, 1 / 60, aim);
    update(sim, 1 / 60, { ...aim, fire: true });
    for (let i = 0; i < 30; i++) update(sim, 1 / 60, aim);
    assert.equal(es.filter((e) => e.hp < 1000).length, expectHit, gun);
  }

  // the pulse carbine needs no ammunition, refills by itself, and hits machines harder
  {
    const { sim, s } = armed(['pulse']);
    const [robot, man] = lineUp(sim, ['guard', 'bandit']);
    man.x = s.player.x; man.y = s.player.y + 120;
    const before = { ...s.player.ammo };
    update(sim, 1 / 60, { ax: robot.x, ay: robot.y, slot: 2 });
    for (let i = 0; i < 40; i++) update(sim, 1 / 60, { ax: robot.x, ay: robot.y });
    update(sim, 1 / 60, { ax: robot.x, ay: robot.y, fire: true });
    for (let i = 0; i < 20; i++) update(sim, 1 / 60, { ax: robot.x, ay: robot.y });
    update(sim, 1 / 60, { ax: man.x, ay: man.y });
    update(sim, 1 / 60, { ax: man.x, ay: man.y, fire: true });
    for (let i = 0; i < 20; i++) update(sim, 1 / 60, { ax: man.x, ay: man.y });
    const dr = 1000 - robot.hp, dm = 1000 - man.hp;
    assert.ok(dr > dm && dm > 0, `machine ${dr} vs man ${dm}`);
    assert.deepEqual(s.player.ammo, before, 'no ammunition used');
    const low = s.player.mags.pulse;
    for (let i = 0; i < 180; i++) update(sim, 1 / 60, { ax: man.x, ay: man.y });
    assert.ok(s.player.mags.pulse > low, 'the cell refills');
  }

  // the arc caster jumps between enemies and locks machines up
  {
    const { sim, s } = armed(['arc']);
    const es = lineUp(sim, ['guard', 'guard', 'bandit']);
    es[1].y += 60; es[2].y -= 60;
    update(sim, 1 / 60, { ax: es[0].x, ay: es[0].y, slot: 2 });
    for (let i = 0; i < 40; i++) update(sim, 1 / 60, { ax: es[0].x, ay: es[0].y });
    update(sim, 1 / 60, { ax: es[0].x, ay: es[0].y, fire: true });
    for (let i = 0; i < 12; i++) update(sim, 1 / 60, { ax: es[0].x, ay: es[0].y });
    assert.equal(es.filter((e) => e.hp < 1000).length, 3, 'lightning reaches all three');
    assert.ok(es[0].stunT > 0 && es[1].stunT > 0, 'machines lock up');
    assert.ok(!(es[2].stunT > 0), 'people do not');
  }

  // the Rattler swaps a whole magazine at once
  {
    const { sim, s } = armed(['smg']);
    update(sim, 1 / 60, { slot: 2 });
    s.player.mags.smg = 0;
    for (let i = 0; i < 60; i++) update(sim, 1 / 60, { reload: i === 30 });
    assert.equal(s.player.mags.smg, 0, 'still loading after half a second');
    for (let i = 0; i < 120; i++) update(sim, 1 / 60, {});
    assert.equal(s.player.mags.smg, GUNS.smg.mag);
  }
});

test('a ride starts with the sidearm and the loadout, and guns and relics are found', () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state, p = s.player;
  assert.deepEqual(Object.keys(p.mags), [START_GUN, R.loadoutOf(c)]);
  // the best cache on the map always leaves a gun or a relic beside it
  const cache = s.interactables.filter((i) => i.kind === 'cache').sort((a, b) => b.tier - a.tier)[0];
  cache.tier = 2;
  p.x = cache.x + 30; p.y = cache.y;
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  for (let i = 0; i < 80; i++) update(sim, 1 / 60, { interactHeld: true });
  assert.ok(cache.done, 'cache opened');
  const drop = s.interactables.find((i) => (i.kind === 'gun' || i.kind === 'relic') && !i.done);
  assert.ok(drop, 'something to pick up');
  p.x = drop.x; p.y = drop.y;
  update(sim, 1 / 60, {});
  update(sim, 1 / 60, { interactPressed: true });
  assert.ok(drop.done);
  assert.ok(drop.gun ? p.mags[drop.gun] !== undefined : p.relics.includes(drop.relic));

  // relics change the numbers
  const before = sim.cache.guns.revolver.mag;
  giveRelic(sim, 'deep_pockets', true);
  assert.equal(sim.cache.guns.revolver.mag, Math.round(before * 1.5));
  assert.equal(runMods(['hollow_point', 'hair_trigger']).damage, 1.25);
  for (const [id, r] of Object.entries(RELICS)) assert.ok(r.name && r.desc && r.mod && r.tier, id);
});

test('the pulse clears enemy fire and a jump clears low cover', () => {
  const { sim, s } = armed([]);
  const p = s.player;
  for (let i = 0; i < 6; i++) s.bullets.push({ id: 900 + i, x: p.x + 80 + i * 10, y: p.y, px: p.x + 80, py: p.y, vx: -10, vy: 0, damage: 5, owner: 'enemy', life: 5, kind: 'fan', hit: [] });
  const had = p.pulses;
  update(sim, 1 / 60, { pulse: true });
  assert.equal(s.bullets.filter((b) => b.owner === 'enemy').length, 0);
  assert.equal(p.pulses, had - 1);
  update(sim, 1 / 60, { jump: true });
  assert.ok(p.jumpT > 0);
  for (let i = 0; i < 60; i++) update(sim, 1 / 60, {});
  assert.equal(p.jumpT, 0, 'lands again');
});

test('the Descent: rooms seal, clear and pay, and floors chain', () => {
  const c = campaign();
  c.chapter = 1;
  const offer = R.availableMissions(c).find((m) => m.kind === 'descent');
  assert.ok(offer, 'offered once the first chapter is done');
  let { sim, config, level } = ride(c, offer.id, 5);
  assert.equal(config.floor, 1);
  for (let seed = 1; seed <= 6; seed++) for (let floor = 1; floor <= DESCENT.floors.length; floor++) {
    const L = generateLevel({ gen: 'descent', floor, seed, pool: R.gunPool(c) });
    assert.deepEqual(validateLevel(L), []);
    assert.ok(L.rooms.some((r) => r.role === 'boss') && L.rooms.some((r) => r.role === 'shop') && L.rooms.some((r) => r.role === 'chest'));
  }
  const s = sim.state, p = s.player;
  p.maxHp = p.hp = 1e6;
  assert.equal(s.enemies.length, 0, 'nothing is out until a room is entered');
  const room = level.rooms.find((r) => r.role === 'combat');
  p.x = (room.x0 + room.x1) / 2; p.y = (room.y0 + room.y1) / 2;
  update(sim, 1 / 60, {});
  const st = s.rooms[room.id];
  assert.equal(st.state, 'active');
  assert.ok(s.enemies.length > 0);
  const [x0, y0] = room.seal[0];
  assert.ok(sim.cache.flags[y0 * level.w + x0] & 1, 'the door is shut');
  // the snapshot keeps the seal
  const again = restoreSim(JSON.parse(JSON.stringify(snapshot(sim))), level);
  assert.ok(again.cache.flags[y0 * level.w + x0] & 1);
  let guard = 0;
  while (st.state === 'active' && guard++ < 10) { for (const e of s.enemies) if (!e.dead && e.room === room.id) { e.dead = true; } update(sim, 1 / 60, {}); }
  assert.equal(st.state, 'cleared');
  assert.ok(!(sim.cache.flags[y0 * level.w + x0] & 1), 'the door opens');

  // the lift is locked until the boss is dead, then it leads down
  const lift = s.interactables.find((i) => i.kind === 'exit');
  assert.ok(lift.needsClear);
  s.targetKilled = true;
  p.x = lift.x; p.y = lift.y;
  update(sim, 1 / 60, {});
  update(sim, 1 / 60, { interactPressed: true });
  for (let i = 0; i < 60 * 8 && s.phase !== 'ended'; i++) update(sim, 1 / 60, {});
  assert.equal(s.report?.outcome, 'extracted');
  giveRelic(sim, 'hollow_point', true);
  const next = R.nextFloor(c, config, { ...s.report, carry: { ...s.report.carry, relics: ['hollow_point'] } });
  assert.equal(next.floor, 2);
  const L2 = generateLevel(next.level);
  const sim2 = createSim(next, L2);
  assert.deepEqual(sim2.state.player.relics, ['hollow_point'], 'relics ride the lift down');
  // dying on floor 2 still pays for floor 1 (the creds Rook took down are lost)
  c.cash = 0;
  const cash = c.cash;
  sim2.state.player.hp = 0;
  for (let i = 0; i < 300 && sim2.state.phase !== 'ended'; i++) update(sim2, 1 / 60, {});
  R.resolveExpedition(c, sim2.state.report);
  assert.equal(c.cash, cash + DESCENT.reward.cashPerFloor);
  assert.equal(c.descentBest, 1);
});

test('a save from the Override meter\'s day: one plug-in fitted, the rest on the tray, a jack spike to start', () => {
  const c = campaign();
  const payload = JSON.parse(JSON.stringify(R.toSavePayload(c)));
  // the old shape: one `trait`, no `traits`, no `spikes`; plug-ins bought at the old rig shop
  const ch = payload.campaign.character;
  delete ch.traits; delete ch.spikes;
  ch.trait = 'jtap';
  payload.campaign.plugins = ['steady', 'jtap', 'backdoor', 'kickback', 'no_such_plugin'];
  const r = R.fromSavePayload(payload);
  assert.ok(r.ok);
  const back = r.campaign;
  assert.deepEqual(R.fittedPlugins(back.character), ['jtap'], 'the fitted one stays fitted');
  assert.deepEqual(back.plugins.sort(), ['backdoor', 'jtap', 'kickback', 'steady'], 'every plug-in owned is kept; unknown ones are dropped');
  assert.deepEqual(R.trayPlugins(back).sort(), ['backdoor', 'kickback', 'steady'], 'the rest wait on Doc\'s tray, refittable');
  assert.equal(back.character.spikes, 1, 'a jack spike to start with');
  // a save with more fitted than there are sockets: the extras go on the tray
  const p2 = JSON.parse(JSON.stringify(payload));
  p2.campaign.character.traits = ['steady', 'kickback'];
  const r2 = R.fromSavePayload(p2).campaign;
  assert.deepEqual(R.fittedPlugins(r2.character), ['steady']);
  assert.ok(R.trayPlugins(r2).includes('kickback'));
  // and it round-trips
  const again = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(back)))).campaign;
  assert.deepEqual(R.fittedPlugins(again.character), ['jtap']);
  assert.equal(again.character.spikes, 1);
});

test('old saves land on the right chapter after the two new ones', () => {
  const c = campaign();
  const payload = R.toSavePayload(c);
  for (const [old, now] of [[0, 0], [2, 2], [3, 4], [4, 5], [5, 7], [6, 8]]) {
    const p2 = JSON.parse(JSON.stringify(payload)); p2.version = 2; p2.campaign.chapter = old;
    const r = R.fromSavePayload(p2);
    assert.ok(r.ok !== false);
    assert.equal((r.campaign ?? r).chapter, now, `chapter ${old}`);
  }
});

test('data sanity', () => {
  assert.equal(CHAPTERS.length, 8);
  for (const ch of CHAPTERS) assert.ok(ch.goal && ch.brief && ch.recap && ch.outro, ch.id);
  for (const role of ['marshal', 'rider', 'agent', 'barkeep', 'townsfolk']) assert.equal(TALK[role].length, CHAPTERS.length + 1, role);
  for (const g of GUN_ORDER) assert.ok(GUNS[g].gunModel && GUNS[g].role && GUNS[g].desc && (g === START_GUN || GUNS[g].tier), g);
  for (const f of DESCENT.floors) for (const kind of [...Object.keys(f.mix), f.boss]) assert.ok(ENEMIES[kind], kind);
  for (const d of [...CHAPTERS, ...Object.values(JOBS)]) for (const kind of Object.keys(d.level.mix || {})) assert.ok(ENEMIES[kind], `${d.id}: ${kind}`);
  for (const [id, inv] of Object.entries(INVESTMENTS)) assert.ok(inv.name && inv.cost > 0 && inv.effect, id);
});

test('TIN is only rebuilt after the three TIN jobs', () => {
  const c = campaign();
  c.cash = 5000; c.chapter = 6;
  assert.equal(R.canInvest(c, 'deputy').ok, false);
  const ids = () => R.availableMissions(c).map((m) => m.key);
  assert.ok(ids().includes('tin_core') && !ids().includes('tin_servos'));
  c.jobsOnce = ['tin_core'];
  assert.ok(!ids().includes('tin_core') && ids().includes('tin_servos'));
  c.jobsOnce = ['tin_core', 'tin_servos', 'tin_voice'];
  assert.equal(R.canInvest(c, 'deputy').ok, true);
});

test('walking into a place brings in its wave, once', () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const L = sim.level, s = sim.state;
  const w = L.waves.findIndex((q) => q.on === 'enter');
  assert.ok(w >= 0, 'the district has waves');
  const before = s.enemies.length;
  s.player.x = L.waves[w].x; s.player.y = L.waves[w].y; s.player.hp = s.player.maxHp = 99999;
  run(sim, 0.2, {});
  assert.equal(s.enemies.length, before + L.waves[w].units.length);
  run(sim, 0.5, {});
  assert.equal(s.enemies.length >= before + L.waves[w].units.length, true);
  assert.equal(s.waves[w], true);
});

test('every black-market deal pays out and charges its price', async () => {
  const { DEALS } = await import('../js/content.js');
  for (const id of Object.keys(DEALS)) {
    const c = campaign();
    const { sim } = ride(c, R.availableMissions(c)[0].id);
    const s = sim.state, p = s.player;
    const up = s.interactables.find((i) => i.kind === 'uplink');
    assert.ok(up, 'the district has an uplink');
    up.deal = id;
    for (const e of s.enemies) { e.x = 60; e.y = 60; }
    const before = { maxHp: p.maxHp, clock: s.clockOffset, enemies: s.enemies.length, pulses: p.pulses, coin: s.coin };
    p.x = up.x + 30; p.y = up.y;
    for (let i = 0; i < 90 && !up.done; i++) update(sim, 1 / 60, { interactHeld: true });
    assert.ok(up.done, `${id}: deal taken`);
    const t = DEALS[id].take;
    if (t.maxHp) assert.ok(p.maxHp < before.maxHp, id);
    if (t.clock) assert.ok(s.clockOffset > before.clock, id);
    if (t.hunters) assert.ok(s.enemies.filter((e) => e.elite).length >= 1, id);
    if (t.elite) assert.ok(s.eliteBonus > 0, id);
    if (t.hurt) assert.ok(s.dealHurt > 1, id);
  }
});

// ---------------------------------------------------------------- WARDEN, cargo, systems, Override, Overclock

test('WARDEN reads how Rook fights and leans its elites toward the counter, never only that', async () => {
  const { WARDEN, ELITES } = await import('../js/content.js');
  const { wardenRead } = await import('../js/sim.js');
  const { sim, s } = armed([]);
  assert.equal(wardenRead(s), null, 'no read without a fight');
  Object.assign(s.warden.stats, { close: 900, mid: 100, long: 0 });
  assert.equal(wardenRead(s), 'close');
  // a wave makes it adapt; then elites lean shielded but other kinds still turn up
  const L = sim.level, w = L.waves.findIndex((q) => q.on === 'enter');
  s.player.x = L.waves[w].x; s.player.y = L.waves[w].y;
  run(sim, 0.1, {});
  assert.equal(s.warden.level, 1);
  assert.equal(s.warden.focus, 'close');
  // sample the weighting directly from the data: the counter weighs 1 + level * weight against 1 for each other ordinary kind
  const ordinary = Object.keys(ELITES).filter((k) => !ELITES[k].learned);
  const share = (1 + WARDEN.max * WARDEN.weight) / (1 + WARDEN.max * WARDEN.weight + ordinary.length - 1);
  assert.ok(share < 0.75 && share > 0.5, `countermeasure share ${share.toFixed(2)} stays a lean, not a lock`);
});

test('cargo: finds have bulk, the lift takes what fits, the chute secures finds even if Rook goes down', async () => {
  const { CARGO } = await import('../js/content.js');
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state, p = s.player;
  p.hp = p.maxHp = 1e6;
  for (let i = 0; i < 8; i++) s.carried.loot.push({ name: `Find ${i}`, value: 10 + i * 8, bulk: CARGO.bulkOf(10 + i * 8) });
  const chute = s.interactables.find((i) => i.kind === 'infra' && i.sys === 'chute');
  assert.ok(chute, 'the district has a cargo chute');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  p.x = chute.x; p.y = chute.y + 4;
  for (const o of s.interactables) if (o !== chute && Math.hypot(o.x - chute.x, o.y - chute.y) < 140) { o.x += 4000; }
  for (let i = 0; i < 120 && !chute.done; i++) update(sim, 1 / 60, { interactHeld: true });
  assert.ok(chute.done, 'chute used');
  const sentBulk = s.secured.reduce((a, l) => a + l.bulk, 0);
  assert.ok(s.secured.length > 0 && sentBulk <= CARGO.chute, 'sent at most the chute load');
  const sentValue = s.secured.reduce((a, l) => a + l.value, 0);
  // now go down: the chute's finds are still paid (with nothing carried, nothing else is lost)
  c.cash = 0;
  const cash = c.cash;
  p.hp = 0;
  run(sim, 3, {});
  assert.equal(s.report.outcome, 'died');
  const sum = R.resolveExpedition(c, s.report);
  assert.ok(sum.ok);
  assert.equal(c.cash - cash, sentValue, 'chute finds paid after going down');
});

test('cargo: extracting with too much leaves the worst value for the space behind', async () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state;
  for (let i = 0; i < 9; i++) s.carried.loot.push({ name: `Find ${i}`, value: i % 2 ? 50 : 12, bulk: i % 2 ? 3 : 1 });
  const { cargoCap } = await import('../js/sim.js');
  const exit = s.interactables.find((i) => i.kind === 'exit');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  s.player.hp = s.player.maxHp = 1e6; s.player.x = exit.x; s.player.y = exit.y;
  update(sim, 1 / 60, { interactPressed: true });
  run(sim, 12, {});
  assert.equal(s.report.outcome, 'extracted');
  const C = s.report.cargo;
  const taken = C.offer.filter((o) => o.take);
  assert.ok(taken.reduce((a, o) => a + o.bulk, 0) <= cargoCap(s) - C.reserved, 'fits');
  assert.ok(C.offer.some((o) => !o.take), 'something was left');
  const lootInReport = s.report.carried.loot.filter((l) => !l.name.startsWith('Loose coin'));
  assert.equal(lootInReport.length, taken.length);
});

test('tower systems: every district has some, and each one changes the floor', async () => {
  const { SYSTEMS } = await import('../js/content.js');
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const c = campaign(seed);
    const { sim } = ride(c, R.availableMissions(c)[0].id, seed);
    for (const it of sim.state.interactables) if (it.kind === 'infra') seen.add(it.sys);
  }
  for (const k of Object.keys(SYSTEMS).filter((q) => !SYSTEMS[q].boss)) assert.ok(seen.has(k), `${k} turns up somewhere`);   // boss systems: only in boss rooms
  // a relay: turrets dead, an emergency response sent
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state;
  s.player.hp = s.player.maxHp = 1e6;
  const before = s.enemies.length;
  const spot = s.interactables.find((i) => i.kind === 'infra');
  s.player.x = spot.x; s.player.y = spot.y + 4;
  for (const o of s.interactables) o.x += 9000;
  const relay = { id: 9999, kind: 'infra', sys: 'relay', x: s.player.x, y: s.player.y, done: false, seen: true, known: true, duration: 0.1, r: 64 };
  s.interactables.push(relay);
  for (let i = 0; i < 20 && !relay.done; i++) update(sim, 1 / 60, { interactHeld: true });
  assert.ok(relay.done && s.sys.relay === true && s.blackout, 'relay overloaded');
  assert.ok(s.enemies.length > before, 'emergency protocol sent units');
  assert.ok(s.report === null || s.report === undefined);
  // the fabricator thins machines out of later waves
  s.sys.fabricator = true;
  const w = sim.level.waves.find((q) => q.units.some((u) => ENEMIES[u.kind].robot));
  if (w) {
    const robots = w.units.filter((u) => ENEMIES[u.kind].robot).length;
    const i = sim.level.waves.indexOf(w);
    s.waves[i] = false;
    const n0 = s.enemies.length;
    s.player.x = w.x; s.player.y = w.y; w.on = 'enter';
    run(sim, 0.1, {});
    assert.equal(s.enemies.length - n0, w.units.length - Math.ceil(robots / 2), 'half the machines stayed home');
  }
});

test('jack spikes: T spends one on a machine, which then fights for Rook; none left, nothing happens', async () => {
  const { OVERRIDE } = CONTENT;
  const { sim, s } = armed([]);
  const p = s.player;
  const [robot, man] = lineUp(sim, ['guard', 'bandit']);
  man.x = robot.x + 120; man.y = robot.y;
  p.aim = 0;
  s.tower.network = 90;     // no free spikes from a dead network
  p.spikes = 0;
  update(sim, 1 / 60, { hack: true });
  assert.ok(!(robot.hackT > 0), 'no spike, no override');
  p.spikes = 2;
  update(sim, 1 / 60, { hack: true, ax: robot.x, ay: robot.y });
  assert.ok(robot.hackT > 0, 'the machine is ours');
  assert.equal(p.spikes, 1, 'one spike spent');
  const hp0 = man.hp;
  run(sim, 3, {});
  assert.ok(man.hp < hp0, 'the spiked machine shot its own side');
  // a shield can be stripped
  const [, shielded] = lineUp(sim, ['bandit', 'bandit']);
  shielded.shield = shielded.shieldMax = 200; shielded.elite = 'shielded';
  shielded.x = p.x + 100; shielded.y = p.y;
  update(sim, 1 / 60, { hack: true });
  assert.equal(shielded.shield, 0, 'shield stripped');
  assert.equal(p.spikes, 0);
  assert.ok(OVERRIDE.cap >= 2 && OVERRIDE.cap <= 4);
});

test('jack spikes: capped, found in caches and on dead machines, bought from Hattie, carried between trips', async () => {
  const { OVERRIDE, SUPPLIES } = CONTENT;
  const { killEnemy } = await import('../js/sim.js');
  const c = campaign();
  assert.equal(c.character.spikes, OVERRIDE.start, 'a new campaign starts with a couple');
  // buying: Hattie, up to the cap
  c.cash = 1000;
  while (R.canBuy(c, 'spike').ok) R.buy(c, 'spike');
  assert.equal(c.character.spikes, OVERRIDE.cap);
  assert.match(R.canBuy(c, 'spike').reason, /Carrying all/);
  assert.ok(SUPPLIES.spike.cost < 40, 'cheap');
  // the Junction tap carries one more
  c.plugins.push('jtap'); R.pullPlugin(c, c.character.trait); R.fitPlugin(c, 'jtap');
  assert.equal(R.ammoCap(c, 'spikes'), OVERRIDE.cap + 1);
  // a dead machine: a spike in its port (made certain here)
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state, p = s.player;
  assert.equal(p.spikes, OVERRIDE.cap, 'they ride down with Rook');
  OVERRIDE.salvage.robot = 1;
  const [robot] = lineUp(sim, ['guard']);
  killEnemy(sim, robot, 0);
  OVERRIDE.salvage.robot = 0.06;
  const drop = s.pickups.find((k) => k.kind === 'spike');
  assert.ok(drop, 'a spike dropped');
  drop.x = p.x; drop.y = p.y;
  run(sim, 0.1, {});
  assert.equal(p.spikes, OVERRIDE.cap + 1, 'picked up, to the Junction tap\'s cap');
  // at the cap a spike stays on the floor
  s.pickups.push({ id: s.nextId++, kind: 'spike', x: p.x, y: p.y });
  run(sim, 0.1, {});
  assert.equal(p.spikes, OVERRIDE.cap + 1);
  assert.ok(s.pickups.some((k) => k.kind === 'spike'), 'left where it lay');
  // a cache: certain for the best tier, here
  p.spikes = 0;
  OVERRIDE.cache[2] = 1;
  const cache = s.interactables.find((i) => i.kind === 'cache' && !i.done && !i.secret);
  cache.tier = 2; p.x = cache.x; p.y = cache.y;
  run(sim, 3, { interactHeld: true });
  OVERRIDE.cache[2] = 0.3;
  assert.equal(p.spikes, 1, 'a spike in the cache');
  // carried home: what is left goes back on the deck with Rook
  p.spikes = 2;
  const ex = s.interactables.find((i) => i.kind === 'exit');
  p.x = ex.x; p.y = ex.y;
  run(sim, 0.2, { interactPressed: true }); run(sim, 8, { interactHeld: true });
  R.resolveExpedition(c, s.report);
  assert.equal(c.character.spikes, 2);
});

test('everything a spike does can be done without one: terminals and network seals by hand', async () => {
  const { OVERRIDE, SHORTCUT_RULES, SYSTEMS } = CONTENT;
  const { shortcutLocked } = await import('../js/sim.js');
  assert.ok(!Object.values(SYSTEMS).some((d) => d.overrideOnly), 'no system takes only a spike');
  const { sim, s } = armed([]);
  const p = s.player;
  p.spikes = 0;
  const term = { id: s.nextId++, kind: 'infra', sys: 'terminal', x: p.x + 20, y: p.y, r: 54, done: false, seen: true, known: true, duration: SYSTEMS.terminal.duration };
  s.interactables.push(term);
  const a0 = s.alert;
  run(sim, SYSTEMS.terminal.duration + 0.6, { interactHeld: true });
  assert.ok(term.done && s.jamT > 0 && s.jamT <= OVERRIDE.jamHand, 'ripped out by hand: jammed a while');
  assert.ok(s.alert > a0, 'and loud');
  // a network seal: pried by hand, slowly, and the alert goes up
  const seal = { id: s.nextId++, kind: 'infra', sys: 'shortcut', short: 'stacks_shaft', lock: 'override', survey: false, x: p.x, y: p.y + 20, r: 54, done: false, seen: true, known: true, duration: SHORTCUT_RULES.pry.hold };
  s.interactables.push(seal);
  assert.equal(shortcutLocked(s, seal), null, 'not locked to the hand');
  term.x = 9999;
  const a1 = s.alert;
  run(sim, SHORTCUT_RULES.pry.hold + 0.6, { interactHeld: true });
  assert.ok(seal.done, 'pried open');
  assert.ok(s.alert > a1, 'everyone heard it');
});

test('a run saved before the new systems still resumes', () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const old = JSON.parse(snapshot(sim));
  for (const k of ['warden', 'sys', 'secured', 'hazards', 'jammed', 'jamT', 'tower', 'alert', 'alertStage', 'blackout']) delete old[k];
  for (const k of ['spikes']) delete old.player[k];
  // a run from the Override meter's day: the meter turns into a spike or two, and Overclock's fields go
  old.player.hack = 80; old.player.oc = 2; old.player.crash = 0;
  delete old.config.character.traits;
  const back = restoreSim(old, sim.level);
  assert.equal(back.state.player.spikes, 2);
  assert.ok(!('hack' in back.state.player) && !('oc' in back.state.player) && !('crash' in back.state.player));
  run(back, 2, { mx: 1, fireHeld: true, fire: true, hack: true });
  assert.equal(back.state.phase !== undefined, true);
});

test('WARDEN keeps a file between runs, forgets a little, and can be scrubbed', async () => {
  const { WARDEN } = await import('../js/content.js');
  const c = campaign();
  c.cash = 1000;
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state;
  s.warden.level = 3; s.warden.focus = 'close'; s.warden.stats.close = 800;
  abandon(sim);
  R.resolveExpedition(c, s.report);
  assert.equal(c.warden.focus, 'close');
  assert.equal(c.warden.level, 3 - WARDEN.forget, 'forgets a little');
  assert.equal(c.warden.stats.close, 400, 'keeps half the numbers');
  // the next run starts with the file open
  const next = ride(c, R.availableMissions(c)[0].id, 12);
  assert.equal(next.sim.state.warden.level, 3 - WARDEN.forget);
  assert.equal(next.sim.state.warden.focus, 'close');
  assert.ok(next.sim.events.some((e) => e.type === 'toast' && /FILE ON RUNNER/.test(e.text)), 'it says so');
  abandon(next.sim);
  R.resolveExpedition(c, next.sim.state.report);
  // the clerk wipes it
  const cash = c.cash;
  assert.ok(R.scrubWarden(c).ok);
  assert.equal(c.warden, null);
  assert.equal(cash - c.cash, WARDEN.scrub);
  assert.equal(R.scrubWarden(c).ok, false, 'nothing left to scrub');
});

test('every run has a weapons cache with a gun in it', () => {
  const c = campaign();
  const { sim } = ride(c, R.availableMissions(c)[0].id);
  const s = sim.state, p = s.player;
  const box = s.interactables.find((i) => i.kind === 'cache' && i.armory);
  assert.ok(box && box.known, 'marked on the map');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  for (const o of s.interactables) if (o !== box && Math.hypot(o.x - box.x, o.y - box.y) < 140) o.x += 4000;
  p.hp = p.maxHp = 1e6; p.x = box.x; p.y = box.y + 4;
  for (let i = 0; i < 90 && !box.done; i++) update(sim, 1 / 60, { interactHeld: true });
  assert.ok(box.done);
  assert.ok(s.interactables.some((i) => i.kind === 'gun' && !i.done), 'a gun lies beside it');
});

test('Saints and Meridian fight each other, and a flare only calls its own side', () => {
  const { sim, s } = armed([]);
  const [saint, sentry] = lineUp(sim, ['bandit', 'guard']);
  const p = s.player;
  // Rook far away, out of sight; the two facing each other across open ground
  saint.x = p.x + 90; saint.y = p.y; sentry.x = p.x + 230; sentry.y = p.y;
  p.x -= 2000;
  saint.state = sentry.state = 'idle';
  const hp0 = saint.hp + sentry.hp;
  run(sim, 6, {});
  assert.ok(saint.hp + sentry.hp < hp0, 'they shot each other');
  assert.ok(saint.foe || sentry.foe || saint.dead || sentry.dead, 'each took the other on');
});

// ---------------------------------------------------------------- the route

test('the route: a trip down one stratum, doors at each stop, chapters count even if Rook goes down', async () => {
  const { ROUTE } = await import('../js/content.js');
  const c = campaign();
  assert.equal(R.strataOpen(c), 0, 'only the first stratum to start with');
  assert.equal(R.beginRoute(c, 1, 5).ok, false, 'deeper strata are shut');
  const b = R.beginRoute(c, 0, 5);
  assert.ok(b.ok);
  assert.ok(b.options.length >= 2, 'a choice of doors');
  assert.ok(b.options.some((o) => o.kind === 'story'), 'the first chapter is on the way down');
  // every kind of door builds a valid floor
  for (const o of b.options) {
    const cfg = R.routeFloor(c, b.route, o);
    assert.deepEqual(validateLevel(generateLevel(cfg.level)), [], o.id);
  }
  // play the story floor: take the case, reach the lift
  const story = b.options.find((o) => o.kind === 'story');
  const cfg = R.routeFloor(c, b.route, story);
  const sim = createSim(cfg, generateLevel(cfg.level));
  const s = sim.state;
  s.carried.items.push('strongbox');
  const exit = s.interactables.find((i) => i.kind === 'exit');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  s.player.hp = s.player.maxHp = 1e6; s.player.x = exit.x; s.player.y = exit.y;
  update(sim, 1 / 60, { interactPressed: true });
  run(sim, 12, {});
  assert.equal(s.report.outcome, 'extracted');
  const next = R.advanceRoute(c, cfg, s.report);
  assert.deepEqual(next.storyDone, ['shipment']);
  assert.equal(next.f, 1);
  // the next stop offers a safehouse; resting heals and uses up a stop
  const opts = R.routeOptions(c, next);
  assert.ok(opts.some((o) => o.kind === 'rest'));
  const rest = R.restRoute(next, { ...s.report.carry, hp: 10 }, 100);
  assert.ok(rest.carry.hp > 10 && rest.route.f === 2);
  // the stop after that is the boss
  assert.equal(R.routeOptions(c, rest.route)[0].kind, 'boss');
  const bossCfg = R.routeFloor(c, rest.route, R.routeOptions(c, rest.route)[0], rest.carry);
  assert.deepEqual(validateLevel(generateLevel(bossCfg.level)), []);
  // go down on the boss floor: the chapter still counts, the next stratum stays shut
  const sim2 = createSim(bossCfg, generateLevel(bossCfg.level));
  sim2.state.player.hp = 0;
  run(sim2, 3, {});
  assert.equal(sim2.state.report.outcome, 'died');
  const sum = R.resolveExpedition(c, sim2.state.report);
  assert.ok(sum.ok);
  assert.equal(c.chapter, 1, 'chapter one counted');
  assert.equal(R.strataOpen(c), 0);
  assert.equal(R.resolveExpedition(c, sim2.state.report).ok, false, 'settled once');
  void ROUTE;
});

test('the route: beating a stratum boss opens the next stratum and pays', () => {
  const c = campaign();
  const b = R.beginRoute(c, 0, 9);
  const route = { ...b.route, f: 2 };
  const cfg = R.routeFloor(c, route, R.routeOptions(c, route)[0]);
  const sim = createSim(cfg, generateLevel(cfg.level));
  const s = sim.state;
  s.targetKilled = true;
  const exit = s.interactables.find((i) => i.kind === 'exit');
  for (const e of s.enemies) { e.x = 60; e.y = 60; e.dead = true; }
  s.player.hp = s.player.maxHp = 1e6; s.player.x = exit.x; s.player.y = exit.y;
  update(sim, 1 / 60, { interactPressed: true });
  run(sim, 12, {});
  assert.equal(s.report.outcome, 'extracted');
  const cash = c.cash;
  R.resolveExpedition(c, s.report);
  assert.equal(R.strataOpen(c), 1, 'the next stratum is open');
  assert.ok(c.cash > cash, 'paid');
});

test('the QuikCred kiosk: a fee, locked for a few trips, then it pays out', async () => {
  const { ATM } = await import('../js/content.js');
  const c = campaign();
  c.cash = 200;
  const r = R.deposit(c, 100);
  assert.ok(r.ok);
  assert.equal(c.cash, 100);
  assert.equal(R.vaultInfo(c).locked[0].amount, 100 - R.depositFee(100));
  assert.equal(R.withdraw(c).ok, false, 'locked');
  c.expeditionCount += ATM.lock;
  const w = R.withdraw(c);
  assert.ok(w.ok);
  assert.equal(c.cash, 100 + 100 - R.depositFee(100));
  // the save keeps it, and everything else the route and WARDEN added
  c.vault = [{ amount: 50, until: 99 }]; c.depth = 2; c.warden = { level: 2, focus: 'close', stats: { close: 10 }, runs: 1 }; c.aftermath = [{ id: 'relay', runs: 2 }];
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload ? R.toSavePayload(c) : { format: R.SAVE_FORMAT, version: R.SAVE_VERSION, campaign: c })));
  const cc = back.campaign || back;
  assert.equal(cc.depth, 2); assert.equal(cc.vault[0].amount, 50); assert.equal(cc.warden.focus, 'close'); assert.equal(cc.aftermath[0].id, 'relay');
});

// ---------------------------------------------------------------- the living tower

const NEUTRAL = { power: 70, network: 65, security: 50, production: 55, hollow: 10 };
/** A district sim with Rook unkillable, the enemies parked in a corner, and the tower at neutral readings. */
function tower(readings = {}) {
  const { sim, s } = armed([]);
  for (const e of s.enemies) { e.x = 60; e.y = 60; e.state = 'idle'; }
  s.tower = { ...NEUTRAL, ...readings };
  s.alert = 0; s.alertStage = 0;
  return { sim, s, p: s.player };
}
/** Put a tower object of kind `sys` at (x, y) and move everything else of its kind out of the way. */
function infraAt(s, sys, x, y) {
  for (const o of s.interactables) if (o.kind === 'infra') o.x += 9000;
  const it = { id: 9000 + s.nextId++, kind: 'infra', sys, x, y, done: false, seen: true, known: true, duration: 0.1, r: 64 };
  s.interactables.push(it);
  return it;
}
/** Trigger one district wave by walking into it; returns how many enemies it brought. */
function triggerWave(sim, units) {
  const s = sim.state, w = sim.level.waves[0];
  if (units) w.units = units;
  const i = 0;
  s.waves[i] = false; w.on = 'enter';
  const n0 = s.enemies.length;
  s.player.x = w.x; s.player.y = w.y;
  update(sim, 1 / 60, {});
  return s.enemies.length - n0;
}

test('the living tower: each stratum starts its own readings, and they carry floor to floor', async () => {
  const { ROUTE, TOWER } = await import('../js/content.js');
  for (const S of ROUTE.strata) for (const k of TOWER.keys) assert.ok(S.tower[k] >= 0 && S.tower[k] <= 100, `${S.id} ${k}`);
  const c = campaign();
  const b = R.beginRoute(c, 0, 5);
  const story = b.options.find((o) => o.kind === 'story');
  const cfg = R.routeFloor(c, b.route, story);
  assert.deepEqual(cfg.tower, ROUTE.strata[0].tower);
  const sim = createSim(cfg, generateLevel(cfg.level));
  const s = sim.state;
  assert.deepEqual(s.tower, ROUTE.strata[0].tower, 'the floor starts from its stratum');
  s.tower.power = 12; s.tower.security = 90;
  s.carried.items.push('strongbox');
  const exit = s.interactables.find((i) => i.kind === 'exit');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  s.player.hp = s.player.maxHp = 1e6; s.player.x = exit.x; s.player.y = exit.y;
  update(sim, 1 / 60, { interactPressed: true });
  run(sim, 14, {});
  assert.equal(s.report.outcome, 'extracted');
  assert.equal(s.report.carry.tower.power, 12, 'the readings go down with Rook');
  const next = R.advanceRoute(c, cfg, s.report);
  const o2 = R.routeOptions(c, next).find((o) => o.kind !== 'rest');
  const cfg2 = R.routeFloor(c, next, o2, s.report.carry);
  const sim2 = createSim(cfg2, generateLevel(cfg2.level));
  assert.equal(sim2.state.tower.power, 12, 'carried to the next floor');
  assert.equal(sim2.state.tower.security, 90);
  // off the route: the defaults
  const { s: off } = armed([]);
  assert.deepEqual(Object.keys(off.tower), TOWER.keys);
});

test('tower rules: power runs the turrets, the network the overrides and WARDEN, security and production the waves', async () => {
  const { TOWER } = await import('../js/content.js');
  const { overridePreview, spikeKeep } = await import('../js/sim.js');
  // power
  {
    const { sim, s, p } = tower();
    const [turret] = lineUp(sim, ['turret']);
    turret.x = p.x - 200;
    s.tower.power = 20; run(sim, 0.3, {});
    assert.ok(turret.offline, 'no power, no turret');
    s.tower.power = 80; run(sim, 0.3, {});
    assert.ok(!turret.offline && !(turret.stunT > 0), 'power back, turret back');
  }
  // network: a spike may come back out whole, WARDEN cannot adapt
  {
    const { sim, s, p } = tower();
    const [robot] = lineUp(sim, ['guard']);
    p.aim = 0; robot.x = p.x + 120; robot.y = p.y;
    assert.equal(overridePreview(sim).cost, 1, 'one spike');
    assert.equal(spikeKeep(sim), 0, 'the network up: every spike is spent');
    s.tower.network = 20;
    assert.ok(Math.abs(spikeKeep(sim) - TOWER.network.keep) < 1e-9, 'the network down: some come back out');
    s.warden.stats.close = 600; const lv = s.warden.level;
    robot.x = 60; robot.y = 60;
    triggerWave(sim);
    assert.equal(s.warden.level, lv, 'WARDEN learned nothing');
    assert.ok(s.wardenBlind);
  }
  // security, production and the Hollow change what a wave brings
  const units = [{ kind: 'bandit', x: 0, y: 0 }, { kind: 'guard', x: 0, y: 0 }, { kind: 'grunt', x: 0, y: 0 }, { kind: 'gunman', x: 0, y: 0 }];
  const count = (readings) => { const { sim } = tower(readings); const w = sim.level.waves[0]; return triggerWave(sim, units.map((u) => ({ ...u, x: w.x + 60, y: w.y }))); };
  assert.equal(count({}), 4, 'neutral: the wave as built');
  assert.equal(count({ security: 80 }), 5, 'high security: one more');
  assert.equal(count({ production: 20 }), 3, 'low production: every other machine stays home');
  assert.equal(count({ production: 90 }), 5, 'high production: one more machine');
  assert.ok(count({ hollow: 80 }) >= 5, 'the Hollow high: walkers in the wave');
  // low production: scrap in the caches
  {
    const { sim, s, p } = tower({ production: 20 });
    const cache = s.interactables.find((i) => i.kind === 'cache' && !i.armory);
    p.x = cache.x; p.y = cache.y + 20;
    for (const o of s.interactables) if (o !== cache && Math.hypot(o.x - p.x, o.y - p.y) < 120) o.x += 9000;
    run(sim, 1.2, { interactHeld: true });
    assert.ok(cache.done && s.carried.loot.some((l) => l.name === 'Salvaged scrap'));
  }
});

test('tower alert: stages, sources, reductions, and what each stage does to the floor', async () => {
  const { ALERT } = await import('../js/content.js');
  const { raiseAlert, lowerAlert, alertStage, extractTime, PLAYER } = await import('../js/sim.js');
  assert.deepEqual([0, 24, 25, 49, 50, 74, 75, 100].map(alertStage), [0, 0, 1, 1, 2, 2, 3, 3]);
  const { sim, s, p } = tower();
  const calm = s.enemies.filter((e) => !e.dead && ['bandit', 'gunman'].includes(e.kind));
  for (const e of calm) { e.x = p.x + 900; e.y = p.y; }
  raiseAlert(sim, 30);
  assert.equal(s.alertStage, 1);
  assert.ok(sim.events.some((e) => e.type === 'alert_stage' && e.id === 'elevated' && e.up));
  // ELEVATED: one more unit per wave
  const w = sim.level.waves[0];
  const units = [{ kind: 'bandit', x: w.x + 60, y: w.y }, { kind: 'gunman', x: w.x + 60, y: w.y }];
  const wsim = tower();
  raiseAlert(wsim.sim, 30);
  assert.equal(triggerWave(wsim.sim, units), 3, 'elevated: an extra unit');
  // HIGH: patrols converge on where Rook was last seen; a wave seals the nearest exit
  s.seenX = p.x; s.seenY = p.y;
  raiseAlert(sim, 25);
  assert.equal(s.alertStage, 2);
  assert.ok(calm.some((e) => e.state === 'investigate' && Math.hypot(e.targetX - p.x, e.targetY - p.y) < 80), 'converging');
  w.units = units;
  triggerWave(sim);
  const sealed = s.interactables.filter((i) => i.kind === 'exit' && i.sealT > 0);
  assert.equal(sealed.length, 1, 'one exit sealed');
  p.x = sealed[0].x; p.y = sealed[0].y;
  update(sim, 1 / 60, { interactPressed: true });
  assert.ok(!s.extract.active, 'cannot leave by a sealed exit');
  run(sim, ALERT.high.seal + 0.5, {});
  assert.ok(!(sealed[0].sealT > 0), 'the seal lifts');
  // CRITICAL: one hunter squad, and the lift takes longer
  const n0 = s.enemies.length;
  raiseAlert(sim, 40);
  assert.equal(s.alertStage, 3);
  assert.ok(s.squadSent && s.enemies.length > n0 && s.enemies.some((e) => e.hunter), 'hunters sent');
  const n1 = s.enemies.length;
  lowerAlert(sim, 30); raiseAlert(sim, 30);
  assert.ok(s.enemies.length <= n1 + 1, 'only once a floor');
  assert.ok(extractTime(s) > PLAYER.extractTime);
  // reductions: the hook, and jamming the terminal (which also cuts the network)
  lowerAlert(sim, 100);
  assert.equal(s.alertStage, 0);
  assert.ok(sim.events.some((e) => e.type === 'alert_stage' && !e.up));
  {
    const t = tower();
    t.s.alert = 40; t.s.alertStage = 1;
    const term = infraAt(t.s, 'terminal', t.p.x + 120, t.p.y);
    t.p.aim = 0; t.p.hack = 100;
    update(t.sim, 1 / 60, { hack: true });
    assert.ok(term.done && t.s.jamT > 0);
    assert.ok(t.s.alert < 40 - ALERT.lower.jam + 1, 'jamming calms the tower');
    assert.equal(t.s.tower.network, NEUTRAL.network - 30, 'and cuts the network');
  }
  // sources: a flare, the objective, the lockdown
  {
    const t = tower();
    const [scout] = lineUp(t.sim, ['scout']);
    scout.state = 'flare'; scout.flared = true; scout.atk.t = 0.01;
    const a0 = t.s.alert;
    run(t.sim, 0.2, {});
    assert.ok(t.s.alert >= a0 + ALERT.gain.flare, 'the scout\'s flare raises the alert');
    const { CLOCK } = await import('../js/sim.js');
    t.s.clockOffset = CLOCK.night + 1 - t.s.t;
    run(t.sim, 0.1, {});
    assert.ok(t.s.alert >= ALERT.gain.lockdown, 'lockdown: at least HIGH');
  }
});

test('blackout: a junction overridden goes dark locally, one worked by hand floor-wide; both cut Rook\'s sight', async () => {
  const { BLACKOUT } = await import('../js/content.js');
  const { visionRadius, towerValue, networkDown, startBlackout } = await import('../js/sim.js');
  // partial: override the junction
  {
    const { sim, s, p } = tower();
    const [turret] = lineUp(sim, ['turret']);
    turret.x = p.x - 150; turret.y = p.y;
    const j = infraAt(s, 'junction', p.x + 150, p.y);
    p.aim = 0; p.hack = 100;
    const v0 = visionRadius(sim);
    update(sim, 1 / 60, { hack: true });
    assert.equal(s.blackout?.kind, 'partial');
    assert.ok(j.surged && !j.done, 'it can still be worked by hand');
    assert.ok(turret.offline, 'turrets in reach go dark');
    assert.ok(Math.abs(visionRadius(sim) / v0 - BLACKOUT.vision) < 0.01, 'Rook sees less in it too');
    assert.ok(sim.events.some((e) => e.type === 'blackout' && e.kind === 'partial'));
    run(sim, BLACKOUT.partial.time + 0.5, {});
    assert.equal(s.blackout, null);
    assert.ok(sim.events.some((e) => e.type === 'power_restored'));
    assert.ok(!turret.offline, 'the turret comes back');
  }
  // full: by hand. Power 0, network down, the weapons cache on a mag-lock until the power is back
  {
    const { sim, s, p } = tower();
    const j = infraAt(s, 'junction', p.x, p.y + 4);
    run(sim, 0.3, { interactHeld: true });
    assert.ok(j.done && s.blackout?.kind === 'full');
    assert.equal(towerValue(s, 'power'), 0);
    assert.equal(s.tower.power, NEUTRAL.power, 'the reading itself comes back after');
    assert.ok(networkDown(s));
    const armory = s.interactables.find((i) => i.armory);
    p.x = armory.x; p.y = armory.y + 20;
    for (const o of s.interactables) if (o !== armory && o.kind !== 'exit' && Math.hypot(o.x - p.x, o.y - p.y) < 120) o.x += 9000;
    run(sim, 1.2, { interactHeld: true });
    assert.ok(!armory.done, 'locked without power');
    run(sim, BLACKOUT.full.time, {});
    assert.equal(s.blackout, null);
    run(sim, 1.2, { interactHeld: true });
    assert.ok(armory.done, 'opens once the power is back');
  }
  // corrupted: with the Hollow high the dark brings walkers
  {
    const { sim, s, p } = tower({ hollow: 80 });
    const w0 = s.enemies.filter((e) => e.kind === 'walker').length;
    startBlackout(sim, 'full', p.x, p.y);
    assert.ok(s.blackout.corrupt);
    assert.ok(s.enemies.filter((e) => e.kind === 'walker').length > w0, 'something came up the dead lines');
  }
  // the relay by hand is a full blackout too, and its shifts stay
  {
    const { sim, s, p } = tower();
    infraAt(s, 'relay', p.x, p.y + 4);
    run(sim, 0.3, { interactHeld: true });
    assert.equal(s.blackout?.kind, 'full');
    assert.ok(s.tower.power < NEUTRAL.power && s.tower.network < NEUTRAL.network);
  }
});

test('support: a company trooper links nearby allies of its side, until the network, a blackout or a bullet ends it', async () => {
  const { TOWER } = await import('../js/content.js');
  const { startBlackout, endBlackout } = await import('../js/sim.js');
  const { sim, s } = tower();
  const [trooper, guard, enforcer, bandit] = lineUp(sim, ['trooper', 'guard', 'enforcer', 'bandit']);
  for (const e of [trooper, guard, enforcer, bandit]) { e.stunT = 1e5; }   // hold still
  trooper.stunT = 0; trooper.state = 'idle';
  run(sim, 0.3, {});
  assert.equal(guard.link, trooper.id);
  assert.equal(enforcer.link, trooper.id);
  assert.ok(!bandit.link, 'not the other side');
  const burn = (e) => { const hp = e.hp; s.hazards.push({ x: e.x, y: e.y, r: 12, t: 0.05, dps: 100 }); update(sim, 1 / 60, {}); s.hazards = []; return hp - e.hp; };
  const linked = burn(guard);
  s.tower.network = 20; run(sim, 0.3, {});
  assert.ok(!guard.link, 'no network, no link');
  const bare = burn(guard);
  assert.ok(Math.abs(linked / bare - TOWER.link.armour) < 0.02, 'a linked unit takes a quarter less');
  s.tower.network = 65; trooper.stunT = 0; run(sim, 0.3, {});
  assert.equal(guard.link, trooper.id);
  startBlackout(sim, 'full', 0, 0);
  assert.ok(!guard.link, 'a blackout breaks it');
  endBlackout(sim);
  trooper.stunT = 0; run(sim, 0.3, {});
  assert.equal(guard.link, trooper.id);
  trooper.hp = 1;
  burn(trooper);
  assert.ok(trooper.dead && !guard.link, 'killing the trooper breaks it');
});

test('the checkpoint: breached by hand opens a service exit and tightens security; spoofed, it calms the tower', async () => {
  {
    const { sim, s, p } = tower();
    for (const i of s.interactables) if (i.kind === 'cache') i.known = false;
    const exits = s.interactables.filter((i) => i.kind === 'exit').length;
    const cp = infraAt(s, 'checkpoint', p.x, p.y + 4);
    run(sim, 0.3, { interactHeld: true });
    assert.ok(cp.done);
    assert.equal(s.tower.security, NEUTRAL.security + 20);
    assert.ok(s.interactables.filter((i) => i.kind === 'cache').every((i) => i.known), 'every cache on the map');
    assert.equal(s.interactables.filter((i) => i.kind === 'exit').length, exits + 1, 'a service exit');
    assert.ok(s.alert > 0);
  }
  {
    const { sim, s, p } = tower();
    s.alert = 30; s.alertStage = 1;
    const cp = infraAt(s, 'checkpoint', p.x + 120, p.y);
    p.aim = 0; p.hack = 100;
    update(sim, 1 / 60, { hack: true });
    assert.ok(cp.done);
    assert.equal(s.tower.security, NEUTRAL.security - 15);
    assert.ok(s.alert < 30 - 10);
  }
});

test('the living tower is deterministic through a snapshot, mid-blackout with links up', async () => {
  const { startBlackout, raiseAlert } = await import('../js/sim.js');
  const play = () => {
    const t = tower({ hollow: 80 });
    lineUp(t.sim, ['trooper', 'guard', 'turret']);
    raiseAlert(t.sim, 55);
    startBlackout(t.sim, 'partial', t.p.x + 100, t.p.y);
    return t.sim;
  };
  const a = play(), b = play();
  const input = { mx: 1, my: 0.3, ax: 1, ay: 0, fireHeld: true, fire: true };
  run(a, 3, input); run(b, 3, input);
  assert.equal(snapshot(a), snapshot(b));
  const c = restoreSim(JSON.parse(snapshot(a)), a.level);
  run(a, 3, input); run(c, 3, input);
  assert.equal(snapshot(a), snapshot(c));
  assert.ok(a.state.blackout === null || a.state.blackout.kind === 'partial');
});

// ---------------------------------------------------------------- contraband, the deck's sections, the Run Archive

/** Use one interactable by holding use on it, with everything else moved out of the way. */
function holdUse(sim, it) {
  const s = sim.state, p = s.player;
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  p.hp = p.maxHp = 1e6; p.x = it.x; p.y = it.y + 4;
  it.secret = null;   // not one of the floor's locked secrets (those have their own test)
  for (const o of s.interactables) if (o !== it && Math.hypot(o.x - it.x, o.y - it.y) < 160) o.x += 4000;
  for (let i = 0; i < 120 && !it.done; i++) update(sim, 1 / 60, { interactHeld: true });
}
function extract(sim) {
  const s = sim.state, exit = s.interactables.find((i) => i.kind === 'exit');
  for (const e of s.enemies) { e.x = 60; e.y = 60; }
  s.player.hp = s.player.maxHp = 1e6; s.player.x = exit.x; s.player.y = exit.y;
  update(sim, 1 / 60, { interactPressed: true });
  run(sim, 12, {});
}
const die = (sim) => { sim.state.player.hp = 0; run(sim, 3, {}); };

test('contraband: a cache can hold it; it rides home as cargo and goes to the stash, not the till', async () => {
  const { CONTRABAND, CONTRABAND_DROP } = await import('../js/content.js');
  const c = campaign();
  const b = R.beginRoute(c, 0, 5);
  const story = b.options.find((o) => o.kind === 'story');
  const cfg = R.routeFloor(c, b.route, story);
  assert.ok(cfg.contraband.pool.length && cfg.contraband.pool.every((id) => CONTRABAND[id].strata.includes(0)), 'the stratum\'s own contraband');
  assert.ok(R.routeFloor(c, b.route, { ...story, kind: 'elite' }).contraband.mul > 1, 'more on an elite floor');
  const keep = { ...CONTRABAND_DROP, tier: [...CONTRABAND_DROP.tier] };
  CONTRABAND_DROP.tier = [1, 1, 1]; CONTRABAND_DROP.max = 1;
  try {
    const sim = createSim(cfg, generateLevel(cfg.level));
    const s = sim.state;
    const cache = s.interactables.find((i) => i.kind === 'cache' && !i.armory) || s.interactables.find((i) => i.kind === 'cache');
    holdUse(sim, cache);
    const got = s.carried.loot.find((l) => l.contraband);
    assert.ok(got && CONTRABAND[got.contraband] && got.bulk === CONTRABAND[got.contraband].bulk, 'a contraband find, with its bulk');
    s.carried.items.push('strongbox');
    extract(sim);
    assert.equal(s.report.outcome, 'extracted');
    assert.ok(s.report.carried.loot.some((l) => l.contraband === got.contraband), 'the report carries it');
    assert.ok(s.report.cargo.offer.some((o) => o.contraband === got.contraband), 'the cargo screen knows it');
    const cash = c.cash;
    const sum = R.resolveExpedition(c, s.report);
    assert.ok(sum.ok);
    assert.deepEqual(c.stash, [got.contraband], 'in the stash');
    assert.equal(c.found[got.contraband], 1);
    assert.ok(R.sectionOpen(c, 'trade'), 'the first contraband opens the Trading Post');
    const sold = s.report.carried.loot.filter((l) => !l.contraband).reduce((a, l) => a + l.value, 0);
    assert.ok(c.cash - cash >= sold && !sum.lines.some((l) => /^Sold/.test(l.label) && l.value === `+¢${sold + got.value}`), 'not sold at the lift');
    assert.equal(c.runs.length, 1);
    assert.deepEqual(c.runs[0].contraband, [CONTRABAND[got.contraband].name]);
    assert.deepEqual(c.runs[0].chapters, [CHAPTERS[0].title]);
  } finally { Object.assign(CONTRABAND_DROP, keep); }
});

test('contraband: lost if Rook goes down with it, safe if a chute sent it home', () => {
  const c = campaign();
  const b = R.beginRoute(c, 0, 5);
  const cfg = R.routeFloor(c, b.route, b.options.find((o) => o.kind === 'fight') || b.options[0]);
  const sim = createSim(cfg, generateLevel(cfg.level));
  const s = sim.state;
  s.carried.loot.push({ name: 'Black Ledger Chip', value: 80, bulk: 1, contraband: 'ledger_chip' });
  die(sim);
  const sum = R.resolveExpedition(c, s.report);
  assert.equal(sum.outcome, 'died');
  assert.deepEqual(c.stash, [], 'gone');
  assert.ok(sum.lost.some((l) => l.includes('Black Ledger Chip')));
  assert.equal(c.runs[0].outcome, 'died');
  assert.equal(c.runs[0].lost, 1);
  assert.match(c.runs[0].line, /WARDEN/);
  // a failed trip scouts the stratum: the next trip down it says so, once
  assert.equal(c.scouted[0].st, 0);
  const again = R.beginRoute(c, 0, 6);
  assert.match(again.route.scout, /Scouted/);
  assert.equal(c.scouted.length, 0);
  R.abortExpedition(c, c.activeExpedition.id);

  // the chute: sent home, then Rook goes down; it still reaches the stash, and is not paid out as creds
  const c2 = campaign();
  const { sim: sim2 } = ride(c2, R.availableMissions(c2)[0].id);
  const s2 = sim2.state;
  s2.carried.loot.push({ name: 'WARDEN Core Fragment', value: 90, bulk: 2, contraband: 'warden_core' });
  const chute = s2.interactables.find((i) => i.kind === 'infra' && i.sys === 'chute');
  holdUse(sim2, chute);
  assert.ok(s2.secured.some((l) => l.contraband === 'warden_core'), 'the chute takes it');
  c2.cash = 0;
  die(sim2);
  R.resolveExpedition(c2, s2.report);
  assert.deepEqual(c2.stash, ['warden_core']);
  assert.equal(c2.cash, 0, 'not paid as creds');
});

test('contraband: sell, give, research; the workshop, the archive, the Network', async () => {
  const { gunStats } = await import('../js/content.js');
  const c = campaign();
  c.stash = ['security', 'security', 'blueprint', 'memory', 'memory', 'memory', 'manifest', 'artifact', 'cell', 'ledger_chip', 'warden_core'];
  c.cash = 0;
  assert.ok(R.useContraband(c, 'security', 'sell').ok);
  assert.equal(c.cash, 55);
  assert.equal(R.useContraband(c, 'security', 'research').ok, false, 'a security module cannot be researched');
  assert.equal(R.useContraband(c, 'manifest', 'sell').ok, false, 'nobody buys an intake manifest');
  const rep = c.rep.riders;
  assert.ok(R.useContraband(c, 'security', 'give').ok);
  assert.equal(c.intel, 2); assert.equal(c.rep.riders, rep + 1);
  assert.ok(!R.sectionOpen(c, 'network'));
  assert.ok(R.useContraband(c, 'manifest', 'research').ok, 'manifest: names');
  assert.equal(c.intel, 3);
  assert.ok(R.sectionOpen(c, 'network'), 'intel opens the Network');
  assert.deepEqual(R.networkAssists(c), ['safehouse']);
  assert.equal(c.logs.length, 1, 'an intake record');
  // the first blueprint opens the workshop with a mod that changes how a gun behaves
  assert.equal(R.canBuyUpgrade(c, 'ricochet_sidearm').ok, false);
  assert.ok(R.useContraband(c, 'blueprint', 'research').ok);
  assert.ok(R.sectionOpen(c, 'workshop')); assert.deepEqual(c.mods, ['ricochet_sidearm']);
  c.cash = 500;
  assert.ok(R.buyUpgrade(c, 'ricochet_sidearm').ok, 'built without the workbench investment');
  assert.equal(gunStats('revolver', c.armory.upgrades).bounce, 1);
  assert.equal(gunStats('smg', ['arc_rattler']).chain, 1);
  // memory archives open the archive and its investigations, in order, until there is nothing new
  assert.ok(R.useContraband(c, 'memory', 'research').ok);
  assert.ok(R.sectionOpen(c, 'archive'));
  assert.ok(c.investigations.includes('calloway'));
  assert.ok(R.useContraband(c, 'memory', 'research').ok);
  assert.deepEqual(c.revealed, [1], 'Site 9 mapped');
  assert.equal(R.canUseContraband(c, 'memory', 'research').ok, false, 'nothing new');
  assert.ok(R.useContraband(c, 'memory', 'give').ok, 'but it can still be given');
  // the other investigations' payoffs
  c.warden = { level: 2, focus: 'close', stats: {}, runs: 1 };
  assert.ok(R.useContraband(c, 'warden_core', 'research').ok); assert.equal(c.warden, null);
  const cash = c.cash;
  assert.ok(R.useContraband(c, 'ledger_chip', 'research').ok); assert.equal(c.cash, cash + 150);
  assert.ok(R.useContraband(c, 'cell', 'research').ok); assert.ok(c.mods.includes('arc_rattler'));
  assert.ok(R.useContraband(c, 'artifact', 'research').ok); assert.deepEqual(c.boons, ['core_shard']);
  assert.equal(c.stash.length, 0);
  // the trip: the Network's help and the boon reach the route config and the sim
  c.intel = 10;
  const b = R.beginRoute(c, 0, 21);
  assert.deepEqual(b.route.assist, ['safehouse', 'maps', 'relic']);
  assert.ok(b.route.relics.includes('core_shard') && b.route.relics.length === 2, 'the boon and the Network drop');
  assert.deepEqual(c.boons, [], 'a boon is used once');
  const cfg = R.routeFloor(c, b.route, b.options[0]);
  assert.equal(cfg.intel.fullMap, true);
  const sim = createSim(cfg, generateLevel(cfg.level));
  assert.deepEqual([...sim.state.player.relics].sort(), [...b.route.relics].sort(), 'Rook starts with them');
  const stop = { ...b.route, f: 1 };
  assert.ok(R.routeOptions(c, stop).some((o) => o.kind === 'rest'), 'a safehouse is always offered');
  assert.ok(!R.routeOptions(c, { ...stop, restUsed: true }).some((o) => o.kind === 'rest'));
});

test('the Run Archive: every trip recorded, a line from the first template that fits, the last 30 kept', () => {
  const base = { outcome: 'extracted', st: 1, cleared: 2, boss: false, chapters: [], systems: [], contraband: [], lost: 0 };
  assert.equal(R.runLine({ ...base, systems: ['fabricator'] }), 'The production line never restarted.');
  assert.match(R.runLine({ ...base, outcome: 'died', cleared: 0 }), /first floor/);
  assert.match(R.runLine({ ...base, boss: true }), /held/);
  assert.match(R.runLine({ ...base, contraband: ['Hollow Artifact'] }), /Hollow Artifact/);
  assert.match(R.runLine(base), /2 floors/);
  const c = campaign();
  for (let i = 0; i < 34; i++) { assert.ok(R.beginRoute(c, 0, 100 + i).ok); R.resolveMissing(c); }
  assert.equal(c.runs.length, 30);
  assert.equal(c.runs[29].n, 34, 'newest last, numbered by trip');
  assert.ok(c.runs.every((r) => r.line));
});

test('the deck shows its opened sections, and every new campaign field survives a save', () => {
  const c = campaign();
  c.sections = ['trade', 'workshop', 'archive', 'network'];
  const L = generateLevel(R.townConfig(c).level);
  assert.deepEqual(validateLevel(L), []);
  for (const id of c.sections) assert.ok(L.items.some((i) => i.kind === 'shop' && i.shop === id), id);
  const plain = generateLevel(R.townConfig(campaign()).level);
  assert.ok(!plain.items.some((i) => i.shop === 'trade'), 'closed sections leave no trace');
  Object.assign(c, {
    stash: ['memory', 'cell'], found: { memory: 2, cell: 1 }, mods: ['ricochet_sidearm'], investigations: ['calloway'], intel: 7, boons: ['core_shard'],
    revealed: [1], scouted: [{ st: 0, floor: 2, by: 'a Rust Saint' }],
    runs: [{ n: 3, outcome: 'died', st: 0, where: 'The Stacks', cleared: 1, boss: false, chapters: ['The Missing Shipment'], systems: ['relay'], contraband: [], lost: 1, killedBy: 'a Rust Saint', line: 'x' }],
  });
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(c)))).campaign;
  for (const k of ['stash', 'found', 'sections', 'mods', 'investigations', 'intel', 'boons', 'revealed', 'scouted', 'runs']) assert.deepEqual(back[k], c[k], k);
  // junk is dropped
  const junk = R.fromSavePayload({ format: R.SAVE_FORMAT, version: R.SAVE_VERSION, campaign: { ...c, stash: ['nope', 'cell', 3], sections: ['x'], mods: ['long_barrel'], runs: [{ outcome: 'bad' }], scouted: [{ st: 9 }] } }).campaign;
  assert.deepEqual(junk.stash, ['cell']); assert.deepEqual(junk.sections, []); assert.deepEqual(junk.mods, []); assert.deepEqual(junk.runs, []); assert.deepEqual(junk.scouted, []);
});

// ---- the echo's stages, the floor's terminals, run events, tower memory, secrets

/** A route floor in stratum `st` (every stratum open), its sim and state. `tweak` can change the config first. */
function tripFloor(st, seed = 5, tweak = null, camp = null) {
  const c = camp || campaign(seed);
  c.depth = 3;
  const b = R.beginRoute(c, st, seed);
  assert.ok(b.ok, b.reason);
  const o = b.options.find((x) => x.kind !== 'rest');
  const cfg = R.routeFloor(c, b.route, o);
  if (tweak) tweak(cfg);
  const level = generateLevel(cfg.level);
  const sim = createSim(cfg, level);
  for (const e of sim.state.enemies) if (!e.guard) { e.x = 60; e.y = 60; e.stunT = 1e6; }
  sim.state.player.hp = sim.state.player.maxHp = 1e9;
  return { c, b, cfg, level, sim, s: sim.state };
}
/** Whatever the floor's job asked for, done. */
function finish(s) {
  const o = s.config.objective || {};
  if (o.kind === 'item') s.carried.items.push(o.item);
  if (o.kind === 'collect') for (let k = 0; k < o.count; k++) s.carried.items.push(o.item);
  s.targetKilled = true; s.burned = 9;
}
const evs = (sim, type) => sim.events.filter((e) => e.type === type);
/** Walk Rook back and forth along a line through (x, y), for `sec` seconds. */
function pace(sim, sec, x, y, dx = 120) {
  const s = sim.state, p = s.player;
  for (let i = 0; i < sec * 60 && s.phase === 'playing'; i++) {
    const k = Math.sin(i / 50);
    p.x = x + k * dx; p.y = y; p.aim = k > 0 ? 0 : Math.PI;
    update(sim, 1 / 60, {});
  }
}

test('the echo: its stage comes from the campaign, and it walks wherever the Hollow is high', () => {
  const c = campaign();
  assert.equal(R.echoStage(c), 1, 'Replay to start with');
  c.chapter = 3; assert.equal(R.echoStage(c), 2);
  c.chapter = 5; assert.equal(R.echoStage(c), 3);
  c.chapter = 7; assert.equal(R.echoStage(c), 4);
  c.chapter = 0; c.echo = { seen: 9, syncs: 0 }; assert.equal(R.echoStage(c), 2, 'floors walked with it count');
  c.chapter = 1;
  c.memory = { hollow: ['hollow_device', 'hollow_device'] };
  assert.equal(R.echoStage(c, 2), 3, 'a stratum the Hollow keeps finding Rook in, one stage on');
  assert.equal(R.echoStage(c, 0), 2);
  const { cfg, s, sim } = tripFloor(0, 5, null, c);
  assert.equal(cfg.echo.stage, 2);
  assert.equal(s.echo.stage, 2);
  // a district, not the Hollow: no echo until the reading rises
  s.tower.hollow = 10;
  run(sim, 4, {});
  assert.equal(s.echo.active, false);
  s.tower.hollow = 80;
  run(sim, 4, {});
  assert.ok(s.echo.active && s.echo.visible, 'the Hollow high: the echo walks');
});

test('echo stages: Replay copies, Deviation strays, Memory stops at things, Interference works the tower', () => {
  const play = (stage) => {
    const { s, sim } = tripFloor(2, 7, (cfg) => { cfg.echo = { stage }; });
    const p = s.player, x = p.x, y = p.y;
    // a corrupted terminal on Rook's path; a reinforcement terminal and a hidden cache by it
    for (const o of s.interactables) if (o.kind !== 'exit') o.x += 9000;
    s.interactables.push({ id: 9001, kind: 'infra', sys: 'corrupt', effect: 'reveal', x: x + 60, y: y + 40, done: false, seen: false, known: false, duration: 1, r: 64 });
    s.interactables.push({ id: 9002, kind: 'infra', sys: 'terminal', x: x - 80, y: y + 60, done: false, seen: false, known: false, duration: 0, r: 64 });
    const seen = { echo_deviate: 0, echo_memory: 0, echo_interfere: 0, echo_shot: 0 };
    for (let k = 0; k < 6; k++) { sim.events.length = 0; pace(sim, 10, x, y); for (const t of Object.keys(seen)) seen[t] += evs(sim, t).length; }
    return { seen, s };
  };
  const r1 = play(1), r2 = play(2), r3 = play(3), r4 = play(4);
  assert.ok(r1.s.echo.seenFloor, 'it walked');
  assert.equal(r1.seen.echo_deviate + r1.seen.echo_memory + r1.seen.echo_interfere, 0, 'Replay only replays');
  assert.ok(r2.seen.echo_deviate > 0 && r2.seen.echo_memory === 0, 'Deviation strays, but remembers nothing');
  assert.ok(r3.seen.echo_memory > 0 && r3.seen.echo_interfere === 0, 'Memory stops at the corrupted terminal');
  assert.ok(r3.s.interactables.find((i) => i.id === 9001).known, 'and marks it');
  assert.ok(r4.seen.echo_interfere > 0, 'Interference works a system by itself');
  assert.ok(r4.s.echo.ints > 0);
});

test('sync plates: Rook on one while the echo replays Rook on the other closes the circuit; alone, nothing', () => {
  let found = null;
  for (let seed = 1; seed < 30 && !found; seed++) {
    const f = tripFloor(2, seed);
    const it = f.s.interactables.find((i) => i.sys === 'sync');
    if (it) found = { ...f, it };
  }
  assert.ok(found, 'the Hollow has sync plates somewhere');
  const { s, sim, it } = found;
  const p = s.player;
  const stand = (x, y, sec) => { for (let i = 0; i < sec * 60; i++) { p.x = x; p.y = y; update(sim, 1 / 60, {}); } };
  assert.equal(sysDef('sync').label, 'Sync plates');
  run(sim, 3, {});
  assert.ok(s.echo.active, 'the echo walks in the Hollow');
  // standing on one plate: the echo comes to the same plate, not the other
  stand(it.x, it.y, 5);
  assert.equal(it.done, false, 'one plate is not a circuit');
  // step on A, then stand on B: two seconds later the echo stands on A
  sim.events.length = 0;
  stand(it.x + 200, it.y + 200, 3);
  stand(it.x, it.y, 0.6);
  stand(it.bx, it.by, 3);
  assert.equal(it.done, true, 'synced');
  assert.equal(evs(sim, 'sync').length, 1, 'one clear event');
  assert.equal(s.lore.synced, 1);
  // and the floor it leaves behind: the report knows, the trip counts it
  const { s: s2, sim: sim2 } = tripFloor(0, 3);
  s2.interactables.push({ id: 9100, kind: 'infra', sys: 'sync', x: s2.player.x, y: s2.player.y, bx: s2.player.x + 150, by: s2.player.y, reward: 'archive', syncT: 0, done: false, seen: true, known: true, duration: 0.5, r: 64 });
  const it2 = s2.interactables.at(-1);
  sim2.events.length = 0;
  for (let i = 0; i < 180; i++) { s2.player.x = i < 60 ? it2.x : it2.bx; s2.player.y = it2.y; update(sim2, 1 / 60, {}); }
  assert.equal(it2.done, false, 'no echo on a quiet district floor: the plate stays dead');
  assert.ok(sim2.events.some((e) => e.type === 'toast' && /dead under your feet/.test(e.text)), 'and says what it needs');
});

test('corrupted terminals raise the Hollow and each does one thing; records terminals show what is wired', () => {
  const use = (effect, setup) => {
    const f = tripFloor(1, 4);
    if (setup) setup(f);
    const it = { id: 9200, kind: 'infra', sys: 'corrupt', effect, x: f.s.player.x, y: f.s.player.y, done: false, seen: true, known: true, duration: 1, r: 64 };
    f.s.interactables.push(it);
    const h0 = f.s.tower.hollow, n0 = f.s.enemies.length;
    sim0(f.sim, it);
    return { ...f, it, h0, n0 };
  };
  const sim0 = (sim, it) => { for (let i = 0; i < 90 && !it.done; i++) { sim.state.player.x = it.x; sim.state.player.y = it.y; update(sim, 1 / 60, { interactHeld: true }); } };
  const a = use('reveal');
  assert.ok(a.it.done && a.s.tower.hollow === a.h0 + 8, 'the Hollow rises');
  assert.ok(a.s.interactables.filter((i) => i.kind === 'cache' && !i.done).every((i) => i.known), 'every cache marked');
  // the code: a code-locked cache will not open, then does
  const b = use('code', (f) => {
    const c = f.s.interactables.find((i) => i.kind === 'cache' && !i.armory);
    for (const i of f.s.interactables) i.secret = null;
    c.secret = 'code'; f.lock = c;
    const p = f.s.player, x = p.x, y = p.y;
    p.x = c.x; p.y = c.y;
    for (let i = 0; i < 60; i++) { p.x = c.x; p.y = c.y; update(f.sim, 1 / 60, { interactHeld: true }); }
    assert.equal(c.done, false, 'code-locked');
    p.x = x; p.y = y;
  });
  assert.ok(b.s.lore.codes.includes(b.lock.id), 'the terminal gave the code');
  sim0(b.sim, b.lock);
  assert.ok(b.lock.done && !b.lock.secret, 'and the locker opens');
  // the bonus: it names one of them; putting that one down pays
  const c = use('bonus');
  const named = c.s.enemies.find((e) => e.named);
  assert.ok(named && named.known, 'one is named');
  assert.ok(objectiveList(c.sim).some((o) => o.optional && /named/.test(o.text)));
  const before = c.s.pickups.length, P = c.s.player;
  named.x = P.x + 90; named.y = P.y; named.hp = named.maxHp = 1; named.shield = 0; named.stunT = 1e6;
  for (let i = 0; i < 90 && !named.dead; i++) update(c.sim, 1 / 60, { ax: named.x, ay: named.y, fire: i % 20 === 0, fireHeld: true });
  assert.ok(named.dead && c.s.pickups.length >= before + 4, 'the named one pays');
  // the summons: walkers come up the lines, the implants are charged
  const d = use('summon', (f) => { f.s.player.spikes = 0; });
  assert.ok(d.s.enemies.length > d.n0 && d.s.enemies.slice(d.n0).every((e) => e.kind === 'walker'), 'walkers');
  assert.equal(d.s.player.spikes, 1, 'a spike left in the port');
  // a records terminal: the two nearest systems are on the map now, and a secret if there is one
  const f = tripFloor(1, 4);
  const p = f.s.player;
  const rec = { id: 9300, kind: 'infra', sys: 'records', x: p.x, y: p.y, done: false, seen: true, known: true, duration: 0.8, r: 64 };
  f.s.interactables.push(rec);
  for (const i of f.s.interactables) if (i.kind === 'infra' && i !== rec) i.known = false;
  sim0(f.sim, rec);
  assert.equal(rec.linked.length, 2);
  assert.ok(rec.linked.every((id) => f.s.interactables.find((i) => i.id === id).known));
});

test('secrets: a locker that opens only with the power out', () => {
  const { s, sim } = tripFloor(0, 6);
  const c = s.interactables.find((i) => i.kind === 'cache' && !i.armory);
  c.secret = 'power';
  const hold = () => { for (let i = 0; i < 70 && !c.done; i++) { s.player.x = c.x; s.player.y = c.y + 4; update(sim, 1 / 60, { interactHeld: true }); } };
  hold();
  assert.equal(c.done, false, 'mag-locked with the power on');
  assert.match(focusPrompt(sim).label, /LOCKED/);
  startBlackout(sim, 'full', s.player.x, s.player.y);
  hold();
  assert.ok(c.done, 'the blackout opens it');
});

test('run events: picked from what the floor allows, never repeated in a trip, the same from the same seed', () => {
  const { RUN_EVENTS } = CONTENT;
  for (let seed = 1; seed <= 16; seed++) {
    const st = seed % 3;
    // the network cut: no event that needs it
    const { s } = tripFloor(st, seed, (cfg) => { cfg.tower = { ...cfg.tower, network: 10 }; });
    const plan = s.lore.plan.map((p) => p.id);
    assert.ok(plan.length >= 1 && plan.length <= 2, 'one or two');
    assert.ok(plan.every((id) => RUN_EVENTS[id].if.network !== true), `no network events with the network down (${plan})`);
    assert.equal(new Set(plan.map((id) => RUN_EVENTS[id].cat)).size, plan.length, 'never two of one category');
    for (const id of plan) {
      const C = RUN_EVENTS[id].if;
      if (C.st) assert.ok(st >= C.st[0] && st <= C.st[1], `${id} in its strata`);
    }
  }
  // the trip remembers: what happened on one floor does not happen again on the next
  const f = tripFloor(1, 8);
  run(f.sim, 10, {});
  const fired = [...f.s.lore.fired];
  assert.ok(fired.length >= 1, 'a start event fired');
  finish(f.s);
  extract(f.sim);
  assert.deepEqual(f.s.report.events, fired);
  const next = R.advanceRoute(f.c, f.cfg, f.s.report);
  assert.ok(next, 'the floor counted');
  {
    for (const id of fired) assert.ok(next.events.includes(id));
    const o = R.routeOptions(f.c, next).find((x) => x.kind !== 'rest');
    const cfg2 = R.routeFloor(f.c, next, o, f.s.report.carry);
    const sim2 = createSim(cfg2, generateLevel(cfg2.level));
    assert.ok(sim2.state.lore.plan.every((p) => !fired.includes(p.id)), 'not again this trip');
  }
  // determinism, through a snapshot
  const g = () => tripFloor(2, 11).sim;
  const x = g(), y = g();
  const input = { mx: 0.6, my: 0.4, fireHeld: true };
  run(x, 50, input); run(y, 50, input);
  assert.equal(snapshot(x), snapshot(y));
  const z = restoreSim(JSON.parse(snapshot(x)), x.level);
  run(x, 50, input); run(z, 50, input);
  assert.equal(snapshot(x), snapshot(z));
});

test('tower memory: written at settlement, read by the next trip down the same stratum, and saved', () => {
  const c = campaign(3);
  c.depth = 3;
  const f = tripFloor(1, 9, null, c);
  f.s.sys.fabricator = true; f.s.sys.relay = true;
  f.s.lore.corrupt = 1;
  f.s.warned.night = true;
  finish(f.s);
  extract(f.sim);
  assert.equal(f.s.report.outcome, 'extracted');
  const sum = R.resolveExpedition(c, f.s.report);
  assert.ok(sum.ok);
  for (const k of ['production_disabled', 'relay_destroyed', 'lockdown_escaped', 'hollow_device']) assert.ok(c.memory.site9.includes(k), k);
  assert.ok(sum.lines.some((l) => /will remember/.test(l.label)));
  // the next trip down Site 9 knows
  const b = R.beginRoute(c, 1, 31);
  assert.ok(b.route.memory.includes('production_disabled'));
  c.activeExpedition = null;
  let checked = false;
  for (let seed = 1; seed < 20 && !checked; seed++) {
    const { s, cfg } = tripFloor(1, seed, null, c);
    assert.ok(cfg.memory.includes('relay_destroyed'));
    assert.equal(s.tower.security, CONTENT.ROUTE.strata[1].tower.security + CONTENT.MEMORY.relay.security, 'security hardened');
    assert.ok(s.alert >= CONTENT.MEMORY.lockdown.alert, 'the alert starts raised');
    if (!s.rooms) assert.ok(s.interactables.some((i) => i.sys === 'hatch'), 'a maintenance hatch, always');
    const fab = s.interactables.find((i) => i.sys === 'fabricator');
    if (fab) { assert.ok(s.enemies.some((e) => e.guard && Math.hypot(e.x - fab.x, e.y - fab.y) < 160), 'the fabricator is guarded'); checked = true; }
    c.activeExpedition = null;
  }
  assert.ok(checked, 'a floor with a fabricator turned up');
  assert.ok(s0Records(c), 'a records terminal says why');
  // the Stacks remember nothing of it
  assert.deepEqual(R.memoryOf(c, 0), []);
  // a save keeps it; junk is dropped
  c.echo = { seen: 4, syncs: 1 };
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(c)))).campaign;
  assert.deepEqual(back.memory, c.memory);
  assert.deepEqual(back.echo, c.echo);
  const junk = R.fromSavePayload({ format: R.SAVE_FORMAT, version: R.SAVE_VERSION, campaign: { ...c, memory: { site9: ['nope', 'relay_destroyed', 4], moon: ['relay_destroyed'] }, echo: { seen: 'x' } } }).campaign;
  assert.deepEqual(junk.memory, { site9: ['relay_destroyed'] });
  assert.deepEqual(junk.echo, { seen: 0, syncs: 0 });
});
function s0Records(c) {
  c.activeExpedition = null;
  const { s, sim } = tripFloor(1, 2, null, c);
  const rec = s.interactables.find((i) => i.sys === 'records');
  if (!rec) return false;
  for (let i = 0; i < 90 && !rec.done; i++) { s.player.x = rec.x; s.player.y = rec.y; update(sim, 1 / 60, { interactHeld: true }); }
  return sim.events.some((e) => e.type === 'toast' && e.text === CONTENT.RECORDS_RELAY);
}

// ---------------------------------------------------------------- relics that change the play, the tower plug-ins, the stratum bosses

/** A bullet of Rook's (or the echo's) placed just short of `e`, heading for it. */
function shotAt(s, e, damage, owner = 'player') {
  const a = 0, x = e.x - 30, y = e.y;
  s.bullets.push({ id: s.nextId++, x, y, px: x, py: y, vx: Math.cos(a) * 1000, vy: Math.sin(a) * 1000, damage, owner, life: 0.2, kind: owner, stagger: false, src: null, grazed: false,
    pierce: 0, robotMul: 1, chain: 0, chainRange: 0, stun: 0, heavy: false, hit: [], bounce: 0, explode: null, big: false, ground: false, hollow: false, pellet: false });
}
/** Override what is at (x, y), standing a little way off and aiming at it. */
function overrideAt(sim, x, y, from = 90) {
  const p = sim.state.player;
  p.x = x - from; p.y = y; p.spikes = 3; p.aim = 0;
  update(sim, 1 / 60, { hack: true, ax: x, ay: y });
}

test('relics that change the play: Relay capacitor, Burnout, Echo relay, Cargo stabilizer, Ghost protocol, optics, Severance', async () => {
  const { RELIC_FX, CARGO, relicPool, RELICS: RR } = await import('../js/content.js');
  const { raiseAlert, startBlackout, visionRadius, cargoCap, towerState, spikeKeep } = await import('../js/sim.js');
  // Relay capacitor: a disrupted system, and the next spike inside the window comes back out
  {
    const { sim, s, p } = tower();
    giveRelic(sim, 'relay_cap', true);
    s.tower.network = 90;
    const j = infraAt(s, 'junction', p.x + 100, p.y);
    const t = infraAt(s, 'terminal', p.x + 100, p.y);
    overrideAt(sim, t.x, t.y);
    assert.ok(t.done && s.fx.relay > 0, 'terminal jammed, capacitor charged');
    assert.equal(p.spikes, 2, 'that one was spent');
    assert.equal(spikeKeep(sim), 1);
    j.x = t.x; j.y = t.y; t.x += 9000;
    update(sim, 1 / 60, { hack: true });
    assert.ok(j.surged, 'junction spiked');
    assert.equal(p.spikes, 2, 'the spike came back out');
    assert.ok(spikeKeep(sim) < 1, 'once');
  }
  // Burnout protocol: retired with Overclock; a run that holds it keeps it, nobody finds it again
  {
    assert.ok(RR.burnout.retired && !relicPool().includes('burnout'));
    const { sim, s } = tower();
    giveRelic(sim, 'burnout', true);
    assert.ok(s.player.relics.includes('burnout'));
    run(sim, 0.5, { mx: 1 });
  }
  // Echo relay: the echo's shots stagger what they hit; without it they do not
  for (const held of [false, true]) {
    const { sim, s } = tower();
    if (held) giveRelic(sim, 'echo_relay', true);
    const [m] = lineUp(sim, ['bandit']);
    s.player.y -= 300;
    shotAt(s, m, 0, 'echo');
    update(sim, 1 / 60, {});
    assert.equal(m.stunT > 0, held, `echo relay ${held}`);
    assert.equal(sim.cache.mods.echoRelay, held ? 1 : 0, 'the flag the echo can read');
  }
  // Cargo stabilizer: more room, and a bigger chute
  {
    const { sim, s } = tower();
    const cap = cargoCap(s);
    giveRelic(sim, 'cargo_stab', true);
    assert.equal(cargoCap(s), cap + 4);
    s.carried.loot = Array.from({ length: 9 }, (_, i) => ({ name: `find ${i}`, value: 5, bulk: 1 }));
    const chute = infraAt(s, 'chute', s.player.x + 20, s.player.y);
    holdUse(sim, chute);
    assert.equal(s.secured.length, CARGO.chute + 3);
  }
  // Ghost protocol: after a system, the alert rises half as fast
  for (const held of [false, true]) {
    const { sim, s, p } = tower();
    if (held) giveRelic(sim, 'ghost_proto', true);
    const t = infraAt(s, 'terminal', p.x + 100, p.y);
    overrideAt(sim, t.x, t.y);
    s.alert = 0;
    raiseAlert(sim, 10);
    assert.equal(Math.round(s.alert), held ? 5 : 10);
  }
  // Dark-adapted optics: a blackout no longer cuts Rook's sight or the map
  {
    const { sim, s } = tower();
    startBlackout(sim, 'full', s.player.x, s.player.y);
    const dim = visionRadius(sim);
    assert.ok(towerState(sim).dark);
    giveRelic(sim, 'dark_adapt', true);
    assert.ok(visionRadius(sim) > dim * 1.4);
    assert.ok(!towerState(sim).dark, 'the map keeps its feed');
  }
  // Severance hook: kill a linked-up trooper and the linked units seize; charge comes back
  {
    const { sim, s } = tower();
    giveRelic(sim, 'severance', true);
    const [sup, a, b] = lineUp(sim, ['trooper', 'guard', 'guard']);
    for (const e of [sup, a, b]) { e.state = 'engage'; e.y += 200; }
    run(sim, 0.4, {});
    assert.ok(a.link === sup.id, 'linked');
    s.player.spikes = 0;
    sup.hp = 1; shotAt(s, sup, 50);
    update(sim, 1 / 60, {});
    assert.ok(sup.dead && a.stunT > 0 && !a.link, 'the link snapped and the guard seized');
    assert.equal(s.player.spikes, RELIC_FX.severance.spikes, 'a spike out of its uplink');
  }
  // retired relics are honoured but never found again; ids this build does not know are dropped
  assert.ok(!relicPool().includes('overclock') && !relicPool().includes('heat_sink'));
  assert.equal(runMods(['heat_sink']).heat, 1);
  const { sim } = armed([]);
  const old = JSON.parse(snapshot(sim));
  old.player.relics = ['no_such_relic', 'hollow_point'];
  const back = restoreSim(old, sim.level);
  assert.deepEqual(back.state.player.relics, ['hollow_point']);
  run(back, 0.5, { fire: true, fireHeld: true });
});

test('the tower plug-ins: the Junction tap reaches further and carries one more; the Kickback loop pays for dodged hits', async () => {
  const { OVERRIDE, pluginMods } = await import('../js/content.js');
  const { overridePreview, spikeCap } = await import('../js/sim.js');
  const { TRAITS: T } = await import('../js/content.js');
  assert.ok(T.jtap && T.kickback);
  {
    const { sim, s, p } = tower();
    const j = infraAt(s, 'junction', p.x + 450, p.y);
    p.aim = 0;
    assert.equal(overridePreview(sim), null, 'out of reach');
    s.config.character.traits = ['jtap']; sim.cache.plug = pluginMods(['jtap']);
    assert.equal(overridePreview(sim)?.type, 'junction', 'in reach');
    assert.equal(spikeCap(s.config.character), OVERRIDE.cap + 1, 'one more spike');
    j.x = p.x + 100;
    const [robot] = lineUp(sim, ['guard']);
    robot.x = p.x + 450; robot.y = p.y; j.x += 9000;
    assert.equal(overridePreview(sim), null, 'machines: no further');
    // the drawback: hits hurt more
    p.hp = p.maxHp = 1000; p.iframes = 0;
    const { damagePlayerForTest } = { damagePlayerForTest: null };
    void damagePlayerForTest;
    assert.ok(sim.cache.plug.hurt > 1);
  }
  {
    const { sim, s, p } = tower();
    s.config.character.traits = ['kickback']; sim.cache.plug = pluginMods(['kickback']);
    p.stamina = 10; p.iframes = 1;
    s.bullets.push({ id: s.nextId++, x: p.x - 30, y: p.y, px: p.x - 30, py: p.y, vx: 900, vy: 0, damage: 10, owner: 'enemy', life: 0.3, kind: 'pistol', stagger: false, src: { kind: 'bandit', faction: 'saints', id: 0 }, grazed: false,
      pierce: 0, robotMul: 1, chain: 0, chainRange: 0, stun: 0, heavy: false, hit: [], bounce: 0, explode: null, big: false, ground: false, hollow: false, pellet: false });
    update(sim, 1 / 60, {}); update(sim, 1 / 60, {});
    assert.ok(p.stamina >= 39, 'stamina back');
  }
});

test('synergies: the Saboteur, the Scrapper and the Archivist builds', async () => {
  const { SYNERGIES, RELIC_FX, RELICS: RR, OVERRIDE, PLUGINS } = await import('../js/content.js');
  const { synergiesOf, raiseAlert, startBlackout, killEnemy } = await import('../js/sim.js');
  for (const [id, S] of Object.entries(SYNERGIES)) if (!S.retired && id !== 'overdrive') for (const r of S.needs) assert.ok(RR[r] && !RR[r].retired, `${id} needs ${r}, which can be found`);
  const builds = new Set(Object.values(SYNERGIES).map((S) => S.build).filter(Boolean));
  assert.deepEqual([...builds].sort(), ['archivist', 'saboteur', 'scrapper']);
  // Saboteur: every system calms the tower, every third gives a spike back
  {
    const { sim, s, p } = tower();
    giveRelic(sim, 'relay_cap', true); giveRelic(sim, 'ghost_proto', true);
    assert.ok(synergiesOf(p.relics).includes('saboteur'));
    s.alert = 40; s.tower.network = 90; s.fx.sabotage = RELIC_FX.sabotage.every - 1;
    const t = infraAt(s, 'terminal', p.x + 100, p.y);
    overrideAt(sim, t.x, t.y);
    assert.equal(p.spikes, 3, 'spent one, got one back');
    assert.ok(s.alert <= 40 - 20 - RELIC_FX.sabotage.lower + 0.1);
  }
  // Lights out: no alert at all in the dark
  {
    const { sim, s, p } = tower();
    giveRelic(sim, 'dark_adapt', true); giveRelic(sim, 'ghost_proto', true);
    startBlackout(sim, 'full', p.x, p.y);
    s.alert = 10; raiseAlert(sim, 20);
    assert.equal(s.alert, 10);
  }
  // Scrapper: Strip-down doubles what dead machines give up; Hotwire burns a spiked machine out with the spike
  {
    const { sim, s, p } = tower();
    for (const r of ['core_shard', 'scrap_plating', 'skeleton_key', 'severance']) giveRelic(sim, r, true);
    assert.ok(synergiesOf(p.relics).includes('strip_down') && synergiesOf(p.relics).includes('hotwire'));
    const base = OVERRIDE.salvage.robot;
    OVERRIDE.salvage.robot = 0.5; PLUGINS.salvage.robot = 0.5;
    const [m] = lineUp(sim, ['guard']);
    killEnemy(sim, m, 0);
    OVERRIDE.salvage.robot = base; PLUGINS.salvage.robot = 0.035;
    assert.ok(s.pickups.some((k) => k.kind === 'spike') && s.pickups.some((k) => k.kind === 'plugin'), 'doubled to certain');
    const [r] = lineUp(sim, ['guard']);
    r.x = p.x + 120; r.y = p.y; p.aim = 0; p.spikes = 3; s.tower.network = 90;
    sim.cache.mods.keep = 0;
    update(sim, 1 / 60, { hack: true });
    assert.ok(r.hackT > 0 && r.hotwired);
    run(sim, OVERRIDE.ally.robot + 0.5, {});
    assert.ok(r.dead, 'it burned out with the spike');
  }
  // Archivist: the echo hits harder and its stagger sticks; Clean manifest: finds worth more
  {
    const { sim, s } = tower();
    giveRelic(sim, 'echo_relay', true); giveRelic(sim, 'cargo_stab', true);
    const [m] = lineUp(sim, ['bandit']);
    s.player.y -= 300;
    const hp = m.hp;
    shotAt(s, m, 0, 'echo'); update(sim, 1 / 60, {});
    assert.ok(hp - m.hp > 30, 'harder');
    assert.ok(m.stunT > RELIC_FX.echoRelay.stun, 'staggered longer');
    assert.ok(Math.abs(runMods(['cargo_stab', 'magnet_coil']).loot - 1.2) < 1e-9);
  }
  assert.ok(Math.abs(runMods(['burnout', 'hair_trigger']).reload - 1.3) < 1e-9, 'Overdrive still works in a run that holds Burnout');
});

/** A Descent boss floor with Rook walked into the boss room, the boss arrived and frozen in place. */
function bossFloor(floor, seed = 5) {
  const c = campaign(); c.chapter = 1;
  const offer = R.availableMissions(c).find((m) => m.kind === 'descent');
  const b = R.beginExpedition(c, offer.id, seed);
  const F = DESCENT.floors[floor - 1];
  const config = { ...b.config, floor, level: { ...b.config.level, floor }, objective: { kind: 'kill', enemy: F.boss, label: 'Kill it', zone: '' } };
  const level = generateLevel(config.level);
  const sim = createSim(config, level);
  const s = sim.state, p = s.player;
  p.hp = p.maxHp = 1e6;
  const room = level.rooms.find((r) => r.role === 'boss');
  p.x = (room.x0 + room.x1) / 2; p.y = (room.y0 + room.y1) / 2 + 90;
  update(sim, 1 / 60, {});
  run(sim, 1.2, {});
  const boss = s.enemies.find((e) => e.id === s.boss);
  return { sim, s, p, room, boss, parts: () => s.interactables.filter((i) => s.bossSys?.parts.includes(i.id)) };
}

test('boss systems: the Saint\'s beacon, the Overseer\'s conduits, the Warden\'s nodes', async () => {
  const { BOSSES } = await import('../js/content.js');
  const { bossState, haunted, startBlackout } = await import('../js/sim.js');
  for (let seed = 1; seed <= 4; seed++) for (let floor = 1; floor <= 3; floor++) {
    const L = generateLevel({ gen: 'descent', floor, seed });
    assert.deepEqual(validateLevel(L), []);
    const B = BOSSES[DESCENT.floors[floor - 1].boss];
    assert.equal(L.items.filter((i) => i.sys === B.sys).length, B.count, `floor ${floor} seed ${seed}: the boss's system is in its room`);
  }
  // the Saint: a beacon calls more Saints and raises the alert, until it is smashed; then a frenzy, open to a wall
  {
    const { sim, s, boss, parts } = bossFloor(1);
    assert.equal(boss.kind, 'brute');
    assert.equal(s.bossSys.kind, 'brute');
    assert.equal(bossState(sim).name, 'THE SAINT');
    boss.stunT = 1e6;
    const n0 = s.enemies.length, a0 = s.alert;
    run(sim, 7.5, {});
    assert.ok(s.enemies.length > n0, 'the beacon called Saints');
    assert.ok(s.alert > a0 + 5);
    holdUse(sim, parts()[0]);
    assert.ok(parts()[0].done && boss.frenzy && boss.wallStun, 'beacon down: frenzy');
    assert.match(bossState(sim).phase, /BEACON DOWN/);
    const n1 = s.enemies.filter((e) => !e.dead).length;
    run(sim, 12, {});
    assert.ok(s.enemies.filter((e) => !e.dead).length <= n1, 'nobody else comes');
    boss.stunT = 1; boss.x = s.player.x + 200; boss.y = s.player.y;
    const hp = boss.hp; shotAt(s, boss, 100); update(sim, 1 / 60, {});
    assert.ok(hp - boss.hp > 150, 'stunned, it takes more');
  }
  // the Overseer: shielded while a conduit is live; a blackout drops the shield, blinds it, and sends its turrets wild
  {
    const { sim, s, p, boss, parts } = bossFloor(2);
    assert.equal(boss.kind, 'overseer');
    assert.equal(parts().length, 2);
    assert.equal(s.enemies.filter((e) => e.bossTurret && !e.dead).length, 2, 'its two turrets');
    boss.stunT = 1e6;
    const hit = () => { const hp = boss.hp; shotAt(s, boss, 100); update(sim, 1 / 60, {}); return hp - boss.hp; };
    assert.ok(bossState(sim).shielded);
    assert.ok(hit() < 20, 'shielded');
    // a full blackout kills the conduits' feed: shield down, the Overseer blind, its turrets firing wild
    startBlackout(sim, 'full', p.x, p.y);
    run(sim, 0.1, {});
    assert.ok(!bossState(sim).shielded && s.bossSys.blind && boss.blindAim > 0);
    assert.match(bossState(sim).phase, /BLIND/);
    assert.ok(hit() > 90, 'the shield is down in the dark');
    const t = s.enemies.find((e) => e.bossTurret);
    t.spawnT = 0;
    sim.events.length = 0;
    run(sim, 1.2, {});
    assert.ok(sim.events.filter((ev) => ev.type === 'enemy_shot' && ev.id === t.id).length >= 2, 'the turrets fire wild');
    s.blackout.t = 0.01; run(sim, 0.2, {});
    assert.ok(bossState(sim).shielded, 'power back, shield back');
    // conduits: one by Override, one by hand
    const [c1, c2] = parts();
    for (const e of s.enemies) if (e !== boss) { e.x = 60; e.y = 60; }
    overrideAt(sim, c1.x, c1.y);
    assert.ok(c1.done, 'overridden');
    assert.match(bossState(sim).phase, /1 CONDUIT/);
    holdUse(sim, c2);
    assert.ok(c2.done);
    boss.x = p.x + 200; boss.y = p.y;
    assert.ok(!bossState(sim).shielded);
    assert.match(bossState(sim).phase, /SHIELD DOWN/);
    assert.ok(hit() > 90);
  }
  // the Warden: nodes heal it and raise the Hollow; the echo walks with the fight and its shots cut nodes
  {
    const { sim, s, p, boss, parts, room } = bossFloor(3);
    assert.equal(boss.kind, 'warden');
    assert.ok(haunted(sim), 'the fight is haunted');
    boss.stunT = 1e6;
    boss.hp = boss.maxHp - 300;
    const hp = boss.hp, hollow = s.tower.hollow;
    run(sim, 1.5, {});
    assert.ok(boss.hp > hp + 10, 'the nodes heal it');
    assert.ok(s.tower.hollow > hollow, 'and raise the Hollow');
    const [n1, n2, n3] = parts();
    p.x = n1.x; p.y = n1.y - 260;   // out of the echo's line of fire
    for (let k = 0; k < 3 && !n1.done; k++) { shotAt(s, n1, 0, 'echo'); run(sim, 0.1, {}); }
    assert.ok(n1.done, 'the echo cut a node');
    shotAt(s, n2, 100); run(sim, 0.1, {});
    assert.ok(!n2.done, 'Rook\'s own shots do not');
    boss.stunT = 0;
    overrideAt(sim, n2.x, n2.y);
    assert.ok(n2.done && boss.stunT > 0, 'overridden, and the Warden staggers');
    assert.match(bossState(sim).phase, /1 NODE/);
    holdUse(sim, n3);
    assert.ok(n3.done);
    assert.match(bossState(sim).phase, /UNTETHERED/);
    boss.stunT = 1e6; boss.x = (room.x0 + room.x1) / 2; boss.y = (room.y0 + room.y1) / 2; p.x = boss.x - 150; p.y = boss.y;
    const h2 = boss.hp; run(sim, 1, {});
    assert.ok(boss.hp <= h2, 'no more healing');
    const h3 = boss.hp; shotAt(s, boss, 100); update(sim, 1 / 60, {});
    assert.ok(h3 - boss.hp > 110, 'exposed');
    // the boss goes down: its system goes with it
    boss.hp = 1; shotAt(s, boss, 100); run(sim, 0.2, {});
    assert.ok(s.bossSys.over && !haunted(sim));
  }
});

test('a boss fight is deterministic through a snapshot', () => {
  for (const floor of [2, 3]) {
    const a = bossFloor(floor, 9).sim, b = bossFloor(floor, 9).sim;
    const input = { mx: 0.3, my: -1, ax: a.state.player.x + 200, ay: a.state.player.y - 100, fireHeld: true, fire: true };
    run(a, 3, input); run(b, 3, input);
    assert.equal(snapshot(a), snapshot(b));
    const c = restoreSim(JSON.parse(snapshot(a)), a.level);
    run(a, 3, input); run(c, 3, input);
    assert.equal(snapshot(a), snapshot(c), `floor ${floor}`);
  }
});

// ---------------------------------------------------------------- WARDEN's heavy

test('the WARDEN heavy: a rare Meridian unit in Site 9, its elite floors, the Foundry, and one HIGH-alert wave a floor', async () => {
  const { ALERT, ROUTE } = await import('../js/content.js');
  const { raiseAlert } = await import('../js/sim.js');
  const H = ENEMIES.heavy;
  assert.equal(H.faction, 'meridian');
  assert.ok(H.rare && !H.robot && H.ai !== 'ranged', 'a person who never falls back');
  assert.ok(H.hp > ENEMIES.crusher.hp && H.speed < ENEMIES.trooper.speed, 'tough and slow');
  // an elite floor in Site 9 brings one more of them, and still builds
  const c = campaign();
  c.depth = 1;
  const b = R.beginRoute(c, 1, 5);
  assert.ok(b.ok, b.reason);
  const cfg = R.routeFloor(c, b.route, { kind: 'elite', id: 'job:salvage' });
  assert.equal(cfg.level.mix.heavy, JOBS.salvage.level.mix.heavy + ROUTE.strata[1].eliteMix.heavy);
  const L = generateLevel(cfg.level);
  assert.deepEqual(validateLevel(L), []);
  const all = [...L.spawns, ...L.waves.flatMap((w) => w.units)];
  assert.ok(all.some((u) => u.kind === 'heavy'), 'out on the floor');
  assert.ok(all.filter((u) => u.kind === 'heavy').length < all.filter((u) => u.kind === 'trooper').length, 'rarer than troopers');
  // the Foundry: at most one in any room's wave, and it does turn up
  let seen = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const F = generateLevel({ gen: 'descent', floor: 2, seed, pool: R.gunPool(c) });
    for (const r of Object.values(F.rooms)) for (const w of r.waves || []) { const n = w.filter((u) => u.kind === 'heavy').length; assert.ok(n <= 1); seen += n; }
  }
  assert.ok(seen > 0, 'the Foundry has them');
  // HIGH: the first Meridian wave brings one; the next does not
  const { sim, s } = tower();
  raiseAlert(sim, 55);
  const w = sim.level.waves[0];
  const units = [{ kind: 'guard', x: w.x + 60, y: w.y }, { kind: 'trooper', x: w.x + 60, y: w.y }];
  triggerWave(sim, units.map((u) => ({ ...u })));
  assert.equal(s.enemies.filter((e) => e.kind === ALERT.high.heavy).length, 1, 'one heavy with the wave');
  triggerWave(sim, units.map((u) => ({ ...u })));
  assert.equal(s.enemies.filter((e) => e.kind === ALERT.high.heavy).length, 1, 'only once a floor');
});

// ---- shortcuts (SHORTCUTS): sealed ways through a stratum that stay open between trips

/** A stratum-0 floor with shortcut `id` sealed on it for sure (as a lead, unless `lead` is false). */
function sealedFloor(id, seed = 5, camp = null, lead = true) {
  const R0 = CONTENT.SHORTCUT_RULES, was = [R0.lead, R0.chance];
  R0.lead = 1; R0.chance = 1;
  try {
    return tripFloor(0, seed, (cfg) => { cfg.shortcutSeal = { pool: [id], leads: lead ? [id] : [] }; }, camp);
  } finally { [R0.lead, R0.chance] = was; }
}

test('shortcuts: a sealed one opens on its terms, and stays open through settlement and a reload', () => {
  const { c, sim, s } = sealedFloor('stacks_bypass');
  const it = s.interactables.find((i) => i.sys === 'shortcut');
  assert.ok(it, 'the sealed shortcut is on the floor');
  assert.equal(it.short, 'stacks_bypass');
  assert.ok(s.interactables.some((i) => i.sys === 'junction' || i.sys === 'relay'), 'a power seal comes with a way to cut the power');
  // power-sealed: working it with the lights on does nothing
  s.player.x = it.x + 20; s.player.y = it.y;
  run(sim, 3, { interactHeld: true });
  assert.equal(it.done, false, 'still sealed');
  assert.ok(focusPrompt(sim).label.startsWith('SEALED'));
  startBlackout(sim, 'full', it.x, it.y);
  run(sim, 3, { interactHeld: true });
  assert.equal(it.done, true, 'with the power cut it opens');
  assert.ok(s.shortcut.opened);
  // Rook goes down after: the shortcut still counts
  s.player.hp = 0;
  run(sim, 3, {});
  assert.equal(s.report.outcome, 'died');
  assert.deepEqual(s.report.shortcut.opened, ['stacks_bypass']);
  const sum = R.resolveExpedition(c, s.report);
  assert.ok(sum.ok);
  assert.ok(R.shortcutOpen(c, 'stacks_bypass'), 'open in the campaign');
  assert.deepEqual(sum.archive.shortcuts, ['stacks_bypass'], 'in the Run Archive');
  // save and reload
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(c)))).campaign;
  assert.ok(R.shortcutOpen(back, 'stacks_bypass'));
  assert.deepEqual(back.runs.at(-1).shortcuts, ['stacks_bypass']);
  const junk = R.fromSavePayload({ format: R.SAVE_FORMAT, version: R.SAVE_VERSION, campaign: { ...c, shortcuts: [{ id: 'nope' }, 'x', { id: 'stacks_shaft', n: 'q' }, { id: 'stacks_shaft' }], shortcutLeads: ['stacks_shaft', 'site9_lift', 4] } }).campaign;
  assert.deepEqual(junk.shortcuts, [{ id: 'stacks_shaft', n: 0 }]);
  assert.deepEqual(junk.shortcutLeads, ['site9_lift'], 'leads that are open or unknown are dropped');
});

test('shortcuts: a service lift is only surveyed the first time; the lead brings it back, openable in a lockdown', () => {
  const f = sealedFloor('stacks_lift', 5, null, false);
  const it = f.s.interactables.find((i) => i.sys === 'shortcut');
  assert.ok(it && it.survey, 'first sight is a survey');
  f.s.player.x = it.x + 20; f.s.player.y = it.y;
  run(f.sim, 2, { interactHeld: true });
  assert.ok(it.done && f.s.shortcut.found && !f.s.shortcut.opened, 'surveyed, not open');
  f.s.player.hp = 0; run(f.sim, 3, {});
  R.resolveExpedition(f.c, f.s.report);
  assert.equal(R.shortcutOpen(f.c, 'stacks_lift'), false);
  assert.ok(f.c.shortcutLeads.includes('stacks_lift'), 'a lead');
  // the next trip down: the lead is in the floor's pool, and the seal opens, but only in a lockdown
  const b = R.beginRoute(f.c, 0, 6);
  assert.deepEqual(R.routeFloor(f.c, b.route, b.options.find((o) => o.kind !== 'rest')).shortcutSeal.leads, ['stacks_lift']);
  R.resolveMissing(f.c);
  const g = sealedFloor('stacks_lift', 6, f.c);
  const it2 = g.s.interactables.find((i) => i.sys === 'shortcut');
  assert.equal(it2.survey, false);
  g.s.player.x = it2.x + 20; g.s.player.y = it2.y;
  run(g.sim, 3, { interactHeld: true });
  assert.equal(it2.done, false, 'only in a lockdown');
  g.s.warned.night = true;
  run(g.sim, 3, { interactHeld: true });
  assert.ok(it2.done && g.s.shortcut.opened);
});

test('shortcuts: open ones are doors at the lift; a skip advances the floor; the boss lift cuts a part', () => {
  const c = campaign();
  c.shortcuts = [{ id: 'stacks_shaft', n: 1 }, { id: 'stacks_lift', n: 2 }, { id: 'site9_shaft', n: 3 }];
  const b = R.beginRoute(c, 0, 5);
  const skip = b.options.find((o) => o.kind === 'shortcut');
  assert.ok(skip, 'the shaft is a door at the first stop');
  assert.equal(skip.gives, 'skip');
  assert.equal(b.options.filter((o) => o.kind === 'shortcut').length, 1, 'only this stratum\'s, and not the boss lift yet');
  const t = R.takeShortcut(c, b.route, null, skip, 100);
  assert.ok(t.ok, t.reason);
  assert.equal(t.route.f, 1, 'a floor skipped');
  assert.equal(t.route.cleared, 0, 'and not cleared: no pay for it');
  assert.equal(t.route.shortcut, 'stacks_shaft');
  assert.ok(!t.options.some((o) => o.kind === 'shortcut' || o.kind === 'rest'), 'one shortcut a trip; no safehouse right after');
  assert.equal(R.takeShortcut(c, t.route, null, skip, 100).ok, false, 'not twice');
  const cfg = R.routeFloor(c, t.route, t.options[0]);
  assert.match(cfg.title, /floor 2 of 3/);
  assert.deepEqual(validateLevel(generateLevel(cfg.level)), []);
  // a trip that did not use one: the boss stop offers the service lift as well as the ordinary door
  const atBoss = R.routeOptions(c, { ...b.route, f: 2 });
  assert.equal(atBoss[0].kind, 'boss');
  const lift = atBoss.find((o) => o.kind === 'shortcut');
  assert.ok(lift && lift.gives === 'boss');
  const bc = R.routeFloor(c, { ...b.route, f: 2 }, lift, null);
  assert.equal(bc.floorKind, 'boss');
  assert.equal(bc.route.shortcut, 'stacks_lift');
  const sim = createSim(bc, generateLevel(bc.level));
  assert.ok(sim.state.interactables.some((i) => i.sys === 'beacon' && i.done), 'the beacon is already down');
  assert.ok(sim.state.alert >= CONTENT.SHORTCUT_RULES.boss.alert, 'and the alert is up');
});

test('shortcuts: a floor with one is deterministic through a snapshot', () => {
  const a = sealedFloor('stacks_shaft', 9), b = sealedFloor('stacks_shaft', 9);
  assert.ok(a.s.shortcut && a.s.interactables.some((i) => i.sys === 'shortcut'));
  const input = { mx: 1, my: 0.2, interactHeld: true };
  run(a.sim, 2, input); run(b.sim, 2, input);
  assert.equal(JSON.stringify(snapshot(a.sim)), JSON.stringify(snapshot(b.sim)));
  const back = restoreSim(JSON.parse(snapshot(a.sim)), a.level);
  run(a.sim, 2, input); run(back, 2, input);
  assert.equal(JSON.stringify(snapshot(a.sim)), JSON.stringify(snapshot(back)));
});

// ---- Mercy Deck grows ------------------------------------------------------------------------------

/** A campaign at each stage of the deck's growth. */
function deckStages() {
  const c = campaign();
  const stages = [['new', JSON.parse(JSON.stringify(c))]];
  c.chapter = 1; stages.push(['chapter 1', JSON.parse(JSON.stringify(c))]);
  c.deaths = 1; stages.push(['first death', JSON.parse(JSON.stringify(c))]);
  c.runs = [{ n: 1, outcome: 'died', st: 0, where: 'The Stacks', cleared: 1, boss: false, chapters: [], systems: [], contraband: [], lost: 0, killedBy: 'a Rust Saint', line: 'x' }];
  stages.push(['first trip', JSON.parse(JSON.stringify(c))]);
  c.intel = 4; c.sections = ['network']; stages.push(['network', JSON.parse(JSON.stringify(c))]);
  c.depth = 2; c.chapter = 4; stages.push(['site 9 open', JSON.parse(JSON.stringify(c))]);
  return stages;
}

test('the deck grows: areas open when their condition is met, from fields the campaign already has', () => {
  const want = [
    ['market', 'lift'], ['market', 'lift', 'lowtide'], ['market', 'lift', 'lowtide', 'clinic'], ['market', 'lift', 'lowtide', 'clinic', 'wall'],
    ['market', 'lift', 'lowtide', 'clinic', 'wall', 'backroom'], ['market', 'lift', 'lowtide', 'clinic', 'wall', 'backroom', 'gantry'],
  ];
  deckStages().forEach(([name, c], k) => assert.deepEqual(R.deckAreas(c), want[k], name));
  const c = campaign();
  c.investments = ['clinic'];
  assert.ok(R.deckAreaOpen(c, 'clinic'), 'restocking the clinic opens its back room too');
  for (const [id, A] of Object.entries(CONTENT.DECK_AREAS)) {
    assert.ok(A.name, id);
    if (A.opens) assert.ok(A.arrive && A.hint, `${id} has an arrival line and a hint`);
  }
});

test('the deck at every growth stage validates, holds its people, and shutters what is shut', () => {
  for (const [name, c] of deckStages()) for (const arrive of ['trail', 'saloon', 'clinic']) {
    const cfg = R.townConfig(c, arrive);
    const L = generateLevel(cfg.level);
    assert.deepEqual(validateLevel(L), [], `${name} (${arrive})`);
    const open = R.deckAreas(c);
    // everyone who can be talked to, and every counter, can be walked up to
    const nav = buildNav(L), dist = floodFrom(L, nav, L.start.x, L.start.y);
    for (const n of L.npcs) {
      const i = nearestNav(L, nav, Math.floor(n.y / 16) * L.w + Math.floor(n.x / 16), 4);
      assert.ok(i >= 0 && dist[i] >= 0, `${name}: ${n.name} can be reached`);
    }
    for (const shop of ['saloon', 'store', 'hall', 'gunsmith', 'stable', 'outfitter', 'clinic', 'telegraph', 'atm']) assert.ok(L.items.some((it) => it.kind === 'shop' && it.shop === shop), `${name}: ${shop}`);
    assert.ok(L.items.some((it) => it.kind === 'board') && L.items.some((it) => it.kind === 'ride'), `${name}: the board and the lift`);
    assert.ok(L.npcs.some((n) => n.role === 'marshal'), `${name}: the marshal`);
    for (const a of L.areas) {
      assert.equal(a.open, open.includes(a.id), `${name}: ${a.id}`);
      assert.equal(L.items.some((it) => it.kind === 'shutter' && it.area === a.id), !a.open, `${name}: ${a.id} shutter`);
      for (const who of CONTENT.DECK_AREAS[a.id].people || []) assert.equal(L.npcs.some((n) => n.name === who.name && n.area === a.id), a.open, `${name}: ${who.name}`);
    }
    assert.equal(L.items.some((it) => it.kind === 'grave'), open.includes('wall'), `${name}: the Wall`);
    if (open.includes('backroom')) {
      const spot = L.items.find((it) => it.shop === 'network');
      const room = L.areas.find((a) => a.id === 'backroom');
      assert.ok(spot.x > room.x0 && spot.x < room.x1 && spot.y > room.y0 && spot.y < room.y1, 'the Network spot is in the back room');
    }
    if (open.includes('gantry')) assert.ok(L.outlook.length, 'the gantry looks out on the city');
    // compact: every shop counter is a short walk from the lift
    const lift = L.items.find((it) => it.kind === 'ride');
    for (const it of L.items.filter((x) => x.kind === 'shop')) assert.ok(Math.hypot(it.x - lift.x, it.y - lift.y) / 32 < 70, `${name}: ${it.shop} is near the lift`);
    // the deck runs as a town
    const sim = createSim(cfg, L);
    run(sim, 0.5, { mx: 1 });
    if (open.includes('lowtide')) {
      const shut = sim.state.interactables.filter((i) => i.kind === 'shutter');
      for (const i of shut) assert.match(i.text, /\w/);
    }
  }
  // waking up in the clinic's back room once it is open
  const [, last] = deckStages().at(-1);
  const L = generateLevel(R.townConfig(last, 'clinic').level);
  const ward = L.areas.find((a) => a.id === 'clinic');
  assert.ok(L.start.x > ward.x0 && L.start.x < ward.x1 && L.start.y > ward.y0 && L.start.y < ward.y1, 'Rook wakes in the back room');
});

test('a reload keeps the deck as it was grown, and a shutter says what opens it', () => {
  const [, c] = deckStages().at(-2);
  const back = R.fromSavePayload(JSON.parse(JSON.stringify(R.toSavePayload(c)))).campaign;
  assert.deepEqual(R.deckAreas(back), R.deckAreas(c));
  assert.deepEqual(R.townConfig(back).level.areas, R.townConfig(c).level.areas);
  const L = generateLevel(R.townConfig(back).level);
  const sim = createSim(R.townConfig(back), L);
  const shut = sim.state.interactables.find((i) => i.kind === 'shutter');
  assert.ok(shut && shut.text.includes(CONTENT.DECK_AREAS.gantry.hint), 'the gantry is still shut, with its hint');
  sim.state.player.x = shut.x; sim.state.player.y = shut.y;
  run(sim, 0.2);
  assert.match(focusPrompt(sim).label, /^Shut\./);
});

test('clutter and wrecks are chosen at level build: deterministic, solid, and they cut nothing off', async () => {
  const { PH_BOX } = await import('../js/data/ph.js');
  const { footTiles, wreckFit, SHOT_H } = await import('../js/gen/dress.js');
  const specs = [{ gen: 'town', seed: 20251 }, ...Object.values(CHAPTERS).map((d) => d.level).filter(Boolean).slice(0, 7).map((l) => ({ ...l, seed: 3 })),
    ...[1, 2, 3].map((floor) => ({ gen: 'descent', floor, seed: 9 }))];
  let clutter = 0, wrecks = 0;
  for (const spec of specs) {
    const L = generateLevel(spec), L2 = generateLevel(spec);
    assert.deepEqual(L.clutter, L2.clutter, `${spec.gen}: same clutter for the same seed`);
    assert.deepEqual(L.wrecks, L2.wrecks, `${spec.gen}: same wrecks for the same seed`);
    assert.deepEqual([...L.flags], [...L2.flags]);
    assert.deepEqual(validateLevel(L), [], `${spec.gen} ${spec.floor ?? ''} still validates`);
    clutter += L.clutter.length; wrecks += L.wrecks.length;
    for (const c of L.clutter) {
      const b = PH_BOX[c.m.slice(3)];
      assert.ok(b, c.m + ' has a box');
      const tiles = footTiles(L, c.x, c.z, c.r, b[0], b[3], b[2], b[5]);
      assert.ok(tiles.length > 0);
      for (const i of tiles) {
        assert.ok(L.flags[i] & CONTENT.SOLID, `${c.m} at ${c.x},${c.z} blocks`);
        if (b[4] >= SHOT_H) assert.ok(L.flags[i] & CONTENT.BLOCKS_SHOT, `${c.m} is tall enough to stop shots`);
      }
    }
    for (const w of L.wrecks) {
      const P = wreckFit(w.look, w.pose);
      const tiles = footTiles(L, w.x - Math.cos(w.out) * P.off, w.z - Math.sin(w.out) * P.off, Math.atan2(Math.cos(w.out), Math.sin(w.out)), P.foot[0], P.foot[1], P.foot[2], P.foot[3]);
      assert.ok(tiles.length > 0);
      for (const i of tiles) assert.ok(L.flags[i] & CONTENT.SOLID, `${w.look} wreck blocks`);
    }
    // nothing sits on an item, a person or the start
    for (const o of [...L.items, ...L.npcs, L.start]) {
      const near = L.clutter.some((c) => Math.hypot(c.x - o.x / CONTENT.PX, c.z - o.y / CONTENT.PX) < 1.0);
      assert.ok(!near, `${spec.gen}: clutter clear of ${o.kind || o.role || 'the start'}`);
    }
  }
  assert.ok(clutter > 100 && wrecks > 4, `levels are dressed (${clutter} clutter, ${wrecks} wrecks)`);
});

test('the sim sees clutter as solid, and a tall prop stops shots', () => {
  const c = campaign();
  const b = R.beginExpedition(c, R.availableMissions(c)[0].id, 11);
  assert.ok(b.ok, b.reason);
  const L = generateLevel(b.config.level);
  assert.ok(L.clutter.length, 'the level has clutter');
  const sim = createSim(b.config, L);
  const flags = sim.cache.flags;
  const ti = (x, z) => Math.floor(z * CONTENT.PX / CONTENT.TILE) * L.w + Math.floor(x * CONTENT.PX / CONTENT.TILE);
  for (const k of L.clutter) assert.ok(flags[ti(k.x, k.z)] & CONTENT.SOLID, `${k.m} is solid in the sim`);
  for (const k of L.clutter.filter((q) => /utility-box|barrier/.test(q.m))) assert.ok(flags[ti(k.x, k.z)] & CONTENT.BLOCKS_SHOT, `${k.m} stops shots`);
});

test('boss rooms and the ground round a boss stay clear of clutter and wrecks', () => {
  const near = (L, x, y, r) => [...L.clutter, ...L.wrecks].some((c) => Math.hypot(c.x * CONTENT.PX - x, c.z * CONTENT.PX - y) < r);
  for (let floor = 1; floor <= DESCENT.floors.length; floor++) for (const seed of [3, 9]) {
    const L = generateLevel({ gen: 'descent', floor, seed });
    const room = L.rooms.find((r) => r.role === 'boss');
    const inRoom = [...L.clutter, ...L.wrecks].some((c) => { const x = c.x * CONTENT.PX, y = c.z * CONTENT.PX; return x >= room.x0 && x <= room.x1 && y >= room.y0 && y <= room.y1; });
    assert.ok(!inRoom, `floor ${floor} seed ${seed}: nothing dressed in the boss room`);
  }
  const site9 = Object.values(CHAPTERS).find((c) => c.level?.objective?.enemy === 'overseer');
  if (site9) {
    const L = generateLevel({ ...site9.level, seed: 4 });
    for (const sp of [...L.spawns, ...(L.waves || []).flatMap((w) => w.units || [])]) if (ENEMIES[sp.kind]?.boss) assert.ok(!near(L, sp.x, sp.y, 7 * CONTENT.PX), 'nothing dressed near the Overseer');
  }
});

// ---- getting guns: the loadout, the weapons cache on the way, guns dropped by people who carry them

test('the loadout goes down on the first floor of a trip, full, and a save keeps it', () => {
  const c = campaign();
  assert.equal(R.loadoutOf(c), 'rifle', 'unset: the first gun in the pool');
  assert.equal(R.setLoadout(c, 'pulse').ok, false, 'only an unlocked gun');
  assert.equal(R.setLoadout(c, START_GUN).ok, false, 'never the sidearm');
  assert.ok(R.setLoadout(c, 'shotgun').ok);
  // a save and a reload keep it; a gun the save does not know falls back
  const payload = JSON.parse(JSON.stringify(R.toSavePayload(c)));
  const back = R.fromSavePayload(payload).campaign;
  assert.equal(back.loadout, 'shotgun');
  assert.equal(R.loadoutOf(back), 'shotgun');
  const bad = R.fromSavePayload({ ...payload, campaign: { ...payload.campaign, loadout: 'nope' } }).campaign;
  assert.equal(bad.loadout, null);
  assert.equal(R.loadoutOf(bad), 'rifle');
  // the first floor: in hand, a full magazine, shells to reload it
  const b = R.beginRoute(back, 0, 5);
  const door = b.options.find((o) => o.kind === 'story');
  const cfg = R.routeFloor(back, b.route, door);
  assert.equal(cfg.loadout, 'shotgun');
  const sim = createSim(cfg, generateLevel(cfg.level));
  const p = sim.state.player;
  assert.deepEqual(Object.keys(p.mags), [START_GUN, 'shotgun']);
  assert.equal(p.gun, 'shotgun');
  assert.equal(p.mags.shotgun, sim.cache.guns.shotgun.mag);
  assert.ok(p.ammo.shells >= 12);
  // a later floor carries what Rook holds: the loadout is not handed out again
  const carry = { hp: p.hp, mags: { [START_GUN]: 6 }, gun: START_GUN, relics: [], pulses: 0, ammo: { ...p.ammo }, dynamite: 0, bandages: 0, kills: 0, coin: 0, loot: [], secured: [], hack: 0 };
  const next = R.routeFloor(back, b.route, door, carry);
  assert.deepEqual(Object.keys(createSim(next, generateLevel(next.level)).state.player.mags), [START_GUN]);
});

test('the weapons cache is on the walk to the job, reachable, and marked', () => {
  const c = campaign();
  let n = 0;
  for (let seed = 1; seed <= 4; seed++) {
    c.activeExpedition = null;
    const b = R.beginRoute(c, 0, seed);
    for (const o of b.options.filter((x) => x.kind !== 'rest')) {
      const cfg = R.routeFloor(c, b.route, o);
      const L = generateLevel(cfg.level);
      assert.deepEqual(validateLevel(L), [], o.id);
      const sim = createSim(cfg, L), s = sim.state;
      const box = s.interactables.find((i) => i.armory);
      assert.ok(box && box.known && box.seen, 'marked from the start');
      const nav = buildNav(L), from = floodFrom(L, nav, L.start.x, L.start.y);
      const at = (x, y) => from[nearestNav(L, nav, Math.floor(y / CONTENT.TILE) * L.w + Math.floor(x / CONTENT.TILE), 5)];
      assert.ok(at(box.x, box.y) > 0, 'reachable');
      const goal = s.interactables.find((i) => i.kind === 'objective' && i.role === 'primary') || s.enemies.find((e) => e.target);
      if (goal) { assert.ok(at(box.x, box.y) < at(goal.x, goal.y), `before the job (${o.id})`); n++; }
      assert.ok(sim.events.some((e) => e.type === 'comms' && /Weapons cache/.test(e.text)), 'Tess says it is marked');
    }
  }
  assert.ok(n >= 6);
});

test('people with guns drop one now and then, the same for the same seed, one a floor at most', () => {
  const drops = (seed) => {
    const { sim, s } = armed([]);
    const p = s.player;
    sim.rng.state = (seed * 7919) | 0;
    for (let k = 0; k < 30 && s.enemies.some((x) => !x.dead); k++) {
      const [e] = lineUp(sim, ['gunman']);
      e.hp = 1;
      p.mags[START_GUN] = 6; p.reloading = false; p.fireCd = 0; p.gun = START_GUN;
      for (let i = 0; i < 40 && !e.dead; i++) update(sim, 1 / 60, { ax: e.x, ay: e.y, fire: i % 2 === 0 });
      assert.ok(e.dead, `shot dead ${k} ${e.hp} ${p.mags[START_GUN]} ${p.gun}`);
    }
    return { guns: s.interactables.filter((i) => i.kind === 'gun').map((i) => i.gun), n: s.gunDrops || 0 };
  };
  const a = drops(3);
  assert.deepEqual(drops(3), a, 'deterministic per seed');
  assert.ok(a.n <= 1 && a.guns.length <= 1, 'one a floor at most');
  let any = 0;
  for (let seed = 1; seed <= 5; seed++) { const d = drops(seed); any += d.n; assert.ok(d.guns.every((g) => ['rifle', 'smg', 'bouncer'].includes(g)), 'a gun the gunhand carries'); }
  assert.ok(any >= 2, `it does happen (${any})`);
});
