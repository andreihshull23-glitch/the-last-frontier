// Contraband and what the deck grows from it: the opened sections on Mercy Deck, the Trading Post,
// Workshop, Archive, Resistance Network and Run Archive panels, a death with the Registry block, and
// the scouted stratum on the next trip down.
//   node tests/deck.mjs <three.min.js> <outDir>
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

// ---- the deck grows (DECK_AREAS): a new campaign's deck, then one late in the story ----
const at = async (name, x, z, yaw, pitch = 0.08) => {
  await D(([x, z, yaw, pitch]) => { const L = window.LF_DEBUG, p = L.state().player; p.x = x * 32; p.y = z * 32; p.aim = yaw; L.face(yaw, pitch); }, [x, z, yaw, pitch]);
  await page.waitForTimeout(1400);
  await shot(name);
};
const bigMap = async (name) => {
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(600);
  await shot(name);
  await page.keyboard.press('KeyM');
};
await D(() => window.LF_DEBUG.quality(2));
check(await D(() => window.LF_DEBUG.state().interactables.filter((i) => i.kind === 'shutter').length === 5), 'a new deck: five shut doors');
await at('grow-early-1-lowtide-shutter', 17.1, 22.5, -Math.PI / 2, 0.02);
await at('grow-early-2-lift-hall', 10.5, 29, Math.PI * 0.9, 0.05);
await at('grow-early-3-concourse', 14, 28, 0, 0.1);
await bigMap('grow-early-4-map');
await D(() => {
  const L = window.LF_DEBUG, c = L.app.campaign;
  Object.assign(c, { chapter: 4, depth: 2, deaths: 1, intel: 4, sections: ['network'], runs: [{ n: 1, outcome: 'died', st: 0, where: 'The Stacks', cleared: 1, boss: false, chapters: [], systems: [], contraband: [], lost: 0, killedBy: 'a Rust Saint', line: 'x' }] });
  L.town();
});
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await D(() => window.LF_DEBUG.quality(2));
check(await D(() => window.LF_DEBUG.state().interactables.every((i) => i.kind !== 'shutter')), 'late in the story: every area is open');
await at('grow-late-1-lowtide-door', 19.5, 23, -Math.PI * 0.6, 0.0);
await at('grow-late-2-lowtide-bar', 27, 12.5, Math.PI, -0.04);
await at('grow-late-3-backroom', 47, 12, Math.PI, 0.0);
await at('grow-late-4-clinic', 47.2, 43, Math.PI, 0.0);
await at('grow-late-5-wall', 66, 33.2, Math.PI / 2, 0.0);
await at('grow-late-6-gantry-out', 1.4, 25, Math.PI * 0.94, -0.06);
await at('grow-late-7-gantry-along', 2.2, 39, -Math.PI / 2, 0.0);
await at('grow-late-8-lift-hall', 13, 29, Math.PI, 0.0);
await bigMap('grow-late-9-map');
await D(() => { const c = window.LF_DEBUG.app.campaign; Object.assign(c, { chapter: 0, depth: 0, deaths: 0, intel: 0, sections: [], runs: [] }); });

// a campaign some way in: contraband in the stash, every section open, a few trips on the Wall
await D(() => {
  const L = window.LF_DEBUG, c = L.app.campaign;
  Object.assign(c, {
    stash: ['memory', 'blueprint', 'artifact', 'artifact', 'security', 'manifest'], found: { memory: 2, blueprint: 1, artifact: 2, security: 1, manifest: 1 },
    sections: ['trade', 'workshop', 'archive', 'network'], intel: 7, mods: ['ricochet_sidearm', 'shock_shells'], investigations: ['calloway', 'hum'], cash: 420,
    runs: [
      { n: 1, outcome: 'extracted', st: 0, where: 'The Stacks', cleared: 2, boss: false, chapters: ['The Missing Shipment'], systems: ['chute'], contraband: [], lost: 0, killedBy: null, line: 'The Missing Shipment: done.' },
      { n: 2, outcome: 'died', st: 0, where: 'The Stacks', cleared: 1, boss: false, chapters: [], systems: [], contraband: [], lost: 1, killedBy: 'a Rust Saint', line: 'Went down with something WARDEN wanted back. WARDEN has it back.' },
      { n: 3, outcome: 'extracted', st: 0, where: 'The Stacks', cleared: 3, boss: true, chapters: ["The Courier's Road"], systems: ['fabricator', 'relay'], contraband: ['Manufacturing Blueprint'], lost: 0, killedBy: null, line: 'The production line never restarted.' },
    ],
  });
  L.town();
});
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
check(await D(() => ['trade', 'workshop', 'archive', 'network'].every((id) => window.LF_DEBUG.state().interactables.some((i) => i.kind === 'shop' && i.shop === id))), 'every opened section has a spot on the deck');
// look at the Trading Post sign from the concourse
await D(() => { const L = window.LF_DEBUG, s = L.state(); const t = s.interactables.find((i) => i.shop === 'trade'); s.player.x = t.x - 60; s.player.y = t.y + 300; L.face(-Math.PI / 2, -0.12); });
await page.waitForTimeout(1500);
await shot('deck-1-trading-post-sign');
await D(() => { const L = window.LF_DEBUG, s = L.state(); const t = s.interactables.find((i) => i.shop === 'network'); s.player.x = t.x - 40; s.player.y = t.y + 300; L.face(-Math.PI / 2, -0.12); });
await page.waitForTimeout(1500);
await shot('deck-2-network-sign');

