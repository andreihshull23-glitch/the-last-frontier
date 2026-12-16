// Getting guns: the loadout at the first lift stop and at the gun counter, the weapons cache's marker and beam
// on a floor, and a gun dropped by a gunhand.
//   node tests/guns.mjs <three.min.js> <outDir>
import path from 'node:path';
import { serve, launch } from './harness.mjs';
const [,, three, out] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { page } = await newPage({ viewport: { width: 1280, height: 720 } });
const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
const D = (fn, a) => page.evaluate(fn, a);
const check = (ok, what) => { console.log((ok ? '· ok ' : '· FAIL ') + what); if (!ok) process.exitCode = 1; };
await page.goto(`${base}/?debug&3d`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await D(() => window.LF_DEBUG.quality(2));

// the gun counter: the loadout row and Tess's line on an unlock
await D(() => { const L = window.LF_DEBUG; L.app.campaign.chapter = 4; L.app.campaign.cash = 900; L.open('gunsmith'); });
await page.waitForSelector('.sheet.gunsmith');
await page.click('[data-p="gun"][data-id="pulse"]');
await page.waitForTimeout(300);
check(await D(() => /weapons caches/.test(document.querySelector('.notice')?.textContent || '')), 'Tess says what an unlock is for');
await shot('guns-1-counter-unlock');
await page.click('.sheet.gunsmith .loadout [data-id="pulse"]');
await page.waitForTimeout(300);
check(await D(() => window.LF_DEBUG.app.campaign.loadout === 'pulse'), 'the loadout is set at the counter');
await shot('guns-2-counter-loadout');
await page.click('.sheet.gunsmith [data-p="close"]');
await page.waitForFunction(() => document.getElementById('panel').hidden);

// the first lift stop: the loadout picker above the doors
await D(() => window.LF_DEBUG.route(0));
await page.waitForSelector('.result.route .loadout');
await page.click('.result.route .loadout [data-id="shotgun"]');
await page.waitForTimeout(200);
check(await D(() => window.LF_DEBUG.app.campaign.loadout === 'shotgun'), 'the loadout is set at the lift');
await shot('guns-3-lift-loadout');
const door = await D(() => [...document.querySelectorAll('[data-act="door"]')].findIndex((b) => b.classList.contains('door-story')));
await D((i) => window.LF_DEBUG.door(i), Math.max(0, door));
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride' && !window.LF_DEBUG.app.lift, null, { timeout: 120000 });
check(await D(() => { const p = window.LF_DEBUG.state().player; return p.gun === 'shotgun' && p.mags.shotgun > 0; }), 'the floor starts with the loadout in hand');

// the weapons cache: 14 m off, the beam and the HUD marker
await D(() => {
  const L = window.LF_DEBUG; L.peace();
  const s = L.state(), box = s.interactables.find((i) => i.armory);
  const p = s.player; const a = Math.atan2(L.sim().level.start.y - box.y, L.sim().level.start.x - box.x);
  p.x = box.x + Math.cos(a) * 14 * 32; p.y = box.y + Math.sin(a) * 14 * 32;
  L.face(a + Math.PI, 0.05);
});
await page.waitForTimeout(1500);
await shot('guns-4-cache-marker');
await D(() => { const L = window.LF_DEBUG; L.face(L.renderer().yaw + Math.PI, 0.05); });
await page.waitForTimeout(900);
await shot('guns-5-cache-marker-behind');

// a gunhand drops a gun (the chance pinned to 1 for the picture)
const dropped = await D(async () => {
  const C = await import('/js/content.js'); const S = await import('/js/sim.js');
  C.GUN_DROPS.drops.gunman.chance = 1;
  const L = window.LF_DEBUG, sim = L.sim(), s = sim.state, p = s.player;
  const e = { ...s.enemies[0] };
  S.giveGun(sim, 'revolver', true);
  const id = s.nextId;
  // a fresh gunhand 4 m in front, killed through the sim's own path
  const sp = { kind: 'gunman', x: p.x + Math.cos(L.renderer().yaw) * 128, y: p.y + Math.sin(L.renderer().yaw) * 128 };
  s.enemies.push({ ...(e.kind ? e : {}), id: s.nextId++, kind: 'gunman', x: sp.x, y: sp.y, hp: 1, maxHp: 72, dead: false, elite: null, atk: { phase: 'idle' }, state: 'idle', facing: 0, r: 11 });
  S.killEnemy(sim, s.enemies[s.enemies.length - 1], 0);
  return s.interactables.filter((i) => i.kind === 'gun' && !i.done).map((i) => i.gun).join(',') + ' ' + id;
});
console.log('dropped', dropped);
check(/\w/.test(dropped.split(' ')[0]), 'a gun lies where the gunhand fell');
await page.waitForTimeout(1500);
await shot('guns-6-enemy-drop');

if (problems.length) { console.log('problems:\n' + problems.slice(0, 8).join('\n')); process.exitCode = 1; }
await browser.close();
server.close();
