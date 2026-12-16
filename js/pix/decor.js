// The small things of the pixel world, drawn in code: the clutter the generators stand along the walls
// (L.clutter, and the kit props in L.pieces) as little pixel sprites, and the details that are only paint:
// litter, stains, cracks, drains, cables and puddles on the floor, pipes, vents and posters on the walls.
// Nothing here is solid or read by the sim: the clutter's tiles are stamped by the generator as before.
// Everything is chosen by hash from the tile, so a level always looks the same.

import { hash } from '../gen/dress.js';
import { PH_BOX } from '../data/ph.js';
import { MODEL_BOX } from '../data/models.js';

const TOPK = 0.55;      // a prop's top is drawn shallower than it is deep: seen from a little above the front
const HK = 0.62;        // and its height as low as the walls'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hx = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const sh = (h, k) => { const c = hx(h); return `rgb(${clamp(c[0] * k, 0, 255) | 0},${clamp(c[1] * k, 0, 255) | 0},${clamp(c[2] * k, 0, 255) | 0})`; };

// ---------------------------------------------------------------- what a prop is drawn as
// style: barrel | box | bag | tyre | stool | sign | bed | tank | flat; col: body colour; det: the detail on a box
const ART = {
  'barrel': { style: 'barrel', col: '#4a6a3a' }, 'barrel-blue': { style: 'barrel', col: '#2f5a8a' }, 'barrel-rust': { style: 'barrel', col: '#7a4528', rust: true },
  'jerrycan': { style: 'box', col: '#9a3a26', det: 'can' }, 'propane': { style: 'barrel', col: '#c8c2b0' }, 'lpg': { style: 'barrel', col: '#c8a03a' },
  'trashcan': { style: 'box', col: '#3a4a40', det: 'bin' }, 'trashbag': { style: 'bag', col: '#1c1e24' },
  'cardboard': { style: 'box', col: '#9a7448', det: 'tape' }, 'crate-military': { style: 'box', col: '#4c5a36', det: 'planks' },
  'crate-plastic': { style: 'box', col: '#2f6a8a', det: 'ribs' }, 'tool-chest': { style: 'box', col: '#a8302a', det: 'drawers' },
  'crt': { style: 'box', col: '#2a2a2e', det: 'screen' }, 'radio': { style: 'box', col: '#3a3026', det: 'grille' },
  'bar-stool': { style: 'stool', col: '#8a2a3a' }, 'tyre': { style: 'tyre', col: '#18181c' }, 'wet-sign': { style: 'sign', col: '#e8c03a' },
  'barrier': { style: 'box', col: '#c8c2b0', det: 'hazard' }, 'utility-box': { style: 'box', col: '#5a6a6a', det: 'panel' },
  'utility-box-2': { style: 'box', col: '#6a6458', det: 'panel' }, 'power-box': { style: 'box', col: '#4a5a64', det: 'warn' },
  'aircon': { style: 'box', col: '#b8bcc0', det: 'fan' }, 'generator': { style: 'box', col: '#c89a2a', det: 'engine' },
  'camera': { style: 'box', col: '#d8dce0', det: 'lens' },
  'crate-wood': { style: 'box', col: '#7a5a3a', det: 'planks' }, 'crate-ammo': { style: 'box', col: '#4a5a36', det: 'stencil' },
  'rack': { style: 'box', col: '#3a3e48', det: 'shelves' }, 'container-ibc': { style: 'box', col: '#d0d0c8', det: 'ribs' },
  // kit props in L.pieces, by model name
  'scifi/prop-crate3': { style: 'box', col: '#5a5e6a', det: 'ribs' }, 'scifi/prop-crate4': { style: 'box', col: '#6a5a3a', det: 'planks' },
  'scifi/prop-barrel-large': { style: 'barrel', col: '#5a6470' }, 'scifi/prop-chest': { style: 'box', col: '#3a4a5a', det: 'chest' },
  'cyber/tank': { style: 'tank', col: '#6a7480' }, 'cyber/ac-stacked': { style: 'box', col: '#a8acb0', det: 'fan' },
  'cyber/computer': { style: 'box', col: '#2a2e3a', det: 'screen' }, 'cyber/computer-large': { style: 'box', col: '#2a2e3a', det: 'screen' },
  'station/computer-system': { style: 'box', col: '#3a3e4a', det: 'screen' }, 'station/computer-wide': { style: 'box', col: '#3a3e4a', det: 'screen' },
  'station/container': { style: 'box', col: '#8a3a2a', det: 'ribs' }, 'station/container-tall': { style: 'box', col: '#2a5a7a', det: 'ribs' },
  'station/container-flat': { style: 'box', col: '#7a6a2a', det: 'ribs' }, 'station/container-wide': { style: 'box', col: '#8a3a2a', det: 'ribs' },
  'station/container-flat-open': { style: 'box', col: '#7a6a2a', det: 'ribs' },
  'station/bed-single': { style: 'bed', col: '#5a6a7a' }, 'scifi/prop-itemholder': { style: 'box', col: '#4a4e5a', det: 'drawers' },
  'scifi/prop-vent-big': { style: 'flat', col: '#2a2c34', det: 'grate' }, 'scifi/prop-vent-small': { style: 'flat', col: '#2a2c34', det: 'grate' },
  'cyber/fence': { style: 'fence', col: '#6a7078' },
};

