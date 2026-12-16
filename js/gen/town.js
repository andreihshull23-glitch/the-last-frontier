// Mercy Deck: the walkable hub between runs. Level 12 of the Spire, a sealed concourse of open-fronted
// stalls under neon. The layout is fixed; what stands in it depends on the campaign (investments,
// names on the Wall, how well the deck is doing).
import { PX, MACRO, ROCK, SOLID, GROUND, SHOPS, DECK_AREAS } from '../content.js';
import { makeRng } from '../rng.js';
import { createLevel, place, box, cyl, paint, setTile, reserve, addFlags, WALL } from '../level.js';

const P = (m) => m * PX;
const M = 4;                    // metres per macro cell
const TM = 0.5;                 // metres per tile
const WALL_H = 4.4;

export const NEON = { pink: '#ff3fa4', cyan: '#3fe0ff', amber: '#ffb43f', red: '#ff5a3a', gold: '#ffd23f', violet: '#a070ff', green: '#5dff9a', white: '#dfe8ff' };
const DARK = '#161822', DARK2 = '#0e0f18', STEEL = '#2a2d40', STEEL2 = '#1a1c2a';
const rgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// North and south of the concourse, west to east. x0 and w are in macro cells.
// Stalls stand shoulder to shoulder, split by partition walls, so the deck is a short walk end to end.
const BAYS = [
  { id: 'saloon', side: 'n', x0: 3, w: 3, col: NEON.pink },
  { id: 'store', side: 'n', x0: 6, w: 3, col: NEON.amber },
  { id: 'hall', side: 'n', x0: 9, w: 3, col: NEON.cyan },
  { id: 'gunsmith', side: 'n', x0: 12, w: 3, col: NEON.red },
  { id: 'stable', side: 's', x0: 3, w: 3, col: NEON.gold },
  { id: 'outfitter', side: 's', x0: 6, w: 3, col: NEON.violet },
  { id: 'clinic', side: 's', x0: 9, w: 3, col: NEON.green },
  { id: 'telegraph', side: 's', x0: 12, w: 2, col: NEON.cyan },
];
const ROW_N = 6, ROW_S = 7;     // the concourse is macro rows 6 and 7
const EAST = 15;                // the range (north) and the Wall (south) are macro columns 15 to 17
const BAY_D = 2;                // a stall is two cells deep

// ---- the deck's areas (DECK_AREAS in content.js says when each opens; `spec.areas` lists the open ones) ----
// A room is a rectangle of macro cells off the market: `cells` [x0, y0, x1, y1]. `side` is the edge it shares
// with the deck ('s': the room is north of the deck, 'n': south, 'e': west), `door` the doorway's middle
// along that edge (metres) and `dw` its width; `span` limits the partition to the part of the edge that is
// open on the deck side. `seats` are where DECK_AREAS' people stand ([dx, dz, facing], from the room's
// north-west corner), `spot` where a moved shop spot goes, `start` where Rook wakes up (the clinic), and
// `dress` the furniture: entries read by `furnish`, so the props can be swapped by data.
const C = { pink: '#ff3fa4', cyan: '#3fe0ff', amber: '#ffb43f', green: '#5dff9a', violet: '#a070ff', white: '#dfe8ff', warm: '#ffd8a8' };
export const ROOMS = {
  lowtide: {
    cells: [3, 2, 6, 3], side: 's', door: 17.1, dw: 1.8, col: C.pink, roof: true,
    seats: [[3.6, 3.1, -Math.PI / 2], [5.6, 5.9, Math.PI], [9.4, 5.6, 0]],
    dress: [
      ['booth', 3.0, 0, C.pink], ['booth', 7.5, 0, C.amber], ['booth', 12.0, 0, C.pink],
      ['pool', 11.5, 5.6],                                                                       // the pool table
      ['neon', 11.5, 0.81, 4.92, 2.6, 0.03, 0.04, C.cyan], ['neon', 11.5, 0.81, 6.28, 2.6, 0.03, 0.04, C.cyan],
      ['lamp', 11.5, 5.6, C.warm, 2.6], ['lamp', 3.0, 1.25, C.amber, 2.7], ['lamp', 7.5, 1.25, C.amber, 2.7], ['lamp', 12.0, 1.25, C.amber, 2.7],
      ['box', 0.45, 5.2, 0.7, 1.6, 0.9, '#2a1d30', { c2: '#14151f', solid: true }],          // the jukebox
      ['neon', 0.82, 0.7, 5.2, 0.04, 0.8, 0.7, C.violet], ['neon', 0.82, 1.45, 5.2, 0.04, 0.06, 0.8, C.amber],
      ['light', 1.4, 1.2, 5.2, C.violet, 5, 'neon'],
      ['stool', 4.6, 5.6, C.pink],
      ['prop', 'scifi/prop-barrel-large', 15.2, 7.2, {}], ['prop', 'scifi/prop-crate3', 15.1, 6.0, { y: 0.5, r: 0.3 }],
      ['sign', 'LOW TIDE', 15.94, 2.7, 3.2, 3.0, 0.7, -1, 0, C.pink], ['neon', 15.9, 2.25, 3.2, 0.05, 0.05, 3.2, C.pink],
      ['sign', 'NO TABS FOR THE DEAD', 0.06, 2.6, 2.4, 2.6, 0.42, 1, 0, C.amber],
      ['haze', 8, 3, 9, 0.5], ['haze', 11.5, 5.6, 3, 0.4],
    ],
  },
  clinic: {
    cells: [9, 10, 11, 11], side: 'n', door: 44.4, dw: 1.8, col: C.green, roof: true,
    seats: [[5.6, 3.4, Math.PI / 2]], start: [8, 3.4, -Math.PI / 2],
    dress: [
      ['prop', 'station/bed-single', 5.4, 6.0, { s: 0.64, r: Math.PI, t: 'clinic' }], ['prop', 'station/bed-single', 8, 6.0, { s: 0.64, r: Math.PI, t: 'clinic' }],
      ['prop', 'station/bed-single', 10.6, 6.0, { s: 0.64, r: Math.PI, t: 'clinic' }],
      ['box', 6.7, 6.2, 0.04, 1.9, 2.4, '#cfd8d0', { y: 0.35 }], ['box', 9.3, 6.2, 0.04, 1.9, 2.4, '#cfd8d0', { y: 0.35 }],     // curtains
      ['box', 8, 5.0, 7.8, 0.04, 0.04, '#8a90a8', { y: 2.3 }],
      ['drip', 6.4, 4.6], ['drip', 9.6, 4.6],
      ['rack', 11.6, 2.4, 3.0, ['#e8e6de', '#b5483a', '#e8e6de', '#3f7f9a'], false],
      ['box', 4.5, 1.2, 0.7, 0.9, 1.0, '#c8cede', { c2: '#8a90a8', solid: true }],            // the sink
      ['neon', 8, 2.6, 7.88, 1.0, 0.3, 0.05, C.green], ['neon', 8, 2.25, 7.88, 0.3, 1.0, 0.05, C.green],
      ['panel', 8, 3.0, '#e8fff0'], ['light', 8, 2.4, 7.0, C.green, 5, 'neon'],
      ['box', 1.4, 1.0, 1.8, 0.8, 0.9, '#3a3d50', { c2: '#1a1c2a', solid: true }], ['prop', 'station/computer-screen', 1.4, 0.9, { s: 0.55, y: 0.8, solid: false }],   // Doc's desk
      ['prop', 'station/chair', 1.4, 2.0, { s: 0.6, r: Math.PI }], ['lamp', 1.4, 1.6, C.warm, 2.4],
      ['prop', 'scifi/prop-crate3', 0.8, 6.8, { y: 0.5, r: 0.3 }], ['box', 0.06, 4.2, 0.05, 1.0, 1.6, '#c8cede', { y: 1.3 }],
      ['haze', 6, 4, 6, 0.25],
    ],
  },
  wall: {
    cells: [15, 8, 17, 10], side: 'n', door: 66, dw: 3.0, col: C.white, roof: false,
    seats: [[9.4, 2.0, Math.PI / 2]],
    dress: [
      ['box', 6.0, 6.5, 2.4, 0.42, 0.6, '#2a2d40', { c2: '#1a1c2a', solid: true }],
      ['neon', 6.0, 0.05, 6.5, 2.5, 0.04, 0.7, C.violet],
      ['flowers', 6.0, 11.1, 9.6],
      ['haze', 6, 8, 7, 0.35],
    ],
  },
  backroom: {
    cells: [9, 2, 11, 3], side: 's', door: 43.6, dw: 1.8, col: C.green, roof: true,
    seats: [[2.2, 2.4, -Math.PI / 2]], spot: [6.0, 5.6],
    dress: [
      ['box', 6.0, 3.4, 4.2, 0.8, 1.6, '#2a2d40', { c2: '#1a1c2a', solid: true }],            // the planning table
      ['neon', 6.0, 0.81, 3.4, 3.6, 0.02, 1.2, C.green], ['light', 6.0, 1.6, 3.4, C.green, 6, 'neon'],
      ['prop', 'station/chair', 4.4, 2.0, { s: 0.6 }], ['prop', 'station/chair', 7.6, 2.0, { s: 0.6 }],
      ['prop', 'cyber/computer-large', 1.1, 0.8, { s: 0.7 }], ['prop', 'station/computer-system', 3.2, 0.7, { s: 0.6 }],
      ['prop', 'cyber/antenna-1', 1.1, 0.6, { y: 2.2, solid: false }],
      ['prop', 'station/bed-single', 10.6, 2.0, { s: 0.6, t: 'bedding' }], ['prop', 'scifi/prop-crate3', 11.0, 6.6, { y: 0.5, r: 0.4 }],
      ['prop', 'scifi/prop-crate4', 10.6, 5.4, { y: 0.6 }],
      ['pinboard', 0.06, 4.4],
      ['sign', 'NOBODY IS LISTED HERE EITHER', 6.0, 2.9, 0.06, 4.4, 0.5, 0, 1, C.green],
      ['lamp', 6.0, 3.4, C.warm, 2.6], ['lamp', 2.2, 1.5, C.warm, 2.8],
      ['haze', 6, 4, 6, 0.4],
    ],
  },
  gantry: {
    cells: [0, 4, 0, 9], side: 'e', door: 34.3, dw: 1.8, span: [20, 36], col: C.cyan, roof: false, outlook: true, low: true,
    seats: [[1.0, 9.0, Math.PI], [1.0, 15.0, Math.PI]],
    dress: [
      ['rail'],
      ['box', 3.45, 2.6, 0.6, 0.42, 2.2, '#2a2d40', { c2: '#1a1c2a', solid: true }], ['neon', 3.45, 0.05, 2.6, 0.7, 0.04, 2.3, C.cyan],
      ['box', 3.4, 1.0, 0.8, 2.0, 0.9, '#2c2440', { c2: '#14151f', solid: true }],             // a vending machine
      ['neon', 2.98, 1.2, 1.0, 0.04, 1.2, 0.7, C.pink], ['light', 2.6, 1.4, 1.0, C.pink, 4, 'neon'],
      ['prop', 'cyber/ac-stacked', 3.4, 21.2, { r: -Math.PI / 2 }],
      ['prop', 'scifi/prop-crate4', 3.2, 22.8, { y: 0.6 }],
      ['streetlamp', 3.7, 4.2], ['streetlamp', 3.7, 12.0], ['streetlamp', 3.7, 19.5],
      ['sign', 'OUTER GANTRY // HOLD THE RAIL', 3.85, 3.3, 2.0, 3.4, 0.5, -1, 0, C.cyan],
      ['haze', 2, 12, 12, 0.3],
    ],
  },
};

