// Set dressing that is solid: scanned clutter along the walls (CLUTTER) and the wrecks of the realistic cast
// (WRECKS), chosen at level build from the seed, recorded in the level (L.clutter, L.wrecks) and stamped into the
// collision map like any kit piece. The renderer draws exactly what the level lists (gfx/props.js placeClutter,
// gfx/wrecks.js buildWrecks), so the sim never depends on what was drawn.
//
// CLUTTER: per place, { models: names in assets/ph.json, per: tiles of wall per item, tint }.
// WRECKS: per place, { count, list: [{ look (a LOOKS key in actors.js), pose: dead | slump | idle, wash }] }.
// A thing at or over SHOT_H metres tall blocks shots and sight (as kit pieces do from 1.0 m); lower ones are
// cover a body cannot walk through but a bullet clears and a jump can.
import { TILE, PX, SOLID, OPAQUE, BLOCKS_SHOT, ENEMIES } from '../content.js';
import { PH_BOX } from '../data/ph.js';
import { WRECK_FOOT } from '../data/wrecks.js';
import { buildNav, floodFrom } from '../level.js';

const TM = TILE / PX;
export const SHOT_H = 1.0;

export const CLUTTER = {
  deck: { models: ['crt', 'radio', 'cardboard', 'bar-stool', 'jerrycan', 'trashbag', 'tyre', 'wet-sign', 'barrel-rust'], per: 5 },
  lowtide: null,
  stacks: { models: ['trashbag', 'trashbag', 'trashcan', 'cardboard', 'tyre', 'barrier', 'utility-box', 'utility-box-2', 'power-box', 'jerrycan', 'barrel-rust', 'aircon'], per: 4 },
  works: { models: ['barrel', 'barrel-blue', 'jerrycan', 'tool-chest', 'generator', 'propane', 'cardboard', 'power-box'], per: 6 },
  foundry: { models: ['barrel-rust', 'jerrycan', 'tool-chest', 'generator', 'lpg', 'power-box'], per: 6 },
  ship: { models: ['crate-plastic', 'tool-chest', 'power-box', 'camera'], per: 8 },
  mine: { models: ['barrel-rust', 'tyre', 'jerrycan', 'cardboard'], per: 7 },
  hollow: { models: ['barrel-rust', 'tyre', 'trashbag'], per: 10, tint: 'hollow' },
};

export const WRECKS = {
  deck: { count: 1, list: [{ look: 'deputy', pose: 'slump', wash: 0.75 }] },
  stacks: { count: 3, list: [{ look: 'guard', pose: 'dead' }, { look: 'deputy', pose: 'slump' }, { look: 'enforcer', pose: 'dead' }, { look: 'bandit', pose: 'dead' }] },
  works: { count: 3, list: [{ look: 'crusher', pose: 'dead' }, { look: 'grunt', pose: 'slump' }, { look: 'guard', pose: 'dead' }] },
  foundry: { count: 3, list: [{ look: 'enforcer', pose: 'dead' }, { look: 'deputy', pose: 'slump' }, { look: 'guard', pose: 'dead' }] },
  ship: { count: 2, list: [{ look: 'grunt', pose: 'slump' }, { look: 'crusher', pose: 'dead' }] },
  mine: { count: 2, list: [{ look: 'grunt', pose: 'dead' }, { look: 'deputy', pose: 'slump' }] },
  hollow: { count: 2, list: [{ look: 'trooper', pose: 'dead', wash: 0.5 }, { look: 'grunt', pose: 'slump', wash: 0.5 }] },
};
// How a pose sits against its wall: `off` metres from the wall face to the figure's root, `turn` added to its
// facing, `foot` the floor it covers [along0, along1, out0, out1, height]. These are fallbacks: the measured
// numbers per figure and pose are js/data/wrecks.js (tests/wreckfoot.mjs), read through wreckFit().
export const WRECK_POSE = {
  dead: { off: 0.55, turn: Math.PI / 2, foot: [-1.05, 1.05, 0.1, 1.0, 0.35] },
  slump: { off: 0.32, turn: 0, foot: [-0.38, 0.38, 0.0, 1.05, 1.0] },
  idle: { off: 0.4, turn: 0, foot: [-0.3, 0.3, 0.1, 0.7, 1.8] },
};

