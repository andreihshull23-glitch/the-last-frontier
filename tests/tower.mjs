// Screenshots of the living tower: the alert under the clock, a tower card, support links, a local blackout,
// a full blackout with the exits' emergency lights, and a corrupted one. node tests/tower.mjs <three.min.js> <outDir>
import path from 'node:path';
import { serve, launch } from './harness.mjs';
const [,, three, out] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { page } = await newPage({ viewport: { width: 1280, height: 720 } });
const D = (fn, arg) => page.evaluate(fn, arg);
const wait = async (sec) => { const t = await D(() => window.LF_DEBUG.state().t); await page.waitForFunction((x) => window.LF_DEBUG.state().t > x, t + sec, { timeout: 240000 }); };
const shot = (name) => page.screenshot({ path: path.join(out, `tower-${name}.png`) });
await page.goto(`${base}/?debug&3d`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await D(() => window.LF_DEBUG.ride('story:shipment'));
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride', null, { timeout: 120000 });
await D(() => { const L = window.LF_DEBUG; L.quality(1); L.face(0, 0.1); });
await wait(0.3);
// a trooper linking two machines, a junction in the sights, the alert at ELEVATED
await D(async () => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  const S = await import('/js/sim.js');
  p.hp = p.maxHp = 99999; p.spikes = 3;
  const a = p.aim;
  const live = s.enemies.filter((e) => !e.dead);
  for (const e of live) { e.x = 40; e.y = 40; }
  const put = (e, kind, d, off) => { e.kind = kind; e.r = 11; e.elite = null; e.shield = 0; e.hp = e.maxHp = 500; e.x = p.x + Math.cos(a + off) * d; e.y = p.y + Math.sin(a + off) * d; e.state = 'idle'; e.stunT = 1e5; e.spotted = true; };
  put(live[0], 'trooper', 300, -0.32); live[0].stunT = 0;
  put(live[1], 'guard', 330, -0.22);
  put(live[2], 'enforcer', 300, -0.44);
  const j = s.interactables.find((i) => i.kind === 'infra' && i.sys === 'junction');
  j.x = p.x + Math.cos(a + 0.05) * 170; j.y = p.y + Math.sin(a + 0.05) * 170; j.seen = j.known = true;
  S.raiseAlert(L.sim(), 32);
});
await wait(0.6);
await shot('1-card-links');
// override the junction: a local blackout
await page.keyboard.press('KeyT');
await wait(0.8);
await shot('2-partial');
// the alert at HIGH, then a full blackout by hand, near an exit
await D(async () => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  const S = await import('/js/sim.js');
  S.endBlackout(L.sim());
  S.raiseAlert(L.sim(), 25);
  const exit = s.interactables.find((i) => i.kind === 'exit');
  p.x = exit.x - 220; p.y = exit.y;
  L.face(0, 0.12);
  S.startBlackout(L.sim(), 'full', p.x, p.y);
});
await wait(0.8);
await shot('3-full');
// the Hollow high: a corrupted blackout
await D(async () => {
  const L = window.LF_DEBUG, s = L.state(), p = s.player;
  const S = await import('/js/sim.js');
  S.endBlackout(L.sim());
  s.tower.hollow = 80;
  S.raiseAlert(L.sim(), 30);
  S.startBlackout(L.sim(), 'full', p.x, p.y);
});
await wait(1.2);
await shot('4-corrupt');
await D(async () => { const S = await import('/js/sim.js'); S.endBlackout(window.LF_DEBUG.sim()); });
await wait(0.5);
await page.keyboard.press('KeyM');
await page.waitForTimeout(800);   // the map pauses the run
await shot('5-map');
console.log(problems.length ? problems.slice(0, 5).join('\n') : 'ok');
await browser.close(); server.close();
