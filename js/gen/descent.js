// The Descent: one floor of rooms joined by corridors. Rooms seal when the
// drifter walks in and open again when everything inside is dead (see
// updateRooms in sim.js). Each floor has fights, a chest room, a shop, and a
// boss room with the lift down.
import { TILE, PX, MACRO, SOLID, BLOCKS_SHOT, ROCK, GROUND, LOOT_NAMES, DESCENT, GUNS, RELICS, ENEMIES, DEALS, BOSSES, relicPool } from '../content.js';
import { makeRng } from '../rng.js';
import { createLevel, skinRock, box, cyl, paint, reserve, addFlags, setTile, validateLevel, buildNav, floodFrom, tileCentre, place, WALL } from '../level.js';
import { TM, pickSystems } from './common.js';
import { liftPlatform } from './props.js';

const P = (m) => m * PX;
const TAU = Math.PI * 2;
const M = MACRO * TM; // one cell is 4 m
/** A box drawn unlit: neon. */
function glowBox(L, ...a) { const p = box(L, ...a); p.glow = true; return p; }

/** Colours and light for each floor. */
// Three floors below the deck. The Lower Works is the Saints' ground: rusted plate, sodium lamps and
// their pink paint. The Foundry is Meridian's own line, clean steel under white strip light. The Hull
// is where the Hollow has got into the metal, and everything glows violet.
export const FLOOR_LOOK = {
  works: {
    floor: GROUND.deck, stripe: GROUND.grate, wall: '#3a2a26', wall2: '#1c1416', trim: '#ff3fa4', cover: '#3a3038', cover2: '#1e1a22', pillar: '#3a2e30',
    lamp: [1, 0.62, 0.5], lampBox: '#ffc890', frame: '#2c2428', neon: '#ff3fa4', neon2: '#ffb43f', wallTint: 'workswall',
    ambient: { sky: '#8a6a6a', ground: '#3a2830', hemi: 0.66, sun: '#ffc08a', sunI: 0.36, fog: '#140d10', near: 24, far: 88 },
  },
  foundry: {
    floor: GROUND.deck, stripe: GROUND.grate, wall: '#2e3446', wall2: '#151926', trim: '#3fe0ff', cover: '#384058', cover2: '#1a1e2c', pillar: '#2e3446',
    lamp: [0.8, 0.92, 1], lampBox: '#e8f4ff', frame: '#262c3c', neon: '#3fe0ff', neon2: '#dfe8ff', wallTint: 'deckwall', machines: true,
    ambient: { sky: '#7a88b0', ground: '#2a3040', hemi: 0.7, sun: '#cfe0ff', sunI: 0.4, fog: '#0c0f18', near: 26, far: 92 },
  },
  ship: {
    floor: GROUND.hull, stripe: GROUND.glow, wall: '#2c2640', wall2: '#140f20', trim: '#a070ff', cover: '#342c48', cover2: '#1a1426', pillar: '#2c2640',
    lamp: [0.7, 0.55, 1], lampBox: '#c8a8ff', frame: '#241e34', neon: '#a070ff', neon2: '#5dff9a', wallTint: 'hullwall',
    glowEvery: 3, glow: [0.6, 0.45, 1],
    ambient: { sky: '#7a70a8', ground: '#2a2238', hemi: 0.7, sun: '#d8c8ff', sunI: 0.34, fog: '#0d0a16', near: 26, far: 92 },
  },
};

export function generateDescent(spec) {
  const base = (spec.seed ?? 1) | 0;
  let last = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const L = build(spec, (base + attempt * 7919) | 0);
    if (!L) continue;
    const problems = validateLevel(L);
    if (!problems.length) { L.attempts = attempt + 1; return L; }
    last = problems;
  }
  throw new Error('Could not build a descent floor for seed ' + base + ': ' + (last ? last.join('; ') : 'layout never fit'));
}