/** How a wreck (look, pose) sits against its wall: { off, turn, foot } (measured, else the pose's fallback). */
export function wreckFit(look, pose) {
  return WRECK_FOOT[`${look}/${pose}`] || WRECK_POSE[pose] || WRECK_POSE.idle;
}

/** Which entry of PLACES (gfx/places.js) a level wears; the generators need it too, for its dressing. */
export function placeOf(L) {
  if (L.theme === 'deck') return 'deck';
  if (L.theme === 'hollow') return 'hollow';
  if (L.theme === 'mine') return 'mine';
  if (L.theme === 'works' || L.theme === 'foundry' || L.theme === 'ship') return L.theme;
  return 'stacks';
}

export const hash = (x, y, k) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 1442695041)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Places along the walls: open tiles with a straight run of tall wall behind them, `width` metres wide and
 * `depth` deep of floor that nothing blocks, no generator has kept clear (L.keep), and no item, person,
 * spawn, wave, walking route or door is near; roughly one in `every` such tiles, `minStart` tiles or more
 * from the start. Returns [{ x, z (metres, against the wall), out (angle of the way away from the wall), tx, ty }].
 * Deterministic from the seed.
 */
export function wallSpots(L, seed, { every = 6, width = 1, depth = 0.6, minStart = 6, pickWidth = null } = {}) {
  const { w, h, flags, hgt, keep } = L;
  const wall = (tx, ty) => tx < 0 || ty < 0 || tx >= w || ty >= h || ((flags[ty * w + tx] & SOLID) && hgt[ty * w + tx] >= 20);
  const sx = L.start.x / 16, sy = L.start.y / 16;
  const busy = new Uint8Array(w * h);
  const mark = (x, y, R = 3) => { const cx = Math.floor(x / 16), cy = Math.floor(y / 16); for (let j = cy - R; j <= cy + R; j++) for (let k = cx - R; k <= cx + R; k++) if (k >= 0 && j >= 0 && k < w && j < h) busy[j * w + k] = 1; };
  const line = (a, b, R = 2) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8); for (let i = 0; i <= n; i++) mark(a[0] + (b[0] - a[0]) * i / Math.max(1, n), a[1] + (b[1] - a[1]) * i / Math.max(1, n), R); };
  for (const o of [...(L.items || []), ...(L.npcs || []), ...(L.spawns || [])]) {
    if (!o || o.x == null) continue;
    mark(o.x, o.y);
    // people who walk a beat: keep their line clear
    if (o.route) { let prev = [o.x, o.y]; for (const pt of o.route) { line(prev, pt); prev = pt; } if (o.route.length > 2) line(prev, o.route[0]); }
  }
  for (const wv of L.waves || []) for (const u of wv.units || []) mark(u.x, u.y, 2);
  // a boss fight keeps its floor: no dressing in a boss room, nor within 8 m of where a boss stands (the 3 m
  // Overseer walks wide and climbs what is in its room; nothing of ours may crowd or trap it)
  for (const r of L.rooms || []) if (r.role === 'boss') for (let j = Math.floor(r.y0 / 16) - 1; j <= Math.ceil(r.y1 / 16); j++) for (let k = Math.floor(r.x0 / 16) - 1; k <= Math.ceil(r.x1 / 16); k++) if (k >= 0 && j >= 0 && k < w && j < h) busy[j * w + k] = 1;
  const bosses = [...(L.spawns || []), ...(L.waves || []).flatMap((wv) => wv.units || []), ...(L.rooms || []).flatMap((r) => (r.waves || []).flat())];
  for (const u of bosses) if (u && u.x != null && ENEMIES[u.kind]?.boss) mark(u.x, u.y, 16);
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

