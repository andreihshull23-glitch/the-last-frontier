// Photo-scanned props (assets/ph.json, tools/bake-props.py; CC0, see assets/CREDITS.md) in place of the toy
// kit pieces, and clutter along the walls. Presentation only: the kit piece's tiles still block (or do not)
// exactly as the generator stamped them, so nothing here changes the sim or the collision map.
//
// SWAPS: kit model -> what is drawn in its place.
//   pick: one of these, chosen by the piece's position (so a row of barrels is not all one barrel)
//   parts: an assembly [[model, dx, y, dz, turn]...] in the piece's own frame (stacks, clusters)
//   scale: times the scan's real size (default 1: real size; the slot's own scale is not applied, since
//     the kits were scaled to read at a distance, not to match a 1.8 m person)
//   tint: a named tint (tints.js), e.g. for the Hollow's wash
// CLUTTER: per place, small things left against the walls: { models, per: tiles of wall per item }.
import { SOLID } from '../content.js';

export const SWAPS = {
  'scifi/prop-barrel-large': { pick: ['barrel', 'barrel-blue', 'barrel-rust', 'barrel-blue'] },
  'scifi/prop-crate3': { pick: [[['crate-ammo', 0, 0, 0, 0], ['crate-ammo', 0.05, 0.46, 0, 0.12]], [['crate-wood', -0.2, 0, 0, 0], ['crate-wood', 0.35, 0, 0, 0.1], ['cardboard', 0, 0.46, 0, 0.3]]] },
  'scifi/prop-crate4': { pick: [[['crate-ammo', 0, 0, 0, 0], ['crate-ammo', 0, 0.46, 0, 0], ['crate-plastic', 0.2, 0.92, 0, 0.4]], [['crate-military', 0, 0, 0, 0], ['crate-military', 0, 0.3, 0, 0.05], ['crate-military', 0, 0.6, 0, -0.04]]] },
  'cyber/tank': { pick: [[['lpg', -0.22, 0, 0, 0], ['lpg', 0.24, 0, 0.1, 1], ['propane', 0, 0, -0.3, 2]], [['propane', 0, 0, 0, 0], ['jerrycan', 0.35, 0, 0.1, 0.7]]] },
  'cyber/ac-stacked': { parts: [['aircon', 0, 0, 0, 0], ['aircon', 0, 0.93, 0, 0]], scale: 0.7 },
  'cyber/light-street-1': { pick: ['street-lamp'], scale: 1.25 },
  'scifi/prop-chest': { pick: ['tool-chest', 'generator'] },
};

export const CLUTTER = {
  deck: { models: ['crt', 'radio', 'cardboard', 'bar-stool', 'jerrycan', 'trashbag', 'tyre', 'wet-sign', 'barrel-rust'], per: 7 },
  lowtide: null,
  stacks: { models: ['trashbag', 'trashbag', 'trashcan', 'cardboard', 'tyre', 'barrier', 'utility-box', 'utility-box-2', 'power-box', 'jerrycan', 'barrel-rust', 'aircon'], per: 6 },
  works: { models: ['barrel', 'barrel-blue', 'jerrycan', 'tool-chest', 'generator', 'propane', 'cardboard', 'power-box'], per: 9 },
  foundry: { models: ['barrel-rust', 'jerrycan', 'tool-chest', 'generator', 'lpg', 'power-box'], per: 9 },
  ship: { models: ['crate-plastic', 'tool-chest', 'power-box', 'camera'], per: 12 },
  mine: { models: ['barrel-rust', 'tyre', 'jerrycan', 'cardboard'], per: 10 },
  hollow: { models: ['barrel-rust', 'tyre', 'trashbag'], per: 14, tint: 'hollow' },
};

const hash = (x, y, k) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 1442695041)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Draw piece p (a kit model) as its swap into Merger m, if it has one and the pack is loaded.
 * Returns true when drawn.
 */
export function drawSwap(assets, m, p, tint = null) {
  const sw = SWAPS[p.m];
  if (!sw || !assets.has('ph/barrel')) return false;
  const k = Math.floor(hash(Math.round(p.x * 10), Math.round(p.z * 10), 3) * 1e6);
  const choice = sw.parts || sw.pick[k % sw.pick.length];
  const parts = typeof choice === 'string' ? [[choice, 0, 0, 0, 0]] : choice;
  const s = sw.scale || 1;
  const c = Math.cos(p.r || 0), sn = Math.sin(p.r || 0);
  for (const [name, dx, y, dz, turn] of parts) {
    const id = 'ph/' + name;
    if (!assets.has(id)) continue;
    m.add(id, p.x + (dx * c + dz * sn) * s, (p.y || 0) + y * s, p.z + (-dx * sn + dz * c) * s, (p.r || 0) + turn, s, sw.tint || tint);
  }
  return true;
}