/** The footprint and height (metres) of a clutter entry or a kit piece, or null if it is not drawn as a prop. */
export function propOf(m, s = 1) {
  const name = m.split('#')[0];
  const ph = name.startsWith('ph/') ? name.slice(3) : null;
  const art = ART[ph ?? name];
  if (!art) return null;
  const b = ph ? PH_BOX[ph] : MODEL_BOX[name];
  if (!b) return null;
  const k = Array.isArray(s) ? s[0] : s || 1;
  return { art, key: ph ?? name, w: (b[3] - b[0]) * k, d: (b[5] - b[2]) * k, h: (b[4] - b[1]) * k };
}

const cache = new Map();
/** A prop's sprite: a canvas, its width and how far up from its front edge it reaches. Cached by kind and size. */
export function propSprite(p, rot, ppm, seed) {
  const side = Math.abs(Math.sin(rot || 0)) > 0.7;
  const w = side ? p.d : p.w, d = side ? p.w : p.d;
  const W = Math.max(4, Math.round(w * ppm)), D = Math.max(2, Math.round(d * ppm * TOPK)), H = Math.max(2, Math.round(p.h * ppm * HK));
  const v = Math.floor(seed * 3);
  const key = `${p.key}:${W}:${D}:${H}:${v}`;
  let c = cache.get(key);
  if (c) return c;
  const cv = document.createElement('canvas');
  cv.width = W + 2; cv.height = D + H + 2;
  const t = cv.getContext('2d');
  paint(t, p.art, 1, 1, W, D, H, v);
  c = { c: cv, w: W + 2, h: D + H + 2, d: D };
  cache.set(key, c);
  return c;
}

const R = (t, x, y, w, h, c) => { t.fillStyle = c; t.fillRect(x, y, w, h); };