/**
 * The tiles a footprint covers: a box [x0, x1] x [z0, z1] in its own frame at (x, z), turned by r (the
 * Merger's convention: local (a, b) -> world (x + a cos r + b sin r, z - a sin r + b cos r)). A thin edge of
 * the box (`inset` metres) is left out, so a round prop does not claim the corners of its box.
 */
export function footTiles(L, x, z, r, x0, x1, z0, z1, inset = 0.06) {
  const c = Math.cos(r), s = Math.sin(r), out = new Set();
  const ax0 = x0 + inset, ax1 = x1 - inset, bz0 = z0 + inset, bz1 = z1 - inset;
  const na = Math.max(1, Math.ceil((ax1 - ax0) / 0.12)), nb = Math.max(1, Math.ceil((bz1 - bz0) / 0.12));
  for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) {
    const a = ax0 + (ax1 - ax0) * i / na, b = bz0 + (bz1 - bz0) * j / nb;
    const tx = Math.floor((x + a * c + b * s) / TM), ty = Math.floor((z - a * s + b * c) / TM);
    if (tx >= 0 && ty >= 0 && tx < L.w && ty < L.h) out.add(ty * L.w + tx);
  }
  return [...out];
}

/** Stamp a thing's tiles: solid, its height in decimetres, and if tall, a block for shots and sight. */
function stampTiles(L, tiles, height) {
  const dm = Math.min(255, Math.round(height * 10)), f = height >= SHOT_H ? SOLID | OPAQUE | BLOCKS_SHOT : SOLID;
  for (const i of tiles) { L.flags[i] |= f; if (dm > L.hgt[i]) L.hgt[i] = dm; }
}
const anySolid = (L, tiles) => tiles.some((i) => L.flags[i] & SOLID);

/** Everything still reachable that was before (a disconnected pocket of floor is a failure). */
function reachable(L) {
  const nav = buildNav(L);
  const d = floodFrom(L, nav, L.start.x, L.start.y);
  return { nav, d };
}

/**
 * Dress a level: wrecks, then clutter, along the walls; each recorded in L.wrecks / L.clutter and stamped.
 * A thing that would cut off floor that was reachable before (or overlaps another) is left out. Deterministic.
 */
