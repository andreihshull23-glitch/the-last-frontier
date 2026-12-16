// Screenshots of the three stratum bosses and their systems (BOSSES in content.js): the Saint's flare beacon,
// the Overseer's conduits and its blackout, the Warden's Hollow nodes; each as it starts and as its system falls.
//   node tests/bosses.mjs <three.min.js> <outDir>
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
const shot = (name) => page.screenshot({ path: path.join(out, `boss-${name}.png`) });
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

/** Into the boss room, facing the boss; everything but the boss and its turrets held still. */
const enter = () => D(() => {
  const L = window.LF_DEBUG, s = L.state(), lv = L.sim().level;
  const r = lv.rooms.find((q) => q.role === 'boss');
  s.player.maxHp = s.player.hp = 99999;
  s.player.x = (r.x0 + r.x1) / 2; s.player.y = r.y1 - 80;
  L.face(-Math.PI / 2, 0.2);
});
/** Look at a point from a little way off (the camera follows the yaw), and hold still. */
const lookAt = (which) => D((w) => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  const S = s.bossSys, parts = s.interactables.filter((i) => S.parts.includes(i.id) && !i.done);
  const boss = s.enemies.find((e) => e.id === S.id);
  const at = w === 'boss' ? boss : parts[0];
  if (!at) return false;
  // stand between the part and the room's middle, looking at the part (the camera stays in the room)
  const r = L.sim().level.rooms.find((q) => q.role === 'boss');
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  const a = Math.atan2(cy - at.y, cx - at.x), far = Math.min(320, Math.hypot(cy - at.y, cx - at.x) + 60);
  p.x = at.x + Math.cos(a) * far; p.y = at.y + Math.sin(a) * far;
  L.face(Math.atan2(at.y - p.y, at.x - p.x), 0.16);
  return true;
}, which);
/** Hold the use key on the first working part until it breaks. */
const breakPart = async () => {
  await D(() => {
    const s = window.LF_DEBUG.state(), S = s.bossSys;
    const it = s.interactables.find((i) => S.parts.includes(i.id) && !i.done);
    for (const e of s.enemies) if (e.id !== S.id && !e.bossTurret) { e.x = 40; e.y = 40; }
    s.player.x = it.x; s.player.y = it.y + 6;
  });
  await page.keyboard.down('KeyE');
  await wait(2.4);
  await page.keyboard.up('KeyE');
};
const info = () => D(() => { const s = window.LF_DEBUG.state(), S = s.bossSys; return { floor: s.floor, kind: S?.kind, down: S?.down, parts: S?.parts.length, alert: Math.round(s.alert), hollow: s.tower.hollow, enemies: s.enemies.filter((e) => !e.dead).length }; });

for (let floor = 1; floor <= 3; floor++) {
  await wait(0.5);
  await enter();
  await wait(2.2);
  await lookAt('part');
  await wait(0.6);
  await shot(`${floor}-a-system`);
  console.log(JSON.stringify(await info()));
  if (floor === 1) {
    await wait(5);   // the beacon's first call
    await shot(`${floor}-b-flare`);
  } else if (floor === 2) {
    await D(async () => { const S = await import('/js/sim.js'); const L = window.LF_DEBUG; S.startBlackout(L.sim(), 'full', L.state().player.x, L.state().player.y); });
    await wait(1.2);
    await shot(`${floor}-b-blind`);
    await D(async () => { const S = await import('/js/sim.js'); S.endBlackout(window.LF_DEBUG.sim()); });
  } else {
    await wait(1.5);
    await shot(`${floor}-b-tethers`);
  }
  await breakPart();
  await lookAt('part') || await lookAt('boss');
  await wait(0.4);
  await shot(`${floor}-c-down`);
  // break the rest, then look at the boss with its system gone
  for (let k = 0; k < 3; k++) { if (!(await D(() => { const s = window.LF_DEBUG.state(); return s.interactables.some((i) => s.bossSys.parts.includes(i.id) && !i.done); }))) break; await breakPart(); }
  await D(() => {
    const L = window.LF_DEBUG, s = L.state(), p = s.player, boss = s.enemies.find((e) => e.id === s.bossSys.id);
    const r = L.sim().level.rooms.find((q) => q.role === 'boss');
    p.x = (r.x0 + r.x1) / 2; p.y = r.y1 - 80;
    if (boss) { boss.x = p.x; boss.y = p.y - 220; boss.stunT = 3; }
    L.face(-Math.PI / 2, 0.16);
  });
  await wait(0.5);
  await shot(`${floor}-d-free`);
  console.log(JSON.stringify(await info()));
  // down the lift
  await D(() => {
    const s = window.LF_DEBUG.state();
    for (const e of s.enemies) e.dead = true;
    s.targetKilled = true;
    const lift = s.interactables.find((i) => i.kind === 'exit');
    s.player.x = lift.x; s.player.y = lift.y;
  });
  await wait(0.3);
  await page.keyboard.press('KeyE');
  if (floor < 3) await page.waitForFunction((f) => window.LF_DEBUG.app.mode === 'ride' && window.LF_DEBUG.state().floor === f + 1, floor, { timeout: 240000 });
}
const real = problems.filter((p) => !/Failed to load|fonts|net::/.test(p));
console.log('errors', errs.length ? errs.slice(0, 3).join('\n') : 'none');
if (real.length) console.log(real.slice(0, 4).join('\n'));
await browser.close();
server.close();
process.exit(errs.length || real.length ? 1 : 0);
