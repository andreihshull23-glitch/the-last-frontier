// node tools/pixel/bake.mjs <three.min.js> [comma list of figures]
// Bakes figures into assets/px/<key>.png and merges their layout into assets/px/figures.json.
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, root } from '../../tests/harness.mjs';

const [,, three, only = ''] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { page } = await newPage({ viewport: { width: 400, height: 300 } });
await page.goto(`${base}/tools/pixel/bake.html?${only ? 'only=' + only : ''}${process.env.PIXQ ? '&' + process.env.PIXQ : ''}`);
await page.waitForFunction('window.READY === true || window.ERR', null, { timeout: 200000 });
const err = await page.evaluate('window.ERR || null');
if (err) { console.log('PAGE ERROR', err); process.exit(1); }
const keys = await page.evaluate('window.FIG_KEYS');
const out = path.join(root, 'assets/px');
fs.mkdirSync(out, { recursive: true });
const metaFile = path.join(out, 'figures.json');
const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
for (const k of keys) {
  const t = Date.now();
  const r = await page.evaluate((key) => window.bakeFigure(key), k);
  fs.writeFileSync(path.join(out, `${k}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
  meta[k] = r.meta;
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 0));
  console.log(k, r.meta.w + 'x' + r.meta.h, Object.keys(r.meta.anims).join(','), ((Date.now() - t) / 1000).toFixed(1) + 's', r.fit ? 'fit ' + JSON.stringify(r.fit) : '');
}
if (problems.length) console.log(problems.slice(0, 5).join('\n'));
await browser.close(); server.close();