export function dressLevel(L, seed) {
  L.clutter = []; L.wrecks = [];
  const place = placeOf(L);
  const C = CLUTTER[place], W = WRECKS[place];
  const islands = L.islands || [];
  if (!C && !W && !islands.length) return L;
  seed = (seed >>> 0) & 0xffff;
  const before = reachable(L);
  const saved = { flags: L.flags.slice(), hgt: L.hgt.slice() };
  const placed = [];   // [{ list, entry, tiles, height }]
  // islands: clutter a generator put out in the open on purpose (L.islands: { m, x, z, r }), kept clear of
  // anything that can be used and of the people standing about
  for (const it of islands) {
    const b = PH_BOX[it.m.replace(/^ph\//, '')];
    if (!b) continue;
    const clear = (x, y) => Math.hypot(x / PX - it.x, y / PX - it.z) > 1.4;
    if (!(L.items || []).every((q) => clear(q.x, q.y)) || !(L.npcs || []).every((q) => clear(q.x, q.y))) continue;
    const tiles = footTiles(L, it.x, it.z, it.r || 0, b[0], b[3], b[2], b[5]);
    if (anySolid(L, tiles)) continue;
    stampTiles(L, tiles, b[4]);
    const entry = { m: it.m, x: +it.x.toFixed(3), z: +it.z.toFixed(3), r: +(it.r || 0).toFixed(4) };
    L.clutter.push(entry);
    placed.push({ list: L.clutter, entry, tiles, height: b[4] });
  }
  // wrecks: a figure posed against the wall, a body lying along it
  if (W) {
    // each wreck needs its own width of wall and its depth of floor plus a walkway past it
    const cache = new Map();
    const spotsFor = (f) => {
      const wide = Math.round((2 * Math.max(-f[0], f[1]) + 0.1) * 2) / 2, deep = Math.round((f[3] + 1.2) * 2) / 2, key = wide + ',' + deep;
      if (!cache.has(key)) cache.set(key, wallSpots(L, seed + 911, { every: 24, width: wide, depth: deep, minStart: 10 }));
      return cache.get(key);
    };
    for (let k = 0; k < W.count; k++) {
      const def = W.list[(seed + k) % W.list.length], P = wreckFit(def.look, def.pose);
      const spots = spotsFor(P.foot);
      if (!spots.length) continue;
      const s = spots[Math.floor(((k + hash(k, 7, seed)) / W.count) * spots.length) % spots.length];
      const facing = Math.PI / 2 - s.out + P.turn;
      const x = s.x + Math.cos(s.out) * P.off, z = s.z + Math.sin(s.out) * P.off;
      // footprint in the wall's frame: along the wall (a) and out from it (b); the frame's turn r puts +b on `out`
      const r = Math.atan2(Math.cos(s.out), Math.sin(s.out));
      const [a0, a1, b0, b1, hh] = P.foot;
      const tiles = footTiles(L, s.x, s.z, r, a0, a1, b0, b1);
      if (anySolid(L, tiles)) continue;
      stampTiles(L, tiles, hh);
      const entry = { look: def.look, pose: def.pose, x: +x.toFixed(3), z: +z.toFixed(3), facing: +facing.toFixed(4), out: +s.out.toFixed(4), wash: def.wash ?? 0.62 };
      L.wrecks.push(entry);
      placed.push({ list: L.wrecks, entry, tiles, height: hh });
    }
  }
  // clutter: the model's back to the wall, a little askew
  if (C) {
    const pickName = (tx, ty) => C.models[Math.floor(hash(tx, ty, seed + 1) * C.models.length)];
    const boxOf = (name) => PH_BOX[name] || [0, 0, 0, 0, 0, 0];
    for (const s of wallSpots(L, seed, { every: C.per, depth: 1.2, pickWidth: (tx, ty) => { const b = boxOf(pickName(tx, ty)); return b[3] - b[0]; } })) {
      const name = pickName(s.tx, s.ty), b = PH_BOX[name];
      if (!b) continue;
      const depth = (b[5] - b[2]) / 2;
      const r = Math.atan2(-s.dx, -s.dz) + (hash(s.tx, s.ty, seed + 2) - 0.5) * 0.4;
      const x = s.x - s.dx * (depth + 0.04), z = s.z - s.dz * (depth + 0.04);
      const tiles = footTiles(L, x, z, r, b[0], b[3], b[2], b[5]);
      if (anySolid(L, tiles)) continue;
      stampTiles(L, tiles, b[4]);
      const entry = { m: 'ph/' + name, x: +x.toFixed(3), z: +z.toFixed(3), r: +r.toFixed(4) };
      if (C.tint) entry.t = C.tint;
      L.clutter.push(entry);
      placed.push({ list: L.clutter, entry, tiles, height: b[4] });
    }
  }
  if (!placed.length) return L;
  // nothing cut off: every floor tile reachable before that a body can still stand on is still reachable
  const cut = (now) => { for (let i = 0; i < L.w * L.h; i++) if (before.d[i] >= 0 && now.nav[i] && now.d[i] < 0) return true; return false; };
  if (!cut(reachable(L))) return L;
  // rare: put them back one at a time, keeping each that cuts nothing off
  L.flags.set(saved.flags); L.hgt.set(saved.hgt);
  L.clutter.length = 0; L.wrecks.length = 0;
  for (const p of placed) {
    const f0 = p.tiles.map((i) => L.flags[i]), h0 = p.tiles.map((i) => L.hgt[i]);
    stampTiles(L, p.tiles, p.height);
    if (cut(reachable(L))) { p.tiles.forEach((i, k) => { L.flags[i] = f0[k]; L.hgt[i] = h0[k]; }); continue; }
    p.list.push(p.entry);
  }
  return L;
}
