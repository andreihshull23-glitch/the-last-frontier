// Screenshots of the echo and what grows around it: the lift stop that remembers, a run event, the echo a step
// behind Rook at a corrupted terminal, the sync plates closing, the map with a locked cache, the next stop.
//   node tests/echo.mjs <three.min.js> <outDir>
import path from 'node:path';
import { serve, launch } from './harness.mjs';
const [,, three, out] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { page } = await newPage({ viewport: { width: 1280, height: 720 } });
const D = (fn, arg) => page.evaluate(fn, arg);
const wait = async (sec) => { const t = await D(() => window.LF_DEBUG.state().t); await page.waitForFunction((x) => window.LF_DEBUG.state().t > x, t + sec, { timeout: 240000 }); };
const shot = (name) => page.screenshot({ path: path.join(out, `echo-${name}.png`) });
const check = (ok, what) => { console.log((ok ? '· ok ' : '· FAIL ') + what); if (!ok) process.exitCode = 1; };
await page.goto(`${base}/?debug&3d`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
// late in the story, the Hollow open, a stratum that remembers Rook
await D(() => {
  const c = window.LF_DEBUG.app.campaign;
  c.chapter = 7; c.depth = 3; c.echo = { seen: 6, syncs: 1 };
  c.memory = { hollow: ['hollow_device', 'lockdown_escaped', 'hollow_device'] };
});
await D(() => window.LF_DEBUG.route(2));
await page.waitForSelector('.doors');
await shot('1-doors-memory');
check(await D(() => /remembers/.test(document.querySelector('.result.route').textContent)), 'the lift stop says what the stratum remembers');
await D(() => window.LF_DEBUG.door(0));
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride' && window.LF_DEBUG.state()?.config.route, null, { timeout: 120000 });
await D(() => { const L = window.LF_DEBUG, s = L.state(); L.quality(1); s.player.hp = s.player.maxHp = 99999; for (const e of s.enemies) if (!e.target) { e.x = 40; e.y = 40; e.stunT = 1e6; } });
check(await D(() => window.LF_DEBUG.state().echo.stage === 4), 'the echo is at Interference');
await wait(5.2);
await shot('2-run-event');
check(await D(() => window.LF_DEBUG.state().lore.fired.length > 0), 'a run event fired');
// the echo a step behind Rook, at a corrupted terminal: Rook stands back, then steps up to it
const corrupt = await D(() => {
  const s = window.LF_DEBUG.state(), it = s.interactables.find((i) => i.sys === 'corrupt' && !i.done);
  if (!it) return false;
  // first beside the terminal (where the echo will stand), then in front of it
  const a = 0.6, p = s.player;
  p.x = it.x + Math.cos(a + 1.4) * 70; p.y = it.y + Math.sin(a + 1.4) * 70; window.LF_DEBUG.face(a, 0.16);
  window.__corrupt = { id: it.id, a };
  return true;
});
check(corrupt, 'a corrupted terminal on the floor');
if (corrupt) {
  await wait(2.4);
  await D(() => { const s = window.LF_DEBUG.state(), { id, a } = window.__corrupt, it = s.interactables.find((i) => i.id === id), p = s.player; p.x = it.x - Math.cos(a) * 46; p.y = it.y - Math.sin(a) * 46; window.LF_DEBUG.face(a + 0.35, 0.16); });
  await wait(0.7);
  await shot('3-echo-behind-card');
  await page.keyboard.down('KeyE');
  await wait(1.3);
  await page.keyboard.up('KeyE');
  await wait(0.3);
  await shot('4-corrupt-read');
  check(await D(() => window.LF_DEBUG.state().lore.corrupt === 1), 'read the corrupted terminal');
}
// the sync plates: on A, then over to B; two seconds later the echo stands on A
const plates = await D(() => {
  const s = window.LF_DEBUG.state(), it = s.interactables.find((i) => i.sys === 'sync' && !i.done);
  if (!it) return false;
  const p = s.player, a = Math.atan2(it.y - it.by, it.x - it.bx);
  p.x = it.x; p.y = it.y; window.LF_DEBUG.face(a + 0.5, 0.2);
  window.__sync = { id: it.id };
  return true;
});
check(plates, 'sync plates on the floor');
if (plates) {
  await wait(2.4);
  await D(() => { const s = window.LF_DEBUG.state(), it = s.interactables.find((i) => i.id === window.__sync.id), p = s.player; p.x = it.bx + Math.cos(Math.atan2(it.by - it.y, it.bx - it.x)) * 22; p.y = it.by + Math.sin(Math.atan2(it.by - it.y, it.bx - it.x)) * 22; window.LF_DEBUG.face(Math.atan2(it.y - it.by, it.x - it.bx), 0.2); });
  await wait(0.25);
  await shot('5-sync-both');
  await wait(0.5);
  await shot('6-sync-closed');
  check(await D(() => window.LF_DEBUG.state().lore.synced === 1), 'the circuit closed');
}
await page.keyboard.press('KeyM');
await page.waitForTimeout(800);
await shot('7-map');
await page.keyboard.press('KeyM');
// finish the floor and reach the lift: the next stop lists the trip's events
await D(() => {
  const s = window.LF_DEBUG.state(), p = s.player, o = s.config.objective || {};
  if (o.kind === 'item') s.carried.items.push(o.item);
  if (o.kind === 'collect') for (let k = 0; k < o.count; k++) s.carried.items.push(o.item);
  s.targetKilled = true; s.burned = 9;
  for (const e of s.enemies) { e.x = 40; e.y = 40; }
  const exit = s.interactables.find((i) => i.kind === 'exit' && i.variant !== 'ladder') || s.interactables.find((i) => i.kind === 'exit');
  p.x = exit.x; p.y = exit.y;
});
await page.keyboard.press('KeyE');
await page.waitForSelector('.doors', { timeout: 180000 });
await shot('8-next-stop');
check(await D(() => /On this trip/.test(document.querySelector('.result.route').textContent)), 'the next stop lists the trip\'s events');
console.log(problems.length ? problems.slice(0, 5).join('\n') : 'no page errors');
await browser.close(); server.close();
