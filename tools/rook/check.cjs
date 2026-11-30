// Checks a character pack built by tools/rook/build.py: height, vertex count, open edges (the build's own count of
// edges a camera could see into, against the source mesh's) and ground contact in a few borrowed-clip poses (the
// lowest vertex against the floor). Exits 1 when a standing pose (Idle, Walk, Run) sinks more than 3 cm or the
// clean-up left more open edges than the source mesh had. Roll and Death are reported only: the human clips
// themselves end them below the floor (the man family's own Death bottoms out about 20 cm down).
//   node tools/rook/check.cjs <three.min.js> assets/people-rook.json [model] [--sink 0.03]
const fs = require('fs');
const path = require('path');
global.window = {};
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const SINK = +flag('--sink', 0.03);
const [threePath, packPath, modelName] = args;
const THREE = require(path.resolve(threePath));
const readPack = (f) => {
  const json = JSON.parse(fs.readFileSync(f));
  const b = Buffer.from(json.bin, 'base64'), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const nv = json.verts, ni = json.indices;
  return { json, pos: new Int16Array(ab, 0, nv * 3), skin: new Uint8Array(ab, nv * 6 + ni * 2 + nv * 7, nv * 3) };
};
const pk = readPack(packPath);
const name = modelName || Object.keys(pk.json.models)[0];
const m = pk.json.models[name];
const rig = pk.json.rigs?.[name] || pk.json.rig;
const lender = pk.json.clipsFrom ? readPack(path.join(path.dirname(packPath), `people-${pk.json.clipsFrom}.json`)).json : pk.json;
const clips = pk.json.clipsets?.[name] || pk.json.clips || lender.clips;
const inner = new THREE.Group(); inner.scale.setScalar(m.scale); inner.position.y = -m.base * m.scale;
const bones = rig.map((b) => { const bn = new THREE.Bone(); bn.position.fromArray(b.t); bn.quaternion.fromArray(b.r); bn.scale.fromArray(b.s); return bn; });
rig.forEach((b, i) => {
  if (b.parent >= 0) bones[b.parent].add(bones[i]);
  else if (b.pre) { const h = new THREE.Group(); h.matrixAutoUpdate = false; h.matrix.fromArray(b.pre); inner.add(h); h.add(bones[i]); }
  else inner.add(bones[i]);
});
const inv = rig.map((b) => new THREE.Matrix4().fromArray(b.inv));
function extent() {
  inner.updateMatrixWorld(true);
  const BM = bones.map((bn, i) => new THREE.Matrix4().multiplyMatrices(bn.matrixWorld, inv[i]));
  let lo = 1e9, hi = -1e9; const v = new THREE.Vector3(), v2 = new THREE.Vector3();
  for (let i = 0; i < m.vc; i++) {
    const o = (m.vo + i) * 3, w = pk.skin[o + 2] / 255;
    v.set(pk.pos[o] / m.q, pk.pos[o + 1] / m.q, pk.pos[o + 2] / m.q); v2.copy(v);
    v.applyMatrix4(BM[pk.skin[o]]).multiplyScalar(w); v2.applyMatrix4(BM[pk.skin[o + 1]]).multiplyScalar(1 - w); v.add(v2);
    lo = Math.min(lo, v.y); hi = Math.max(hi, v.y);
  }
  return [lo, hi];
}
function pose(clip, fr) {
  rig.forEach((b, i) => { bones[i].position.fromArray(b.t); bones[i].quaternion.fromArray(b.r); });
  if (!clip) return;
  const i0 = Math.floor(fr * (clip.frames - 1));
  for (const tr of clip.tracks) {
    const w = tr.p === 't' ? 3 : 4, v = tr.v.length === w ? tr.v : tr.v.slice(i0 * w, i0 * w + w);
    if (w === 3) bones[tr.b].position.fromArray(v); else bones[tr.b].quaternion.fromArray(v);
  }
}
let bad = 0;
pose(null);
const [r0, r1] = extent();
const B = pk.json.build || {};
console.log(`${path.basename(packPath)} ${name}: ${m.vc} vertices, ${m.ic / 3} triangles, rest height ${(r1 - r0).toFixed(3)} m (lowest ${r0.toFixed(3)})`);
if (B.open !== undefined) {
  console.log(`open edges ${B.open} (source mesh ${B.openSource})`);
  if (B.open > B.openSource) { console.log('  FAIL: the clean-up opened holes'); bad++; }
}
if (m.vc >= 65535) { console.log('  FAIL: too many vertices for 16-bit indices'); bad++; }
for (const [clip, fr] of [['Idle', 0], ['Walk', 0.25], ['Walk', 0.75], ['Run', 0.3], ['Run', 0.8], ['Roll', 0.5], ['Death', 1]]) {
  if (!clips[clip]) continue;
  pose(clips[clip], fr);
  const [lo] = extent();
  const sink = lo < -SINK && !['Roll', 'Death'].includes(clip);
  if (sink) bad++;
  console.log(`  ${clip}@${fr}: lowest ${lo.toFixed(3)}${sink ? '  FAIL: sinks into the floor' : lo < -SINK ? '  (below the floor; reported only)' : ''}`);
}
process.exit(bad ? 1 : 0);