function paint(t, a, x, y, W, D, H, v) {
  const col = a.col, ink = '#08080c';
  const top = sh(col, 1.25), front = sh(col, 0.85), dark = sh(col, 0.55), hi = sh(col, 1.6);
  switch (a.style) {
    case 'barrel': case 'tank': {
      const rx = W / 2, ry = Math.max(2, D / 2);
      t.fillStyle = ink; ell(t, x + rx, y + ry, rx, ry); t.fillRect(x, y + ry, W, H); ell(t, x + rx, y + ry + H, rx, ry);
      t.fillStyle = front; t.fillRect(x + 1, y + ry, W - 2, H); ell(t, x + rx, y + ry + H - 1, rx - 1, ry - 1);
      R(t, x + 2, y + ry, Math.max(1, W * 0.18), H, sh(col, 1.15));           // the lit side
      R(t, x + W - 1 - Math.max(1, W * 0.2), y + ry, Math.max(1, W * 0.2), H, dark);
      for (const f of a.style === 'tank' ? [0.2, 0.5, 0.8] : [0.3, 0.7]) R(t, x + 1, y + ry + Math.round(H * f), W - 2, 1, dark);   // hoops
      t.fillStyle = top; ell(t, x + rx, y + ry, rx - 1, ry - 1);
      t.fillStyle = dark; ell(t, x + rx, y + ry, rx * 0.55, ry * 0.5);
      t.fillStyle = top; ell(t, x + rx, y + ry, rx * 0.4, ry * 0.32);
      if (a.rust) for (let k = 0; k < 4; k++) R(t, x + 2 + ((k * 7 + v * 3) % Math.max(1, W - 4)), y + ry + 2 + ((k * 5) % Math.max(1, H - 3)), 2, 1, '#a8602a');
      return;
    }
    case 'bag': {
      // two or three lumps, knotted
      t.fillStyle = ink;
      const n = W > 26 ? 3 : 2;
      for (let k = 0; k < n; k++) ell(t, x + (k + 0.5) * W / n, y + D + H * 0.45, W / n * 0.62, (D + H) * 0.5);
      for (let k = 0; k < n; k++) {
        const cx = x + (k + 0.5) * W / n, cy = y + D + H * 0.45;
        t.fillStyle = col; ell(t, cx, cy, W / n * 0.55, (D + H) * 0.44);
        t.fillStyle = '#3a3e48'; ell(t, cx - W / n * 0.18, cy - (D + H) * 0.18, W / n * 0.16, (D + H) * 0.1);
        R(t, Math.round(cx) - 1, Math.round(cy - (D + H) * 0.48), 2, 2, '#2a2c34');
      }
      return;
    }
    case 'tyre': {
      t.fillStyle = ink; ell(t, x + W / 2, y + (D + H) / 2, W / 2, (D + H) / 2);
      t.fillStyle = '#26262c'; ell(t, x + W / 2, y + (D + H) / 2, W / 2 - 1, (D + H) / 2 - 1);
      t.fillStyle = '#0c0c10'; ell(t, x + W / 2, y + (D + H) / 2, W * 0.24, (D + H) * 0.22);
      R(t, x + 3, y + 3, Math.max(1, W * 0.3), 1, '#44444c');
      return;
    }
    case 'stool': {
      R(t, x + W / 2 - 1, y + D, 2, H, '#2a2a30');
      R(t, x + W * 0.2, y + D + H - 2, W * 0.6, 2, '#2a2a30');
      t.fillStyle = ink; ell(t, x + W / 2, y + D / 2 + 1, W / 2, D / 2 + 1);
      t.fillStyle = col; ell(t, x + W / 2, y + D / 2 + 1, W / 2 - 1, D / 2);
      R(t, x + W * 0.3, y + 2, W * 0.3, 1, hi);
      return;
    }
    case 'sign': {
      // a yellow A-frame: two legs and a face with a mark
      const fx = x + 1, fw = W - 2;
      R(t, fx, y + D, fw, H, ink); R(t, fx + 1, y + D + 1, fw - 2, H - 2, col);
      R(t, fx + fw / 2 - 1, y + D + 3, 2, Math.max(2, H - 8), '#1a1a1a'); R(t, fx + fw / 2 - 1, y + D + H - 4, 2, 2, '#1a1a1a');
      R(t, fx, y + D - 1, fw, 2, sh(col, 0.7));
      return;
    }
    case 'bed': {
      boxBody(t, x, y, W, D, Math.max(3, H), '#3a3e48', '#2a2c34', '#1a1c22');
      R(t, x + 1, y + 1, W - 2, D - 1, col);                                      // the blanket
      R(t, x + 1, y + 1, Math.max(3, W * 0.22), D - 1, '#d8d4c8');                // the pillow end
      R(t, x + W * 0.35, y + 2, 1, D - 3, sh(col, 0.7)); R(t, x + W * 0.6, y + 1, 1, D - 2, sh(col, 0.75));
      return;
    }
    case 'fence': {
      // posts and a chain-link mesh: the floor shows through
      const fy = y + D, step = Math.max(6, Math.round(W / Math.max(1, Math.round(W / 14))));
      t.fillStyle = 'rgba(150,160,170,0.35)';
      for (let k = 0; k < W + H; k += 3) for (let j = 0; j < H; j++) { const u = k - j; if (u >= 0 && u < W) t.fillRect(x + u, fy + j, 1, 1); const u2 = k - (H - j); if (u2 >= 0 && u2 < W && (j & 1)) t.fillRect(x + u2, fy + j, 1, 1); }
      R(t, x, fy, W, 1, col); R(t, x, fy + H - 1, W, 1, sh(col, 0.6));
      for (let k = 0; k <= W; k += step) { R(t, x + Math.min(k, W - 2), fy - 2, 2, H + 2, '#0a0a0e'); R(t, x + Math.min(k, W - 2), fy - 2, 1, H + 1, col); }
      return;
    }
    case 'flat': {
      R(t, x, y + D + H - Math.max(3, D), W, Math.max(3, D), ink);
      R(t, x + 1, y + D + H - Math.max(3, D) + 1, W - 2, Math.max(1, D - 2), col);
      for (let k = 2; k < W - 2; k += 2) R(t, x + k, y + D + H - Math.max(3, D) + 1, 1, Math.max(1, D - 2), '#0c0c10');
      return;
    }
    default: {
      boxBody(t, x, y, W, D, H, top, front, dark);
      detail(t, a.det, x, y, W, D, H, col, v);
    }
  }
}