function build(spec, seed) {
  const rng = makeRng(seed);
  const floorNo = Math.max(1, Math.min(DESCENT.floors.length, spec.floor || 1));
  const F = DESCENT.floors[floorNo - 1];
  const look = FLOOR_LOOK[F.theme];
  const [mw, mh] = F.size;
  const L = createLevel('descent', F.theme, mw, mh);
  L.seed = seed;
  L.rock.fill(1);
  const open = (x, y) => { if (x >= 1 && y >= 1 && x < mw - 1 && y < mh - 1) L.rock[y * mw + x] = 0; };

  const glow = (...a) => glowBox(L, ...a);

  // ---- rooms ---------------------------------------------------------------------
  const rooms = [];
  const fits = (x, y, w, h) => x >= 2 && y >= 2 && x + w <= mw - 2 && y + h <= mh - 2
    && rooms.every((r) => x + w + 1 <= r.x || r.x + r.w + 1 <= x || y + h + 1 <= r.y || r.y + r.h + 1 <= y);
  const add = (role, w, h, where) => {
    for (let i = 0; i < 120; i++) {
      const x = where ? where[0] : rng.int(2, mw - 2 - w), y = where ? where[1] : rng.int(2, mh - 2 - h);
      if (fits(x, y, w, h)) { rooms.push({ role, x, y, w, h }); return true; }
      if (where) return false;
    }
    return false;
  };
  if (!add('entrance', 3, 3, [Math.floor(mw / 2) - 1, mh - 5])) return null;
  if (!add('boss', 6, 5)) return null;
  if (!add('chest', 3, 3)) return null;
  if (!add('shop', 4, 3)) return null;
  const sizes = [[5, 4], [4, 4], [4, 5], [5, 5], [4, 4], [5, 4]];
  for (let k = 0; k < F.rooms - 4; k++) { const [w, h] = sizes[k % sizes.length]; add('combat', w, h); }
  if (rooms.filter((r) => r.role === 'combat').length < 2) return null;
  rooms.forEach((r, i) => { r.id = i; });
  const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const inRoom = (x, y) => rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) open(x, y);

  // ---- corridors: a spanning tree, so every room is on the way to somewhere ------------
  const edges = [];
  {
    const inTree = [0];
    while (inTree.length < rooms.length) {
      let best = null;
      for (const a of inTree) for (let b = 0; b < rooms.length; b++) {
        if (inTree.includes(b)) continue;
        // the boss room hangs off the far end of the tree, never in the middle of it
        if (rooms[a].role === 'boss') continue;
        const d = dist(centre(rooms[a]), centre(rooms[b])) + (rooms[b].role === 'boss' ? 6 : 0);
        if (!best || d < best[2]) best = [a, b, d];
      }
      if (!best) return null;
      edges.push([best[0], best[1]]);
      inTree.push(best[1]);
    }
  }
  const corridor = new Set();
  for (const [ai, bi] of edges) {
    const a = centre(rooms[ai]).map(Math.floor), b = centre(rooms[bi]).map(Math.floor);
    let [x, y] = a;
    const step = (tx, ty) => { while (x !== tx || y !== ty) { if (x !== tx) x += Math.sign(tx - x); else y += Math.sign(ty - y); open(x, y); if (!inRoom(x, y)) corridor.add(y * mw + x); } };
    if (rng.chance(0.5)) { step(b[0], y); step(b[0], b[1]); } else { step(x, b[1]); step(b[0], b[1]); }
  }

  // ---- walls ---------------------------------------------------------------------------
  for (const r of rooms) { r.tx = r.x * MACRO; r.ty = r.y * MACRO; r.tw = r.w * MACRO; r.th = r.h * MACRO; reserve(L, r.tx, r.ty, r.tx + r.tw - 1, r.ty + r.th - 1); }
  {
    // built walls: flat panels with a lit strip, instead of rock
    for (let my = 0; my < mh; my++) for (let mx = 0; mx < mw; mx++) {
      if (!L.rock[my * mw + mx]) continue;
      for (let ty = my * MACRO; ty < (my + 1) * MACRO; ty++) for (let tx = mx * MACRO; tx < (mx + 1) * MACRO; tx++) setTile(L, tx, ty, WALL | ROCK, 44);
      const cx = (mx + 0.5) * M, cz = (my + 0.5) * M;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = mx + dx, ny = my + dy;
        if (nx < 0 || ny < 0 || nx >= mw || ny >= mh || L.rock[ny * mw + nx]) continue;
        const ex = cx + dx * (M / 2 - 0.12), ez = cz + dy * (M / 2 - 0.12);
        const along = dx === 0;
        // a kit panel stands in the open cell against this face (the kit models its walls on the cell's -x edge)
        const kind = rng.chance(0.16) ? 'scifi/wallband-straight-broken' : rng.chance(0.25) ? 'scifi/shortwall-metalplates-straight' : 'scifi/wallband-straight';
        const tall = kind.includes('shortwall') ? 2.2 : 1.47;
        place(L, kind, cx + dx * M, cz + dy * M, { r: Math.atan2(-dy, dx), s: [1, tall, 1], t: look.wallTint, solid: 'auto' });
        box(L, ex, 0, ez, along ? M : 0.2, 4.4, along ? 0.2 : M, look.wall2);
        box(L, ex + dx * 0.14, 4.3, ez + dy * 0.14, along ? M : 0.3, 0.12, along ? 0.3 : M, look.trim);
        // a line of light along the top, and now and then a pipe run down the plate
        if (rng.chance(0.6)) glow(ex + dx * 0.2, 4.1, ez + dy * 0.2, along ? M : 0.06, 0.06, along ? 0.06 : M, rng.chance(0.75) ? look.neon : look.neon2);
        if (rng.chance(0.25)) cyl(L, ex + dx * 0.3, 0, ez + dy * 0.3, 0.14, 4.3, look.frame, { seg: 8 });
      }
    }
  }
  for (let ty = 0; ty < L.h; ty++) for (let tx = 0; tx < L.w; tx++) {
    const i = ty * L.w + tx;
    if (L.flags[i] & ROCK) continue;
    const seam = tx % MACRO === 0 || ty % MACRO === 0;
    const cell = Math.floor(tx / MACRO) + Math.floor(ty / MACRO);
    L.ground[i] = look.stripe === undefined || !seam ? look.floor : look.stripe === GROUND.glow ? (look.glowEvery && cell % look.glowEvery === 0 && (tx % MACRO === 0) ? GROUND.glow : GROUND.grate) : look.stripe;
  }

  // ---- what stands in a room -------------------------------------------------------------
  const lamp = (x, z, h = 3.6) => { L.lights.push({ x, y: h, z, c: look.lamp, r: 13, kind: 'lantern' }); box(L, x, h + 0.1, z, 0.7, 0.1, 0.36, look.frame); glow(x, h, z, 0.6, 0.06, 0.26, look.lampBox); };
  /** Low cover: stops bullets and bodies, but a jump clears it. */
  const cover = (x, z, sx, sz) => {
    // freight cases on a pallet, stacked as cover, with a strip of light along the base
    box(L, x, 0, z, sx * 0.96, 0.12, sz * 0.96, look.cover2, { solid: true });
    const long = sx >= sz, n = Math.max(1, Math.round((long ? sx : sz) / 1.0));
    for (let k = 0; k < n; k++) {
      const o = ((k + 0.5) / n - 0.5) * (long ? sx : sz), c = Math.min(sx, sz) * 0.92;
      place(L, 'scifi/prop-crate4', x + (long ? o : 0), z + (long ? 0 : o), { y: 0.12 + c / 2 * 0.72, r: (k % 2) * 0.08, s: [c / 1.2, 0.72 * c / 1.2, c / 1.2], t: look.wallTint, solid: false });
    }
    glow(x, 0.12, z, sx * 0.98, 0.04, sz * 0.98, look.neon);
    for (let a = -sx / 2 + 0.125; a < sx / 2; a += 0.25) for (let b = -sz / 2 + 0.125; b < sz / 2; b += 0.25) addFlags(L, Math.floor((x + a) / TM), Math.floor((z + b) / TM), BLOCKS_SHOT, 10);
  };
  const pillar = (x, z) => {
    if (look.wallTint) {
      box(L, x, 0, z, 0.9, 0.01, 0.9, look.cover2, { solid: 'wall' });
      place(L, 'scifi/column-simple', x, z, { s: [1.6, 0.9, 0.9], t: look.wallTint, solid: false });
      glow(x, 2.2, z, 0.98, 0.06, 0.98, look.neon);
    } else {
      box(L, x, 0, z, 0.9, 4.4, 0.9, look.pillar, { c2: look.cover2, solid: 'wall' });
      box(L, x, 2.4, z, 1.02, 0.1, 1.02, look.cover2);
      box(L, x, 0, z, 1.1, 0.3, 1.1, look.cover2);
    }
  };
  L.rooms = [];
  const rect = (r) => ({ X: r.tx * TM, Z: r.ty * TM, W: r.tw * TM, D: r.th * TM });
  const NAMES = { entrance: 'The lift', combat: null, chest: 'The stash', shop: 'The fence', boss: F.bossName ? 'The deep face' : F.theme === 'ship' ? 'The heart' : 'The line' };
  const COMBAT_NAMES = { works: ['The pump room', 'Paint shop', 'The charge store', 'The crusher', 'The sump', 'The cage room'], foundry: ['Assembly', 'The press floor', 'Core storage', 'The test range', 'Coolant bay', 'Dispatch'], ship: ['The ribs', 'The cold deck', 'The choir', 'The lens', 'The nursery', 'The wake'] }[F.theme];
  let combatNo = 0, liftAt = null;
  for (const r of rooms) {
    const f = rect(r), cx = f.X + f.W / 2, cz = f.Z + f.D / 2;
    const name = NAMES[r.role] || COMBAT_NAMES[combatNo++ % COMBAT_NAMES.length];
    L.zones.push({ name, x0: r.tx * TILE, y0: r.ty * TILE, x1: (r.tx + r.tw) * TILE, y1: (r.ty + r.th) * TILE, poi: r.role });
    lamp(cx, cz, 4.2);
    if (r.w >= 5) { lamp(cx - f.W / 4, cz); lamp(cx + f.W / 4, cz); }
    // doors: every corridor cell that touches this room gets sealed during a fight
    const sealRects = [];
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      const edgeX = x === r.x - 1 || x === r.x + r.w, edgeY = y === r.y - 1 || y === r.y + r.h;
      if (edgeX === edgeY) continue; // inside, or a corner
      if (x < 0 || y < 0 || x >= mw || y >= mh || L.rock[y * mw + x]) continue;
      sealRects.push([x * MACRO, y * MACRO, (x + 1) * MACRO - 1, (y + 1) * MACRO - 1]);
    }
    const entry = { id: r.id, role: r.role, name, x0: r.tx * TILE, y0: r.ty * TILE, x1: (r.tx + r.tw) * TILE, y1: (r.ty + r.th) * TILE, seal: sealRects, waves: [] };
    L.rooms.push(entry);

    {
      // corners first: barrels and tools never block a lane there
      const corners = [[f.X + 1.0, f.Z + 1.0], [f.X + f.W - 1.0, f.Z + 1.0], [f.X + 1.0, f.Z + f.D - 1.0], [f.X + f.W - 1.0, f.Z + f.D - 1.0]];
      for (const [px, pz] of corners) {
        const roll = rng.next();
        const free = !(L.flags[Math.floor(pz / TM) * L.w + Math.floor(px / TM)] & SOLID);
        if (!free) continue;
        if (roll < 0.34) { place(L, 'scifi/prop-barrel-large', px, pz, { r: rng.next() * 6, t: look.wallTint, solid: 'low' }); if (rng.chance(0.4)) place(L, 'scifi/prop-cable-1', px + (px < cx ? 0.8 : -0.8), pz, { solid: false, r: rng.next() * 6, t: look.wallTint }); }
        else if (roll < 0.5) place(L, 'cyber/tank', px, pz, { r: rng.next() * 6, s: 0.8, t: 'street', solid: 'low' });
        else if (roll < 0.62) place(L, 'cyber/light-square', px, pz, { r: rng.next() * 6, t: 'street', solid: 'low' });
        else if (roll < 0.72 && look.machines && r.w >= 4) place(L, 'factory/hopper-square', px + (px < cx ? 0.5 : -0.5), pz + (pz < cz ? 0.5 : -0.5), { s: 0.7, t: 'machine', solid: 'wall' });
        else if (roll < 0.8 && look.wallTint) place(L, 'scifi/prop-computer', px, pz, { r: Math.atan2(cx - px, cz - pz), t: look.wallTint, solid: 'low' });
        else if (roll < 0.88) place(L, 'scifi/prop-vent-big', px, pz, { solid: false, y: 0.02, t: look.wallTint });
      }
    }
    if (r.role === 'entrance') {
      place(L, 'scifi/prop-crate4', cx + 2.8, cz + 2.4, { r: 0.4, y: 0.6, t: 'deckprop' });
      paint(L, Math.floor((cx - 1.6) / TM), Math.floor((cz - 1.6) / TM), Math.floor((cx + 1.6) / TM), Math.floor((cz + 1.6) / TM), GROUND.plank);
      // the freight lift: guide posts with a dim amber lamp strip, a worn steel platform, the car's roof frame
      for (const [a, b] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) { box(L, cx + a, 0, cz + b, 0.22, 4, 0.22, look.pillar); glow(cx + a, 2.2, cz + b, 0.24, 0.5, 0.05, '#c88a3a'); }
      box(L, cx, 3.9, cz, 3.7, 0.18, 3.7, look.cover2);
      liftPlatform(L, cx, cz, 0, 3.1, { lamp: false });
      L.lights.push({ x: cx, y: 3.4, z: cz, c: [0.8, 0.52, 0.2], r: 6, kind: 'lantern' });
      L.start = { x: P(cx), y: P(cz), a: -Math.PI / 2 };
    } else if (r.role === 'combat' || r.role === 'boss') {
      // cover laid out in a few patterns, always leaving lanes through the middle
      const style = r.role === 'boss' ? 3 : rng.int(0, 2);
      const qx = f.W / 4, qz = f.D / 4;
      if (style === 0) { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cover(cx + a * qx, cz + b * qz, 2.0, 1.0); pillar(cx, cz); }
      else if (style === 1) { cover(cx - qx, cz, 1.0, 2.5); cover(cx + qx, cz, 1.0, 2.5); pillar(cx, cz - qz); pillar(cx, cz + qz); }
      else if (style === 2) { cover(cx, cz - qz, 2.5, 1.0); cover(cx, cz + qz, 2.5, 1.0); cover(cx - qx * 1.2, cz, 1.0, 1.5); cover(cx + qx * 1.2, cz, 1.0, 1.5); }
      else { for (const [a, b] of [[-1.3, -1.1], [1.3, -1.1], [-1.3, 1.1], [1.3, 1.1]]) pillar(cx + a * qx, cz + b * qz); cover(cx, cz - qz * 1.3, 3, 1.0); cover(cx, cz + qz * 1.3, 3, 1.0); }
      if (r.role === 'boss') liftAt = [P(cx), P(f.Z + 2.4)];
    } else if (r.role === 'chest') {
      box(L, cx, 0, cz, 2.2, 0.16, 2.2, look.cover2);
      glow(cx, 0.16, cz, 2.3, 0.03, 2.3, look.neon);
      L.lights.push({ x: cx, y: 1.4, z: cz, c: [1, 0.85, 0.4], r: 9, kind: 'glow' });
      r.chest = [P(cx), P(cz)];
      for (let k = 0; k < 5; k++) { const p = place(L, k % 2 ? 'cyber/collectible-board' : 'cyber/collectible-gear', cx - 0.9 + k * 0.45, cz + 1.3, { y: 0.3, r: rng.next() * 6, s: 0.6, solid: false }); p.glow = true; }
    } else if (r.role === 'shop') {
      box(L, cx, 0, f.Z + 1.4, f.W - 3, 0.9, 0.8, look.cover, { c2: look.cover2, solid: true });
      box(L, cx, 0.9, f.Z + 1.4, f.W - 2.8, 0.06, 0.9, look.cover2);
      r.wares = [-1, 0, 1].map((k) => [P(cx + k * 2.6), P(cz + 1.2)]);
      for (const [wx, wy] of r.wares) cyl(L, wx / PX, 0, wy / PX, 0.5, 0.25, look.cover2, { top: 0.42 });
      // a fence does business off a counter: a lit edge, a screen, somewhere to sit
      glow(cx, 0.5, f.Z + 1.82, f.W - 3.2, 0.05, 0.04, look.neon);
      place(L, 'cyber/computer', cx + (f.W - 3.6) / 2, f.Z + 1.4, { y: 0.96, r: 0, s: 0.6, t: 'street', solid: false });
      L.signs.push({ text: 'FENCE', x: cx, y: 3.0, z: f.Z + 0.25, w: 2.6, h: 0.7, nx: 0, nz: 1, glow: true, bg: '#0a0b14', fg: look.neon2 });
      place(L, 'station/table', f.X + f.W - 1.9, cz + 2.2, { s: 0.6, t: 'deckprop', solid: 'low' });
      place(L, 'station/chair', f.X + f.W - 3.1, cz + 2.2, { r: Math.PI / 2, s: 0.62, t: 'deckprop', solid: false });
    }
  }
  if (!L.start || !liftAt) return null;

  // corridor lights
  let n = 0;
  for (const i of corridor) {
    const cx = (i % mw + 0.5) * M, cz = (Math.floor(i / mw) + 0.5) * M;
    const mx = i % mw, my = Math.floor(i / mw);
    const alongX = !L.rock[my * mw + mx - 1] || !L.rock[my * mw + mx + 1];
    if (n % 2 === 0) lamp(cx, cz, 3.7);
    else {
      // a steel frame across the corridor, lit along its underside
      const [ax, az, bx, bz] = alongX ? [cx, cz - 1.75, cx, cz + 1.75] : [cx - 1.75, cz, cx + 1.75, cz];
      box(L, ax, 0, az, 0.26, 3.5, 0.26, look.frame, { c2: look.cover2 }); box(L, bx, 0, bz, 0.26, 3.5, 0.26, look.frame, { c2: look.cover2 });
      box(L, cx, 3.4, cz, alongX ? 0.3 : 3.8, 0.26, alongX ? 3.8 : 0.3, look.frame, { c2: look.cover2 });
      glow(cx, 3.36, cz, alongX ? 0.08 : 3.4, 0.04, alongX ? 3.4 : 0.08, look.neon);
    }
    if (look.glow && n % 5 === 2) L.lights.push({ x: cx, y: 0.6, z: cz, c: look.glow, r: 7, kind: 'glow' });
    n++;
  }

  // ---- who is waiting -----------------------------------------------------------------------
  const nav = buildNav(L);
  const reach = floodFrom(L, nav, L.start.x, L.start.y);
  const spot = (r, margin = 3) => {
    for (let i = 0; i < 80; i++) {
      const tx = rng.int(r.tx + margin, r.tx + r.tw - 1 - margin), ty = rng.int(r.ty + margin, r.ty + r.th - 1 - margin);
      const idx = ty * L.w + tx;
      if (!nav[idx] || reach[idx] < 0) continue;
      return [tileCentre(tx), tileCentre(ty)];
    }
    return null;
  };
  const kinds = Object.entries(F.mix);
  const pick = () => { let t = kinds.reduce((a, k) => a + k[1], 0) * rng.next(); for (const [k, w] of kinds) { t -= w; if (t <= 0) return k; } return kinds[0][0]; };
  const threat = F.threat * (spec.threat || 1);
  const order = rooms.filter((r) => r.role === 'combat').sort((a, b) => dist(centre(a), centre(rooms[0])) - dist(centre(b), centre(rooms[0])));
  order.forEach((r, k) => {
    const entry = L.rooms[r.id];
    const size = Math.min(7, Math.round((3 + k * 0.7 + (r.w * r.h > 18 ? 1 : 0)) * threat));
    const waves = rng.chance(0.55) || k >= 2 ? 2 : 1;
    for (let w = 0; w < waves; w++) {
      const wave = [];
      let heavy = 0;
      for (let i = 0; i < Math.max(2, w === 0 ? size : Math.ceil(size * 0.7)); i++) {
        let kind = pick();
        // at most one heavy unit (a charger or a `rare` one) and two turrets in a wave
        if (ENEMIES[kind].ai === 'charger' || ENEMIES[kind].rooted || ENEMIES[kind].rare) { if (heavy >= (ENEMIES[kind].rooted ? 2 : 1)) kind = kinds[0][0]; else heavy++; }
        const at = spot(r);
        if (at) wave.push({ kind, x: at[0], y: at[1] });
      }
      if (wave.length) entry.waves.push(wave);
    }
  });
  {
    const r = rooms.find((q) => q.role === 'boss'), entry = L.rooms[r.id];
    const f = rect(r);
    const wave = [{ kind: F.boss, x: P(f.X + f.W / 2), y: P(f.Z + f.D / 2 - 1), target: true }];
    for (let i = 0; i < 2; i++) { const at = spot(r); if (at) wave.push({ kind: kinds[0][0], x: at[0], y: at[1] }); }
    // the boss's own system (see BOSSES): its parts spread round the room, away from the boss and the lift
    const B = BOSSES[F.boss];
    if (B) {
      const taken = [[wave[0].x, wave[0].y], liftAt];
      const far = () => {
        let best = null, bd = -1;
        for (let k = 0; k < 24; k++) {
          const at = spot(r, 4);
          if (!at) continue;
          const d = Math.min(...taken.map(([x, y]) => Math.hypot(at[0] - x, at[1] - y)));
          if (d > bd) { bd = d; best = at; }
        }
        if (best) taken.push(best);
        return best;
      };
      for (let k = 0; k < B.count; k++) { const at = far(); if (at) L.items.push({ kind: 'infra', sys: B.sys, x: at[0], y: at[1], boss: true }); }
      for (let k = 0; k < (B.turrets || 0); k++) { const at = far(); if (at) wave.push({ kind: 'turret', x: at[0], y: at[1], bossTurret: true }); }
    }
    entry.waves.push(wave);
  }

  // ---- what there is to find -------------------------------------------------------------------
  const pool = (spec.pool || []).filter((g) => GUNS[g]);
  const gunFor = (maxTier) => { const c = pool.filter((g) => (GUNS[g].tier || 1) <= maxTier); return c.length ? c[rng.int(0, c.length - 1)] : null; };
  const relicFor = (maxTier) => { const c = relicPool().filter((k) => RELICS[k].tier <= maxTier); return c[rng.int(0, c.length - 1)]; };
  for (const r of rooms) {
    if (r.chest) {
      const [x, y] = r.chest;
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      addFlags(L, tx, ty, SOLID, 6);
      L.keep[ty * L.w + tx] = 1;
      L.items.push({ kind: 'cache', x: tileCentre(tx), y: tileCentre(ty), tier: 2, a: 0, loot: [{ name: LOOT_NAMES[rng.int(0, LOOT_NAMES.length - 1)], value: 10 + floorNo * 6 }], cartridges: 24, shells: 8, bandage: 1, dynamite: 1 });
    }
    if (r.wares) {
      const gun = gunFor(floorNo + 1), relic = relicFor(Math.min(3, floorNo + 1));
      const wares = [gun ? { gun, price: 30 + (GUNS[gun].tier || 1) * 18 } : { relic: relicFor(2), price: 50 }, { relic, price: 28 + RELICS[relic].tier * 18 }, { heal: 45, price: 22 }];
      wares.forEach((w, k) => L.items.push({ kind: 'ware', x: r.wares[k][0], y: r.wares[k][1], ...w }));
    }
  }
  L.items.push({ kind: 'exit', variant: 'lift', x: liftAt[0], y: liftAt[1], needsClear: true });
  // the fence keeps a black-market uplink in the corner; the stash has an intake record
  {
    const ids = Object.keys(DEALS);
    const shop = rooms.find((q) => q.role === 'shop'), stash = rooms.find((q) => q.role === 'chest');
    if (shop) { const at = spot(shop, 2); if (at) L.items.push({ kind: 'uplink', deal: ids[rng.int(0, ids.length - 1)], x: at[0], y: at[1] }); }
    if (stash) { const at = spot(stash, 2); if (at) L.items.push({ kind: 'log', x: at[0], y: at[1] }); }
    // a cargo chute in the fence's room, and the floor's own systems in two of the fighting rooms
    if (shop) { const at = spot(shop, 2); if (at) L.items.push({ kind: 'infra', sys: 'chute', x: at[0], y: at[1] }); }
    const fights = rooms.filter((q) => q.role === 'combat');
    pickSystems(rng, ['relay', 'generator', 'fabricator', 'terminal', 'junction', 'checkpoint'], 3).forEach((sys, k) => {
      const room = fights[(k * 2 + rng.int(0, 1)) % Math.max(1, fights.length)];
      const at = room && spot(room, 2);
      if (at) L.items.push({ kind: 'infra', sys, x: at[0], y: at[1] });
    });
  }

  L.name = F.name;
  L.clock = { start: 'none' };
  L.ambient = look.ambient;
  L.neon = true;
  L.floor = floorNo;
  return L;
}