for (const [name, n] of [['trade', 3], ['workshop', 4], ['archive', 5], ['network', 6], ['runs', 7]]) {
  await D((p) => window.LF_DEBUG.open(p), name);
  await page.waitForSelector(`.sheet.${name}`);
  await shot(`deck-${n}-${name}`);
  await D(() => window.LF_DEBUG.ui.closePanel());
}
// plug-ins: two salvaged ones on Doc's tray, then the clinic's fitting rack and Opal's rig shop
await D(() => { const c = window.LF_DEBUG.app.campaign; c.plugins = [...new Set([...c.plugins, 'jtap', 'leather'])]; c.cash = 420; });
await D(() => window.LF_DEBUG.open('clinic'));
await page.waitForSelector('.sheet.clinic');
await shot('deck-11-clinic-tray');
check(await D(() => document.querySelector('[data-p="plugfit"][data-id="jtap"]')?.disabled === true), 'one socket, taken: Doc cannot fit a second');
await page.click(`[data-p="plugpull"]`);
await page.click('[data-p="plugfit"][data-id="jtap"]');
check(await D(() => window.LF_DEBUG.app.campaign.character.traits.includes('jtap')), 'Doc fitted the junction tap');
await shot('deck-12-clinic-fitted');
await D(() => window.LF_DEBUG.ui.closePanel());
await D(() => window.LF_DEBUG.open('outfitter'));
await page.waitForSelector('.sheet.outfitter');
await shot('deck-13-rig-shop');
await D(() => window.LF_DEBUG.ui.closePanel());
// sell and research from the Trading Post
await D(() => window.LF_DEBUG.open('trade'));
await page.click('[data-p="contra"][data-id="security"][data-use="sell"]');
check(await D(() => !window.LF_DEBUG.app.campaign.stash.includes('security')), 'sold the security module');
await page.click('[data-p="contra"][data-id="memory"][data-use="research"]');
check(await D(() => window.LF_DEBUG.app.campaign.investigations.includes('ninth_floor')), 'researched the memory archive');
await shot('deck-8-trade-after');
await D(() => window.LF_DEBUG.ui.closePanel());

// down the Stacks with contraband in the pack, and go down
await D(() => window.LF_DEBUG.route(0));
await page.waitForSelector('.doors');
await page.click('.door-story');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'ride' && window.LF_DEBUG.state()?.config.route, null, { timeout: 120000 });
await D(() => { const s = window.LF_DEBUG.state(); s.carried.loot.push({ name: 'Hollow Artifact', value: 75, bulk: 2, contraband: 'artifact' }); s.player.hp = 0; });
await page.waitForSelector('[data-act="results-done"]', { timeout: 120000 });
await shot('deck-9-death-registry');
check(await D(() => Boolean(document.querySelector('.registry'))), 'the Registry block on the death screen');
check(await D(() => window.LF_DEBUG.app.campaign.scouted.some((x) => x.st === 0)), 'the Stacks are scouted');
await page.click('[data-act="results-done"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await D(() => window.LF_DEBUG.route(0));
await page.waitForSelector('.doors');
check(await D(() => Boolean(document.querySelector('.scout'))), 'the next trip down starts with what was scouted');
await shot('deck-10-scouted-doors');
console.log(problems.length ? problems.slice(0, 5).join('\n') : 'no page errors');
await browser.close(); server.close();