function ell(t, cx, cy, rx, ry) { t.beginPath(); t.ellipse(Math.round(cx), Math.round(cy), Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2); t.fill(); }

/** A box seen from above the front: an inked outline, a lit top, a front face and a shaded right edge. */
function boxBody(t, x, y, W, D, H, top, front, dark) {
  R(t, x - 1, y - 1, W + 2, D + H + 2, '#08080c');
  R(t, x, y, W, D, top);
  R(t, x, y + D, W, H, front);
  R(t, x, y + D, W, 1, 'rgba(255,255,255,0.18)');
  R(t, x + W - Math.max(1, Math.round(W * 0.12)), y + D, Math.max(1, Math.round(W * 0.12)), H, dark);
  R(t, x, y + D + H - 1, W, 1, dark);
}

function detail(t, det, x, y, W, D, H, col, v) {
  const fy = y + D, ink = '#0a0a0e';
  switch (det) {
    case 'planks': for (let k = 1; k < 3; k++) R(t, x, fy + Math.round(H * k / 3), W, 1, sh(col, 0.6)); R(t, x + 2, fy + 1, 1, H - 2, sh(col, 0.65)); R(t, x + W - 4, fy + 1, 1, H - 2, sh(col, 0.65)); for (let k = 3; k < W - 2; k += 5) R(t, x + k, y + 1, 1, D - 1, sh(col, 1.05)); break;
    case 'ribs': for (let k = 2; k < W - 2; k += 3) R(t, x + k, fy + 1, 1, H - 2, sh(col, 0.65)); R(t, x + 1, y + Math.floor(D / 2), W - 2, 1, sh(col, 1.05)); break;
    case 'tape': R(t, x + Math.floor(W / 2) - 1, y, 2, D + Math.min(4, H), '#c8b088'); R(t, x + 2, fy + H - 4, Math.min(6, W - 4), 2, '#5a3e22'); break;
    case 'drawers': for (let k = 1; k < 4; k++) { R(t, x + 1, fy + Math.round(H * k / 4), W - 2, 1, ink); R(t, x + W / 2 - 2, fy + Math.round(H * k / 4) - 2, 4, 1, '#d8d8d8'); } break;
    case 'screen': { const sw = Math.max(3, W - 6), shh = Math.max(2, Math.round(H * 0.55)); R(t, x + 2, fy + 2, sw + 2, shh + 2, ink); R(t, x + 3, fy + 3, sw, shh, ['#3fe0ff', '#5dff9a', '#ffb43f'][v % 3]); R(t, x + 3, fy + 3 + (v % 2 ? 1 : 3), sw, 1, 'rgba(0,0,0,0.35)'); break; }
    case 'grille': for (let k = 2; k < W / 2; k += 2) R(t, x + k, fy + 2, 1, H - 4, ink); R(t, x + W * 0.62, fy + H / 2 - 2, 3, 3, '#c8a03a'); break;
    case 'hazard': for (let k = 0; k < W; k += 6) R(t, x + k, fy + 2, 3, H - 4, '#d83a2a'); break;
    case 'panel': R(t, x + Math.floor(W / 2), fy + 1, 1, H - 2, ink); R(t, x + 2, fy + 3, 3, 2, '#5dff9a'); R(t, x + W - 6, fy + H / 2, 2, 3, '#c8c8c8'); break;
    case 'warn': R(t, x + W / 2 - 3, fy + 2, 6, 5, '#e8c03a'); R(t, x + W / 2 - 1, fy + 3, 2, 3, ink); R(t, x + 2, fy + H - 3, W - 4, 1, ink); break;
    case 'fan': { t.fillStyle = ink; ell(t, x + W / 2, y + D / 2, Math.min(W, D * 2) * 0.32, D * 0.36); t.fillStyle = '#5a5e64'; ell(t, x + W / 2, y + D / 2, Math.min(W, D * 2) * 0.26, D * 0.28); R(t, x + W / 2 - 1, y + 1, 1, D - 2, ink); for (let k = 2; k < W - 2; k += 2) R(t, x + k, fy + 2, 1, H - 4, sh(col, 0.6)); break; }
    case 'engine': R(t, x + 2, fy + 2, W * 0.45, H - 4, '#2a2a2e'); for (let k = 3; k < W * 0.45; k += 2) R(t, x + 1 + k, fy + 3, 1, H - 6, '#4a4a50'); R(t, x + W * 0.6, fy + 3, 3, 3, '#d83a2a'); break;
    case 'chest': R(t, x, fy + 2, W, 1, ink); R(t, x + W / 2 - 1, fy + 3, 3, 3, '#c8a03a'); break;
    case 'can': R(t, x + 1, y, Math.max(2, W * 0.3), 2, '#1a1a1a'); R(t, x + 2, fy + 2, W - 4, 1, sh(col, 0.6)); R(t, x + 2, fy + H - 3, W - 4, 1, sh(col, 0.6)); break;
    case 'bin': R(t, x, y, W, D, '#1c2420'); R(t, x + 1, y + 1, W - 2, 1, '#2a3a30'); for (let k = 3; k < W - 2; k += 4) R(t, x + k, fy + 2, 1, H - 4, sh(col, 0.6)); break;
    case 'shelves': {
      // shelves of stock in odd colours, seen through the frame
      const goods = ['#c9a23a', '#3f7f9a', '#b5483a', '#5b7f4b', '#d8d2c4', '#a070ff'];
      const n = Math.max(2, Math.floor(H / 7));
      for (let k = 0; k < n; k++) {
        const sy = fy + Math.round((k + 1) * H / (n + 1));
        R(t, x + 1, sy, W - 2, 1, '#14161c');
        for (let j = 2; j < W - 3; j += 3) if (((j * 7 + k * 5 + v) % 5) < 4) R(t, x + j, sy - 3, 2, 3, goods[(j + k * 3 + v) % goods.length]);
      }
      break;
    }
    case 'stencil': R(t, x + 2, fy + 2, W - 4, 1, sh(col, 0.6)); R(t, x + 3, fy + H / 2 - 1, Math.min(8, W - 6), 2, '#d8d0b0'); R(t, x + W - 5, fy + 2, 2, H - 4, sh(col, 0.6)); break;
    case 'lens': t.fillStyle = ink; ell(t, x + W / 2, fy + H / 2, 3, 3); R(t, x + W / 2, fy + H / 2 - 1, 1, 1, '#ff3a4a'); break;
    case 'mesh': R(t, x, y, W, D + H, 'rgba(0,0,0,0)'); for (let k = 0; k < W; k += 3) R(t, x + k, fy, 1, H, '#3a4048'); break;
    default: break;
  }
}