export function generateTown(spec = {}) {
  const rng = makeRng((spec.seed ?? 20251) | 0);
  const invest = spec.investments || [];
  const prosperity = spec.prosperity ?? 0;
  const L = createLevel('town', 'deck', EAST + 4, 13);
  const areas = new Set(spec.areas || ['market', 'lift']);
  const has = (id) => areas.has(id);
  L.name = 'Mercy Deck';
  L.neon = true;
  L.ambient = { sky: '#7078c0', ground: '#3c2c50', hemi: 0.66, sun: '#8fa0ff', sunI: 0.2, fog: '#0b0a16', near: 24, far: 96 };
  const { mw, mh } = L;

  // ---- the shape of the deck ---------------------------------------------------
  L.rock.fill(1);
  const open = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) L.rock[y * mw + x] = 0; };
  open(1, ROW_N, EAST + 2, ROW_S);                             // the concourse
  open(1, ROW_N - 1, 2, ROW_S + 1);                            // the lift lobby at its west end
  for (const b of BAYS) b.side === 'n' ? open(b.x0, ROW_N - BAY_D, b.x0 + b.w - 1, ROW_N - 1) : open(b.x0, ROW_S + 1, b.x0 + b.w - 1, ROW_S + BAY_D);
  open(EAST, 1, EAST + 2, ROW_N - 1);                          // the range
  for (const [id, R] of Object.entries(ROOMS)) if (has(id)) open(...R.cells);   // the areas that are open

  // ---- walls: kit panels on a dark plate, a line of light along the top -----------
  for (let my = 0; my < mh; my++) for (let mx = 0; mx < mw; mx++) {
    if (!L.rock[my * mw + mx]) continue;
    for (let ty = my * MACRO; ty < (my + 1) * MACRO; ty++) for (let tx = mx * MACRO; tx < (mx + 1) * MACRO; tx++) setTile(L, tx, ty, WALL | ROCK, WALL_H * 10);
    const cx = (mx + 0.5) * M, cz = (my + 0.5) * M;
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = mx + dx, ny = my + dy;
      if (nx < 0 || ny < 0 || nx >= mw || ny >= mh || L.rock[ny * mw + nx]) continue;
      const ex = cx + dx * (M / 2 - 0.12), ez = cz + dy * (M / 2 - 0.12);
      const along = dx === 0;
      const kind = rng.chance(0.3) ? 'scifi/wallastra-straight-flat' : 'scifi/wallband-straight';
      place(L, kind, cx + dx * M, cz + dy * M, { r: Math.atan2(-dy, dx), s: [1, 1.47, 1], t: 'deckwall', solid: 'auto' });
      box(L, ex, 0, ez, along ? M : 0.2, WALL_H, along ? 0.2 : M, DARK2);
      const tube = box(L, ex + dx * 0.16, WALL_H - 0.16, ez + dy * 0.16, along ? M : 0.07, 0.07, along ? 0.07 : M, dy > 0 ? NEON.pink : NEON.cyan);
      tube.glow = true;
    }
  }

  // ---- partitions between neighbouring stalls (and the lobby, and the range) -------------
  const partition = (xm, z0, z1, north) => {
    const x = xm * M, zc = (z0 + z1) / 2, d = z1 - z0;
    box(L, x, 0, zc, 0.4, WALL_H, d, DARK2, { c2: DARK, solid: 'wall' });
    const tube = box(L, x, WALL_H - 0.16, zc, 0.07, 0.07, d, north ? NEON.cyan : NEON.pink);
    tube.glow = true;
  };
  for (const xm of [...BAYS.filter((b) => b.side === 'n').map((b) => b.x0), EAST]) partition(xm, (ROW_N - BAY_D) * M, ROW_N * M, true);
  for (const b of BAYS.filter((q) => q.side === 's')) partition(b.x0, (ROW_S + 1) * M, (ROW_S + 1 + BAY_D) * M, false);

  // ---- floor --------------------------------------------------------------------
  for (let ty = 0; ty < L.h; ty++) for (let tx = 0; tx < L.w; tx++) {
    const i = ty * L.w + tx;
    if (L.flags[i] & ROCK) continue;
    const seam = tx % MACRO === 0 || ty % MACRO === 0;
    L.ground[i] = seam ? GROUND.grate : GROUND.deck;
  }
  // guide lines along the concourse, and hazard paint in front of the lift
  for (let tx = 20; tx < (EAST + 3) * MACRO - 4; tx++) {
    if (tx % 8 < 5) { L.ground[(ROW_N * MACRO + 2) * L.w + tx] = GROUND.glow; L.ground[((ROW_S + 1) * MACRO - 3) * L.w + tx] = GROUND.glow; }
  }
  paint(L, 8, ROW_N * MACRO + 4, 19, (ROW_S + 1) * MACRO - 5, GROUND.field);

  const light = (x, y, z, col, r = 9, kind = 'neon', extra) => L.lights.push({ x, y, z, c: rgb(col), r, kind, ...extra });
  const glow = (x, y, z, sx, sy, sz, col, o = {}) => { const p = box(L, x, y, z, sx, sy, sz, col, o); p.glow = true; return p; };
  const sign = (text, x, y, z, w, h, nx, nz, col) => L.signs.push({ text, x, y, z, w, h, nx, nz, bg: '#0a0b14', fg: col, glow: true });
  const prop = (m, x, z, o = {}) => place(L, m, x, z, { t: m.startsWith('cyber/') ? 'street' : m.startsWith('station/') || m.startsWith('scifi/') ? 'deckprop' : undefined, ...o });
  const lit = (m, x, z, o = {}) => { const p = place(L, m, x, z, { t: 'neonsign', solid: false, ...o }); p.glow = true; return p; };
  const keeper = (id, x, z, a, look, extra = {}) => L.npcs.push({ role: 'keeper', shop: id, name: SHOPS[id].keeper, x: P(x), y: P(z), a, look, fixed: true, ...extra });
  const shopSpot = (id, x, z, r = 64) => L.items.push({ kind: 'shop', shop: id, x: P(x), y: P(z), r });

  /** A service counter: dark body, a lit edge on the customer's side. */
  const counter = (x, z, len, col, towards) => {
    // a recessed kick plate, the body in panels, a worn steel edge and a top that overhangs the customer's side
    box(L, x, 0, z - towards * 0.04, len - 0.1, 0.12, 0.7, '#0e0f14', { solid: true });
    box(L, x, 0.12, z, len, 0.88, 0.8, STEEL, { c2: STEEL2, solid: true });
    for (let k = 1; k < Math.round(len / 0.9); k++) box(L, x - len / 2 + k * (len / Math.round(len / 0.9)), 0.16, z + towards * 0.395, 0.025, 0.78, 0.01, STEEL2, { bevel: 0 });
    box(L, x, 0.98, z + towards * 0.04, len + 0.16, 0.03, 0.96, '#6a665e', { bevel: 0.01 });
    box(L, x, 1.0, z + towards * 0.04, len + 0.14, 0.05, 0.94, '#3a3430', { c2: '#2a2622' });
    glow(x, 0.5, z + towards * 0.42, len - 0.2, 0.05, 0.04, col);
  };
  /** Shelving against a wall with rows of stock. */
  const rack = (x, z, len, stock, along = true) => {
    box(L, x, 0, z, along ? len : 0.4, 2.3, along ? 0.4 : len, STEEL2, { solid: 'wall' });
    for (let row = 0; row < 3; row++) for (let k = 0; k < Math.floor(len / 0.42); k++) {
      const c = stock[(k * 7 + row * 3) % stock.length];
      const off = -len / 2 + 0.3 + k * 0.42;
      box(L, along ? x + off : x, 0.45 + row * 0.62, along ? z : z + off, 0.3, 0.36, 0.3, c);
    }
  };
  const table = (x, z, col) => {
    // a cafe table: weighted foot, steel column, a laminate top in a worn metal band; stools with a
    // footring and a padded seat
    cyl(L, x, 0, z, 0.3, 0.04, STEEL2, { seg: 16, top: 0.26 });
    cyl(L, x, 0.04, z, 0.05, 0.72, '#4a4a52', { seg: 10 });
    cyl(L, x, 0.74, z, 0.63, 0.04, '#6a665e', { seg: 20, solid: true });
    cyl(L, x, 0.78, z, 0.6, 0.02, '#2e2a28', { seg: 20 });
    const ring = cyl(L, x, 0.72, z, 0.5, 0.015, col, { seg: 16 }); ring.glow = true;
    for (const a of [0.6, 2.7, 4.6]) {
      const sx = x + Math.cos(a) * 1.0, sz = z + Math.sin(a) * 1.0;
      cyl(L, sx, 0, sz, 0.18, 0.03, STEEL2, { seg: 12, solid: true });
      cyl(L, sx, 0.03, sz, 0.035, 0.42, '#4a4a52', { seg: 8, solid: true });
      cyl(L, sx, 0.2, sz, 0.15, 0.02, '#5a5a62', { seg: 12, solid: true });
      cyl(L, sx, 0.45, sz, 0.19, 0.07, '#3a2430', { c2: '#24161c', seg: 14, solid: true });
    }
  };

  // ---- the stalls --------------------------------------------------------------------
  const frames = {};
  for (const b of BAYS) {
    const north = b.side === 'n';
    const x0 = b.x0 * M, x1 = (b.x0 + b.w) * M, W = x1 - x0, D = BAY_D * M;
    const zm = north ? ROW_N * M : (ROW_S + 1) * M, out = north ? 1 : -1;       // out: towards the concourse
    const T = north ? (u, v) => [x0 + u, zm - v] : (u, v) => [x1 - u, zm + v];
    const F = frames[b.id] = { W, D, T, out, zm, x0, x1, face: north ? Math.PI / 2 : -Math.PI / 2, r: north ? 0 : Math.PI, col: b.col };
    paint(L, x0 / TM, (north ? zm - D : zm) / TM, x1 / TM - 1, (north ? zm : zm + D) / TM - 1, GROUND.paving);
    // the mouth: two posts, a header with the name on it
    for (const u of [0.3, W - 0.3]) {
      const [px, pz] = T(u, 0.3);
      box(L, px, 0, pz, 0.5, WALL_H, 0.5, DARK, { c2: DARK2, solid: 'wall' });
      glow(px, 0.3, pz + out * 0.28, 0.07, 3.0, 0.07, b.col);
    }
    const mid = (x0 + x1) / 2;
    box(L, mid, 3.25, zm - out * 0.3, W, 1.15, 0.44, DARK, { c2: DARK2 });
    sign(SHOPS[b.id].sign, mid, 3.83, zm - out * 0.06, Math.min(W - 1.6, 6.4), 0.92, 0, out, b.col);
    glow(mid, 3.2, zm - out * 0.1, W - 1.2, 0.05, 0.08, b.col);
    light(mid, 3.0, zm + out * 0.9, b.col, 10);
    // inside: a strip along the back wall and a work light
    glow(mid, 2.7, zm - out * (D - 0.3), W - 1.6, 0.06, 0.05, b.col);
    const [lx, lz] = T(W / 2, D / 2);
    glow(lx, 3.9, lz, 0.9, 0.06, 0.3, '#fff0d8');
    light(lx, 3.7, lz, '#ffe2c0', 11, 'lantern');
    // a lit strip on the floor across the mouth, a screen high on the back wall, cables from the header
    glow(mid, 0.015, zm - out * 0.05, W - 1.0, 0.02, 0.07, b.col);
    const [sx, sz] = T(W - 1.3, D - 0.25);
    lit(['cyber/tv-1', 'cyber/tv-2'][b.x0 % 2], sx, sz, { y: 2.5, r: north ? 0 : Math.PI, s: 0.75 });
    light(sx, 2.6, sz + out * 0.8, b.col, 6);
    prop('cyber/cable-small', ...T(W * 0.3, 0.6), { y: WALL_H - 0.2, solid: false });
    // stock lamps hung low over the counter area, in the stall's colour
    for (const u of [W * 0.3, W * 0.7]) {
      const [hx, hz] = T(u, 3.4);
      box(L, hx, 3.0, hz, 0.03, 1.4, 0.03, '#2a2c3a');
      cyl(L, hx, 2.8, hz, 0.22, 0.22, DARK2, { seg: 10 });
      const bulb = cyl(L, hx, 2.74, hz, 0.16, 0.06, '#ffe6c8', { seg: 10 }); bulb.glow = true;
    }
  }
  const stand = (id, u, v, len, look, extra) => {
    const F = frames[id];
    const [cx, cz] = F.T(u, v);
    counter(cx, cz, len, F.col, F.out);
    const [kx, kz] = F.T(u, v + 1.15);
    keeper(id, kx, kz, F.face, look, extra);
    shopSpot(id, ...F.T(u, v - 1.3));
  };

  // The Low Tide: a long bar, tables, the job board outside
  {
    const F = frames.saloon;
    // the bar keeps east of the back room's doorway (ROOMS.lowtide.door)
    stand('saloon', F.W / 2 + 2.4, 5.0, 5.6, 'keeper_saloon');
    const [bx, bz] = F.T(F.W / 2 + 3.4, F.D - 0.5);
    box(L, bx, 0, bz, 4.8, 2.4, 0.4, STEEL2, { solid: 'wall' });
    for (let k = 0; k < 11; k++) glow(bx - 2.1 + k * 0.42, 1.25 + (k % 3) * 0.36, bz + F.out * 0.24, 0.12, 0.3, 0.06, [NEON.pink, NEON.amber, NEON.cyan, NEON.green, NEON.violet][k % 5]);
    table(...F.T(2.0, 2.4), NEON.pink); table(...F.T(1.9, 5.6), NEON.cyan); table(...F.T(7.4, 2.2), NEON.pink);
    const [jx, jz] = F.T(-1.4, -0.75);
    prop('cyber/computer-large', jx, jz, { r: F.r, s: 0.62 });
    sign('JOBS', jx, 3.05, jz + F.out * 0.42, 1.5, 0.42, 0, F.out, NEON.amber);
    L.items.push({ kind: 'board', x: P(jx), y: P(jz + F.out * 1.3), r: 62 });
    L.npcs.push({ role: 'rider', name: 'Nell Dunmore', x: P(F.T(F.W - 1.6, -1.3)[0]), y: P(F.T(F.W - 1.6, -1.3)[1]), a: F.face, look: 'rider', fixed: true });
  }
  // General Supply
  {
    const F = frames.store;
    stand('store', F.W / 2 - 0.6, 5.0, 5.0, 'keeper_store');
    rack(...F.T(F.W / 2, F.D - 0.4), F.W - 1.6, ['#c9a23a', '#3f7f9a', '#b5483a', '#5b7f4b', '#d8d2c4']);
    rack(...F.T(0.45, 4.2), 3.6, ['#3f7f9a', '#d8d2c4', '#c9a23a'], false);
    prop('scifi/prop-crate4', ...F.T(F.W - 1.1, 1.6), { y: 0.6 });
    prop('scifi/prop-crate3', ...F.T(F.W - 1.0, 2.9), { y: 0.5, r: 0.4 });
    prop('scifi/prop-crate3', ...F.T(F.W - 1.1, 1.7), { y: 1.7, r: 0.2, solid: false });
    prop('scifi/prop-barrel-large', ...F.T(F.W - 0.9, 4.2));
    prop('scifi/prop-barrel-large', ...F.T(1.4, 1.2));
  }
  // The customs hall: the Unlisted's desk, a holding cell, the marshal outside
  {
    const F = frames.hall;
    stand('hall', F.W / 2 - 2.2, 5.0, 4.2, 'clerk', { name: 'Winslow' });
    sign('NO ONE IS LISTED', ...((p) => [p[0], 2.0, p[1] + F.out * 0.16])(F.T(F.W / 2 - 2.2, F.D)), 4.6, 0.6, 0, F.out, NEON.cyan);
    // the cell: bars of light
    const cw = 3.4, cd = 3.2;
    for (let k = 0; k <= 8; k++) {
      for (const [u, v] of [[F.W - cw, F.D - 0.2 - (k / 8) * cd], [F.W - cw + (k / 8) * cw, F.D - 0.2 - cd]]) {
        const [bx, bz] = F.T(u, v);
        glow(bx, 0, bz, 0.05, 2.6, 0.05, NEON.red);
        setTile(L, Math.floor(bx / TM), Math.floor(bz / TM), WALL, 26, GROUND.paving);
      }
    }
    box(L, ...((p) => [p[0], 0, p[1]])(F.T(F.W - 0.7, F.D - 1.5)), 0.8, 0.45, 1.9, STEEL, { c2: STEEL2 });
    prop('station/computer-screen', ...F.T(1.3, F.D - 0.9), { s: 0.62, r: F.r });
    prop('station/computer-system', ...F.T(1.0, 3.2), { s: 0.6, r: F.r + Math.PI / 2 });
    table(...F.T(2.6, 2.4), NEON.cyan);
    const [mx2, mz2] = F.T(2.2, -1.4);
    L.npcs.push({ role: 'marshal', name: 'Marshal Silas Quill', x: P(mx2), y: P(mz2), a: F.face, look: 'marshal', fixed: true });
  }
  // The gun counter
  {
    const F = frames.gunsmith;
    stand('gunsmith', F.W / 2 + 0.4, 5.0, 5.2, 'keeper_gunsmith');
    ['gun/blaster-d', 'gun/blaster-l', 'gun/blaster-c', 'gun/blaster-n', 'gun/blaster-h', 'gun/blaster-e'].forEach((g, k) => {
      const [gx, gz] = F.T(1.6 + k * 1.7, F.D - 0.2);
      box(L, gx, 1.45, gz, 1.4, 0.95, 0.08, STEEL2);
      glow(gx, 1.42, gz + F.out * 0.06, 1.3, 0.03, 0.03, NEON.red);
      place(L, g, gx, gz + F.out * 0.16, { y: 1.95, r: Math.PI / 2, s: 1.35, t: 'gun_enemy', solid: false });
    });
    prop('scifi/prop-chest', ...F.T(F.W - 1.2, 1.4), { r: F.r + Math.PI / 2 });
    prop('scifi/prop-crate4', ...F.T(1.0, 1.3), { y: 0.6 });
    box(L, ...((p) => [p[0], 0, p[1]])(F.T(1.1, F.D - 1.4)), 1.6, 0.9, 0.8, STEEL, { c2: STEEL2, solid: true });   // the workbench
    prop('scifi/prop-clamp', ...F.T(1.1, F.D - 1.4), { y: 0.9, solid: false });
  }
  // The freight lift office
  {
    const F = frames.stable;
    stand('stable', F.W / 2 + 1.2, 4.6, 3.6, 'keeper_stable');
    prop('station/container-flat', ...F.T(1.6, F.D - 2.0), { s: 0.8, t: 'freight', r: F.r });
    prop('station/container', ...F.T(1.3, 2.2), { s: 0.7, t: 'freight' });
    prop('station/container-tall', ...F.T(F.W - 1.1, F.D - 1.1), { s: 0.7, t: 'freight' });
    prop('cyber/lever', ...F.T(F.W / 2 + 3.4, 4.6), { r: F.r });
    prop('scifi/prop-pipeholder', ...F.T(F.W / 2 - 1.0, F.D - 0.8), { r: F.r });
  }
  // The rig shop: plug-ins and kit
  {
    const F = frames.outfitter;
    stand('outfitter', F.W / 2 - 0.8, 5.0, 4.6, 'keeper_outfitter');
    prop('station/chair-armrest-headrest', ...F.T(F.W - 1.6, 3.0), { s: 0.62, r: F.r + Math.PI });     // the fitting chair
    prop('station/computer-system', ...F.T(F.W - 1.2, 5.4), { s: 0.6, r: F.r - Math.PI / 2 });
    for (let k = 0; k < 4; k++) {
      const [sx, sz] = F.T(2.6 + k * 1.5, F.D - 0.5);
      box(L, sx, 0, sz, 0.7, 1.1, 0.5, STEEL2, { solid: true });
      lit(k % 2 ? 'cyber/collectible-board' : 'cyber/collectible-gear', sx, sz, { y: 1.5, s: 0.7, r: F.r });
    }
  }
  // The clinic
  {
    const F = frames.clinic;
    stand('clinic', F.W / 2 + 2.0, 4.8, 3.2, 'keeper_clinic');
    if (!has('clinic')) {     // once the back room is open the beds are in there, and this is the way through
      prop('station/bed-single', ...F.T(1.4, F.D - 2.0), { s: 0.64, r: F.r, t: 'clinic' });
      prop('station/bed-single', ...F.T(3.6, F.D - 2.0), { s: 0.64, r: F.r, t: 'clinic' });
    } else box(L, ...((p) => [p[0], 0, p[1]])(F.T(1.0, 2.6)), 0.6, 0.42, 2.2, STEEL, { c2: STEEL2, solid: true });   // a waiting bench
    rack(...F.T(F.W - 2.6, F.D - 0.4), 3.6, ['#e8e6de', '#b5483a', '#e8e6de', '#3f7f9a']);
    const [gx, gz] = F.T(1.4, F.D - 0.14);
    glow(gx, 2.4, gz, 1.0, 0.3, 0.05, NEON.green); glow(gx, 2.05, gz, 0.3, 1.0, 0.05, NEON.green);
    lit('cyber/pickup-health', ...F.T(F.W / 2 + 3.2, 4.8), { y: 1.36, s: 0.7 });
  }
  // The feed terminal
  {
    const F = frames.telegraph;
    stand('telegraph', F.W / 2, 4.6, 3.0, 'keeper_telegraph');
    prop('cyber/computer-large', ...F.T(1.6, F.D - 0.8), { r: F.r, s: 0.7 });
    prop('cyber/computer', ...F.T(F.W - 1.2, F.D - 0.8), { r: F.r });
    prop('station/computer-wide', ...F.T(F.W - 1.1, 2.4), { s: 0.6, r: F.r - Math.PI / 2 });
    prop('cyber/antenna-1', F.x0 + 1.2, F.zm - F.out * 0.3, { y: WALL_H, solid: false });
    prop('cyber/antenna-2', F.x1 - 1.4, F.zm - F.out * 0.3, { y: WALL_H + 0.7, solid: false });
  }

  // ---- the deck's sections that open later (SECTIONS): a sign hung under the stall's header, a lit spot to stand on ----
  // `spec.sections` lists the open ones; a section that is not open yet leaves no trace.
  {
    const open = spec.sections || [];
    const SPOTS = [
      ['trade', 'store', 12 - 2.6, 2.6, 12 - 2.2, NEON.gold],
      ['workshop', 'gunsmith', 2.0, 5.2, 2.4, NEON.amber],
      ['archive', 'telegraph', 1.1, 2.0, 1.7, NEON.violet],
      ['network', 'hall', 11.2, 3.2, 11.6, NEON.green],
    ];
    for (const [id, bay, u, v, su, col] of SPOTS) {
      if (!open.includes(id)) continue;
      if (Object.entries(DECK_AREAS).some(([a, A]) => has(a) && ROOMS[a]?.spot && (A.spots || []).includes(id))) continue;   // it has moved into its room
      const F = frames[bay];
      const [sx, sz] = F.T(su, 0.62);
      box(L, sx, 2.2, sz - F.out * 0.04, 2.5, 0.62, 0.08, DARK, { c2: DARK2 });
      for (const d of [-1.05, 1.05]) box(L, sx + d, 2.8, sz, 0.03, 0.45, 0.03, '#2a2c3a');
      sign(SHOPS[id].sign, sx, 2.51, sz + F.out * 0.02, 2.3, 0.5, 0, F.out, col);
      glow(sx, 2.17, sz + F.out * 0.02, 2.4, 0.04, 0.05, col);
      light(sx, 2.3, sz + F.out * 0.7, col, 6);
      const [x, z] = F.T(u, v);
      const ring = cyl(L, x, 0.02, z, 0.75, 0.03, col, { seg: 16 }); ring.glow = true;
      light(x, 1.2, z, col, 5);
      shopSpot(id, x, z, 52);
    }
    if (open.includes('workshop')) {
      const F = frames.gunsmith;
      const [bx, bz] = F.T(1.1, F.D - 1.4);
      glow(bx, 0.9, bz + F.out * 0.42, 1.5, 0.04, 0.04, NEON.amber);
      lit('cyber/collectible-gear', bx + 0.5, bz, { y: 1.1, s: 0.6, r: F.r });
    }
  }

  // ---- customers: people standing at the bar, browsing, waiting -------------------------------
  const looksFor = ['townsman', 'townswoman', 'towns2', 'towns3', 'towns5', 'towns6', 'towns7'];
  const patrons = [
    ['saloon', F0 => F0.W / 2 - 0.9, 3.85, 0], ['saloon', F0 => F0.W / 2 + 4.0, 3.85, 0], ['saloon', () => 4.0, 0.6, 0],
    ['store', F0 => F0.W / 2 + 1.0, F0 => F0.D - 1.25, Math.PI], ['gunsmith', () => 4.9, F0 => F0.D - 1.3, Math.PI],
    ['clinic', () => 2.5, F0 => F0.D - 3.7, Math.PI], ['outfitter', F0 => F0.W - 1.6, 4.3, Math.PI],
  ];
  const fx = (v, F0) => (typeof v === 'function' ? v(F0) : v);
  patrons.slice(0, 4 + Math.min(3, prosperity)).forEach(([id, u, v, turn], k) => {
    const F0 = frames[id];
    const [px, pz] = F0.T(fx(u, F0), fx(v, F0));
    L.npcs.push({ role: 'townsfolk', name: 'Someone on the deck', x: P(px), y: P(pz), a: F0.face + turn, look: looksFor[(k * 3) % looksFor.length], fixed: true, patron: true });
  });

  // ---- Meridian's liaison office: a shut door and a clean sign ---------------------------
  {
    const x = (EAST - 0.6) * M, z = (ROW_S + 1) * M;
    box(L, x, 0, z - 0.06, 1.5, 2.5, 0.12, '#c8cede', { c2: '#8a90a8' });
    glow(x, 2.56, z - 0.14, 1.7, 0.06, 0.05, NEON.white);
    sign('MERIDIAN', x, 3.3, z - 0.3, 3.6, 0.7, 0, -1, NEON.white);
    light(x, 3.0, z - 1, NEON.white, 8);
    L.npcs.push({ role: 'agent', name: 'Mr Ashby', x: P(x + 1.6), y: P(z - 1.4), a: -Math.PI / 2, look: 'agent', fixed: true });
  }

  // ---- the freight lift ------------------------------------------------------------------
  {
    const lx = 6, lz = (ROW_N + ROW_S + 1) * M / 2;
    place(L, 'scifi/platform-round1', lx, lz, { s: 0.9, t: 'deckprop', solid: false });
    const ring = cyl(L, lx, 0.1, lz, 2.5, 0.04, NEON.gold, { seg: 20 }); ring.glow = true;
    cyl(L, lx, 0.12, lz, 2.3, 0.04, '#20222e', { seg: 20 });
    for (const dz of [-5.6, 5.6]) {
      box(L, 9.2, 0, lz + dz, 0.6, WALL_H, 0.6, DARK, { c2: DARK2, solid: 'wall' });
      glow(9.52, 0.3, lz + dz, 0.07, 3.2, 0.07, NEON.gold);
    }
    box(L, 9.2, 3.3, lz, 0.5, 1.1, 11.6, DARK, { c2: DARK2 });
    sign('FREIGHT LIFT', 9.47, 3.85, lz, 6.4, 0.86, 1, 0, NEON.gold);
    light(8, 3, lz, NEON.gold, 11);
    L.items.push({ kind: 'ride', x: P(lx), y: P(lz), r: 120 });
    prop('station/container-wide', 5.0, lz - 6.8, { s: 0.8, t: 'freight' });
    // the QuikCred kiosk: a tired company terminal that still takes deposits from people who do not exist
    prop('cyber/computer', 7.2, lz - 7.2, { r: Math.PI / 2 });
    sign('QUIKCRED', 7.2, 2.5, lz - 6.6, 1.8, 0.45, 0, 1, NEON.green);
    light(7.2, 2.2, lz - 6.2, NEON.green, 6);
    shopSpot('atm', 7.2, lz - 5.9, 50);
    if (!has('gantry')) prop('station/container-flat', 5.4, lz + 6.8, { s: 0.8, r: Math.PI / 2, t: 'freight' });   // where the gantry hatch is
    if (invest.includes('watchtower')) {
      for (const dz of [-4.2, 4.2]) {
        box(L, 10.6, 0, lz + dz, 0.5, 2.2, 0.5, STEEL, { c2: STEEL2, solid: true });
        place(L, 'cyber/turret-gun', 10.6, lz + dz, { y: 2.2, s: 0.5, t: 'street', solid: false });
        place(L, 'cyber/turret-gun#Turret_Gun_Top', 10.6, lz + dz, { y: 2.2, s: 0.5, r: -Math.PI / 2, t: 'street', solid: false });
        glow(10.6, 2.0, lz + dz, 0.56, 0.05, 0.56, NEON.red);
      }
    }
  }

  // ---- the concourse ---------------------------------------------------------------------------
  const zN = ROW_N * M, zS = (ROW_S + 1) * M, zc = (zN + zS) / 2, xE = (EAST + 3) * M;
  // street lights on the partitions between stalls
  for (const [xm, north] of BAYS.filter((b) => b.x0 > 3).map((b) => [b.x0, b.side === 'n'])) {
    const x = xm * M, z = north ? zN + 0.4 : zS - 0.4;
    prop('cyber/light-street-1', x, z, { r: north ? 0 : Math.PI, s: 0.82 });
    glow(x, 4.3, z + (north ? 0.8 : -0.8), 0.3, 0.06, 0.5, '#e8f4ff');
    light(x, 4.2, z + (north ? 0.9 : -0.9), '#cfe6ff', 12, 'lantern');
  }
  // beams overhead, with whatever people have hung from them
  const hung = ['cyber/sign-1', 'cyber/sign-2', 'cyber/sign-3', 'cyber/sign-small-1', 'cyber/sign-small-2', 'cyber/sign-small-3'];
  const tubes = [NEON.pink, NEON.cyan, NEON.violet, NEON.amber];
  for (let k = 0; 14 + k * 7 < xE - 4; k++) {
    const x = 14 + k * 7;
    box(L, x, WALL_H + 0.1, zc, 0.3, 0.3, zS - zN + 0.4, DARK2);
    glow(x, WALL_H + 0.04, zc, 0.06, 0.06, zS - zN - 0.4, tubes[k % tubes.length]);
    if (k % 2 === 0 || prosperity >= 2) {
      const z = zc - 2 + ((k * 5) % 5), m = hung[(k * 3 + 1) % hung.length];
      box(L, x, 3.95, z, 0.04, 0.6, 0.04, '#3a3d50');
      lit(m, x + 0.1, z, { y: 3.5, r: Math.PI / 2 });
      lit(m, x - 0.1, z, { y: 3.5, r: -Math.PI / 2 });
    }
    if (k % 3 === 1) prop('cyber/cable-small', x, zc - 1.5 + (k % 4), { y: WALL_H + 0.1, solid: false });
  }
  // signs on the stretch of bare wall between the feed terminal and the Wall
  lit('cyber/sign-small-1', (EAST - 0.12) * M, zS - 0.08, { y: 2.7, r: Math.PI }); lit('cyber/sign-small-3', (EAST - 0.12) * M, zS - 0.08, { y: 1.75, r: Math.PI });
  lit('cyber/sign-small-2', 1.6 * M, (ROW_N - 1) * M + 0.08, { y: 2.5, s: 1.4 });
  // freight and clutter where it is out of the way: against partitions and the bare wall
  for (const [m, x, z, y, r] of [
    ['scifi/prop-barrel-large', 6 * M + 0.1, zS - 0.6, 0, 0], ['scifi/prop-crate3', 12 * M - 0.1, zS - 0.6, 0.5, 0.3],
    ['scifi/prop-crate4', (EAST + 2.45) * M, zS - 0.7, 0.6, 0.2], ['scifi/prop-crate3', (EAST + 2.45) * M + 1.1, zS - 0.6, 0.5, 0.6],
    ['scifi/prop-barrel-large', 13.2 * M, zS - 0.6, 0, 0],
  ]) prop(m, x, z, { y, r });
  for (const [x, z] of [[30, zN + 0.4], [46, zS - 0.4]]) prop('scifi/prop-vent-big', x, z, { solid: false, y: 0.02 });
  // a public screen on the end wall, looking down the concourse
  prop('cyber/tv-3', xE - 0.6, zc, { r: -Math.PI / 2, s: 0.8 });
  light(xE - 1.4, 3, zc, NEON.cyan, 10);
  // a bench against the bare wall
  box(L, (EAST + 0.55) * M, 0, zS - 0.5, 2.2, 0.42, 0.6, STEEL, { c2: STEEL2, solid: true });
  glow((EAST + 0.55) * M, 0.05, zS - 0.5, 2.3, 0.04, 0.7, NEON.violet);

  // ---- the range, beside the gun counter ----------------------------------------------------------
  {
    const x0 = EAST * M, x1 = (EAST + 3) * M;
    for (let k = 0; k < 2; k++) {
      const x = x0 + 2.5 + k * 5;
      box(L, x, 0, 19.5, 3.2, 0.95, 0.3, STEEL, { c2: STEEL2, solid: true });
      glow(x, 0.95, 19.5, 3.2, 0.04, 0.34, NEON.red);
    }
    for (let k = 0; k < 4; k++) {
      const x = x0 + 1.8 + k * 2.8, z = 6.4 + (k % 2) * 1.6;
      L.spawns.push({ kind: 'target', x: P(x), y: P(z + 1.0), respawn: 2.5 });
      box(L, x, 0, z, 0.5, 0.9, 0.5, STEEL, { c2: STEEL2, solid: true });
      glow(x, 0.9, z, 0.56, 0.04, 0.56, NEON.red);
    }
    for (let z = 8; z <= 16; z += 4) { glow(x0 + 0.2, 0.02, z, 0.06, 0.02, 3.0, NEON.red); glow(x1 - 0.2, 0.02, z, 0.06, 0.02, 3.0, NEON.red); }
    sign('RANGE', (x0 + x1) / 2, 3.6, 4.2, 4.2, 0.8, 0, 1, NEON.red);
    light((x0 + x1) / 2, 3.2, 7, NEON.red, 11);
    light((x0 + x1) / 2, 3.6, 18, '#ffe2c0', 11, 'lantern');
    paint(L, x0 / TM, 4 / TM, x1 / TM - 1, zN / TM - 1, GROUND.hull);
    L.zones.push({ name: 'The range', x0: P(x0), y0: P(4), x1: P(x1), y1: P(zN) });
  }

  // ---- the Wall: names of the flatlined (its own corner, once there is a trip to put on it) ------------------
  if (has('wall')) {
    const x0 = EAST * M, x1 = (EAST + 3) * M, zb = (ROW_S + 4) * M;
    box(L, (x0 + x1) / 2, 0, zb - 0.3, 11.2, 3.6, 0.4, '#101119', { solid: 'wall' });
    sign('THE WALL', (x0 + x1) / 2, 3.1, zb - 0.52, 4.0, 0.6, 0, -1, NEON.white);
    const fallen = spec.fallen || [];
    for (let k = 0; k < 9; k++) {
      const x = x0 + 1.2 + k * 1.2, dead = fallen[k];
      for (let row = 0; row < 5; row++) glow(x, 0.6 + row * 0.42, zb - 0.52, 0.8, 0.14, 0.03, dead && row === 2 ? NEON.amber : (k * 3 + row * 5) % 7 < 2 ? '#3a4a66' : '#5a7090');
      L.items.push({
        kind: 'grave', x: P(x), y: P(zb - 1.6), r: 40,
        text: dead ? `${dead.name}. ${dead.epitaph}` : (k % 3 === 0 ? 'A column of unit numbers. Someone has scratched names over them.' : k % 3 === 1 ? 'Calloway shift, level 9. Forty names, one plate.' : 'A plate worn smooth by thumbs. No name left on it.'),
      });
    }
    light((x0 + x1) / 2, 2.4, zb - 1.6, '#9ab8ff', 10);
    for (const x of [x0 + 0.6, x1 - 0.6]) { cyl(L, x, 0, zb - 1.0, 0.16, 0.5, STEEL2, { solid: true }); const f = cyl(L, x, 0.5, zb - 1.0, 0.1, 0.14, NEON.amber); f.glow = true; light(x, 0.8, zb - 1.0, NEON.amber, 5); }
    paint(L, x0 / TM, zS / TM, x1 / TM - 1, zb / TM - 1, GROUND.hull);
  }

  // ---- people who walk the deck -----------------------------------------------------------------------
  const walkers = [
    { look: 'townsman', route: [[14, 26], [40, 25.5], [60.8, 26.5], [48, 30]] },
    { look: 'townswoman', route: [[57.6, 30.5], [36, 30], [16, 29], [43.2, 26]] },
    { look: 'towns2', route: [[67.2, 18], [67.2, 28], [51.2, 30.5], [30, 25.5]] },
    { look: 'towns3', route: [[67.2, 30.5], [64, 30], [26, 26], [54.4, 26]] },
  ];
  walkers.slice(0, 2 + Math.min(2, Math.floor(prosperity / 2))).forEach((wk, k) => {
    L.npcs.push({ role: 'townsfolk', name: 'Someone on the deck', x: P(wk.route[0][0]), y: P(wk.route[0][1]), a: 0, look: wk.look, route: wk.route.map(([x, y]) => [P(x), P(y)]), idx: k });
  });

  L.zones.push({ name: DECK_AREAS.market.name, x0: P(10), y0: P(zN), x1: P(EAST * M), y1: P(zS) });
  // ---- islands down the middle of the concourse: a hawker's rack, the bins, a stand with stools, stock, a generator ----
  // (L.islands: dressLevel stamps them, solid, and keeps them clear of anyone standing there)
  {
    const zc2 = (ROW_N + ROW_S + 1) * M / 2;
    const ISLANDS = [
      [15, [['rack', 0, 0, 0], ['crate-wood', 1.0, 0.1, 0], ['cardboard', -0.85, 0.2, 0.3]]],
      [25, [['trashcan', 0, 0, 0], ['trashbag', 1.35, 0.1, 0.4], ['cardboard', -1.25, 0.05, -0.2]]],
      [35, [['crate-wood', 0, 0.15, Math.PI / 2], ['bar-stool', -0.75, -0.55, 0], ['bar-stool', 0.75, -0.55, 0]]],
      [45, [['rack', -0.55, 0, 0], ['rack', 0.5, 0, 0], ['crate-ammo', 0, 0.8, 0]]],
      [54, [['generator', 0, 0, 0], ['jerrycan', 0.85, 0.1, 0.3], ['cardboard', -0.75, 0.1, 0]]],
    ];
    L.islands = [];
    for (const [x, list] of ISLANDS) for (const [m, dx, dz, r] of list) L.islands.push({ m: 'ph/' + m, x: x + dx, z: zc2 + dz, r });
  }
  L.zones.push({ name: DECK_AREAS.lift.name, x0: P(4), y0: P(zN - M), x1: P(9), y1: P(zS + M), exit: true });

  buildRooms(L, areas, { light, glow, sign, prop, lit, rack, shopSpot });

  const home = frames.saloon.T(frames.saloon.W / 2, -3);
  const clinicDoor = frames.clinic.T(frames.clinic.W / 2, -1.6);
  const ward = has('clinic') && roomPoint(ROOMS.clinic, ROOMS.clinic.start);
  L.start = spec.arrive === 'saloon' ? { x: P(home[0]), y: P(home[1]), a: 0 }
    : spec.arrive === 'clinic' && ward ? { x: P(ward[0]), y: P(ward[1]), a: ROOMS.clinic.start[2] }   // dragged back up, into a bed in the back room
    : spec.arrive === 'clinic' ? { x: P(clinicDoor[0]), y: P(clinicDoor[1]), a: -Math.PI / 2 }   // dragged back up, out of the clinic's bay
    : { x: P(12.5), y: P(zc), a: 0 };
  return L;
}

