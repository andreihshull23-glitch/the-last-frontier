// Screenshots of the pixel game: the deck, a district, a descent floor, a fight.
// Usage: node tests/pixel.mjs <outDir> [path/to/three.min.js]
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch } from './harness.mjs';

const out = path.resolve(process.argv[2] ?? 'tests/shots-pixel');
fs.mkdirSync(out, { recursive: true });
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(process.argv[3] ?? process.env.THREE_JS);
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const D = (page, fn, arg) => page.evaluate(fn, arg);
const waitSim = (page, t, timeout = 120000) => page.waitForFunction((tt) => (window.LF_DEBUG.state()?.t ?? 0) >= tt, t, { timeout });
const { page } = await newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${base}/?debug`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await shot(page, '01-title');
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town', null, { timeout: 60000 });
await waitSim(page, 0.8);
await page.mouse.move(900, 300);
await shot(page, '02-deck');
await page.keyboard.down('KeyD');
const t0 = await D(page, () => window.LF_DEBUG.state().t);
await waitSim(page, t0 + 1.5);
await page.keyboard.up('KeyD');
await shot(page, '03-deck-walk');
for (const [i, id] of [['04', null]]) {
  await D(page, () => { const L = window.LF_DEBUG; L.ride(L.rules.availableMissions(L.app.campaign)[0].id); });
  await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride', null, { timeout: 60000 });
  await waitSim(page, 0.8);
  await page.mouse.move(700, 250);
  await shot(page, `${i}-ride`);
  // shoot at whatever is nearest
  await D(page, () => { const s = window.LF_DEBUG.state(); const e = s.enemies.filter((q) => !q.dead).sort((a, b) => Math.hypot(a.x - s.player.x, a.y - s.player.y) - Math.hypot(b.x - s.player.x, b.y - s.player.y))[0]; if (e) { s.player.x = e.x - 160; s.player.y = e.y + 40; } });
  await waitSim(page, (await D(page, () => window.LF_DEBUG.state().t)) + 0.5);
  const pos = await D(page, () => { const r = window.LF_DEBUG.renderer(); const s = window.LF_DEBUG.state(); const e = s.enemies.filter((q) => !q.dead).sort((a, b) => Math.hypot(a.x - s.player.x, a.y - s.player.y) - Math.hypot(b.x - s.player.x, b.y - s.player.y))[0]; return e ? r.project(e.x / 32, 1, e.y / 32) : null; });
  if (pos) await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await waitSim(page, (await D(page, () => window.LF_DEBUG.state().t)) + 0.4);
  await shot(page, `${i}-fight`);
  await page.mouse.up();
  await waitSim(page, (await D(page, () => window.LF_DEBUG.state().t)) + 1.2);
  await shot(page, `${i}-after`);
}
// a phone, held sideways: the touch layout over the pixel view
{
  const { page: ph } = await newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ph.goto(`${base}/?debug`);
  await ph.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
  await ph.click('[data-act="new"]');
  await ph.waitForSelector('.crawl-text');
  await ph.keyboard.press('Space');
  await ph.waitForSelector('[data-act="hire"]');
  await ph.click('[data-act="hire"][data-i="0"]');
  await ph.waitForFunction(() => window.LF_DEBUG.app.mode === 'town', null, { timeout: 60000 });
  await D(ph, () => { const L = window.LF_DEBUG; L.ride(L.rules.availableMissions(L.app.campaign)[0].id); });
  await ph.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride', null, { timeout: 60000 });
  await waitSim(ph, 0.8);
  await ph.screenshot({ path: path.join(out, '05-phone.png') });
}
console.log(problems.length ? problems.join('\n') : 'no page errors');
await browser.close();
server.close();