// ---------------------------------------------------------------- floor and wall details (paint only)
// Per place: which details turn up, how often (0..1 a tile), and their colours.
const FLOOR = {
  deck: { n: 0.11, kinds: ['litter', 'litter', 'cup', 'butts', 'stain', 'stain', 'receipt', 'crack', 'drain'], ink: ['#e8d8b8', '#c8a878', '#ff3fa4', '#ffb43f'] },
  stacks: { n: 0.13, kinds: ['litter', 'flyer', 'can', 'butts', 'puddle', 'puddle', 'crack', 'drain', 'stain', 'stain', 'paint'], ink: ['#ff3fa4', '#3fe0ff', '#ffd27a', '#a070ff', '#e8e8e8'] },
  works: { n: 0.11, kinds: ['oil', 'bolts', 'paint', 'crack', 'drain', 'cable', 'scuff'], ink: ['#e8c03a', '#d8d8d0', '#3fe0ff'] },
  foundry: { n: 0.12, kinds: ['oil', 'slag', 'bolts', 'paint', 'crack', 'scorch', 'cable'], ink: ['#ff8a3a', '#e8c03a', '#d8d0c8'] },
  ship: { n: 0.09, kinds: ['scuff', 'bolts', 'paint', 'drain', 'cable', 'stain'], ink: ['#9fdcff', '#e8e8e8', '#ff5a3a'] },
  mine: { n: 0.15, kinds: ['pebbles', 'pebbles', 'crack', 'bolts', 'oil', 'plank'], ink: ['#8a7a68', '#6a5a48'] },
  hollow: { n: 0.14, kinds: ['pebbles', 'crack', 'spores', 'spores', 'vein', 'bones'], ink: ['#a070ff', '#7dff9a', '#c8b8d8'] },
};

