// Compound props assembled from kit models and coloured boxes: lift pads,
// freight haulers, street lights. The names are older than the setting. All positions are metres; `r` rotates about Y.
import { box, cyl, place, addFlags, WALL } from '../level.js';
import { SOLID, TILE, PX } from '../content.js';

const TM = TILE / PX;
const STEEL = '#2a2d40', STEEL_D = '#1a1c2a', STEEL_L = '#3c4060';
const glowBox = (L, ...a) => { const p = box(L, ...a); p.glow = true; return p; };
const glowCyl = (L, ...a) => { const p = cyl(L, ...a); p.glow = true; return p; };
const rgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const neon = (L, x, y, z, c, r = 8) => L.lights.push({ x, y, z, c: rgb(c), r, kind: 'neon' });

// local (a, b) -> world, for a prop at (x, z) rotated r
function rot(x, z, r, a, b) {
  const c = Math.cos(r), s = Math.sin(r);
  return [x + a * c + b * s, z - a * s + b * c];
}
function solidDisc(L, x, z, radius, tall = false, hgt = 10) {
  for (let a = -radius; a <= radius; a += 0.25) for (let b = -radius; b <= radius; b += 0.25) {
    if (a * a + b * b <= radius * radius) addFlags(L, Math.floor((x + a) / TM), Math.floor((z + b) / TM), tall ? WALL : SOLID, hgt);
  }
}
function solidBox(L, x, z, r, sx, sz, tall = false, hgt = 10) {
  for (let a = -sx / 2 + 0.12; a < sx / 2; a += 0.24) for (let b = -sz / 2 + 0.12; b < sz / 2; b += 0.24) {
    const [wx, wz] = rot(x, z, r, a, b);
    addFlags(L, Math.floor(wx / TM), Math.floor(wz / TM), tall ? WALL : SOLID, hgt);
  }
}

/**
 * A freight lift platform, square, `size` metres a side: a worn steel deck on a dark frame, the plate in the
 * surface library, hazard striping only along its edge, a recessed grate in the middle and, with `lamp`, a
 * dim amber lamp on a short post at its back. Flat: nothing on it blocks.
 */
export function liftPlatform(L, x, z, r = 0, size = 2.2, o = {}) {
  const to = o.to, h = size / 2;
  const S = (p, surf) => { p.surf = surf; return p; };
  S(box(L, x, 0, z, size + 0.16, 0.06, size + 0.16, '#26262a', { r, c2: '#141416', to }), 'plate');           // frame
  S(box(L, x, 0.06, z, size, 0.05, size, '#55524c', { r, c2: '#3a3834', to }), 'plate');                       // deck plate
  S(box(L, x, 0.11, z, size * 0.46, 0.006, size * 0.46, '#2e2d2a', { r, to }), 'grate');                       // centre grate
  // hazard striping along the edge: worn amber and black, 0.12 m wide
  const n = Math.max(4, Math.round(size / 0.3));
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < n; k++) {
      const t = -h + (k + 0.5) * (size / n), along = side % 2 === 0;
      const a = along ? t : (side === 1 ? h - 0.07 : -h + 0.07), b = along ? (side === 0 ? -h + 0.07 : h - 0.07) : t;
      const [wx, wz] = rot(x, z, r, a, b);
      S(box(L, wx, 0.11, wz, along ? size / n : 0.12, 0.008, along ? 0.12 : size / n, k % 2 ? '#1c1a18' : '#8a6a2a', { r, to }), 'painted');
    }
  }
  if (o.lamp !== false) {
    const [px, pz] = rot(x, z, r, 0, -h - 0.2);
    S(box(L, px, 0, pz, 0.14, 1.1, 0.14, '#3a3a3e', { r, c2: '#1c1c20', to }), 'plate');
    const lamp = box(L, px, 1.1, pz, 0.2, 0.08, 0.14, '#c88a3a', { r, to }); lamp.glow = true;
    if (!to) L.lights.push({ x: px, y: 1.2, z: pz, c: [0.8, 0.52, 0.2], r: 4, kind: 'lantern' });
  }
}

/** A personal lift pad where a runner arrives and leaves: a small freight platform. (Once a horse.) */
export function horse(L, x, z, r, coat = '#ffd23f', o = {}) {
  liftPlatform(L, x, z, r, 1.9, o);
}

