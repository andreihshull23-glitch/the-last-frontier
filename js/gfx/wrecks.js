// Set dressing from the realistic cast: a few wrecked machines and fallen bodies per level, posed once
// from a figure's own clips and baked into a static mesh (so they cost one draw call and no skinning).
// Which and where is chosen at level build (gen/dress.js WRECKS, listed in L.wrecks, their tiles stamped
// solid); this only draws them. Any figure in LOOKS (actors.js) and any pose:
//   pose 'dead'  : the end of its death clip (lying where it fell)
//   pose 'slump' : a machine knocked offline (look.slump: TIN's sag), sitting against the wall
//   pose 'idle'  : standing, switched off (a sentry left at its post)
// `wash` greys them (dust, soot) so they read as old.
import { SURF, refineSurface } from './surfaces.js';
import { colorAttribute, surfAttribute } from './assets.js';
import { LOOKS } from './actors.js';
export { WRECKS } from '../gen/dress.js';

/** Pose a figure and bake it, in world space, into plain arrays. */
function bakeFigure(THREE, actors, look, pose, x, z, facing) {
  const a = actors.make(look, { enemy: false });
  if (a.gun) a.gun.visible = false;
  if (pose === 'dead') { a.dead = true; a.deadT = 0; actors.update(a, 8, {}); }
  else if (pose === 'slump' && look.slump) { a.dead = true; for (let i = 0; i < 20; i++) actors.update(a, 0.25, {}); }
  else actors.update(a, 0.1, {});
  a.root.position.set(x, 0, z);
  a.root.rotation.y = facing;
  a.root.updateMatrixWorld(true);
  const mesh = a.mesh;
  mesh.skeleton.update();
  const g = mesh.geometry, n = g.attributes.position.count;
  const pos = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(g.attributes.position, i);
    mesh.boneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    pos[i * 3] = v.x; pos[i * 3 + 1] = Math.max(0.005, v.y); pos[i * 3 + 2] = v.z;
  }
  const c = g.attributes.color, col = new Uint8Array(n * 4);
  const raw = c.isInterleavedBufferAttribute ? c.data.array : c.array, stride = c.isInterleavedBufferAttribute ? c.data.stride : c.itemSize, off = c.offset || 0;
  const k = raw instanceof Uint8Array ? 1 : 255;
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) col[i * 4 + j] = Math.min(255, raw[i * stride + off + j] * k);
  const idx = g.index ? Array.from(g.index.array) : null;
  actors.dispose(a);
  return { pos, col, idx, n };
}

/**
 * Measure a posed figure for gen/dress.js: baked with its root `off` metres out from a wall along +x (the wall
 * face at x = 0), facing as dress.js faces it. Returns the box it covers, [x0, z0, x1, z1, top] (tools:
 * tests/wreckfoot.mjs writes js/data/wrecks.js from it).
 */
export function measureWreck(THREE, actors, lookName, pose, off, turn) {
  const look = LOOKS[lookName];
  if (!look) return null;
  const b = bakeFigure(THREE, actors, look, pose, off, 0, Math.PI / 2 + turn);
  const bb = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let i = 0; i < b.n; i++) { const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2]; bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], z); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], z); bb[4] = Math.max(bb[4], y); }
  return bb;
}

/** The wrecks the level lists (L.wrecks): a Group (one merged mesh), or null. */
export function buildWrecks(THREE, assets, actors, L) {
  const parts = [];
  for (const w of L.wrecks || []) {
    const look = LOOKS[w.look];
    if (!look || !assets.people.get(look.fam)) continue;
    try {
      const b = bakeFigure(THREE, actors, look, w.pose, w.x, w.z, w.facing);
      // what it really covers (x0, z0, x1, z1, top), to check against the footprint gen/dress.js stamped
      const bb = [Infinity, Infinity, -Infinity, -Infinity, 0];
      for (let i = 0; i < b.n; i++) { const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2]; bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], z); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], z); bb[4] = Math.max(bb[4], y); }
      parts.push({ ...b, wash: w.wash ?? 0.62, at: { x: w.x, z: w.z, out: w.out, look: w.look, pose: w.pose, bb } });
    }
    catch (err) { console.warn('wreck', w.look, err); }
  }
  if (!parts.length) return null;
  let N = 0, I = 0;
  for (const p of parts) { N += p.n; I += p.idx ? p.idx.length : p.n; }
  const pos = new Float32Array(N * 3), col = new Uint8Array(N * 4), idx = new Uint32Array(I);
  let o = 0, oi = 0;
  for (const p of parts) {
    pos.set(p.pos, o * 3);
    for (let i = 0; i < p.n; i++) {
      // grime: darker, greyer, a little rust; the surface byte makes them painted metal under the library
      const r = p.col[i * 4], g = p.col[i * 4 + 1], b = p.col[i * 4 + 2], l = (r + g + b) / 3;
      const w = p.wash;
      col[(o + i) * 4] = (r * 0.7 + l * 0.3) * w * 1.04; col[(o + i) * 4 + 1] = (g * 0.7 + l * 0.3) * w; col[(o + i) * 4 + 2] = (b * 0.7 + l * 0.3) * w * 0.9;
      col[(o + i) * 4 + 3] = refineSurface(SURF.painted, r, g, b);
    }
    if (p.idx) for (let i = 0; i < p.idx.length; i++) idx[oi + i] = p.idx[i] + o;
    else for (let i = 0; i < p.n; i++) idx[oi + i] = o + i;
    o += p.n; oi += p.idx ? p.idx.length : p.n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', colorAttribute(col));
  geo.setAttribute('surf', surfAttribute(col));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, assets.worldMaterial());
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.own = true;
  mesh.userData.spots = parts.map((p) => p.at);   // where they lie (for screenshots and tests)
  return mesh;
}