/**
 * Paint one floor tile's details into a chunk (t at X, Y, the tile n pixels square). `nearWall` is true for a
 * tile with a raised neighbour: litter gathers there.
 */
export function floorDetail(t, place, X, Y, n, tx, ty, nearWall, wet) {
  const F = FLOOR[place] || FLOOR.stacks;
  const h = hash(tx, ty, 91);
  if (h > F.n * (nearWall ? 2.4 : 1)) return;
  // cables run along the foot of walls; elsewhere, whatever the place leaves lying about
  const kind = nearWall && hash(tx, ty, 96) < 0.2 ? 'cable' : F.kinds[Math.floor(hash(tx, ty, 92) * F.kinds.length)];
  const a = hash(tx, ty, 93), b = hash(tx, ty, 94);
  const ink = F.ink[Math.floor(a * F.ink.length)];
  const px = X + 2 + Math.floor(a * (n - 8)), py = Y + 2 + Math.floor(b * (n - 8));
  switch (kind) {
    case 'litter': for (let k = 0; k < 3; k++) R(t, px + Math.floor(hash(tx, k, ty) * 8), py + Math.floor(hash(k, ty, tx) * 6), 2, 1, k ? 'rgba(220,210,190,0.3)' : 'rgba(200,190,170,0.4)'); break;
    case 'receipt': case 'flyer': R(t, px, py, 5, 4, 'rgba(0,0,0,0.3)'); t.globalAlpha = 0.55; R(t, px, py - 1, 5, 4, kind === 'receipt' ? '#d8ccb0' : ink); t.globalAlpha = 1; R(t, px + 1, py, 3, 1, 'rgba(0,0,0,0.3)'); R(t, px + 1, py + 2, 2, 1, 'rgba(0,0,0,0.3)'); break;
    case 'cup': R(t, px, py + 2, 4, 1, 'rgba(0,0,0,0.4)'); R(t, px, py, 3, 3, '#e8e0d0'); R(t, px, py, 3, 1, ink); break;
    case 'can': R(t, px, py + 1, 4, 2, '#c8c8d0'); R(t, px + 1, py + 1, 2, 2, ink); R(t, px, py + 3, 4, 1, 'rgba(0,0,0,0.35)'); break;
    case 'butts': for (let k = 0; k < 3; k++) R(t, px + k * 3, py + (k % 2) * 2, 2, 1, k === 1 ? '#c87a3a' : '#e8e0d0'); break;
    case 'stain': t.fillStyle = 'rgba(0,0,0,0.18)'; ell(t, px + 4, py + 3, 5 + a * 4, 2 + b * 2); break;
    case 'oil': t.fillStyle = 'rgba(8,8,12,0.4)'; ell(t, px + 4, py + 3, 5 + a * 5, 2 + b * 3); t.fillStyle = 'rgba(120,90,200,0.18)'; ell(t, px + 3, py + 2, 2, 1); break;
    case 'scorch': t.fillStyle = 'rgba(0,0,0,0.3)'; ell(t, px + 4, py + 3, 6, 3); t.fillStyle = 'rgba(255,120,40,0.12)'; ell(t, px + 4, py + 3, 2, 1); break;
    case 'crack': { t.fillStyle = 'rgba(0,0,0,0.2)'; let cx = px, cy = py; for (let k = 0; k < 7; k++) { t.fillRect(cx, cy, 1, 1); cx += 1; cy += hash(tx + k, ty, 95) > 0.5 ? 1 : 0; } break; }
    case 'drain': R(t, X + n / 2 - 4, Y + n / 2 - 2, 8, 5, '#0a0a0e'); for (let k = 0; k < 4; k++) R(t, X + n / 2 - 3 + k * 2, Y + n / 2 - 1, 1, 3, '#3a3c44'); break;
    case 'cable': { t.fillStyle = 'rgba(10,10,16,0.55)'; for (let k = 0; k < n; k++) t.fillRect(X + k, Y + 3 + Math.round(Math.sin((k + tx * n) * 0.18) * 1.5), 1, 1); break; }
    case 'paint': t.globalAlpha = 0.45; if (a > 0.5) { for (let k = 0; k < n; k += 6) R(t, X + k, Y + n - 4, 3, 2, ink); } else R(t, X, Y + Math.floor(b * n), n, 2, ink); t.globalAlpha = 1; break;
    case 'scuff': R(t, px, py, 6, 1, 'rgba(255,255,255,0.08)'); R(t, px + 2, py + 2, 5, 1, 'rgba(0,0,0,0.2)'); break;
    case 'bolts': for (let k = 0; k < 3; k++) R(t, px + Math.floor(hash(k, tx, ty) * 9), py + Math.floor(hash(ty, k, tx) * 6), 1, 1, '#b8bcc4'); break;
    case 'slag': R(t, px, py, 3, 2, '#3a2a22'); R(t, px + 4, py + 2, 2, 2, '#4a3226'); R(t, px + 1, py, 1, 1, '#ff8a3a'); break;
    case 'puddle': if (!wet) break; t.fillStyle = 'rgba(80,110,170,0.28)'; ell(t, px + 5, py + 3, 7, 3); R(t, px + 2, py + 2, 4, 1, 'rgba(255,63,164,0.3)'); R(t, px + 6, py + 4, 3, 1, 'rgba(63,224,255,0.25)'); break;
    case 'pebbles': for (let k = 0; k < 4; k++) R(t, px + Math.floor(hash(k, tx, ty) * 10), py + Math.floor(hash(ty, k, tx) * 7), 2, 1, k % 2 ? '#2a241e' : ink); break;
    case 'plank': R(t, px, py, 9, 2, '#4a3426'); R(t, px, py + 2, 9, 1, '#1a120c'); break;
    case 'spores': for (let k = 0; k < 3; k++) { R(t, px + k * 3, py + (k % 2), 1, 1, ink); } break;
    case 'vein': { t.fillStyle = 'rgba(160,112,255,0.3)'; let cx = px, cy = py; for (let k = 0; k < 9; k++) { t.fillRect(cx, cy, 1, 1); cx += 1; cy += hash(tx, k, ty) > 0.5 ? 1 : -1; } break; }
    case 'bones': R(t, px, py, 6, 1, '#c8b8a8'); R(t, px, py - 1, 1, 3, '#c8b8a8'); R(t, px + 5, py - 1, 1, 3, '#c8b8a8'); break;
    default: break;
  }
}