// ---- the deck's areas: rooms off the market, open or shuttered ------------------------------------------
/** A room's rectangle in metres, and the edge it shares with the deck. */
function roomRect(R) {
  const [cx0, cy0, cx1, cy1] = R.cells;
  const x0 = cx0 * M, z0 = cy0 * M, x1 = (cx1 + 1) * M, z1 = (cy1 + 1) * M;
  // the shared edge: a line along x (at z = c) or along z (at x = c); `out` points from the room to the deck
  const edge = R.side === 's' ? { axis: 'x', c: z1, out: 1, a: x0, b: x1 } : R.side === 'n' ? { axis: 'x', c: z0, out: -1, a: x0, b: x1 }
    : R.side === 'e' ? { axis: 'z', c: x1, out: 1, a: z0, b: z1 } : { axis: 'z', c: x0, out: -1, a: z0, b: z1 };
  if (R.span) { edge.a = R.span[0]; edge.b = R.span[1]; }
  return { x0, z0, x1, z1, edge };
}
/** A point in a room, from its north-west corner (metres). */
export function roomPoint(R, [dx, dz]) {
  const { x0, z0 } = roomRect(R);
  return [x0 + dx, z0 + dz];
}

/**
 * Build the areas: an open room gets a partition with a doorway, its furniture, its people, its zone, a
 * low ceiling (hidden while Rook is inside) and its light and haze spots; a shut one gets a shutter on
 * the deck side with the hint from DECK_AREAS. `L.areas` lists every room with its state, so a lighting
 * pass or the map can find them; `L.haze` holds haze spots and `L.outlook` the edges that look out on the city.
 */
