// The two machines on rigs of their own in play: a pack of scout dogs on a Descent floor (a fight, a flare, a kill),
// then the Overseer's boss room (the fight, a conduit down and its stagger, the death).
//   node tests/creatures.mjs <three.min.js> <outDir>
import path from 'node:path';
import { serve, launch } from './harness.mjs';

const [, , three, out] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { page } = await newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e.stack || e).slice(0, 500)));
const D = (fn, arg) => page.evaluate(fn, arg);
const wait = async (dt) => {
  const t = await D((d) => window.LF_DEBUG.state().t + d, dt);
  await page.waitForFunction((tt) => window.LF_DEBUG.state().t >= tt, t, { timeout: 240000 });
};
/** A player shot straight into an enemy (the sim's bullet, as a gun makes it): the test needs no mouse. */
const zap = (id, damage = 999) => D(([i, d]) => {
  const s = window.LF_DEBUG.state(), p = s.player, e = s.enemies.find((q) => q.id === i);
  if (!e) return false;
  const a = Math.atan2(e.y - p.y, e.x - p.x), sp = 2400;
  s.bullets.push({ id: s.nextId++, x: e.x - Math.cos(a) * 30, y: e.y - Math.sin(a) * 30, px: e.x - Math.cos(a) * 30, py: e.y - Math.sin(a) * 30, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
    damage: d, owner: 'player', life: 0.2, kind: 'revolver', stagger: false, src: null, grazed: false, pierce: 0, robotMul: 1, chain: 0, chainRange: 0, stun: 0, heavy: false, hit: [],
    bounce: 0, explode: null, big: false, ground: false, hollow: false, pellet: false });
  return true;
}, [id, damage]);
const shot = (name) => page.screenshot({ path: path.join(out, `creature-${name}.png`) });
await page.goto(`${base}/?debug&3d`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await D(() => { const L = window.LF_DEBUG; L.quality(1); L.chapter(1); return L.ride('descent:descent'); });
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride', null, { timeout: 120000 });
await wait(0.5);

// floor 1: everyone else sent away; three scouts (copies of a live enemy, as the sim builds them) in front of Rook
const dogs = await D(() => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  p.maxHp = p.hp = 99999;
  for (const e of s.enemies) { e.x = 40; e.y = 40; e.state = 'dormant'; }
  const ids = [];
  // built field for field as addEnemy in sim.js builds one (it is not exported)
  for (let i = 0; i < 3; i++) {
    const x = p.x + 60 + i * 50, y = p.y - 140 - i * 30, f = Math.PI / 2;
    const e = { id: s.nextId++, kind: 'scout', x, y, vx: 0, vy: 0, r: 10, hp: 34, maxHp: 34, state: 'idle', stateT: 0, postX: x, postY: y, facing: f, baseFacing: f,
      lookT: 1, suspicion: 0, seesPlayer: false, lastSeenT: -99, lastX: p.x, lastY: p.y, targetX: x, targetY: y, arrivedT: 0,
      path: null, pathI: 0, pathGoal: -1, pathAge: 0, perceiveT: 0.05 * i, atk: { phase: 'ready', t: 0, angle: 0, shots: 0, move: 0 },
      strafe: i % 2 ? 1 : -1, strafeT: 1, flared: false, retreated: false, hitT: 0, stuckT: 0, route: null, routeI: 0,
      name: null, notoriety: 0, target: false, known: false, dead: false, summons: 0 };
    s.enemies.push(e); ids.push(e.id);
  }
  L.face(-Math.PI / 2 + 0.25, 0.1);
  return ids;
});
await wait(0.15);
await shot('dog-a-noticed');
await wait(0.7);
await shot('dog-b-flare');
await wait(1.2);
await shot('dog-c-fight');
await wait(1.0);
await shot('dog-d-fight');
// a dog close up and side on, hit, then killed
await D((ids) => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  for (const q of s.enemies) if (ids.includes(q.id)) { q.x = p.x + (q.id - ids[0]) * 70 - 70; q.y = p.y - 110 - (q.id - ids[0]) * 20; q.hp = 34; }
  L.face(-Math.PI / 2, 0.02);
}, dogs);
await wait(0.5);
await shot('dog-e-close');
await zap(dogs[0], 5); await wait(0.08);
await shot('dog-f-hit');
await zap(dogs[0]); await wait(0.45);
await shot('dog-g-dying');
await wait(1.0);
await shot('dog-h-dead');