const WALLS = {
  deck: { kinds: ['pipe', 'poster', 'vent', 'box', 'none', 'none'], ink: ['#ff3fa4', '#ffb43f', '#3fe0ff', '#e8d8b8'] },
  stacks: { kinds: ['tag', 'poster', 'pipe', 'vent', 'box', 'ac', 'none'], ink: ['#ff3fa4', '#3fe0ff', '#ffd27a', '#a070ff', '#5dff9a'] },
  works: { kinds: ['pipe', 'pipe', 'vent', 'box', 'stripe', 'none'], ink: ['#e8c03a', '#3fe0ff'] },
  foundry: { kinds: ['pipe', 'pipe', 'vent', 'stripe', 'box', 'none'], ink: ['#ff8a3a', '#e8c03a'] },
  ship: { kinds: ['pipe', 'vent', 'box', 'stripe', 'none', 'none'], ink: ['#9fdcff', '#ff5a3a'] },
  mine: { kinds: ['beam', 'none', 'none'], ink: ['#8a6a48'] },
  hollow: { kinds: ['vein', 'none', 'none'], ink: ['#a070ff', '#7dff9a'] },
};

/** Something on a wall's front face (x0, top yT, w wide, H tall), for a face with no window. */
export function wallDetail(t, place, x0, yT, w, H, tx, ty) {
  const D = WALLS[place] || WALLS.stacks;
  if (H < 12) return;
  const kind = D.kinds[Math.floor(hash(tx, ty, 97) * D.kinds.length)];
  const a = hash(tx, ty, 98);
  const ink = D.ink[Math.floor(a * D.ink.length)];
  switch (kind) {
    case 'pipe': { const x = x0 + 3 + Math.floor(a * (w - 8)); R(t, x, yT + 2, 3, H - 2, '#2a2c34'); R(t, x, yT + 2, 1, H - 2, '#4a4e58'); R(t, x - 1, yT + Math.floor(H * 0.4), 5, 2, '#1a1c22'); if (a > 0.6) R(t, x0, yT + 5, w, 2, '#24262e'); break; }
    case 'vent': R(t, x0 + 4, yT + 5, w - 8, 7, '#0c0c10'); for (let k = 0; k < 3; k++) R(t, x0 + 5, yT + 6 + k * 2, w - 10, 1, '#3a3c44'); break;
    case 'box': R(t, x0 + 5, yT + H - 14, 9, 8, '#3a3e48'); R(t, x0 + 6, yT + H - 13, 7, 1, '#5a5e68'); R(t, x0 + 7, yT + H - 10, 2, 2, ink); break;
    case 'poster': { const pw = Math.min(11, w - 6), ph = Math.min(14, H - 8); R(t, x0 + 4, yT + 4, pw, ph, ink); R(t, x0 + 5, yT + 5, pw - 2, Math.floor(ph * 0.55), '#0e0e14'); R(t, x0 + 5, yT + 5 + Math.floor(ph * 0.65), pw - 3, 1, '#0e0e14'); R(t, x0 + 5, yT + 5 + Math.floor(ph * 0.65) + 2, pw - 5, 1, '#0e0e14'); break; }
    case 'tag': { t.fillStyle = ink; t.globalAlpha = 0.7; for (let k = 0; k < 6; k++) t.fillRect(x0 + 3 + k * 3, yT + H - 12 + Math.round(Math.sin(k * 1.7 + a * 9) * 2), 2, 4); t.globalAlpha = 1; break; }
    case 'ac': R(t, x0 + 3, yT + 4, w - 6, 9, '#8a8e94'); R(t, x0 + 4, yT + 5, w - 8, 1, '#b8bcc0'); for (let k = 0; k < w - 10; k += 2) R(t, x0 + 5 + k, yT + 7, 1, 5, '#4a4e54'); R(t, x0 + w / 2, yT + 13, 1, H - 15, 'rgba(120,150,200,0.25)'); break;
    case 'stripe': for (let k = 0; k < w; k += 6) R(t, x0 + k, yT + H - 6, 3, 4, '#e8c03a'); for (let k = 3; k < w; k += 6) R(t, x0 + k, yT + H - 6, 3, 4, '#141418'); break;
    case 'beam': R(t, x0 + 2, yT, 4, H, '#3a2a1c'); R(t, x0 + 2, yT, 1, H, '#5a4430'); break;
    case 'vein': { t.fillStyle = ink; t.globalAlpha = 0.45; let y = yT + 2, x = x0 + Math.floor(a * w); for (let k = 0; k < H - 4; k++) { t.fillRect(x, y + k, 1, 1); if (hash(tx, k, ty) > 0.7) x += hash(k, tx, ty) > 0.5 ? 1 : -1; } t.globalAlpha = 1; break; }
    default: break;
  }
}

export { TOPK };