function buildRooms(L, areas, h) {
  L.areas = L.areas || [];
  L.haze = L.haze || [];
  L.outlook = L.outlook || [];
  for (const [id, R] of Object.entries(ROOMS)) {
    const A = DECK_AREAS[id];
    if (!A) continue;
    const open = areas.has(id);
    const { x0, z0, x1, z1, edge } = roomRect(R);
    L.areas.push({ id, name: A.name, open, x0: P(x0), y0: P(z0), x1: P(x1), y1: P(z1) });
    // a box laid along the shared edge: t along it, o out towards the deck, w along, d across
    const at = (t, o) => (edge.axis === 'x' ? [t, edge.c + o * edge.out] : [edge.c + o * edge.out, t]);
    const edgeBox = (t, o, w, y, hh, d, col, opts = {}) => {
      const [x, z] = at(t, o);
      return edge.axis === 'x' ? box(L, x, y, z, w, hh, d, col, opts) : box(L, x, y, z, d, hh, w, col, opts);
    };
    const nx = edge.axis === 'x' ? 0 : edge.out, nz = edge.axis === 'x' ? edge.out : 0;
    const g0 = R.door - R.dw / 2, g1 = R.door + R.dw / 2;
    const lightOpts = { area: id };
    // keep the way through clear of clutter and wrecks (gen/dress.js), on both sides of the doorway
    { const [ax, az] = at(g0 - 1.2, -2.4), [bx, bz] = at(g1 + 1.2, 2.4);
      reserve(L, Math.floor(Math.min(ax, bx) / TM), Math.floor(Math.min(az, bz) / TM), Math.floor(Math.max(ax, bx) / TM), Math.floor(Math.max(az, bz) / TM)); }
    if (!open) {
      // ---- shut: a roll-down shutter in the deck's wall, a dead sign, a red lamp, the hint ----
      const w = R.dw + 0.5;
      edgeBox(R.door, 0.12, w, 0, 2.8, 0.14, '#3a3c4c', { c2: '#202230' });
      for (let k = 0; k < 9; k++) edgeBox(R.door, 0.2, w - 0.1, 0.25 + k * 0.28, 0.04, 0.03, '#25262f');
      edgeBox(R.door, 0.2, w - 0.2, 0.1, 0.06, 0.04, C.amber).glow = true;
      for (const t of [g0 - 0.3, g1 + 0.3]) edgeBox(t, 0.2, 0.3, 0, 3.1, 0.3, DARK, { c2: DARK2, solid: 'wall' });
      edgeBox(R.door, 0.2, w + 0.6, 2.8, 0.3, 0.3, DARK, { c2: DARK2 });
      const [sx, sz] = at(R.door, 0.38);
      L.signs.push({ text: A.sign || A.name.toUpperCase(), x: sx, y: 3.35, z: sz, w: Math.min(3.2, w + 0.8), h: 0.5, nx, nz, bg: '#0a0b14', fg: '#6c7088', glow: false, area: id });
      const [rx, rz] = at(g1 + 0.3, 0.4);
      const red = cyl(L, rx, 2.4, rz, 0.07, 0.1, '#ff3a3a', { seg: 8 }); red.glow = true;
      h.light(rx, 2.4, rz, '#ff3a3a', 3, 'neon', lightOpts);
      const [ix, iz] = at(R.door, 1.8);   // the kit wall's footing takes the first metre or so
      L.items.push({ kind: 'shutter', area: id, x: P(ix), y: P(iz), r: 64, text: `${A.name}: ${A.hint}` });
      continue;
    }
    // ---- open: a partition with a doorway, a frame in the area's colour, its name over the door ----
    for (const [a, b] of [[edge.a, g0 - 0.2], [g1 + 0.2, edge.b]]) {
      if (b - a < 0.05) continue;
      if (R.low) {
        // a waist-high rail you can see (and the camera can swing) over, not a wall
        edgeBox((a + b) / 2, 0, b - a, 0, 0.5, 0.3, STEEL2, { solid: true });
        edgeBox((a + b) / 2, 0, b - a, 1.0, 0.08, 0.12, '#4a4e66', { solid: true });
        for (let t = a + 0.2; t < b; t += 2) edgeBox(t, 0, 0.1, 0.5, 0.5, 0.1, '#3a3d50');
        edgeBox((a + b) / 2, 0.08, b - a - 0.1, 0.95, 0.03, 0.03, R.col).glow = true;
        continue;
      }
      edgeBox((a + b) / 2, 0, b - a, 0, WALL_H, 0.4, DARK2, { c2: DARK, solid: 'wall' });
      edgeBox((a + b) / 2, 0, b - a, WALL_H - 0.16, 0.07, 0.07, R.col).glow = true;
    }
    for (const t of [g0 - 0.1, g1 + 0.1]) {
      edgeBox(t, 0, 0.3, 0, WALL_H, 0.5, DARK, { c2: DARK2, solid: R.low ? true : 'wall' });
      edgeBox(t, 0.27, 0.06, 0.2, 2.5, 0.05, R.col).glow = true;
    }
    edgeBox(R.door, 0, R.dw + 0.6, 2.7, WALL_H - 2.7, 0.5, DARK, { c2: DARK2 });
    edgeBox(R.door, 0.27, R.dw + 0.1, 2.68, 0.05, 0.05, R.col).glow = true;
    const [sx, sz] = at(R.door, 0.29);
    h.sign(A.sign || A.name.toUpperCase(), sx, 3.35, sz, Math.min(3.0, R.dw + 1.2), 0.5, nx, nz, R.col);
    const [lx, lz] = at(R.door, 1.2);
    h.light(lx, 2.8, lz, R.col, 6, 'neon', lightOpts);
    // the floor: worn plate inside, a lit sill across the doorway
    const ground = id === 'gantry' ? GROUND.grate : id === 'wall' ? GROUND.hull : GROUND.paving;
    paint(L, Math.ceil(x0 / TM), Math.ceil(z0 / TM), Math.floor(x1 / TM) - 1, Math.floor(z1 / TM) - 1, ground);
    edgeBox(R.door, 0, R.dw, 0.01, 0.02, 0.3, R.col).glow = true;
    // a low ceiling over a room, hidden while Rook is in it
    if (R.roof) {
      const roof = { id: L.roofs.length + 1, x0, z0, x1, z1, pieces: [], glass: [] };
      L.roofs.push(roof);
      box(L, (x0 + x1) / 2, WALL_H, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0, DARK2, { c2: '#2a2c3a', to: roof.pieces });
    }
    if (R.outlook) L.outlook.push({ area: id, x0, z0, x1, z1, dir: R.side === 'e' ? [-1, 0] : R.side === 'w' ? [1, 0] : R.side === 's' ? [0, -1] : [0, 1] });
    furnish(L, R, id, h);
    // the people who live here
    (A.people || []).forEach((who, k) => {
      const seat = R.seats?.[k];
      if (!seat) return;
      const [px, pz] = roomPoint(R, seat);
      L.npcs.push({ role: who.role, name: who.name, x: P(px), y: P(pz), a: seat[2], look: who.look, fixed: true, patron: who.role === 'townsfolk', area: id });
    });
    // shop spots that move in here once it is open
    if (R.spot) for (const shop of A.spots || []) {
      const [px, pz] = roomPoint(R, R.spot);
      const ring = cyl(L, px, 0.02, pz, 0.75, 0.03, R.col, { seg: 16 }); ring.glow = true;
      h.light(px, 1.2, pz, R.col, 5, 'neon', lightOpts);
      h.shopSpot(shop, px, pz, 52);
    }
    L.zones.push({ name: A.name, x0: P(x0), y0: P(z0), x1: P(x1), y1: P(z1), indoor: true });
  }
}