/**
 * Places along the walls: open tiles with a straight run of tall wall behind them, `width` metres wide and
 * `depth` deep of floor that nothing blocks, no generator has kept clear (L.keep), and no item, person,
 * spawn or door is near; roughly one in `every` such tiles, `minStart` tiles or more from the start.
 * Returns [{ x, z (metres, against the wall), out (angle of the way away from the wall), tx, ty }].
 * Deterministic from the seed.
 */
export function wallSpots(L, TM, seed, { every = 6, width = 1, depth = 0.6, minStart = 6, pickWidth = null } = {}) {
  const { w, h, flags, hgt, keep } = L;
  const wall = (tx, ty) => tx < 0 || ty < 0 || tx >= w || ty >= h || ((flags[ty * w + tx] & SOLID) && hgt[ty * w + tx] >= 20);
  const sx = L.start.x / 16, sy = L.start.y / 16;
  const busy = new Uint8Array(w * h);
  const mark = (x, y, R = 3) => { const cx = Math.floor(x / 16), cy = Math.floor(y / 16); for (let j = cy - R; j <= cy + R; j++) for (let k = cx - R; k <= cx + R; k++) if (k >= 0 && j >= 0 && k < w && j < h) busy[j * w + k] = 1; };
  for (const o of [...(L.items || []), ...(L.npcs || []), ...(L.spawns || [])]) if (o && o.x != null) mark(o.x, o.y);
  for (const d of L.doors || []) if (d.cx != null) mark(d.cx / TM * 16, d.cz / TM * 16, 4);
  const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const out = [];
  for (let ty = 1; ty < h - 1; ty++) for (let tx = 1; tx < w - 1; tx++) {
    const i = ty * w + tx;
    if (flags[i] & SOLID || keep[i] || busy[i]) continue;
    if (hash(tx, ty, seed) > 1 / every) continue;
    if ((tx - sx) ** 2 + (ty - sy) ** 2 < minStart * minStart) continue;
    let dir = -1;
    for (let d = 0; d < 4; d++) if (wall(tx + D[d][0], ty + D[d][1])) { dir = d; break; }
    if (dir < 0) continue;
    const [dx, dz] = D[dir];
    const wd = pickWidth ? pickWidth(tx, ty) : width;
    const half = Math.ceil(wd / 2 / TM), deep = Math.ceil(depth / TM);
    let ok = true;
    for (let a = -half; a <= half && ok; a++) for (let d = 0; d <= deep && ok; d++) {
      const ax = tx + (dz !== 0 ? a : 0) - dx * d, ay = ty + (dx !== 0 ? a : 0) - dz * d;
      if (ax < 0 || ay < 0 || ax >= w || ay >= h) { ok = false; break; }
      const j = ay * w + ax;
      if (flags[j] & SOLID || keep[j] || busy[j] || (d === 0 && !wall(ax + dx, ay + dz))) ok = false;
    }
    if (!ok) continue;
    out.push({ x: (tx + 0.5 + dx * 0.5) * TM, z: (ty + 0.5 + dz * 0.5) * TM, out: Math.atan2(-dz, -dx), dx, dz, tx, ty });
  }
  return out;
}

/** Clutter: small scanned things along the walls (CLUTTER), drawn into the level's sector mergers. */
export function placeClutter(assets, L, place, seed, mergerAt, TM) {
  const C = CLUTTER[place];
  if (!C || !assets.has('ph/barrel')) return 0;
  const pickName = (tx, ty) => C.models[Math.floor(hash(tx, ty, seed + 1) * C.models.length)];
  const size = (name) => { const b = assets.has('ph/' + name) ? assets.raw('ph/' + name).bb : [0, 0, 0, 0, 0, 0]; return b; };
  let n = 0;
  for (const s of wallSpots(L, TM, seed, { every: C.per, depth: 1.2, pickWidth: (tx, ty) => { const b = size(pickName(tx, ty)); return b[3] - b[0]; } })) {
    const name = pickName(s.tx, s.ty), id = 'ph/' + name;
    if (!assets.has(id)) continue;
    const b = size(name), depth = (b[5] - b[2]) / 2;
    // the model's back (its -z after the turn) to the wall
    const r = Math.atan2(-s.dx, -s.dz) + (hash(s.tx, s.ty, seed + 2) - 0.5) * 0.4;
    const x = s.x - s.dx * (depth + 0.04), z = s.z - s.dz * (depth + 0.04);
    mergerAt(x, z).add(id, x, 0, z, r, 1, C.tint || null);
    n++;
  }
  return n;
}
