// Camera smoothness: walks Rook along the deck's south wall (past its pillars), round a corner and through the
// back room's doorway, driving every frame by hand with a chosen frame timing, and records the shoulder camera
// each rendered frame. Reports the camera's jerk (change of acceleration), its acceleration, snaps (a frame
// whose move is far from where the last frame's velocity would have taken it) and how unevenly Rook moves on
// screen (the step-to-step change of Rook's drawn speed).
//   node tests/camjerk.mjs <three.min.js> [outJson] [timings]      timings: steady60,steady144,uneven (default all)
import fs from 'node:fs';
import { serve, launch } from './harness.mjs';
const [,, three, outJson, which = 'steady60,steady144,uneven'] = process.argv;
const { server, base } = await serve();
const { browser, newPage, problems } = await launch(three);
const { ctx, page } = await newPage({ viewport: { width: 400, height: 240 } });
// frames run only when the test says so, with the timestamp it gives
await ctx.addInitScript(() => {
  const q = []; let manual = false;
  const real = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => { if (manual) { q.push(cb); return q.length; } return real(cb); };
  window.__manual = (on) => { manual = on; };
  window.__tick = (ts) => { const cbs = q.splice(0); for (const cb of cbs) cb(ts); return cbs.length; };
});
console.log('loading');
await page.goto(`${base}/?debug&3d`);
await page.waitForFunction(() => window.LF_DEBUG && window.LF_DEBUG.app.mode === 'title', null, { timeout: 120000 });
await page.click('[data-act="new"]');
await page.waitForSelector('.crawl-text');
await page.keyboard.press('Space');
await page.waitForSelector('[data-act="hire"]');
await page.click('[data-act="hire"][data-i="0"]');
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
// a deck late in the story: every room open (the back room is the doorway we walk through)
await page.evaluate(() => {
  const L = window.LF_DEBUG, c = L.app.campaign;
  Object.assign(c, { chapter: 4, depth: 2, deaths: 1, intel: 4, sections: ['network'], expeditionCount: 1 });
  L.town();
});
await page.waitForFunction(() => window.LF_DEBUG.app.mode === 'town');
await page.evaluate(() => window.LF_DEBUG.quality(2));
await page.waitForTimeout(800);

// the route, in metres: along the south wall past three pillars, round the corner, through the back room's door
const ROUTE = [[8, 30], [44, 30], [49.5, 23], [49.5, 17.5], [49.5, 12.6]];
// frame intervals in ms, from a fixed seed so before and after see the same frames
function timings(kind, n) {
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  return Array.from({ length: n }, (_, i) => {
    if (kind === 'steady60') return 1000 / 60;
    if (kind === 'steady144') return 1000 / 144;
    // uneven: 7 to 24 ms, a long frame now and then, and one tab switch
    if (i === 200) return 450;
    if (rnd() < 0.04) return 45 + rnd() * 40;
    return 7 + rnd() * 17;
  });
}

async function walk(kind) {
  console.log('walking', kind);
  await page.evaluate(() => { window.__manual(true); });
  await page.waitForTimeout(200);
  await page.evaluate((r0) => {
    const L = window.LF_DEBUG;
    window.__vt = Math.max(window.__vt || 0, performance.now()) + 20;
    L.town();
    const p = L.state().player;
    p.x = r0[0] * 32; p.y = r0[1] * 32; p.vx = p.vy = 0;
    L.face(0, 0.1);
    // settle: one second at 60 Hz, not recorded
    for (let i = 0; i < 60; i++) { window.__vt += 1000 / 60; window.__tick(window.__vt); }
  }, ROUTE[0]);
  await page.keyboard.down('KeyW');
  const dts = timings(kind, 4000);
  const rec = await page.evaluate(async ({ route, dts }) => {
    const L = window.LF_DEBUG, R = L.renderer();
    // the camera is worked out on the CPU; skip the GPU draw (SwiftShader is slow) while measuring
    const draw = R.gl.render; R.gl.render = () => {};
    let ts = window.__vt, wp = 1;
    const out = [];
    let stuck = 0, last = null, w = 0;
    for (let i = 0; i < dts.length && wp < route.length; i++) {
      const p = L.state().player;
      // walked into something: stop measuring (standing still against a wall is not camera motion)
      if (last && Math.hypot(p.x - last[0], p.y - last[1]) < 0.5) { if (++stuck > 40) break; } else stuck = 0;
      last = [p.x, p.y];
      const [tx, tz] = route[wp];
      if (Math.hypot(tx * 32 - p.x, tz * 32 - p.y) < (wp === route.length - 1 ? 40 : 80)) { wp++; continue; }
      // turn toward the next point like a steady hand on a mouse: the turn rate eases up and down (at most
      // 2.5 rad/s, changing by at most 10 rad/s each second), so the input itself has no sudden starts
      const want = Math.atan2(tz * 32 - p.y, tx * 32 - p.x);
      let d = want - R.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const dt = Math.min(dts[i] / 1000, 0.1);
      const rate = Math.max(-2.5, Math.min(2.5, d * 3));
      w += Math.max(-10 * dt, Math.min(10 * dt, rate - w));
      R.yaw += w * dt;
      ts += dts[i];
      window.__tick(ts);
      const c = R.camera, dir = c.getWorldDirection(new c.position.constructor());
      const pp = R.playerPos || p;
      const k = R.camState || {};
      out.push([ts, c.position.x, c.position.y, c.position.z, dir.x, dir.y, dir.z, pp.x / 32, pp.y / 32, R.camScale, R.indoorK || 0, k.side ?? R.side ?? 0]);
    }
    window.__vt = ts;
    R.gl.render = draw;
    return out;
  }, { route: ROUTE, dts });
  await page.keyboard.up('KeyW');
  return rec;
}