function shadeHex(hex, k) {
  const c = [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
export { shadeHex };

/** A freight hauler: a flatbed with containers on it. */
export function wagon(L, x, z, r, o = {}) {
  box(L, x, 0.3, z, 1.9, 0.3, 3.6, STEEL_L, { r, c2: STEEL_D });
  for (const [a, b] of [[-0.8, -1.3], [0.8, -1.3], [-0.8, 1.3], [0.8, 1.3]]) { const [wx, wz] = rot(x, z, r, a, b); cyl(L, wx, 0, wz, 0.32, 0.36, '#14151c', { seg: 8 }); }
  const [cx, cz] = rot(x, z, r, 0, -0.5);
  if (o.load !== false) place(L, o.covered ? 'station/container-flat' : 'station/container-wide', cx, cz, { y: 0.6, r, s: 0.8, t: 'freight', solid: false });
  const [hx, hz] = rot(x, z, r, 0, 1.55);
  box(L, hx, 0.6, hz, 1.7, 0.8, 0.5, STEEL, { r, c2: STEEL_D });
  const [gx, gz] = rot(x, z, r, 0, 1.82);
  glowBox(L, gx, 0.9, gz, 1.3, 0.12, 0.04, '#ffb43f', { r });
  solidBox(L, x, z, r, 1.9, 3.6, true, 22);
}

/** A freight tram car waiting at its stop. */
export function coach(L, x, z, r) {
  box(L, x, 0.35, z, 2.3, 2.2, 5.6, '#34384f', { r, c2: STEEL_D });
  box(L, x, 2.55, z, 2.0, 0.16, 5.2, STEEL_D, { r });
  for (const side of [-1.17, 1.17]) {
    const [wx, wz] = rot(x, z, r, side, 0);
    glowBox(L, wx, 1.5, wz, 0.04, 0.6, 4.4, '#ffe2a8', { r });
    const [sx, sz] = rot(x, z, r, side, 0);
    glowBox(L, sx, 0.5, sz, 0.05, 0.06, 5.4, '#3fe0ff', { r });
  }
  for (const b of [-2.82, 2.82]) { const [wx, wz] = rot(x, z, r, 0, b); glowBox(L, wx, 0.9, wz, 1.6, 0.14, 0.04, b > 0 ? '#ffe2a8' : '#ff5a3a', { r }); }
  solidBox(L, x, z, r, 2.3, 5.6, true, 26);
  neon(L, x, 1.6, z, '#ffe2a8', 9);
}

export function barrel(L, x, z, o = {}) {
  place(L, 'scifi/prop-barrel-large', x, z, { r: (x * 7 + z * 3) % 6.28, s: 0.95, solid: o.solid === false ? false : 'low', t: o.c ? 'machine' : 'deckprop' });
}

export function crate(L, x, z, r = 0, size = 0.9, o = {}) {
  const m = size > 0.82 ? 'scifi/prop-crate4' : 'scifi/prop-crate3';
  const half = m === 'scifi/prop-crate4' ? 0.6 : 0.5, sc = size / (half * 2);
  place(L, m, x, z, { r, y: (o.y || 0) + half * sc, s: sc, t: 'deckprop', solid: o.solid !== false && !o.y ? 'low' : false });
}

/** A low barrier with a strip of light along it. */
export function hitchRail(L, x, z, r, len = 3) {
  box(L, x, 0, z, len, 0.9, 0.22, STEEL, { r, c2: STEEL_D });
  box(L, x, 0.9, z, len + 0.04, 0.04, 0.26, '#6a665e', { r, bevel: 0.01 });
  for (const side of [-1, 1]) { const [gx, gz] = rot(x, z, r, 0, side * 0.115); glowBox(L, gx, 0.78, gz, len - 0.1, 0.025, 0.01, '#c88a3a', { r }); }
  solidBox(L, x, z, r, len, 0.3, false, 9);
}

export function lampPost(L, x, z, o = {}) {
  place(L, 'cyber/light-street-1', x, z, { r: Math.PI / 2, s: 0.7, t: 'street', solid: false });
  glowBox(L, x + 0.68, 3.66, z, 0.42, 0.05, 0.26, '#e8f4ff');
  L.lights.push({ x: x + 0.7, y: 3.5, z, c: [0.78, 0.9, 1], r: o.r || 10, kind: 'lantern' });
  addFlags(L, Math.floor(x / TM), Math.floor(z / TM), SOLID, 30);
}

/** A run of pipe on stands. */
export function trough(L, x, z, r = 0) {
  place(L, 'scifi/prop-pipeholder', x, z, { r, s: 0.7, t: 'deckprop', solid: 'low' });
}

/** A coolant tank cluster. */
export function well(L, x, z) {
  cyl(L, x, 0, z, 1.0, 0.5, STEEL, { c2: STEEL_D, seg: 12 });
  for (const [a, b, h] of [[-0.35, -0.25, 1.9], [0.4, -0.1, 1.5], [0, 0.42, 2.3]]) {
    cyl(L, x + a, 0.5, z + b, 0.34, h, '#3a4660', { c2: '#222a3c', seg: 10 });
    glowCyl(L, x + a, 0.5 + h * 0.6, z + b, 0.35, 0.06, '#3fe0ff', { seg: 10 });
  }
  solidDisc(L, x, z, 1.05, true, 24);
  neon(L, x, 1.6, z, '#3fe0ff', 7);
}

/** A relay mast. */
export function waterTower(L, x, z) {
  box(L, x, 0, z, 1.6, 1.4, 1.6, STEEL, { c2: STEEL_D });
  box(L, x, 1.4, z, 0.3, 5.4, 0.3, STEEL_L, { c2: STEEL_D });
  place(L, 'cyber/antenna-2', x + 0.3, z, { y: 5.2, s: 1.2, t: 'street', solid: false });
  place(L, 'cyber/antenna-1', x, z, { y: 6.8, t: 'street', solid: false });
  glowBox(L, x, 6.9, z, 0.2, 0.2, 0.2, '#ff5a3a');
  L.lights.push({ x, y: 7, z, c: [1, 0.3, 0.2], r: 6, kind: 'neon' });
  solidBox(L, x, z, 0, 1.6, 1.6, true, 40);
}

export function grave(L, x, z, r = 0, kind = 0) {
  box(L, x, 0, z, 0.62, 0.8, 0.16, STEEL, { r, c2: STEEL_D });
  glowBox(L, x, 0.5, z + 0.09, 0.4, 0.08, 0.02, kind === 0 ? '#ffb43f' : '#5a7090', { r });
}

export function jobBoard(L, x, z, r) {
  place(L, 'cyber/computer-large', x, z, { r, s: 0.62, t: 'street' });
}

export function archGate(L, x, z, r, span = 7, text = 'MERCY') {
  const [ax, az] = rot(x, z, r, -span / 2, 0), [bx, bz] = rot(x, z, r, span / 2, 0);
  box(L, ax, 0, az, 0.4, 5.2, 0.4, STEEL, { c2: STEEL_D });
  box(L, bx, 0, bz, 0.4, 5.2, 0.4, STEEL, { c2: STEEL_D });
  box(L, x, 4.9, z, span + 1.2, 0.36, 0.36, STEEL_L, { r, c2: STEEL });
  addFlags(L, Math.floor(ax / TM), Math.floor(az / TM), WALL, 52);
  addFlags(L, Math.floor(bx / TM), Math.floor(bz / TM), WALL, 52);
  const nx = Math.sin(r), nz = Math.cos(r);
  L.signs.push({ text, x: x + nx * 0.22, y: 4.2, z: z + nz * 0.22, nx, nz, w: 4.2, h: 1.1, glow: true, bg: '#0a0b14', fg: '#3fe0ff' });
  L.signs.push({ text, x: x - nx * 0.22, y: 4.2, z: z - nz * 0.22, nx: -nx, nz: -nz, w: 4.2, h: 1.1, glow: true, bg: '#0a0b14', fg: '#3fe0ff' });
}

/** A standing light bar in a faction's colour. Only the pole is solid. */
export function flag(L, x, z, s = 1.5, t = null) {
  const c = t === 'tent_red' ? '#ff5a3a' : '#3fe0ff';
  box(L, x, 0, z, 0.12, 2.2 * s, 0.12, STEEL_L, { c2: STEEL_D });
  glowBox(L, x, 1.3 * s, z + 0.3, 0.05, 0.8 * s, 0.6, c);
  L.lights.push({ x, y: 1.8 * s, z, c: rgb(c), r: 6, kind: 'neon' });
  addFlags(L, Math.floor(x / TM), Math.floor(z / TM), SOLID, 20);
}

/** A fire in a drum: what people warm their hands at down here. */
export function campfire(L, x, z, lit = true) {
  // a burnt-out steel drum: rolled ribs, a lipped rim, scorched toward the top
  const d = cyl(L, x, 0, z, 0.34, 0.86, '#4a3a30', { c2: '#2a201c', seg: 16 }); d.surf = 'painted';
  for (const y of [0.24, 0.58]) cyl(L, x, y, z, 0.355, 0.04, '#3a2e28', { seg: 16 });
  cyl(L, x, 0.84, z, 0.36, 0.03, '#1c1614', { seg: 16, top: 0.33 });
  if (lit) {
    glowCyl(L, x, 0.78, z, 0.32, 0.05, '#ff9a3a', { seg: 10 });
    L.lights.push({ x, y: 1.0, z, c: [1, 0.55, 0.22], r: 11, kind: 'fire' });
  }
  solidDisc(L, x, z, 0.5, false, 8);
}

/** Maglev rail: a dark bed with a guide light down the middle. */
export function railTrack(L, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0), r = Math.atan2(x1 - x0, z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  box(L, cx, 0, cz, 1.9, 0.1, len, '#20222e', { r, c2: '#14151c' });
  for (const off of [-0.7, 0.7]) {
    const [rx, rz] = rot(cx, cz, r, off, 0);
    box(L, rx, 0.1, rz, 0.14, 0.1, len, '#5a6078', { r, c2: '#3a3e52' });
  }
  glowBox(L, cx, 0.1, cz, 0.08, 0.03, len, '#3fe0ff', { r });
}

export function table(L, x, z, o = {}) {
  // a round bar table: a weighted foot, a steel column, a laminate top with a metal edge; stools with a
  // footring, a column and a padded seat
  cyl(L, x, 0, z, 0.36, 0.05, STEEL_D, { seg: 16, top: 0.3 });
  cyl(L, x, 0.05, z, 0.06, 0.95, '#4a4a52', { seg: 10 });
  cyl(L, x, 1.0, z, 0.62, 0.03, '#6a665e', { seg: 20 });
  cyl(L, x, 1.03, z, 0.6, 0.03, '#2e2a28', { seg: 20 });
  if (o.stools !== false) {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + (o.turn || 0), sx = x + Math.cos(a) * 1.0, sz = z + Math.sin(a) * 1.0;
      cyl(L, sx, 0, sz, 0.2, 0.03, STEEL_D, { seg: 12 });
      cyl(L, sx, 0.03, sz, 0.035, 0.7, '#4a4a52', { seg: 8 });
      cyl(L, sx, 0.3, sz, 0.17, 0.02, '#5a5a62', { seg: 12, top: 0.17 });
      cyl(L, sx, 0.72, sz, 0.19, 0.07, '#3a2430', { c2: '#24161c', seg: 14 });
    }
  }
  solidDisc(L, x, z, 0.72, false, 9);
}

export function counter(L, x, z, r, len, o = {}) {
  box(L, x, 0, z, len - 0.1, 0.12, 0.66, '#0e0f14', { r });
  box(L, x, 0.12, z, len, 0.9, 0.78, o.c || STEEL, { r, c2: STEEL_D });
  box(L, x, 1.0, z, len + 0.14, 0.03, 0.92, '#6a665e', { r, bevel: 0.01 });
  box(L, x, 1.02, z, len + 0.12, 0.06, 0.9, o.top || STEEL_L, { r });
  solidBox(L, x, z, r, len, 0.8, false, 11);
}

export function shelfWall(L, x, z, r, len, o = {}) {
  // a tall goods rack against a wall, with coloured stock
  box(L, x, 0, z, len, 2.3, 0.45, STEEL_D, { r });
  const cols = o.stock && o.stock[0] !== '#8a623c' && o.stock[0] !== '#ece2c8' ? o.stock : ['#b5483a', '#d9a83a', '#5b7f4b', '#3f7f9a', '#d8d2c4', '#8b6fb5'];
  const n = Math.floor(len / 0.42);
  for (let row = 0; row < 3; row++) for (let k = 0; k < n; k++) {
    if ((k * 7 + row * 3) % 5 === 0) continue;
    const [wx, wz] = rot(x, z, r, -len / 2 + 0.25 + k * 0.42, 0.14);
    box(L, wx, 0.42 + row * 0.62, wz, 0.3, 0.34 + ((k + row) % 3) * 0.06, 0.26, cols[(k + row * 2) % cols.length], { r });
  }
  solidBox(L, x, z, r, len, 0.5, true, 23);
}

/** A big extractor fan on a stand. */
export function windmill(L, x, z, r = 0) {
  box(L, x, 0, z, 1.4, 3.2, 1.4, STEEL, { c2: STEEL_D });
  place(L, 'scifi/prop-fan-small', x, z, { y: 3.3, s: 1.3, t: 'deckprop', solid: false });
  solidBox(L, x, z, 0, 1.4, 1.4, true, 34);
}
export function gallows(L, x, z, r = 0) {
  place(L, 'cyber/tv-3', x, z, { r, s: 0.8, t: 'street' });
}
export function cactus(L, x, z, kind = 0, s = 1) {
  place(L, ['cyber/tank', 'scifi/prop-barrel-large', 'cyber/light-square', 'scifi/prop-crate3'][kind % 4], x, z, { r: (x * 5 + z * 11) % 6.28, s, t: 'street', y: kind % 4 === 3 ? 0.5 * s : 0 });
}
export function tumbleweed(L, x, z) {
  place(L, 'scifi/prop-cable-1', x, z, { r: (x + z) % 6.28, solid: false, t: 'deckprop' });
}
