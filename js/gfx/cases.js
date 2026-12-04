// Loot caches as hard cases: a ribbed polymer-and-steel equipment case with bevelled edges, steel corner
// caps, two draw latches and a carry handle on the front, skids underneath and a hinged lid. The tier shows
// as a trim stripe round the lid and a small status lamp, never as the body's colour:
//   tier 0  grey hardware, no lamp
//   tier 1  worn amber hazard stripe, amber lamp
//   tier 2  Meridian steel-blue stripe, cyan lamp
// The lid is its own mesh, hinged along the back (-x) edge: rotate it about z to open (renderer.js does).
import { Merger } from './assets.js';
import { SURF } from './surfaces.js';

const C = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const CASE_TIERS = [
  { body: '#4a4c48', low: '#2a2b29', trim: '#7a7972', lamp: null },
  { body: '#4c4940', low: '#2a2722', trim: '#b8862e', lamp: '#ffb43f' },
  { body: '#40454c', low: '#23272c', trim: '#5288a8', lamp: '#5fd8ff' },
];
// metres: x across (front at +x), y up, z along the case
const W = 0.56, L = 0.98, H = 0.34, LID = 0.13;

/** { body: Mesh, lid: Mesh (its origin on the hinge), lamp: Mesh | null, size: [W, H + LID, L] } */
export function makeCase(THREE, assets, tier = 0, opts = {}) {
  const T = CASE_TIERS[tier] || CASE_TIERS[0];
  const body = new Merger(assets), lid = new Merger(assets);
  const steel = C('#77746c'), dark = C('#161616');
  body.surface = SURF.painted;
  // skids, the shell, its ribs round the middle
  for (const z of [-L / 2 + 0.16, L / 2 - 0.16]) body.addBevelBox(0, 0, z, W - 0.04, 0.04, 0.08, 0, dark, dark, 0.01);
  body.addBevelBox(0, 0.03, 0, W, H - 0.03, L, 0, C(T.body), C(T.low), 0.035);
  for (const z of [-0.2, 0.2]) body.addBevelBox(0, 0.06, z, W + 0.02, H - 0.1, 0.04, 0, C(T.body), C(T.low), 0.012);
  // steel corner caps
  body.surface = SURF.plate;
  for (const x of [-1, 1]) for (const z of [-1, 1]) body.addBevelBox(x * (W / 2 - 0.02), 0.03, z * (L / 2 - 0.02), 0.07, H - 0.03, 0.07, 0, steel, C('#4a4844'), 0.012);
  // two draw latches and a handle on the front
  for (const z of [-L / 2 + 0.2, L / 2 - 0.2]) {
    body.addBevelBox(W / 2 + 0.012, H - 0.12, z, 0.03, 0.1, 0.08, 0, steel, C('#55524c'), 0.006);
    body.addBox(W / 2 + 0.03, H - 0.05, z, 0.016, 0.07, 0.05, 0, C('#8a867c'));
  }
  body.addBox(W / 2 + 0.03, H - 0.16, 0, 0.03, 0.03, 0.26, 0, dark);
  for (const z of [-0.12, 0.12]) body.addBox(W / 2 + 0.015, H - 0.16, z, 0.03, 0.05, 0.03, 0, dark);
  // the lid, built from its hinge: x from 0 (back edge) to W
  lid.surface = SURF.painted;
  lid.addBevelBox(W / 2, 0, 0, W, LID, L, 0, C(T.body), C(T.low), 0.035);
  lid.addBevelBox(W / 2, LID - 0.005, 0, W - 0.2, 0.025, L - 0.24, 0, C(T.body), C(T.low), 0.012);   // raised panel
  lid.surface = SURF.painted;
  lid.addBox(W / 2, 0.02, 0, W + 0.006, 0.035, L + 0.006, 0, C(T.trim));                            // tier stripe
  lid.surface = SURF.plate;
  for (const z of [-1, 1]) for (const x of [0.02, W - 0.02]) lid.addBevelBox(x, 0, z * (L / 2 - 0.02), 0.07, LID, 0.07, 0, steel, C('#4a4844'), 0.012);
  const mat = opts.material || assets.worldMaterial();
  const bm = new THREE.Mesh(body.build(), mat), lm = new THREE.Mesh(lid.build(), mat);
  bm.castShadow = lm.castShadow = true;
  bm.userData.own = lm.userData.own = true;   // geometry of its own, freed with the level
  lm.position.set(-W / 2, H, 0);
  let lamp = null;
  if (T.lamp) {
    lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: new THREE.Color(T.lamp), toneMapped: false }));
    lamp.position.set(W / 2 + 0.03, H - 0.03, 0);
    lamp.userData.own = true;
  }
  return { body: bm, lid: lm, lamp, size: [W, H + LID, L] };
}
