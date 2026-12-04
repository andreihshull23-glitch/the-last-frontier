// Renders one piece of music to a WAV you can listen to: node tests/musicwav.mjs <three.min.js> <out.wav> [piece] [level] [secs]
import { writeFileSync } from 'node:fs';
import { serve, launch } from './harness.mjs';
const [,, three, out, piece = 'deck', level = '0', secs = '40'] = process.argv;
const { server, base } = await serve();
const { browser, newPage } = await launch(three);
const { page } = await newPage({ viewport: { width: 200, height: 200 } });
await page.goto(`${base}/tests/musicwav.html?piece=${piece}&level=${level}&secs=${secs}`);
await page.waitForFunction('window.READY === true', null, { timeout: 240000 });
const o = await page.evaluate('window.OUT');
await browser.close(); server.close();
if (o.error) { console.log(o.error); process.exit(1); }
const pcm = Buffer.from(o.b64, 'base64'), h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(o.sr, 24); h.writeUInt32LE(o.sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
writeFileSync(out, Buffer.concat([h, pcm]));
console.log(out, piece, '@', level, 'peak', o.peak.toFixed(3), 'rms', o.rms.toFixed(4));