/** Furniture from a room's `dress` list. Every entry is data: [kind, dx, dz, ...] from the room's corner. */
function furnish(L, R, id, h) {
  const { x0, z0, z1 } = roomRect(R);
  const X = (dx) => x0 + dx, Z = (dz) => z0 + dz;
  const lo = { area: id };
  for (const e of R.dress || []) {
    const [kind] = e;
    if (kind === 'prop') { const [, m, dx, dz, o] = e; h.prop(m, X(dx), Z(dz), o); }
    else if (kind === 'box') { const [, dx, dz, sx, sy, sz, col, o = {}] = e; box(L, X(dx), o.y || 0, Z(dz), sx, sy, sz, col, o); }
    else if (kind === 'neon') { const [, dx, y, dz, sx, sy, sz, col] = e; h.glow(X(dx), y, Z(dz), sx, sy, sz, col); }
    else if (kind === 'light') { const [, dx, y, dz, col, r, k] = e; h.light(X(dx), y, Z(dz), col, r, k, lo); }
    else if (kind === 'sign') { const [, text, dx, y, dz, w, hh, nx, nz, col] = e; h.sign(text, X(dx), y, Z(dz), w, hh, nx, nz, col); }
    else if (kind === 'haze') { const [, dx, dz, r, density] = e; L.haze.push({ area: id, x: X(dx), y: 2.2, z: Z(dz), r, density }); }
    else if (kind === 'rack') { const [, dx, dz, len, stock, along] = e; h.rack(X(dx), Z(dz), len, stock, along); }
    else if (kind === 'lamp') {
      // a shade hung on a cord, a warm bulb, its light
      const [, dx, dz, col, y = 2.6] = e;
      box(L, X(dx), y + 0.2, Z(dz), 0.03, WALL_H - y - 0.2, 0.03, '#2a2c3a');
      cyl(L, X(dx), y, Z(dz), 0.3, 0.24, DARK2, { seg: 10, top: 0.12 });
      const b = cyl(L, X(dx), y - 0.04, Z(dz), 0.22, 0.05, col, { seg: 10 }); b.glow = true;
      h.light(X(dx), y - 0.2, Z(dz), col, 6, 'lantern', lo);
    } else if (kind === 'panel') {
      const [, dx, dz, col] = e;
      h.glow(X(dx), WALL_H - 0.08, Z(dz), 2.0, 0.05, 0.5, col);
      h.light(X(dx), WALL_H - 0.4, Z(dz), col, 8, 'lantern', lo);
    } else if (kind === 'booth') {
      // against the north wall: a high-backed bench, a table, a bench facing it
      const [, dx, dz, col] = e;
      // upholstered benches on a dark plinth, a laminate table on one steel leg with a metal edge
      const x = X(dx), z = Z(dz);
      const bench = (zc, back) => {
        box(L, x, 0, zc, 2.0, 0.1, 0.55, '#141014', { solid: true });                                        // plinth (kick)
        box(L, x, 0.1, zc, 2.0, 0.34, 0.55, '#4a2430', { c2: '#2a141c', solid: true });                       // seat
        box(L, x, 0.42, zc - back * 0.02, 1.96, 0.05, 0.5, '#5a2c3a');                                         // cushion
        box(L, x, 0.44, zc + back * 0.21, 2.0, back < 0 ? 0.71 : 0.56, 0.13, '#4a2430', { c2: '#2a141c' });     // backrest
        for (const dz2 of [-0.66, 0, 0.66]) box(L, x + dz2, 0.5, zc + back * 0.145, 0.02, 0.45, 0.01, '#2a141c', { bevel: 0 });   // tufting seams
      };
      bench(z + 0.35, -1);
      box(L, x, 0, z + 1.25, 0.18, 0.68, 0.18, STEEL2, { solid: true });                                     // table leg
      box(L, x, 0, z + 1.25, 0.7, 0.04, 0.5, STEEL2);                                                       // its foot
      box(L, x, 0.68, z + 1.25, 1.44, 0.035, 0.79, '#7a7468', { bevel: 0.01 });                             // metal edge
      box(L, x, 0.7, z + 1.25, 1.4, 0.04, 0.75, '#3a3634', { c2: '#2a2624' });                               // laminate top
      { const tx0 = Math.floor((x - 0.7) / TM), tx1 = Math.floor((x + 0.7) / TM), tz0 = Math.floor((z + 0.9) / TM), tz1 = Math.floor((z + 1.6) / TM);
        for (let ty = tz0; ty <= tz1; ty++) for (let tx = tx0; tx <= tx1; tx++) addFlags(L, tx, ty, SOLID, 7); }
      h.glow(x, 0.69, z + 1.25 + 0.4, 1.3, 0.02, 0.02, col);
      bench(z + 2.1, 1);
    } else if (kind === 'pool') {
      // a pool table: dark wood body on four legs, green cloth inside a cushioned rail, corner pockets
      const [, dx, dz] = e;
      const x = X(dx), z = Z(dz);
      for (const a of [-1.15, 1.15]) for (const b of [-0.58, 0.58]) box(L, x + a, 0, z + b, 0.14, 0.62, 0.14, '#24160e');
      box(L, x, 0.56, z, 2.5, 0.2, 1.3, '#3a2216', { c2: '#24160e', solid: true });
      box(L, x, 0.76, z, 2.36, 0.02, 1.16, '#1d4a36', { bevel: 0 });
      for (const b of [-0.62, 0.62]) box(L, x, 0.76, z + b, 2.6, 0.06, 0.12, '#2e1a10', { bevel: 0.015 });
      for (const a of [-1.24, 1.24]) box(L, x + a, 0.76, z, 0.12, 0.06, 1.36, '#2e1a10', { bevel: 0.015 });
      for (const a of [-1.17, 0, 1.17]) for (const b of [-0.56, 0.56]) box(L, x + a, 0.775, z + b, 0.1, 0.01, 0.1, '#0a0806', { bevel: 0 });
    } else if (kind === 'stool') {
      const [, dx, dz, col] = e;
      cyl(L, X(dx), 0, Z(dz), 0.08, 1.05, STEEL2);
      cyl(L, X(dx), 1.05, Z(dz), 0.4, 0.05, '#34384f', { solid: true, seg: 10 });
      const ring = cyl(L, X(dx), 1.02, Z(dz), 0.42, 0.02, col, { seg: 10 }); ring.glow = true;
    } else if (kind === 'drip') {
      const [, dx, dz] = e;
      cyl(L, X(dx), 0, Z(dz), 0.03, 1.9, '#8a90a8');
      const bag = box(L, X(dx), 1.6, Z(dz), 0.18, 0.28, 0.08, '#9affc8'); bag.glow = true;
    } else if (kind === 'pinboard') {
      // the west wall: a board of faces and notes, the Unlisted's own registry
      const [, dx, dz] = e;
      box(L, X(dx), 1.0, Z(dz), 0.06, 1.5, 2.6, '#5a4a38');
      for (let k = 0; k < 14; k++) box(L, X(dx) + 0.05, 1.15 + (k % 4) * 0.32, Z(dz) - 1.1 + Math.floor(k / 4) * 0.62 + (k % 2) * 0.12, 0.02, 0.22, 0.18, ['#e8e2d0', '#d8c890', '#c8d8e0'][k % 3]);
    } else if (kind === 'flowers') {
      // along the foot of the Wall: cans with plastic flowers in, left by people who could not afford lettering
      const [, dx, dz, len] = e;
      for (let k = 0; k < 7; k++) {
        const x = X(dx) - len / 2 + 0.5 + k * (len - 1) / 6;
        cyl(L, x, 0, Z(dz), 0.08, 0.2, '#6a7080');
        const f = box(L, x, 0.2, Z(dz), 0.14, 0.12, 0.14, [C.pink, C.amber, C.violet, C.white][k % 4]); f.glow = k % 2 === 0;
      }
    } else if (kind === 'streetlamp') {
      // a lamp post on the inner wall, its arm out over the walkway
      const [, dx, dz] = e;
      box(L, X(dx), 0, Z(dz), 0.16, 3.4, 0.16, '#2a2c3a', { solid: true });
      box(L, X(dx) - 0.7, 3.3, Z(dz), 1.4, 0.08, 0.1, '#2a2c3a');
      h.glow(X(dx) - 1.2, 3.22, Z(dz), 0.5, 0.05, 0.25, '#e8f4ff');
      h.light(X(dx) - 1.2, 3.1, Z(dz), '#cfe6ff', 8, 'lantern', lo);
    } else if (kind === 'rail') {
      // the gantry's railing along its outer edge: posts, two rails, a lit strip; nobody goes over it
      const xr = x0 + 0.3;
      for (let z = z0 + 0.4; z < z1; z += 2) box(L, xr, 0, z, 0.1, 1.1, 0.1, '#3a3d50');
      box(L, xr, 1.05, (z0 + z1) / 2, 0.12, 0.08, z1 - z0, '#4a4e66');
      box(L, xr, 0.55, (z0 + z1) / 2, 0.06, 0.05, z1 - z0, '#3a3d50');
      h.glow(xr + 0.08, 1.0, (z0 + z1) / 2, 0.03, 0.03, z1 - z0 - 0.2, C.cyan);
      for (let tz = Math.floor(z0 / TM); tz < Math.ceil(z1 / TM); tz++) setTile(L, Math.floor(xr / TM), tz, WALL, 11);
    }
  }
}