function analyse(rec) {
  const n = rec.length;
  const t = rec.map((r) => r[0] / 1000);
  const P = rec.map((r) => [r[1], r[2], r[3]]), D = rec.map((r) => [r[4], r[5], r[6]]), Rk = rec.map((r) => [r[7], 0, r[8]]);
  const sub = (a, b) => a.map((v, k) => v - b[k]), len = (a) => Math.hypot(...a), mul = (a, s) => a.map((v) => v * s);
  const deriv = (X, T) => X.slice(1).map((x, i) => mul(sub(x, X[i]), 1 / Math.max(1e-4, T[i + 1] - T[i])));
  const mid = (T) => T.slice(1).map((x, i) => (x + T[i]) / 2);
  const stats = (arr) => { const s = [...arr].sort((a, b) => a - b); const rms = Math.sqrt(arr.reduce((a, v) => a + v * v, 0) / Math.max(1, arr.length)); return { rms: +rms.toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2), max: +(s[s.length - 1] ?? 0).toFixed(2) }; };
  // skip frames whose interval is a clamp (a tab switch): those are expected to jump
  const ok = (i) => t[i + 1] - t[i] < 0.09;
  const V = deriv(P, t), tV = mid(t), A = deriv(V, tV), tA = mid(tV), J = deriv(A, tA);
  const W = deriv(D, t), tW = mid(t), WA = deriv(W, tW);     // the view direction: angular speed, its change
  const RV = deriv(Rk, t);                                     // Rook's drawn speed
  const filt = (arr, off) => arr.filter((_, i) => { for (let k = 0; k <= off; k++) if (!ok(Math.min(n - 2, i + k))) return false; return true; });
  // snaps: a frame lands more than 6 cm off where the last frame's velocity would have put it
  let snaps = 0;
  for (let i = 2; i < n; i++) {
    if (!ok(i - 1) || !ok(i - 2)) continue;
    const pred = P[i - 1].map((v, k) => v + V[i - 2][k] * (t[i] - t[i - 1]));
    if (len(sub(P[i], pred)) > 0.06) snaps++;
  }
  // how evenly Rook moves on screen: the change of Rook's drawn speed from frame to frame (m/s)
  const rookDv = RV.slice(1).map((v, i) => Math.abs(len(v) - len(RV[i])));
  return {
    frames: n, seconds: +(t[n - 1] - t[0]).toFixed(2),
    jerk: stats(filt(J.map(len), 3)), accel: stats(filt(A.map(len), 2)),
    viewAngAccel: stats(filt(WA.map(len), 2)), snaps, rookSpeedJitter: stats(filt(rookDv, 2)),
  };
}

const results = {};
for (const kind of which.split(',')) {
  const rec = await walk(kind);
  results[kind] = analyse(rec);
  if (process.env.CAMDUMP) fs.writeFileSync(`${process.env.CAMDUMP}-${kind}.json`, JSON.stringify(rec));
  console.log('  Rook at', rec.filter((_, i) => i % 250 === 0).map((r) => `${r[7].toFixed(1)},${r[8].toFixed(1)}`).join(' '));
  console.log(kind, JSON.stringify(results[kind]));
}
if (outJson) fs.writeFileSync(outJson, JSON.stringify(results, null, 1));
if (problems.length) console.log('problems:\n' + problems.slice(0, 8).join('\n'));
await browser.close();
server.close();
