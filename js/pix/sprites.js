// The baked figure sheets (assets/px, made by tools/pixel/bake.mjs): loading, and picking a frame.
import { PIX } from './spec.js';

/** Sheet facings: rows within an animation, in PIX.dirs order (S, SE, E, NE, N). */
const ROW = { S: 0, SE: 1, E: 2, NE: 3, N: 4 };
/** Eight-way facing from a sim angle (0 east, pi/2 south): which baked row, and whether to mirror it. */
const EIGHT = [['E', false], ['SE', false], ['S', false], ['SE', true], ['E', true], ['NE', true], ['N', false], ['NE', false]];
export function facing(angle) {
  const k = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  const [d, flip] = EIGHT[k];
  return { row: ROW[d], flip };
}

export async function loadSprites(base, onProgress = () => {}) {
  const meta = await fetch(`${base}px/figures.json`).then((r) => r.json());
  const keys = Object.keys(meta);
  const out = { meta, img: {}, white: {} };
  let done = 0;
  await Promise.all(keys.map((k) => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => { out.img[k] = im; onProgress(++done / keys.length); resolve(); };
    im.onerror = () => { onProgress(++done / keys.length); resolve(); };
    im.src = `${base}px/${k}.png`;
  })));
  return out;
}

/** The sheet drawn white, for the hit flash. */
export function whiteOf(S, key) {
  if (S.white[key]) return S.white[key];
  const im = S.img[key];
  if (!im) return null;
  const c = document.createElement('canvas');
  c.width = im.width; c.height = im.height;
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  S.white[key] = c;
  return c;
}

/**
 * Draw figure `key` with its feet at (x, y) on context `g`.
 * `anim` falls back to idle when the figure has none; `t` is seconds into it; `angle` the facing.
 */
export function drawFigure(g, S, key, anim, t, angle, x, y, opts = {}) {
  const m = S.meta[key] || S.meta.bandit;
  const k = S.meta[key] ? key : 'bandit';
  let A = m.anims[anim];
  if (!A) { A = anim === 'run' ? m.anims.walk : anim === 'roll' ? m.anims.run || m.anims.walk : anim === 'attack' ? m.anims.idle : m.anims.idle; }
  if (!A) return;
  let f = Math.floor(t * A.fps);
  f = A.loop ? f % A.frames : Math.min(A.frames - 1, f);
  const { row, flip } = facing(angle);
  const src = opts.white ? whiteOf(S, k) : S.img[k];
  if (!src) return;
  const sx = f * m.w, sy = (A.row + row) * m.h;
  const dx = Math.round(x - m.ax), dy = Math.round(y - m.ay);
  if (opts.alpha !== undefined) g.globalAlpha = opts.alpha;
  if (flip) {
    g.save();
    g.translate(Math.round(x) * 2, 0);
    g.scale(-1, 1);
    g.drawImage(src, sx, sy, m.w, m.h, dx + (m.w - 2 * m.ax), dy, m.w, m.h);
    g.restore();
  } else g.drawImage(src, sx, sy, m.w, m.h, dx, dy, m.w, m.h);
  if (opts.alpha !== undefined) g.globalAlpha = 1;
}

/** How tall a figure stands on screen, in pixels (for health bars and marks over its head). */
export function figureHeight(S, key) {
  const m = S.meta[key] || S.meta.bandit;
  return m ? m.ay - 4 : 40;
}
export { PIX };