// down to floor 2: the Overseer
await D(() => {
  const s = window.LF_DEBUG.state();
  for (const e of s.enemies) e.dead = true;
  s.targetKilled = true;
  const lift = s.interactables.find((i) => i.kind === 'exit');
  s.player.x = lift.x; s.player.y = lift.y;
});
await wait(0.3);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride' && window.LF_DEBUG.state().floor === 2, null, { timeout: 240000 });
await wait(0.5);
const look = (k = 0.16) => D((kk) => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player, boss = s.enemies.find((e) => e.id === s.boss);
  if (boss) L.face(Math.atan2(boss.y - p.y, boss.x - p.x), kk);
}, k);
await D(() => {
  const L = window.LF_DEBUG, s = L.state(), lv = L.sim().level;
  const r = lv.rooms.find((q) => q.role === 'boss');
  s.player.maxHp = s.player.hp = 99999;
  s.player.x = (r.x0 + r.x1) / 2; s.player.y = r.y1 - 80;
  L.face(-Math.PI / 2, 0.2);
});
await wait(2.0);
await look(); await wait(0.6);
await shot('boss-a-fight');
await wait(1.3); await look();
await shot('boss-b-fight');
// a conduit down (worked by hand, as tests/bosses.mjs does): the stagger, seen from where Rook stood
const stand = await D(() => { const p = window.LF_DEBUG.state().player; return { x: p.x, y: p.y }; });
await D(() => {
  const s = window.LF_DEBUG.state(), S = s.bossSys;
  const it = s.interactables.find((i) => S.parts.includes(i.id) && !i.done);
  s.player.x = it.x; s.player.y = it.y + 6;
});
await page.keyboard.down('KeyE');
await page.waitForFunction(() => { const s = window.LF_DEBUG.state(); return (s.bossSys?.down || 0) > 0; }, null, { timeout: 120000 }).catch(() => {});
await page.keyboard.up('KeyE');
await D((st) => { const p = window.LF_DEBUG.state().player; p.x = st.x; p.y = st.y; }, stand);
await wait(0.35); await look();
await shot('boss-c-stagger');
await wait(1.5); await look();
await shot('boss-d-after');
// the death, seen side on from a few metres: both conduits down so the shot is not soaked, then the fall
for (let k = 0; k < 2; k++) {
  const left = await D(() => { const s = window.LF_DEBUG.state(), S = s.bossSys; const it = s.interactables.find((i) => S.parts.includes(i.id) && !i.done); if (!it) return false; s.player.x = it.x; s.player.y = it.y + 6; return true; });
  if (!left) break;
  await page.keyboard.down('KeyE');
  await wait(2.6);
  await page.keyboard.up('KeyE');
}
const bossId = await D(() => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player, boss = s.enemies.find((e) => e.id === s.boss);
  const r = L.sim().level.rooms.find((q) => q.role === 'boss');
  for (const e of s.enemies) if (e.id !== boss.id) { e.x = 40; e.y = 40; }
  p.x = (r.x0 + r.x1) / 2 + 130; p.y = (r.y0 + r.y1) / 2 + 60;
  boss.x = (r.x0 + r.x1) / 2 - 60; boss.y = (r.y0 + r.y1) / 2 - 120; boss.stunT = 0;
  L.face(Math.atan2(boss.y - p.y, boss.x - p.x), 0.0);
  return boss.id;
});
await wait(1.2);
await shot('boss-e-close');
await D((i) => { const s = window.LF_DEBUG.state(), b = s.enemies.find((e) => e.id === i); b.hp = 1; }, bossId);
await zap(bossId); await wait(0.35);
await shot('boss-f-dying');
await wait(0.8);
await shot('boss-g-falling');
await wait(1.8);
await shot('boss-h-down');
const real = problems.filter((p) => !/Failed to load|fonts|net::/.test(p));
console.log('errors', errs.length ? errs.slice(0, 3).join('\n') : 'none');
if (real.length) console.log(real.slice(0, 4).join('\n'));
await browser.close();
server.close();
process.exit(errs.length || real.length ? 1 : 0);
