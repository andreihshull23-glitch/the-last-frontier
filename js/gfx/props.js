// Photo-scanned props (assets/ph.json, tools/bake-props.py; CC0, see assets/CREDITS.md) in place of the toy
// kit pieces, and the clutter the level lists along its walls. A swap is presentation only: the kit piece's
// tiles still block (or do not) exactly as the generator stamped them. Clutter is solid: gen/dress.js chose it
// and stamped its tiles at level build; this only draws what L.clutter says.
//
// SWAPS: kit model -> what is drawn in its place.
//   pick: one of these, chosen by the piece's position (so a row of barrels is not all one barrel)
//   parts: an assembly [[model, dx, y, dz, turn]...] in the piece's own frame (stacks, clusters)
//   scale: times the scan's real size (default 1: real size; the slot's own scale is not applied, since
//     the kits were scaled to read at a distance, not to match a 1.8 m person)
//   tint: a named tint (tints.js), e.g. for the Hollow's wash
//   centre: stand on the middle of the kit piece's box, not its origin
// Every swap stands on the kit piece's floor (MODEL_BOX), so its stamped footprint and what is drawn agree.

import { MODEL_BOX } from '../data/models.js';

export const SWAPS = {
  'scifi/prop-barrel-large': { pick: ['barrel', 'barrel-blue', 'barrel-rust', 'barrel-blue'] },
  'scifi/prop-crate3': { pick: [[['crate-ammo', 0, 0, 0, 0], ['crate-ammo', 0.05, 0.46, 0, 0.12]], [['crate-wood', -0.2, 0, 0, 0], ['crate-wood', 0.35, 0, 0, 0.1], ['cardboard', 0, 0.46, 0, 0.3]]] },
  'scifi/prop-crate4': { pick: [[['crate-ammo', 0, 0, 0, 0], ['crate-ammo', 0, 0.46, 0, 0], ['crate-plastic', 0.2, 0.92, 0, 0.4]], [['crate-military', 0, 0, 0, 0], ['crate-military', 0, 0.3, 0, 0.05], ['crate-military', 0, 0.6, 0, -0.04]]] },
  'cyber/tank': { centre: true, pick: [[['lpg', -0.22, 0, 0, 0], ['lpg', 0.24, 0, 0.1, 1], ['propane', 0, 0, -0.3, 2]], [['propane', 0, 0, 0, 0], ['jerrycan', 0.35, 0, 0.1, 0.7]]] },
  'cyber/ac-stacked': { parts: [['aircon', 0, 0, 0, 0], ['aircon', 0, 0.93, 0, 0]], scale: 0.7 },
  'cyber/light-street-1': { pick: ['street-lamp'], scale: 1.25 },
  // the kit chest is 1.5 m long: a tool chest beside a generator fills it
  'scifi/prop-chest': { pick: [[['tool-chest', -0.38, 0, 0, 0], ['generator', 0.36, 0, 0.02, 0.06]], [['generator', -0.34, 0, 0, Math.PI], ['tool-chest', 0.4, 0, -0.04, 0]]] },
};

// CLUTTER and its placement live in gen/dress.js: chosen and made solid at level build, listed in L.clutter.
export { CLUTTER, wallSpots } from '../gen/dress.js';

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
  // stand on the kit piece's floor (kit crates are modelled round their middle and placed with y at their
  // half height) and, with `centre`, on the middle of its box (cyber/tank's origin is at one end)
  const kb = MODEL_BOX[p.m], ks = Array.isArray(p.s) ? p.s : [p.s || 1, p.s || 1, p.s || 1];
  const y0 = (p.y || 0) + (kb && kb[1] < 0 ? kb[1] * ks[1] : 0);
  const ox = sw.centre && kb ? (kb[0] + kb[3]) / 2 * ks[0] : 0, oz = sw.centre && kb ? (kb[2] + kb[5]) / 2 * ks[2] : 0;
  for (const [name, dx0, y, dz0, turn] of parts) {
    const id = 'ph/' + name;
    if (!assets.has(id)) continue;
    const dx = dx0 * s + ox, dz = dz0 * s + oz;
    m.add(id, p.x + dx * c + dz * sn, y0 + y * s, p.z - dx * sn + dz * c, (p.r || 0) + turn, s, sw.tint || tint);
  }
  return true;
}

/** Clutter: the scanned things the level lists along its walls (L.clutter, gen/dress.js), drawn into the sector mergers. */
export function placeClutter(assets, L, mergerAt) {
  if (!L.clutter || !assets.has('ph/barrel')) return 0;
  let n = 0;
  for (const c of L.clutter) {
    if (!assets.has(c.m)) continue;
    mergerAt(c.x, c.z).add(c.m, c.x, 0, c.z, c.r, 1, c.t || null);
    n++;
  }
  return n;
}
