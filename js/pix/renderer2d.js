// The pixel renderer: the same sim, drawn as a top-down pixel-art game. It keeps the 3D renderer's
// interface (main.js and hud.js do not know which one they have): a camera that follows Rook and leans
// toward the cursor, aim at the cursor, the HUD's projection, events turned into sparks and blood.
//
// The world is drawn into a small buffer at its own pixel size (PIX.ppm pixels a metre, as the figures
// were baked) and scaled up by a whole number, so every pixel stays square. Floors are cached in chunks;
// walls are raised blocks, a top and a front face, drawn row by row with everything that stands, so a
// figure walks behind a wall and in front of the next one. Light is a buffer of its own: the place's dark,
// with each lamp, neon tube, muzzle flash and Rook's own light added, multiplied over the scene.

import { TILE, PX, ENEMIES, GUNS, ELITES, SOLID, OPAQUE, ROCK, WATER, INDOOR, GROUND, JUMP, TOWER } from '../content.js';
import { castRay, isVisible, visionRadius, darkness, infraStatus, inBlackout, haunted } from '../sim.js';
import { placeOf, hash } from '../gen/dress.js';
import { drawHUD, toast } from '../hud.js';
import { drawFigure, figureHeight } from './sprites.js';
import { PIX } from './spec.js';
import { propOf, propSprite, floorDetail, wallDetail, TOPK } from './decor.js';

const TAU = Math.PI * 2;
const PPM = PIX.ppm;                 // pixels a metre
const K = PPM / PX;                  // pixels a sim unit
const TP = TILE * K;                 // pixels a tile (23)
const HF = 0.95;                     // how much of a height shows on screen (the figures are seen near front-on)
const WALLK = 0.62;                  // walls are drawn lower than they stand, so the room behind them still reads
const WALL_MAX = 2.4;                // metres: the tallest a wall is drawn
const GUN_H = 1.0;                   // metres: where guns are held
const CHUNK = 16;                    // tiles a floor chunk
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shadeC = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];
const mixC = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const shadeHex = (h, k) => rgb(shadeC(hex(h), k));

/**
 * Each place's colours: floor shades, wall top, face and rim, the dark the lights cut into (`amb`, 0..1
 * per channel), and its accent. Mercy Deck warm and smoky; the Stacks wet and neon; the Works, Foundry
 * and Hull cold steel; the Hollow black stone with violet only where something glows.
 */
const PAL = {
  deck: { floor: '#3d3029', alt: '#463830', line: '#2a201b', top: '#5b4a3f', face: '#2f2420', rim: '#8a705c', amb: [0.68, 0.58, 0.5], accent: '#e8a33d', rock: '#2a2220' },
  stacks: { floor: '#2b2f42', alt: '#33384e', line: '#1a1c28', top: '#3c4160', face: '#1a1c2b', rim: '#6a72a0', amb: [0.62, 0.6, 0.8], accent: '#ff3fa4', rock: '#1c1e2c', wet: true },
  works: { floor: '#384044', alt: '#40494e', line: '#283034', top: '#5a676e', face: '#232a2e', rim: '#8fa6ae', amb: [0.64, 0.7, 0.74], accent: '#3fe0ff', rock: '#262c30' },
  foundry: { floor: '#3b3430', alt: '#443b36', line: '#2a2421', top: '#5e524a', face: '#2a2320', rim: '#9a826c', amb: [0.7, 0.6, 0.52], accent: '#ff8a3a', rock: '#2a2420' },
  ship: { floor: '#2e343c', alt: '#363d46', line: '#22272e', top: '#4e5866', face: '#1e232a', rim: '#7d8ca0', amb: [0.6, 0.64, 0.72], accent: '#9fdcff', rock: '#20242a' },
  mine: { floor: '#3a322c', alt: '#423930', line: '#2a231e', top: '#5a4c40', face: '#2a221d', rim: '#86705c', amb: [0.6, 0.52, 0.46], accent: '#ffb35c', rock: '#2c2420' },
  hollow: { floor: '#211d25', alt: '#28232d', line: '#17141a', top: '#38323f', face: '#141117', rim: '#5a5068', amb: [0.46, 0.42, 0.52], accent: '#b98cff', rock: '#1a171d' },
};

/** Ground types that get a pattern of their own. */
const GROUND_LOOK = {
  [GROUND.wood]: { c: '#5a4030', plank: true }, [GROUND.plank]: { c: '#5e4632', plank: true },
  [GROUND.grate]: { grate: true }, [GROUND.glow]: { c: '#1c3a44', glow: '#3fe0ff' },
  [GROUND.water]: { c: '#1d3a48', water: true }, [GROUND.paving]: { tiles: true },
  [GROUND.deck]: { plates: true }, [GROUND.hull]: { plates: true }, [GROUND.hollow]: { c: '#231c2a', vein: true },
  [GROUND.grass]: { tint: '#2e3a2a', tk: 0.3 }, [GROUND.trail]: { worn: true }, [GROUND.gravel]: { grit: true },
};

export function createRenderer2D(canvas, hudCanvas, sprites) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const hud = hudCanvas.getContext('2d');
  const buf = document.createElement('canvas');
  const g = buf.getContext('2d');
  const lightC = document.createElement('canvas');
  const lg = lightC.getContext('2d');
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;

  const r = {
    kind: '2d', view: { w: 1, h: 1, dpr: 1 }, insets: { top: 0, right: 0, bottom: 0, left: 0 },
    toasts: [], floaters: [], banner: null, touch: false, keyHints: true, kick: 0, hitMarker: 0, time: 0,
    yaw: 0, pitch: 0.14, shake: 0, hitDirs: [], marks: new Map(), deathFade: 0, quality: 0, autoQuality: false,
    vignette: null, shakeOn: true, mapOpen: false, sim: null, lift: null, playerPos: null, prevFig: null, figAlpha: 1,
    camCut: true, blood: 0, zoom: 2, cam: { x: 0, y: 0 }, cursor: null, aimAngle: 0, frame: 0,
  };
  // world state for the level on screen
  let W = null;

  // ---------------------------------------------------------------- textures
  /** A tile's floor, 23 px square, with pixel grit; a few variants each so the floor does not tile. */
  function floorTile(pal, ground, v) {
    const c = document.createElement('canvas');
    const n = Math.ceil(TP);
    c.width = c.height = n;
    const t = c.getContext('2d');
    const look = GROUND_LOOK[ground] || {};
    const own = look.tint ? mixC(hex(pal.floor), hex(look.tint), look.tk) : hex(look.c || pal.floor);
    const base = mixC(own, hex(pal.alt), v === 0 ? 0.3 : 0);
    t.fillStyle = rgb(base); t.fillRect(0, 0, n, n);
    const img = t.getImageData(0, 0, n, n), d = img.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const h = hash(x + v * 31, y + ground * 17, 7);
      let k = 1 + (h - 0.5) * 0.08;
      if (look.plank) k *= (y % 6 === 0) ? 0.72 : 1 + Math.sin((x + v * 9) * 0.7) * 0.03;
      if (look.grate) k *= (x % 4 === 0 || y % 4 === 0) ? 1.25 : 0.55;
      if (look.tiles) k *= (x % 11 === 0 || y % 11 === 0) ? 0.78 : 1;
      if (look.plates) k *= (x === 0 || y === 0) ? 0.75 : (x === 2 && y === 2) || (x === n - 3 && y === n - 3) ? 1.35 : 1;
      if (look.grit && h > 0.82) k *= 1.3;
      if (look.worn) k *= 1.06;
      if (look.vein && hash(x >> 1, y >> 1, v + 3) > 0.93) k *= 2.2;
      if (h > 0.985) k *= 1.25;                     // a fleck of something
      if (h < 0.02) k *= 0.7;
      const o = (y * n + x) * 4;
      d[o] = clamp(d[o] * k, 0, 255); d[o + 1] = clamp(d[o + 1] * k, 0, 255); d[o + 2] = clamp(d[o + 2] * k, 0, 255);
    }
    t.putImageData(img, 0, 0);
    if (look.glow) { t.fillStyle = look.glow; t.globalAlpha = 0.35; t.fillRect(0, (n >> 1) - 1, n, 2); t.globalAlpha = 1; }
    if (look.water) { t.fillStyle = 'rgba(120,200,230,0.25)'; t.fillRect((v * 5) % n, (v * 7) % n, 6, 1); }
    // the seam at the tile's top-left: a faint grid, as panels laid on the floor
    if (!look.water && !look.vein && (v & 1)) { t.fillStyle = pal.line; t.globalAlpha = 0.35; t.fillRect(0, 0, n, 1); t.fillRect(0, 0, 1, n); t.globalAlpha = 1; }
    return c;
  }
  const tileCache = new Map();
  function tileImg(pal, place, ground, v) {
    const k = place + ':' + ground + ':' + v;
    let c = tileCache.get(k);
    if (!c) { c = floorTile(pal, ground, v); tileCache.set(k, c); }
    return c;
  }

  // ---------------------------------------------------------------- the level
  function buildLevel(sim) {
    const L = sim.level;
    const place = placeOf(L);
    const pal = PAL[place] || PAL.stacks;
    W = {
      L, place, pal, chunks: new Map(), decals: [], corpses: [], figs: new Map(), lights: [],
      wallH: new Float32Array(L.w * L.h), solidTop: new Uint8Array(L.w * L.h),
    };
    // how tall each tile is drawn (pixels), and which tiles are raised at all
    for (let i = 0; i < L.w * L.h; i++) {
      const f = L.flags[i];
      if (!(f & SOLID) && !(f & ROCK)) continue;
      let m = L.hgt[i] / 10;
      if (f & ROCK) m = Math.max(m, 2.4);
      else if (f & OPAQUE) m = Math.max(m, 2.0);
      if (m <= 0.05) m = 0.5;
      W.wallH[i] = Math.min(WALL_MAX, m) * PPM * WALLK;
      W.solidTop[i] = 1;
    }
    for (const l of L.lights || []) W.lights.push({ x: l.x * PPM, y: l.z * PPM, h: l.y || 1.5, c: l.c || [1, 0.8, 0.6], r: (l.r || 8) * PPM * 0.55, kind: l.kind || 'lamp', ph: Math.random() * TAU });
    W.wrecks = (L.wrecks || []).map((w) => ({ ...w }));
    // the clutter and the kit props: drawn as sprites of their own, in place of the blocks their tiles would make
    W.dress = [];
    const dressOne = (m, x, z, rot, s, seed) => {
      const p = propOf(m, s);
      if (!p) return;
      const side = Math.abs(Math.sin(rot || 0)) > 0.7;
      const w = side ? p.d : p.w, d = side ? p.w : p.d;
      W.dress.push({ p, x, z, rot: rot || 0, seed, d });
      // the tiles under it stop being drawn as raised blocks (never a building's wall: only low, non-rock tiles)
      const T = TILE / PX;                                   // metres a tile
      for (let ty = Math.floor((z - d / 2 - 0.25) / T); ty <= Math.floor((z + d / 2 + 0.25) / T); ty++) {
        for (let tx = Math.floor((x - w / 2 - 0.25) / T); tx <= Math.floor((x + w / 2 + 0.25) / T); tx++) {
          const i = tileAt(tx, ty);
          if (i < 0 || (L.flags[i] & ROCK) || L.hgt[i] > Math.max(14, p.h * 10 + 4)) continue;
          const cx = (tx + 0.5) * T, cz = (ty + 0.5) * T;
          if (Math.abs(cx - x) <= w / 2 + 0.25 && Math.abs(cz - z) <= d / 2 + 0.25) W.solidTop[i] = 0;
        }
      }
    };
    for (const c of L.clutter || []) dressOne(c.m, c.x, c.z, c.r, 1, hash(Math.round(c.x * 2), Math.round(c.z * 2), 61));
    for (const pc of L.pieces || []) if (pc.m[0] !== '@' && (pc.y || 0) < 0.3) dressOne(pc.m, pc.x, pc.z, pc.r, pc.s, hash(Math.round(pc.x * 2), Math.round(pc.z * 2), 62));
    // the city: lit windows on the street faces, clutter on the roofs
    W.windows = place === 'stacks' ? ['#ff3fa4', '#3fe0ff', '#ffd27a', '#e8a33d', '#9fdcff'] : place === 'deck' ? ['#ffb35c', '#e8a33d'] : place === 'works' || place === 'ship' ? ['#9fdcff', '#d8f4ff'] : place === 'foundry' ? ['#ff8a3a'] : null;
    W.roofs = place !== 'hollow' && place !== 'mine';
  }
  const tileAt = (x, y) => (x >= 0 && y >= 0 && x < W.L.w && y < W.L.h ? y * W.L.w + x : -1);

  /** One floor chunk: tiles, their shade under the walls to the north, puddles; cached. */
  function chunk(cx, cy) {
    const key = cx + ',' + cy;
    let c = W.chunks.get(key);
    if (c) return c;
    const L = W.L, pal = W.pal;
    c = document.createElement('canvas');
    const n = Math.ceil(CHUNK * TP);
    c.width = c.height = n;
    const t = c.getContext('2d');
    t.imageSmoothingEnabled = false;
    for (let ty = cy * CHUNK; ty < (cy + 1) * CHUNK; ty++) for (let tx = cx * CHUNK; tx < (cx + 1) * CHUNK; tx++) {
      const i = tileAt(tx, ty);
      const X = Math.floor((tx - cx * CHUNK) * TP), Y = Math.floor((ty - cy * CHUNK) * TP);
      if (i < 0) { t.fillStyle = '#08070a'; t.fillRect(X, Y, Math.ceil(TP) + 1, Math.ceil(TP) + 1); continue; }
      const v = Math.floor(hash(tx, ty, 11) * 6);
      t.drawImage(tileImg(pal, W.place, L.ground[i], v), X, Y);
      if (L.flags[i] & INDOOR) { t.fillStyle = 'rgba(255,220,170,0.03)'; t.fillRect(X, Y, Math.ceil(TP), Math.ceil(TP)); }
      // a wall to the north throws a shade on the floor at its foot
      const n1 = tileAt(tx, ty - 1);
      if (n1 >= 0 && W.solidTop[n1] && !W.solidTop[i]) {
        const g2 = t.createLinearGradient(0, Y, 0, Y + TP * 0.9);
        g2.addColorStop(0, 'rgba(0,0,0,0.45)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
        t.fillStyle = g2; t.fillRect(X, Y, Math.ceil(TP), Math.ceil(TP));
      }
      if (!W.solidTop[i] && !(L.flags[i] & WATER)) {
        let near = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = tileAt(tx + dx, ty + dy); if (j >= 0 && W.solidTop[j]) near = true; }
        floorDetail(t, W.place, X, Y, Math.ceil(TP), tx, ty, near, pal.wet);
      }
      if (pal.wet && hash(tx >> 1, ty >> 1, 5) > 0.86 && !W.solidTop[i]) {
        t.fillStyle = 'rgba(90,110,170,0.22)';
        t.fillRect(X + 2, Y + 6, Math.ceil(TP) - 4, 6);
        t.fillStyle = 'rgba(255,63,164,0.12)'; t.fillRect(X + 5, Y + 8, 6, 1);
      }
    }
    W.chunks.set(key, c);
    return c;
  }

  // ---------------------------------------------------------------- particles
  // emit() takes the 3D renderer's metres: x and z on the ground, y up
  const sparks = { list: [], add: true }, dust = { list: [], add: false };
  function emit(sys, p) {
    if (sys.list.length > 900) sys.list.shift();
    sys.list.push({ x: p.x, y: p.y || 0, z: p.z, vx: p.vx || 0, vy: p.vy || 0, vz: p.vz || 0, grav: p.grav || 0, life: p.life || 0.5, max: p.life || 0.5,
      size: p.size || 0.1, grow: p.grow || 0, a: p.a ?? 1, color: p.color || '#ffffff', drag: p.drag || 0 });
  }
  function stepSystem(sys, dt) {
    const L = sys.list;
    let j = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0) { p.y = 0; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      L[j++] = p;
    }
    L.length = j;
  }
  function drawSystem(sys) {
    g.globalCompositeOperation = sys.add ? 'lighter' : 'source-over';
    for (const p of sys.list) {
      const k = p.life / p.max;
      const s = Math.max(1, Math.round((p.size * (1 + p.grow * (1 - k))) * PPM * 0.5));
      const X = Math.round(p.x * PPM - r.cam.x - s / 2), Y = Math.round(p.z * PPM - p.y * PPM * HF - r.cam.y - s / 2);
      g.globalAlpha = clamp(p.a * (sys.add ? Math.min(1, k * 1.6) : k), 0, 1);
      g.fillStyle = p.color;
      g.fillRect(X, Y, s, s);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  // ---------------------------------------------------------------- flashes (light for a moment)
  const flashes = [];
  function flashAt(x, y, z, intensity = 3, color = '#ffd9a0', time = 0.07) {
    flashes.push({ x: x * PPM, y: z * PPM, c: hex(color), r: (2 + intensity * 0.9) * PPM * 0.5, t: time, max: time, k: Math.min(1.4, intensity / 4) });
    if (flashes.length > 24) flashes.shift();
  }
  function floatText(x, y, text, color, size = 14, z = 2.0) {
    r.floaters.push({ x, y, z, text, color, size, life: 1.1, max: 1.1 });
    if (r.floaters.length > 40) r.floaters.shift();
  }

  // ---------------------------------------------------------------- gore on the floor
  const FLUID = { blood: ['#5a0c0a', '#7a1410', '#3e0806'], oil: ['#141416', '#24242a', '#0c0c0e'], ichor: ['#4a2a8a', '#6a44c0', '#2a1650'] };
  function fluidOf(kind) { const d = ENEMIES[kind]; return d?.hollow ? 'ichor' : d?.robot ? 'oil' : 'blood'; }
  function splat(fluid, x, z, size, angle = 0, streak = false) {
    const cols = FLUID[fluid] || FLUID.blood;
    const n = streak ? 7 : 5 + Math.floor(size * 6);
    const drops = [];
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * (streak ? 0.5 : TAU), d = Math.random() * size * (streak ? 1.6 : 0.7);
      drops.push({ x: (x + Math.cos(a) * d) * PPM, y: (z + Math.sin(a) * d) * PPM, s: Math.max(1, Math.round((0.6 + Math.random()) * size * PPM * 0.18)), c: cols[i % cols.length] });
    }
    W.decals.push(drops);
    if (W.decals.length > 140) W.decals.shift();
  }

  // ---------------------------------------------------------------- guns held
  const gunImgs = new Map();
  /** A gun as a small sprite, pointing right: body, barrel, grip, a light in its colour. */
  function gunImg(kind) {
    if (gunImgs.has(kind)) return gunImgs.get(kind);
    const G = GUNS[kind] || {};
    const len = kind === 'longrifle' || kind === 'rail' ? 26 : kind === 'rifle' ? 21 : kind === 'shotgun' ? 18 : kind === 'smg' ? 15 : kind === 'revolver' || kind === 'pistol' || kind === 'e_pistol' ? 11 : 16;
    const c = document.createElement('canvas');
    c.width = len + 2; c.height = 9;
    const t = c.getContext('2d');
    const body = '#2b2b33', hi = '#5c5c68', ink = '#0a090d';
    t.fillStyle = ink; t.fillRect(0, 1, len + 2, 5); t.fillRect(2, 4, 5, 5);      // outline
    t.fillStyle = body; t.fillRect(1, 2, len, 3);                                   // body and barrel
    t.fillStyle = hi; t.fillRect(1, 2, len, 1);
    t.fillStyle = '#3a2c24'; t.fillRect(3, 5, 3, 3);                                // grip
    if (len > 14) { t.fillStyle = body; t.fillRect(len - 8, 1, 4, 1); }             // a sight
    t.fillStyle = G.bolt || '#ffb43f'; t.fillRect(Math.floor(len * 0.45), 3, 2, 1);  // the light on the side
    gunImgs.set(kind, c);
    return c;
  }
  function drawGun(kind, X, Y, ang, scale = 1) {
    const im = gunImg(kind);
    g.save();
    g.translate(Math.round(X), Math.round(Y));
    g.rotate(ang);
    if (Math.cos(ang) < 0) g.scale(1, -1);
    if (scale !== 1) g.scale(scale, scale);
    g.drawImage(im, -3, -4);
    g.restore();
  }
  const ENEMY_GUN = { e_shotgun: 'shotgun', e_rifle: 'rifle', e_pistol: 'revolver', e_revolver: 'revolver', e_smg: 'smg', e_fan: 'rifle', e_suppress: 'smg' };

  // ---------------------------------------------------------------- figures
  function figState(id) {
    let f = W.figs.get(id);
    if (!f) { f = { anim: 'idle', t: Math.random() * 2, face: Math.PI / 2, flash: 0 }; W.figs.set(id, f); }
    return f;
  }
  function animate(f, anim, dt) { if (f.anim !== anim) { f.anim = anim; f.t = 0; } else f.t += dt; }
  function turnTo(a, b, max) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return Math.abs(d) <= max ? b : a + Math.sign(d) * max; }
  function figAt(id, x, y) {
    const pv = r.prevFig?.get(id);
    if (!pv) return [x, y];
    const a = r.figAlpha ?? 1;
    if (Math.hypot(x - pv[0], y - pv[1]) > 60) return [x, y];
    return [pv[0] + (x - pv[0]) * a, pv[1] + (y - pv[1]) * a];
  }
  const shadowOf = (X, Y, w) => { g.fillStyle = 'rgba(0,0,0,0.38)'; g.beginPath(); g.ellipse(Math.round(X), Math.round(Y), w, Math.max(2, w * 0.38), 0, 0, TAU); g.fill(); };

  // ---------------------------------------------------------------- props (what can be used)
  const STATUS = TOWER.status || {};
  function statusColour(sim, it) { const k = it.kind === 'infra' ? infraStatus(sim, it) : null; return (k && STATUS[k]?.colour) || null; }
  function box(X, Y, w, d, h, top, face, ink = '#0a090d') {
    // a block standing on (X, Y) (its front-bottom middle): w wide, d deep, h tall, in pixels
    const x0 = Math.round(X - w / 2), y0 = Math.round(Y - h);
    g.fillStyle = ink; g.fillRect(x0 - 1, y0 - d - 1, w + 2, d + h + 2);
    g.fillStyle = face; g.fillRect(x0, y0, w, h);
    g.fillStyle = top; g.fillRect(x0, y0 - d, w, d);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x0, y0 - d, w, 1);
    return { x0, y0 };
  }
  function glowDot(X, Y, c, s = 2) { g.fillStyle = c; g.fillRect(Math.round(X - s / 2), Math.round(Y - s / 2), s, s); }
  function drawProp(sim, it, X, Y) {
    const t = r.time, s = sim.state;
    const col = statusColour(sim, it);
    switch (it.kind) {
      case 'cache': {
        const tier = it.tier || it.variant || 0;
        const trim = ['#9aa0a8', '#3fe0ff', '#ffb43f', '#ff3fa4'][Math.min(3, Number(tier) || 0)] || '#9aa0a8';
        const { x0, y0 } = box(X, Y, 26, 8, 12, '#3a3e46', '#2a2d34');
        g.fillStyle = trim; g.fillRect(x0, y0 + 4, 26, 2);
        if (it.done) { g.fillStyle = '#121216'; g.fillRect(x0 + 2, y0 - 7, 22, 6); }
        else glowDot(x0 + 22, y0 + 9, Math.sin(t * 4) > 0 ? '#5dff9a' : '#2a7a4a');
        break;
      }
      case 'objective': {
        const { x0, y0 } = box(X, Y, 22, 8, 16, '#5a4a2a', '#3e3220');
        g.fillStyle = '#e8a33d'; g.fillRect(x0, y0 + 2, 22, 2); g.fillRect(x0 + 9, y0 + 5, 4, 5);
        if (!it.done) glowDot(X, y0 - 14 + Math.sin(t * 3) * 2, '#ffd27a', 3);
        break;
      }
      case 'exit': {
        // the lift pad: worn steel, hazard edge, a lamp
        const w = 40, d = 24;
        g.fillStyle = '#0a090d'; g.fillRect(Math.round(X - w / 2) - 1, Math.round(Y - d) - 1, w + 2, d + 2);
        g.fillStyle = '#4a4f58'; g.fillRect(Math.round(X - w / 2), Math.round(Y - d), w, d);
        for (let i = 0; i < w; i += 4) { g.fillStyle = (i / 4) % 2 ? '#e8a33d' : '#1a1a1e'; g.fillRect(Math.round(X - w / 2) + i, Math.round(Y - 3), 4, 3); g.fillRect(Math.round(X - w / 2) + i, Math.round(Y - d), 4, 2); }
        g.fillStyle = it.sealT > 0 ? '#ff4a4a' : '#5dff9a';
        g.fillRect(Math.round(X - 1), Math.round(Y - d + 4), 3, 2);
        break;
      }
      case 'infra': {
        const c = col || '#3fe0ff';
        const big = it.sys === 'fabricator' || it.sys === 'relay' || it.sys === 'junction';
        const { x0, y0 } = box(X, Y, big ? 24 : 16, 6, big ? 26 : 20, '#3a3e48', '#23262e');
        g.fillStyle = '#0c0f14'; g.fillRect(x0 + 2, y0 + 3, (big ? 24 : 16) - 4, 7);
        g.fillStyle = c; g.globalAlpha = 0.6 + Math.sin(t * 5 + it.x) * 0.25; g.fillRect(x0 + 3, y0 + 4, (big ? 24 : 16) - 6, 5); g.globalAlpha = 1;
        glowDot(x0 + 3, y0 + 13, c, 2);
        break;
      }
      case 'gun': case 'relic': case 'ware': case 'plugin': {
        box(X, Y, 16, 6, 8, '#2e3038', '#1e2026');
        const c = it.kind === 'relic' ? '#ff3fa4' : it.kind === 'plugin' ? '#ffb43f' : '#3fe0ff';
        const by = Y - 18 + Math.sin(t * 2.5 + it.x) * 2;
        if (it.kind === 'gun' && !it.done) drawGun(it.item || it.gun || 'revolver', X - 6, by, 0);
        else if (!it.done) { glowDot(X, by, c, 5); glowDot(X, by, '#ffffff', 1); }
        break;
      }
      case 'shop': case 'talk': case 'board': case 'grave': case 'uplink': case 'log': case 'records': case 'contact': {
        const { x0, y0 } = box(X, Y, 14, 5, 18, '#34303a', '#221f27');
        g.fillStyle = it.kind === 'grave' ? '#a89080' : it.kind === 'uplink' ? '#ff3fa4' : '#e8a33d';
        g.globalAlpha = 0.75; g.fillRect(x0 + 2, y0 + 3, 10, 5); g.globalAlpha = 1;
        break;
      }
      case 'shutter': {
        const { x0, y0 } = box(X, Y, 26, 4, 30, '#3a3a40', '#2a2a30');
        for (let i = 3; i < 30; i += 3) { g.fillStyle = '#1a1a1e'; g.fillRect(x0, y0 + i, 26, 1); }
        break;
      }
      default: {
        if (it.done) break;
        glowDot(X, Y - 10 + Math.sin(t * 3 + it.x) * 2, col || W.pal.accent, 3);
      }
    }
  }
  function drawPickup(pk, X, Y) {
    const bob = Math.sin(r.time * 4 + pk.id) * 1.5;
    shadowOf(X, Y, 4);
    const y = Math.round(Y - 6 + bob), x = Math.round(X);
    g.fillStyle = '#0a090d';
    switch (pk.kind) {
      case 'cash': g.fillRect(x - 3, y - 2, 7, 5); g.fillStyle = '#e8a33d'; g.fillRect(x - 2, y - 1, 5, 3); g.fillStyle = '#ffe08a'; g.fillRect(x - 2, y - 1, 5, 1); break;
      case 'heart': g.fillRect(x - 4, y - 4, 9, 9); g.fillStyle = '#e8e2d8'; g.fillRect(x - 3, y - 3, 7, 7); g.fillStyle = '#d0302a'; g.fillRect(x - 1, y - 3, 3, 7); g.fillRect(x - 3, y - 1, 7, 3); break;
      case 'ammo': g.fillRect(x - 4, y - 3, 9, 7); g.fillStyle = '#5a5a3a'; g.fillRect(x - 3, y - 2, 7, 5); g.fillStyle = '#e8c06a'; g.fillRect(x - 2, y - 1, 1, 3); g.fillRect(x, y - 1, 1, 3); g.fillRect(x + 2, y - 1, 1, 3); break;
      case 'pulse': case 'spike': g.fillRect(x - 2, y - 5, 5, 11); g.fillStyle = '#3fe0ff'; g.fillRect(x - 1, y - 4, 3, 9); g.fillStyle = '#d8faff'; g.fillRect(x, y - 3, 1, 4); break;
      case 'plugin': g.fillRect(x - 4, y - 3, 9, 7); g.fillStyle = '#ffb43f'; g.fillRect(x - 3, y - 2, 7, 5); g.fillStyle = '#2a1a0a'; g.fillRect(x - 1, y - 1, 3, 3); break;
      default: g.fillRect(x - 4, y - 4, 9, 8); g.fillStyle = '#8a6a4a'; g.fillRect(x - 3, y - 3, 7, 6); g.fillStyle = '#c49a6a'; g.fillRect(x - 3, y - 3, 7, 1);
    }
  }

  // ---------------------------------------------------------------- bullets
  const ENEMY_BOLT = '#ff4a6a', HOLLOW_BOLT = '#b98cff', ALLY_BOLT = '#8fe6ff';
  function boltColour(b) {
    if (b.hollow) return HOLLOW_BOLT;
    if (b.owner === 'enemy') return b.ground ? '#ffb43f' : ENEMY_BOLT;
    if (b.owner === 'echo' || b.kind === 'buddy') return ALLY_BOLT;
    return GUNS[b.kind]?.bolt || '#ffd27a';
  }
  function drawBullet(b) {
    const c = boltColour(b);
    const h = b.ground ? 0.2 : GUN_H;
    const X = b.x * K - r.cam.x, Y = b.y * K - r.cam.y, up = h * PPM * HF;
    // a shadow on the floor under it, so its path reads
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(Math.round(X - 2), Math.round(Y - 1), 4, 2);
    if (b.owner === 'enemy' || b.big) {
      // round, bright and outlined: the shots to dodge
      const s = b.big ? 6 : 4;
      g.fillStyle = '#0a090d'; g.beginPath(); g.arc(Math.round(X), Math.round(Y - up), s + 1, 0, TAU); g.fill();
      g.fillStyle = c; g.beginPath(); g.arc(Math.round(X), Math.round(Y - up), s, 0, TAU); g.fill();
      g.fillStyle = '#fff4f8'; g.fillRect(Math.round(X - 1), Math.round(Y - up - 1), 2, 2);
      return;
    }
    const a = Math.atan2(b.vy, b.vx), len = clamp(Math.hypot(b.x - b.px, b.y - b.py) * K * 1.4, 6, 22);
    g.save(); g.translate(Math.round(X), Math.round(Y - up)); g.rotate(a);
    g.fillStyle = c; g.fillRect(-len, -1, len, 3);
    g.fillStyle = '#ffffff'; g.fillRect(-Math.min(6, len), 0, Math.min(6, len), 1);
    g.restore();
  }

  // ---------------------------------------------------------------- camera
  r.look = (dx) => { void dx; };
  r.setCamera = () => {};
  r.setQuality = (q) => { r.quality = q; };
  /** Where the cursor points, in sim units. */
  function cursorWorld() {
    if (!r.cursor) return null;
    return { x: (r.cursor.x / r.zoom + r.cam.x) / K, y: (r.cursor.y / r.zoom + r.cam.y + GUN_H * PPM * HF) / K };
  }
  r.updateCamera = (sim, dt) => {
    if (!sim) return;
    const p = r.playerPos || sim.state.player;
    const bw = buf.width, bh = buf.height;
    // lean toward the cursor (a third of the way), so you see where you aim
    let lx = 0, ly = 0;
    if (r.cursor) { lx = clamp((r.cursor.x / r.zoom - bw / 2) * 0.3, -bw * 0.22, bw * 0.22); ly = clamp((r.cursor.y / r.zoom - bh / 2) * 0.3, -bh * 0.22, bh * 0.22); }
    else if (r.stickAim) { lx = Math.cos(r.aimAngle) * bw * 0.12; ly = Math.sin(r.aimAngle) * bh * 0.12; }
    const tx = p.x * K - bw / 2 + lx, ty = p.y * K - PPM * 0.8 - bh / 2 + ly;
    if (r.camCut || !r.camReady) { r.camF = { x: tx, y: ty }; r.camCut = false; r.camReady = true; }
    else if (dt > 0) { const k = 1 - Math.exp(-dt * 9); r.camF.x += (tx - r.camF.x) * k; r.camF.y += (ty - r.camF.y) * k; }
    const sh = r.shakeOn ? r.shake * 0.6 : 0;
    r.cam.x = Math.round(r.camF.x + (sh ? (Math.random() - 0.5) * sh : 0));
    r.cam.y = Math.round(r.camF.y + (sh ? (Math.random() - 0.5) * sh : 0));
  };
  /** Aim: the world point under the cursor, or along the stick, or straight ahead. */
  r.aimPoint = (sim) => {
    const p = sim.state.player;
    const w = cursorWorld();
    if (w) { r.aimAngle = Math.atan2(w.y - p.y, w.x - p.x); return w; }
    return { x: p.x + Math.cos(r.aimAngle) * 200, y: p.y + Math.sin(r.aimAngle) * 200 };
  };
  r.assistTarget = (sim) => {
    const p = sim.state.player;
    let best = null, bd = 0.5;
    for (const e of sim.state.enemies) {
      if (e.dead || !isVisible(sim, e.x, e.y)) continue;
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      let d = Math.abs(((a - r.aimAngle) % TAU + TAU + Math.PI) % TAU - Math.PI);
      d += Math.hypot(e.x - p.x, e.y - p.y) / 4000;
      if (d < bd) { bd = d; best = { x: e.x, y: e.y }; }
    }
    return best;
  };
  /** Movement is screen-relative: up is north. */
  r.moveToWorld = (fwd, right) => ({ mx: right, my: -fwd });
  /** From main: the cursor (screen pixels) or a stick direction. */
  r.input = (inp) => {
    if (inp.freeCursor) { r.cursor = inp.freeCursor; r.stickAim = false; }
    else if (inp.aimStick && Math.hypot(inp.aimStick.x, inp.aimStick.y) > 0.3) { r.cursor = null; r.stickAim = true; r.aimAngle = Math.atan2(inp.aimStick.y, inp.aimStick.x); }
    else if (inp.touchLook) { r.cursor = null; r.aimAngle += inp.touchLook * 0.01; }
  };

  function project(x, y, z) {
    // metres -> screen (CSS pixels)
    const X = (x * PPM - r.cam.x) * r.zoom, Y = (z * PPM - y * PPM * HF - r.cam.y) * r.zoom;
    return { x: X, y: Y, front: X > -200 && Y > -200 && X < r.view.w + 200 && Y < r.view.h + 200, depth: 1 };
  }
  r.project = project;
  r.locate = (x, y, height = 1.2) => {
    const q = project(x / PX, height, y / PX);
    if (q.x >= 0 && q.y >= 0 && q.x <= r.view.w && q.y <= r.view.h) return { ...q, front: true };
    return { front: false, dx: q.x - r.view.w / 2, dy: -(q.y - r.view.h / 2), depth: 1 };
  };

  // ---------------------------------------------------------------- lifecycle
  r.resize = () => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    r.view = { w, h, dpr };
    // a whole-number zoom: about 20 m across on a wide screen
    r.zoom = Math.max(1, Math.floor(Math.min(w / 880, h / 470)));
    buf.width = Math.ceil(w / r.zoom); buf.height = Math.ceil(h / r.zoom);
    lightC.width = buf.width; lightC.height = buf.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    hudCanvas.width = Math.round(w * dpr); hudCanvas.height = Math.round(h * dpr);
    const v = document.createElement('canvas');
    v.width = Math.ceil(w / 2); v.height = Math.ceil(h / 2);
    const vg = v.getContext('2d');
    const grad = vg.createRadialGradient(v.width / 2, v.height / 2, Math.min(v.width, v.height) * 0.4, v.width / 2, v.height / 2, Math.hypot(v.width, v.height) * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.42)');
    vg.fillStyle = grad; vg.fillRect(0, 0, v.width, v.height);
    r.vignette = v;
  };
  r.prepare = (sim) => {
    buildLevel(sim);
    r.sim = sim;
    r.toasts = []; r.floaters = []; r.banner = null;
    r.marks.clear(); r.hitDirs = [];
    r.deathFade = 0; r.camCut = true; r.camReady = false; r.prevFig = null;
    r.aimAngle = sim.state.player.aim || 0;
    sparks.list = []; dust.list = []; flashes.length = 0;
  };
  r.dispose = () => { W = null; };
  // the freight lift: no 3D car here; the ride is a fade (main.js waits on liftCam)
  r.liftCam = (sim, dt) => {
    const L = r.lift;
    if (!L) return true;
    L.t = (L.t || 0) + dt;
    r.updateCamera(sim, dt);
    return L.t >= (L.dur || 1.6);
  };
  r.endLift = () => { r.lift = null; };
  r.cinematic = (sim, t) => {
    // the title's backdrop: drift slowly across the deck
    const p = sim.state.player;
    r.playerPos = { x: p.x + Math.sin(t * 0.07) * 220, y: p.y + Math.cos(t * 0.05) * 120 };
  };

  // ---------------------------------------------------------------- events
  r.consume = (events, sim) => {
    if (!W) return;
    const p = sim.state.player;
    for (const e of events) {
      const X = Number.isFinite(e.x) ? e.x / PX : 0, Z = Number.isFinite(e.y) ? e.y / PX : 0;
      const GY = GUN_H;
      switch (e.type) {
        case 'shot': {
          const bolt = GUNS[e.kind]?.bolt || '#ffd27a';
          const heavy = e.heavy ? 2 : e.kind === 'longrifle' ? 2.4 : e.kind === 'shotgun' ? 1.8 : e.kind === 'rifle' ? 1.4 : e.kind === 'smg' ? 0.55 : 1;
          r.kick = Math.min(1.9, heavy);
          r.shake = Math.max(r.shake, 1.6 * heavy);
          const MX = X + Math.cos(e.angle) * 0.55, MZ = Z + Math.sin(e.angle) * 0.55;
          flashAt(MX, GY, MZ, 3.5 * heavy, bolt);
          emit(sparks, { x: MX, y: GY, z: MZ, life: 0.05, size: 0.3 * Math.max(1, heavy), color: '#ffffff' });
          emit(sparks, { x: MX, y: GY, z: MZ, life: 0.08, size: 0.5 * Math.max(1, heavy), color: bolt });
          for (let i = 0; i < 4 + 2 * heavy; i++) { const a = e.angle + (Math.random() - 0.5) * 0.6, sp = 4 + Math.random() * 6; emit(sparks, { x: MX, y: GY, z: MZ, vx: Math.cos(a) * sp, vy: (Math.random() - 0.3) * 1.5, vz: Math.sin(a) * sp, life: 0.08 + Math.random() * 0.06, size: 0.06, color: bolt, drag: 8 }); }
          // a spent casing out the side
          emit(dust, { x: X, y: GY, z: Z, vx: Math.cos(e.angle + Math.PI / 2) * 1.5, vy: 2.5, vz: Math.sin(e.angle + Math.PI / 2) * 1.5, grav: 14, life: 0.7, size: 0.05, a: 1, color: '#d8b060', drag: 1 });
          const f = W.figs.get('player'); if (f) f.shootT = 0.12;
          break;
        }
        case 'enemy_shot': case 'buddy_shot': case 'echo_shot': {
          const c = e.type === 'enemy_shot' ? '#ffc27a' : '#8fe6ff';
          const MX = X + Math.cos(e.angle) * 0.5, MZ = Z + Math.sin(e.angle) * 0.5;
          flashAt(MX, GY, MZ, 2.4, c);
          emit(sparks, { x: MX, y: GY, z: MZ, life: 0.06, size: 0.4, color: c });
          if (e.type === 'enemy_shot' && isVisible(sim, e.x, e.y)) r.shake = Math.max(r.shake, 0.8);
          break;
        }
        case 'arc': case 'tether': {
          const ax = e.x0 / PX, az = e.y0 / PX, bx = e.x1 / PX, bz = e.y1 / PX;
          for (let i = 0; i <= 10; i++) { const k = i / 10; emit(sparks, { x: ax + (bx - ax) * k + (Math.random() - 0.5) * 0.3, y: 1.1 + (Math.random() - 0.5) * 0.4, z: az + (bz - az) * k + (Math.random() - 0.5) * 0.3, life: 0.16, size: 0.16, color: e.colour || '#d9c2ff' }); }
          break;
        }
        case 'pulse': case 'surge': {
          r.shake = Math.max(r.shake, 6);
          flashAt(X, 1.2, Z, 9, '#8fe6ff', 0.2);
          for (let i = 0; i < 64; i++) { const a = (i / 64) * TAU, sp = 12 + Math.random() * 6; emit(sparks, { x: X, y: 0.8, z: Z, vx: Math.cos(a) * sp, vy: 0.4, vz: Math.sin(a) * sp, life: 0.45, size: 0.16, color: '#aaf0ff', drag: 1.2 }); }
          break;
        }
        case 'impact':
          emit(sparks, { x: X, y: GY, z: Z, life: 0.06, size: 0.35, color: '#fff2d8' });
          for (let i = 0; i < 8; i++) { const a = e.angle + Math.PI + (Math.random() - 0.5) * 2.2, sp = 1.5 + Math.random() * 4; emit(sparks, { x: X, y: GY, z: Z, vx: Math.cos(a) * sp, vy: Math.random() * 3, vz: Math.sin(a) * sp, grav: 12, life: 0.25 + Math.random() * 0.2, size: 0.05, color: i % 3 ? '#ffd58a' : '#ff8a4a', drag: 1.5 }); }
          emit(dust, { x: X, y: GY, z: Z, vy: 0.3, life: 0.6, size: 0.25, grow: 2, a: 0.4, color: '#8a7a6a', drag: 3 });
          break;
        case 'enemy_hit': {
          r.hitMarker = 0.14;
          const f = W.figs.get(e.id); if (f) f.flash = 0.1;
          const big = e.amount >= 50;
          r.shake = Math.max(r.shake, big ? 2.2 : 1.1);
          const fluid = fluidOf(e.kind);
          const spray = fluid === 'ichor' ? '#9a70ff' : fluid === 'oil' ? '#2a2a30' : '#8a1410';
          for (let i = 0; i < (big ? 12 : 7); i++) { const an = e.angle + (Math.random() - 0.5) * 1.0, sp = 2 + Math.random() * 4; emit(dust, { x: X, y: 1.0 + Math.random() * 0.3, z: Z, vx: Math.cos(an) * sp, vy: Math.random() * 1.5, vz: Math.sin(an) * sp, grav: 11, life: 0.35 + Math.random() * 0.2, size: 0.08, a: 0.95, color: spray, drag: 1.5 }); }
          if (fluid === 'oil') for (let i = 0; i < 8; i++) { const an = Math.random() * TAU; emit(sparks, { x: X, y: 1, z: Z, vx: Math.cos(an) * 3, vy: 1 + Math.random() * 3, vz: Math.sin(an) * 3, grav: 12, life: 0.3, size: 0.05, color: '#ffd27a', drag: 1 }); }
          if (Math.random() < (big ? 0.8 : 0.35)) splat(fluid, X + Math.cos(e.angle) * 0.6, Z + Math.sin(e.angle) * 0.6, 0.35, e.angle);
          floatText(e.x + (Math.random() - 0.5) * 14, e.y, String(e.amount), big ? '#ffd27a' : '#fff3e0', big ? 17 : 13, 1.9 + Math.random() * 0.3);
          break;
        }
        case 'enemy_killed': {
          r.shake = Math.max(r.shake, e.boss ? 9 : 3);
          const f = W.figs.get(e.id);
          const def = ENEMIES[e.kind];
          W.corpses.push({ key: def?.look || 'bandit', x: e.x, y: e.y, face: f ? f.face : e.angle + Math.PI, t: 0 });
          if (W.corpses.length > 40) W.corpses.shift();
          W.figs.delete(e.id);
          const fluid = fluidOf(e.kind);
          splat(fluid, X + Math.cos(e.angle) * 0.4, Z + Math.sin(e.angle) * 0.4, 0.9, e.angle);
          splat(fluid, X + Math.cos(e.angle) * 1.2, Z + Math.sin(e.angle) * 1.2, 0.8, e.angle, true);
          if (fluid === 'oil') for (let i = 0; i < 30; i++) { const an = Math.random() * TAU, sp = 2 + Math.random() * 5; emit(sparks, { x: X, y: 0.8, z: Z, vx: Math.cos(an) * sp, vy: 2 + Math.random() * 4, vz: Math.sin(an) * sp, grav: 12, life: 0.5, size: 0.06, color: i % 2 ? '#ffd27a' : '#ff8a3a', drag: 1 }); }
          if (def?.hollow) for (let i = 0; i < 18; i++) emit(sparks, { x: X, y: 0.3 + Math.random() * 1.5, z: Z, vx: (Math.random() - 0.5) * 2, vy: 0.5 + Math.random(), vz: (Math.random() - 0.5) * 2, life: 0.9, size: 0.08, color: '#b9a8ff', drag: 1 });
          break;
        }
        case 'target_hit': r.hitMarker = 0.14; floatText(e.x, e.y, 'HIT', '#ffd27a', 13); break;
        case 'player_hit': {
          r.shake = Math.max(r.shake, 6);
          if (e.fromAngle !== null && e.fromAngle !== undefined) r.hitDirs.push({ a: e.fromAngle, t: 1.1 });
          const f = W.figs.get('player'); if (f) f.flash = 0.12;
          r.blood = Math.min(1, (r.blood || 0) + 0.35 + e.amount / 60);
          splat('blood', p.x / PX + (Math.random() - 0.5) * 0.5, p.y / PX + (Math.random() - 0.5) * 0.5, 0.3, 0);
          break;
        }
        case 'dodge':
          for (let i = 0; i < 8; i++) emit(dust, { x: X + (Math.random() - 0.5) * 0.4, y: 0.1, z: Z + (Math.random() - 0.5) * 0.4, vx: -Math.cos(e.angle) * 1.2 + (Math.random() - 0.5), vy: 0.4, vz: -Math.sin(e.angle) * 1.2 + (Math.random() - 0.5), life: 0.6, size: 0.3, grow: 1.5, a: 0.4, color: '#8a7a6a', drag: 2.5 });
          break;
        case 'dodged': floatText(e.x, e.y, 'close', '#ece1cb', 11); break;
        case 'alert': r.marks.set(e.id, { kind: '!', t: 1.4 }); break;
        case 'heard': if (r.marks.get(e.id)?.kind !== '!') r.marks.set(e.id, { kind: '?', t: 1.6 }); break;
        case 'wake': r.marks.set(e.id, { kind: '!', t: 1.2 }); break;
        case 'windup': { const f = W.figs.get(e.id); if (f && e.weapon === 'claw') f.attackT = 0.4; break; }
        case 'explosion': {
          const d = Math.hypot(p.x - e.x, p.y - e.y) / PX;
          r.shake = Math.max(r.shake, clamp(14 - d * 0.7, 2, 12));
          flashAt(X, 1.2, Z, 9, '#ffb060', 0.18);
          splat('oil', X, Z, (e.r / PX) * 0.6, 0);
          emit(sparks, { x: X, y: 0.6, z: Z, life: 0.14, size: (e.r / PX) * 1.4, color: '#ffe0a0' });
          for (let i = 0; i < 26; i++) { const an = Math.random() * TAU, sp = 3 + Math.random() * 9; emit(sparks, { x: X, y: 0.5, z: Z, vx: Math.cos(an) * sp, vy: 2 + Math.random() * 6, vz: Math.sin(an) * sp, grav: 12, life: 0.4 + Math.random() * 0.5, size: 0.08, color: '#ffb35c', drag: 1.5 }); }
          for (let i = 0; i < 14; i++) { const an = Math.random() * TAU, sp = 1 + Math.random() * 3; emit(dust, { x: X + Math.cos(an) * 0.5, y: 0.4 + Math.random(), z: Z + Math.sin(an) * 0.5, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 2, vz: Math.sin(an) * sp, life: 1.2 + Math.random() * 0.8, size: 0.7, grow: 2, a: 0.5, color: i % 3 ? '#3a3430' : '#6a5a4c', drag: 1.5 }); }
          break;
        }
        case 'flare':
          for (let i = 0; i < 30; i++) { const a = Math.random() * TAU; emit(sparks, { x: X, y: 2.4, z: Z, vx: Math.cos(a) * 3, vy: 3 + Math.random() * 3, vz: Math.sin(a) * 3, grav: 2, life: 1.2 + Math.random() * 0.8, size: 0.08, color: '#ff8a5c', drag: 1 }); }
          break;
        case 'hacked': case 'system': case 'blackout': case 'sync': case 'corrupt': case 'echo_memory': case 'echo_interfere': case 'records': case 'synergy': case 'plugin_drop': case 'boss_stunned': {
          const c = e.type === 'blackout' ? (e.corrupt ? '#b98cff' : '#ffd27a') : e.type === 'hacked' || e.type === 'records' ? '#3fe0ff' : e.type === 'plugin_drop' ? '#ffb43f' : e.type === 'synergy' ? '#ff3fa4' : e.type === 'system' ? (e.sys === 'chute' ? '#5dff9a' : '#ffb43f') : e.type === 'boss_stunned' ? '#ffd23f' : '#b98cff';
          r.shake = Math.max(r.shake, e.type === 'system' || e.type === 'blackout' ? 4 : 2);
          flashAt(X, 1.4, Z, 5, c, 0.18);
          for (let i = 0; i < 26; i++) { const an = (i / 26) * TAU; emit(sparks, { x: X + Math.cos(an) * 0.4, y: 0.4 + (i % 4) * 0.35, z: Z + Math.sin(an) * 0.4, vx: Math.cos(an) * 1.6, vy: 1.4, vz: Math.sin(an) * 1.6, life: 0.6, size: 0.08, color: c }); }
          break;
        }
        case 'room_sealed': r.shake = Math.max(r.shake, e.boss ? 7 : 3); break;
        case 'room_cleared': r.shake = Math.max(r.shake, 2); break;
        case 'boss_phase': r.shake = Math.max(r.shake, 8); break;
        case 'loot': floatText(e.x, e.y, `+$${e.value}`, '#e8a33d', 15, 1.4); if (e.text) toast(r, `Found ${e.text}.`, 'good'); break;
        case 'pickup': floatText(e.x, e.y, e.text, e.what === 'cash' ? '#e8a33d' : '#ece1cb', 12, 1.2); break;
        case 'healed': floatText(e.x, e.y, `+${e.amount}`, '#a9c98f'); break;
        case 'extract_start':
          for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; emit(sparks, { x: X + Math.cos(a) * 2.6, y: 0.1, z: Z + Math.sin(a) * 2.6, vy: 1.5, life: 0.8, size: 0.08, color: '#a9c98f', drag: 1 }); }
          break;
        case 'extract_cancel': toast(r, e.reason, 'warn'); break;
        case 'toast': toast(r, e.text, e.tone, e.long); break;
        case 'comms': r.comms = { who: e.who, text: e.text, age: 0, life: 4 + e.text.length * 0.045 }; break;
        case 'enter_zone': if (e.name) r.banner = { text: e.name.toUpperCase(), life: 2.6, max: 2.6 }; break;
        case 'player_died': r.shake = 10; break;
        default: break;
      }
    }
  };

  // ---------------------------------------------------------------- drawing
  const drawList = [];
  function push(y, fn) { drawList.push({ y, fn }); }

  function figureAt(key, anim, t, face, X, Y, opts = {}) {
    drawFigure(g, sprites, key, anim, t, face, X, Y, opts);
  }

  function collectFigures(sim, dt) {
    const s = sim.state, p = s.player;
    const town = s.mode === 'town';
    // Rook
    {
      const f = figState('player');
      const pp = r.playerPos || p;
      const sp = Math.hypot(p.vx, p.vy);
      const want = p.sprinting && sp > 60 ? Math.atan2(p.vy, p.vx) : town && sp > 20 ? Math.atan2(p.vy, p.vx) : p.aim;
      f.face = turnTo(f.face, want, dt * 24);
      const dead = s.phase === 'ended' && p.hp <= 0;
      const anim = dead ? 'dead' : p.dodgeT > 0 ? 'roll' : sp > 150 ? 'run' : sp > 20 ? 'walk' : 'idle';
      animate(f, anim, dt);
      f.flash = Math.max(0, f.flash - dt);
      const X = pp.x * K - r.cam.x, Y = pp.y * K - r.cam.y;
      const lift = p.jumpT > 0 ? Math.sin(Math.PI * (1 - p.jumpT / JUMP.time)) * 1.05 * PPM : 0;
      const armed = !dead && !town && p.dodgeT <= 0 && !p.sprinting && p.healT <= 0;
      r.playerScreen = { X, Y: Y - lift };
      push(pp.y * K, () => {
        shadowOf(X, Y, 10);
        const gx = X + Math.cos(p.aim) * 9, gy = Y - lift - GUN_H * PPM * HF + Math.sin(p.aim) * 4;
        const behind = Math.sin(p.aim) < -0.2;
        if (armed && behind) drawGun(p.gun, gx, gy, p.aim);
        figureAt('rook', anim, f.t, f.face, X, Y - lift, { white: f.flash > 0 });
        if (armed && !behind) drawGun(p.gun, gx, gy, p.aim);
      });
    }
    // TIN
    if (s.buddy) {
      const b = s.buddy, f = figState('buddy');
      const [bx, by] = figAt('buddy', b.x, b.y);
      f.face = turnTo(f.face, b.facing ?? f.face, dt * 10);
      animate(f, b.downT > 0 ? 'dead' : Math.hypot(b.vx, b.vy) > 20 ? 'walk' : 'idle', dt);
      const X = bx * K - r.cam.x, Y = by * K - r.cam.y;
      push(by * K, () => { shadowOf(X, Y, 9); figureAt('deputy', f.anim, f.t, f.face, X, Y); });
    }
    // the echo: Rook again, cold and see-through
    if (s.echo?.visible) {
      const ec = s.echo, f = figState('echo');
      f.face = ec.a ?? f.face;
      animate(f, 'walk', dt);
      const X = ec.x * K - r.cam.x, Y = ec.y * K - r.cam.y;
      push(ec.y * K, () => figureAt('rook', 'walk', f.t, f.face, X, Y, { alpha: 0.4 + Math.sin(r.time * 7) * 0.1 }));
    }
    // enemies
    for (const e of s.enemies) {
      if (e.dead) continue;
      const def = ENEMIES[e.kind];
      const [ex, ey] = figAt(e.id, e.x, e.y);
      const X = ex * K - r.cam.x, Y = ey * K - r.cam.y;
      if (X < -120 || Y < -60 || X > buf.width + 120 || Y > buf.height + 200) continue;
      const seen = isVisible(sim, e.x, e.y);
      const f = figState(e.id);
      f.X = X; f.Y = Y; f.seen = seen; f.at = r.frame;
      const want = e.atk?.phase === 'windup' || e.state === 'dash' ? e.atk.angle : e.facing;
      f.face = turnTo(f.face, want, dt * 12);
      f.flash = Math.max(0, f.flash - dt);
      f.attackT = Math.max(0, (f.attackT || 0) - dt);
      const sp = Math.hypot(e.vx, e.vy);
      animate(f, f.attackT > 0 ? 'attack' : sp > 110 ? 'run' : sp > 15 ? 'walk' : 'idle', dt);
      const key = def.look || 'bandit';
      const gk = ENEMY_GUN[def.weapon];
      push(ey * K, () => {
        if (!seen) g.globalAlpha = 0.25;
        shadowOf(X, Y, Math.max(8, e.r * K * 0.9));
        if (e.elite) { const c = ELITES[e.elite]?.colour || '#ff3fa4'; g.strokeStyle = c; g.lineWidth = 1; g.beginPath(); g.ellipse(Math.round(X), Math.round(Y), e.r * K * 1.1, e.r * K * 0.45, 0, 0, TAU); g.stroke(); }
        const aim = e.atk?.phase === 'windup' ? e.atk.angle : f.face;
        const gx = X + Math.cos(aim) * 9, gy = Y - GUN_H * PPM * HF * (figureHeight(sprites, key) / 80) + Math.sin(aim) * 4;
        const behind = Math.sin(aim) < -0.2;
        if (gk && behind) drawGun(gk, gx, gy, aim);
        figureAt(key, f.anim, f.t, f.face, X, Y, { white: f.flash > 0, alpha: seen ? undefined : 0.25 });
        if (gk && !behind) drawGun(gk, gx, gy, aim);
        // the windup: a thin line where the shot will go
        if (e.atk?.phase === 'windup' && seen && def.weapon !== 'claw' && def.weapon !== 'bite') {
          g.globalAlpha = 0.35 + 0.3 * Math.sin(r.time * 30); g.strokeStyle = '#ff4a6a'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(Math.round(gx), Math.round(gy)); g.lineTo(Math.round(gx + Math.cos(aim) * 70), Math.round(gy + Math.sin(aim) * 70)); g.stroke();
        }
        if (e.shield > 0) { g.globalAlpha = 0.22; g.fillStyle = '#3fe0ff'; g.beginPath(); g.ellipse(Math.round(X), Math.round(Y - figureHeight(sprites, key) / 2), e.r * K * 1.6, figureHeight(sprites, key) * 0.6, 0, 0, TAU); g.fill(); }
        g.globalAlpha = 1;
      });
    }
    // people on the deck
    for (const n of s.npcs) {
      const f = figState(n.id);
      const [nx, ny] = figAt(n.id, n.x, n.y);
      f.face = turnTo(f.face, n.facing ?? f.face, dt * 8);
      animate(f, n.moving ? 'walk' : 'idle', dt);
      const X = nx * K - r.cam.x, Y = ny * K - r.cam.y;
      if (X < -120 || Y < -60 || X > buf.width + 120 || Y > buf.height + 200) continue;
      push(ny * K, () => { shadowOf(X, Y, 9); figureAt(n.look || 'townsman', f.anim, f.t, f.face, X, Y); });
    }
    // the fallen
    for (const c of W.corpses) {
      c.t += dt;
      const X = c.x * K - r.cam.x, Y = c.y * K - r.cam.y;
      if (X < -120 || Y < -60 || X > buf.width + 120 || Y > buf.height + 200) continue;
      push(c.y * K - 6, () => figureAt(c.key, 'dead', c.t, c.face, X, Y));
    }
    for (const w of W.wrecks) {
      const X = w.x * PPM - r.cam.x, Y = w.z * PPM - r.cam.y;
      if (X < -120 || Y < -60 || X > buf.width + 120 || Y > buf.height + 200) continue;
      const face = Math.PI / 2 - (w.facing || 0);
      push(w.z * PPM - 6, () => figureAt(w.look, w.pose === 'idle' ? 'idle' : 'dead', w.pose === 'idle' ? 0 : 99, face, X, Y, { alpha: 0.9 }));
    }
  }

  function collectWorld(sim) {
    const s = sim.state, L = W.L;
    // walls: one entry per tile row in view, drawn with everything else by depth
    const tx0 = Math.max(0, Math.floor(r.cam.x / TP) - 1), tx1 = Math.min(L.w - 1, Math.ceil((r.cam.x + buf.width) / TP) + 1);
    const ty0 = Math.max(0, Math.floor(r.cam.y / TP) - 1), ty1 = Math.min(L.h - 1, Math.ceil((r.cam.y + buf.height + WALL_MAX * PPM * WALLK) / TP) + 1);
    for (let ty = ty0; ty <= ty1; ty++) {
      let any = false;
      for (let tx = tx0; tx <= tx1 && !any; tx++) if (W.solidTop[ty * L.w + tx]) any = true;
      if (!any) continue;
      push((ty + 1) * TP - 0.01, () => drawWallRow(ty, tx0, tx1));
    }
    // the clutter: each a sprite standing on its front edge
    for (const dr of W.dress) {
      const X = dr.x * PPM - r.cam.x, Yf = (dr.z * PPM + dr.d * PPM * TOPK / 2) - r.cam.y;
      if (X < -80 || Yf < -40 || X > buf.width + 80 || Yf > buf.height + 120) continue;
      push(Yf + r.cam.y - 0.5, () => {
        const sp = propSprite(dr.p, dr.rot, PPM, dr.seed);
        if (dr.p.art.style !== 'flat' && dr.p.art.style !== 'fence') { g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(Math.round(X), Math.round(Yf), sp.w * 0.5, Math.max(2, Math.min(8, sp.d * 0.5)), 0, 0, TAU); g.fill(); }
        g.drawImage(sp.c, Math.round(X - sp.w / 2), Math.round(Yf - sp.h + 1));
      });
    }
    // things that can be used, and what lies on the floor
    for (const it of s.interactables) {
      const X = it.x * K - r.cam.x, Y = it.y * K - r.cam.y;
      if (X < -60 || Y < -60 || X > buf.width + 60 || Y > buf.height + 80) continue;
      push(it.y * K, () => drawProp(sim, it, X, Y));
    }
    for (const pk of s.pickups) {
      const X = pk.x * K - r.cam.x, Y = pk.y * K - r.cam.y;
      if (X < -30 || Y < -30 || X > buf.width + 30 || Y > buf.height + 30) continue;
      push(pk.y * K, () => drawPickup(pk, X, Y));
    }
    for (const b of s.bombs) {
      const k = b.landed ? 1 : clamp(b.t / (b.flight || 0.5), 0, 1);
      const bx = b.x0 + (b.x - b.x0) * k, by = b.y0 + (b.y - b.y0) * k;
      const up = b.landed ? 0 : Math.sin(Math.PI * k) * 2.2 * PPM;
      const X = bx * K - r.cam.x, Y = by * K - r.cam.y;
      push(by * K, () => {
        shadowOf(X, Y, 4);
        if (b.landed) { g.strokeStyle = 'rgba(255,74,74,' + (0.35 + 0.3 * Math.sin(r.time * 20)) + ')'; g.lineWidth = 1; g.beginPath(); g.ellipse(Math.round(X), Math.round(Y), b.r * K, b.r * K * 0.6, 0, 0, TAU); g.stroke(); }
        g.fillStyle = '#0a090d'; g.fillRect(Math.round(X - 3), Math.round(Y - up - 6), 6, 6);
        g.fillStyle = b.owner === 'enemy' ? '#c0302a' : '#d0402a'; g.fillRect(Math.round(X - 2), Math.round(Y - up - 5), 4, 4);
        if (Math.sin(r.time * 30) > 0) { g.fillStyle = '#ffe08a'; g.fillRect(Math.round(X), Math.round(Y - up - 8), 1, 2); }
      });
    }
    for (const h of s.hazards || []) {
      const X = h.x * K - r.cam.x, Y = h.y * K - r.cam.y, R = h.r * K;
      push(h.y * K - R, () => {
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 10; i++) { const a = hash(i, h.x | 0, 3) * TAU, d = hash(i, h.y | 0, 4) * R; g.fillStyle = i % 2 ? '#ff8a3a' : '#ffd27a'; g.globalAlpha = 0.4 + 0.4 * Math.sin(r.time * 12 + i); g.fillRect(Math.round(X + Math.cos(a) * d), Math.round(Y + Math.sin(a) * d * 0.6 - 3 - (r.time * 20 + i * 5) % 10), 2, 3); }
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      });
    }
  }

  /** Is a wall to the south tall enough to stand in front of this figure on screen? */
  function hiddenByWall(p) {
    // the screen row where the nearest wall in front starts, or null
    const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    let top = null;
    for (let dy = 1; dy <= 4; dy++) for (let dx = -1; dx <= 1; dx++) {
      const i = tileAt(tx + dx, ty + dy);
      if (i >= 0 && W.solidTop[i] && W.wallH[i] + TP > dy * TP + 6) {
        const y = Math.round((ty + dy + 1) * TP - r.cam.y) - TP - Math.round(W.wallH[i]);
        if (top === null || y < top) top = y;
      }
    }
    return top;
  }

  /** One row of raised tiles: front faces where the floor shows below, then the tops. */
  function drawWallRow(ty, tx0, tx1) {
    const L = W.L, pal = W.pal;
    const Yb = Math.round((ty + 1) * TP - r.cam.y);
    for (let tx = tx0; tx <= tx1; tx++) {
      const i = ty * L.w + tx;
      if (!W.solidTop[i]) continue;
      const H = Math.round(W.wallH[i]);
      const X0 = Math.round(tx * TP - r.cam.x), X1 = Math.round((tx + 1) * TP - r.cam.x), w = X1 - X0;
      const rock = L.flags[i] & ROCK;
      const top = rock ? pal.rock : pal.top;
      const south = tileAt(tx, ty + 1);
      const open = south < 0 || !W.solidTop[south] || W.wallH[south] < W.wallH[i] - 4;
      if (open) {
        // the front face: darker toward the floor, a seam each tile, a lit rim at the top
        const grd = g.createLinearGradient(0, Yb - H, 0, Yb);
        grd.addColorStop(0, rock ? pal.rock : pal.face); grd.addColorStop(1, '#09080b');
        g.fillStyle = grd; g.fillRect(X0, Yb - H, w, H);
        if (!rock && (tx & 1)) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(X0, Yb - H, 1, H); }
        if (!rock && H > 30 && hash(tx, ty, 21) > 0.82) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(X0 + 4, Yb - H + 8, w - 8, H - 16); }
        if (rock) for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X0 + Math.floor(hash(tx, k, ty) * w), Yb - H + Math.floor(hash(k, tx, ty) * H), 3, 2); }
      }
      const deco = open && !rock && hash(tx, ty, 77) < (W.windows && H > 30 ? 0.4 : 0.7);
      if (deco) wallDetail(g, W.place, X0, Yb - H, w, H, tx, ty);
      if (open && !rock && H > 30 && W.windows && !deco) {
        // windows on a street face: two to a tile, some lit in the place's colours
        for (let k = 0; k < 2; k++) {
          const hv = hash(tx * 2 + k, ty, 31);
          if (hv < 0.35) continue;
          const wx = X0 + 3 + k * 10, wy = Yb - H + 6;
          g.fillStyle = '#07070b'; g.fillRect(wx, wy, 7, Math.min(14, H - 14));
          if (hv > 0.62) { g.fillStyle = W.windows[Math.floor(hv * 97) % W.windows.length]; g.globalAlpha = 0.85; g.fillRect(wx + 1, wy + 1, 5, Math.min(12, H - 16)); g.globalAlpha = 1; }
        }
      }
      // the top
      g.fillStyle = top; g.fillRect(X0, Yb - TP - H, w, Math.ceil(TP));
      {
        // roof panels: a faint shade per tile and a seam every other one, so a block reads as built
        const yT = Yb - TP - H, hv = hash(tx, ty, 57);
        g.fillStyle = hv > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)'; g.fillRect(X0, yT, w, Math.ceil(TP));
        if (!rock && ((tx + ty) & 1)) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(X0, yT, w, 1); g.fillRect(X0, yT, 1, Math.ceil(TP)); }
        if (rock && hv > 0.6) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(X0 + Math.floor(hv * 13), yT + Math.floor(hv * 29) % 17, 4, 3); }
      }
      if (!rock && W.roofs) {
        // the roofs carry the clutter of a city: vents, units, hatches, cable
        const hv = hash(tx, ty, 41), yT = Yb - TP - H;
        if (hv > 0.93) { g.fillStyle = '#0a090d'; g.fillRect(X0 + 3, yT + 3, 14, 12); g.fillStyle = shadeHex(top, 1.25); g.fillRect(X0 + 4, yT + 4, 12, 7); g.fillStyle = shadeHex(top, 0.7); g.fillRect(X0 + 4, yT + 11, 12, 3); g.fillStyle = '#0a090d'; g.fillRect(X0 + 7, yT + 6, 6, 1); g.fillRect(X0 + 7, yT + 8, 6, 1); }
        else if (hv > 0.88) { g.fillStyle = '#0a090d'; g.fillRect(X0 + 6, yT + 5, 9, 9); g.fillStyle = shadeHex(top, 0.6); g.fillRect(X0 + 7, yT + 6, 7, 7); g.fillStyle = '#5a6a78'; g.fillRect(X0 + 8, yT + 7, 5, 1); }
        else if (hv > 0.85) { g.fillStyle = W.pal.accent; g.globalAlpha = 0.8; g.fillRect(X0 + 10, yT + 10, 2, 2); g.globalAlpha = 1; }
        else if (hv < 0.05) { g.fillStyle = shadeHex(top, 0.75); g.fillRect(X0, yT + 11, w, 2); }
      }
      const n1 = tileAt(tx, ty - 1), w1 = tileAt(tx - 1, ty), e1 = tileAt(tx + 1, ty);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      if (n1 < 0 || !W.solidTop[n1]) g.fillRect(X0, Yb - TP - H, w, 1);
      if (w1 < 0 || !W.solidTop[w1]) g.fillRect(X0, Yb - TP - H, 1, Math.ceil(TP) + (open ? H : 0));
      if (e1 < 0 || !W.solidTop[e1]) g.fillRect(X1 - 1, Yb - TP - H, 1, Math.ceil(TP) + (open ? H : 0));
      if (open) { g.fillStyle = pal.rim; g.fillRect(X0, Yb - H - 1, w, 1); }
      if (!rock && hash(tx, ty, 9) > 0.9) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(X0 + 3, Yb - TP - H + 3, 4, 4); }
    }
  }

  function drawSigns() {
    const L = W.L;
    for (const sg of L.signs || []) {
      if ((sg.nz ?? 1) < 0.3) continue;              // only the faces turned toward us
      const X = sg.x * PPM - r.cam.x, Y = sg.z * PPM - sg.y * PPM * WALLK - r.cam.y;
      if (X < -100 || Y < -40 || X > buf.width + 100 || Y > buf.height + 40) continue;
      const w = Math.max(16, Math.round((sg.w || 2) * PPM * 0.6)), h = Math.max(7, Math.round((sg.h || 0.8) * PPM * 0.5));
      const flick = sg.flicker && Math.random() < sg.flicker * 0.08;
      g.fillStyle = '#0a090d'; g.fillRect(Math.round(X - w / 2) - 1, Math.round(Y - h / 2) - 1, w + 2, h + 2);
      g.fillStyle = sg.bg || '#0a0b14'; g.fillRect(Math.round(X - w / 2), Math.round(Y - h / 2), w, h);
      if (flick) continue;
      g.fillStyle = sg.fg || '#3fe0ff';
      g.font = `bold ${Math.max(6, Math.min(10, h - 2))}px "IBM Plex Mono", monospace`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(sg.text || '').slice(0, 14), Math.round(X), Math.round(Y) + 1, w - 2);
    }
  }

  /** The light buffer: the place's dark, every light added, Rook's own, the flashes. */
  function drawLight(sim, dt) {
    const s = sim.state, pal = W.pal;
    const dk = darkness(sim);
    const blackout = s.blackout;
    let amb = pal.amb.slice();
    const k = (1 - dk * 0.45) * (blackout?.kind === 'full' ? 0.45 : 1) * (s.mode === 'town' ? 1.15 : 1);
    amb = amb.map((v) => clamp(v * k, 0.06, 1));
    lg.globalCompositeOperation = 'source-over';
    lg.fillStyle = `rgb(${(amb[0] * 255) | 0},${(amb[1] * 255) | 0},${(amb[2] * 255) | 0})`;
    lg.fillRect(0, 0, lightC.width, lightC.height);
    lg.globalCompositeOperation = 'lighter';
    const glowAt = (X, Y, R, c, a) => {
      if (X < -R || Y < -R || X > lightC.width + R || Y > lightC.height + R) return;
      const gr = lg.createRadialGradient(X, Y, 0, X, Y, R);
      gr.addColorStop(0, `rgba(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0},${a})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      lg.fillStyle = gr; lg.fillRect(X - R, Y - R, R * 2, R * 2);
    };
    for (const l of W.lights) {
      if (blackout && inBlackout(s, l.x / PPM * PX, l.y / PPM * PX) && l.kind !== 'glow') continue;
      const fl = l.kind === 'neon' ? 0.95 + Math.sin(r.time * 30 + l.ph) * 0.05 : l.kind === 'fire' || l.kind === 'lantern' ? 0.9 + Math.sin(r.time * 9 + l.ph) * 0.08 : 1;
      glowAt(l.x - r.cam.x, l.y - r.cam.y - l.h * PPM * 0.25, l.r, l.c, 0.75 * fl);
    }
    // Rook carries a little light; more in the dark
    const P = r.playerScreen;
    if (P) {
      const vr = visionRadius(sim) * K;
      glowAt(P.X, P.Y - 20, Math.min(vr, 260) * (0.6 + dk * 0.4), [1, 0.92, 0.8], 0.28 + dk * 0.25);
      glowAt(P.X, P.Y - 24, 44, [1, 0.96, 0.9], 0.32);   // close in, so Rook reads against a dark floor
    }
    // everyone in sight catches a little of it too
    for (const e of s.enemies) {
      if (e.dead) continue;
      const fg = W.figs.get(e.id);
      if (fg && fg.seen && fg.at === r.frame) glowAt(fg.X, fg.Y - 24, 36, [1, 0.95, 0.9], 0.18);
    }
    for (const f of flashes) { f.t -= dt; if (f.t > 0) glowAt(f.x - r.cam.x, f.y - r.cam.y, f.r, f.c.map((v) => v / 255), 0.9 * f.k * (f.t / f.max)); }
    for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].t <= 0) flashes.splice(i, 1);
    // what glows in the dark glows on its own: bullets
    for (const b of s.bullets) glowAt(b.x * K - r.cam.x, b.y * K - r.cam.y - GUN_H * PPM * HF, b.owner === 'enemy' ? 22 : 16, hex(boltColour(b)).map((v) => v / 255), 0.45);
    lg.globalCompositeOperation = 'source-over';
  }

  r.draw = (sim, dt, ui = {}) => {
    if (!W || W.L !== sim.level) buildLevel(sim);
    r.time += dt; r.frame++;
    r.touch = Boolean(ui.touch);
    r.pad = ui.pad || null;
    r.kick = Math.max(0, r.kick - dt * 9);
    r.blood = Math.max(0, (r.blood || 0) - dt * 0.45);
    r.hitMarker = Math.max(0, r.hitMarker - dt);
    r.shake = Math.max(0, r.shake - dt * 30);
    if (!ui.cameraUpdated) r.updateCamera(sim, dt);
    stepSystem(sparks, dt);
    stepSystem(dust, dt);
    const s = sim.state;
    if (s.phase === 'ended' && s.player.hp <= 0) r.deathFade = Math.min(1, r.deathFade + dt * 0.5);

    g.imageSmoothingEnabled = false;
    g.fillStyle = '#060508'; g.fillRect(0, 0, buf.width, buf.height);
    // floor
    const cs = CHUNK * TP;
    const cx0 = Math.floor(r.cam.x / cs), cx1 = Math.floor((r.cam.x + buf.width) / cs);
    const cy0 = Math.floor(r.cam.y / cs), cy1 = Math.floor((r.cam.y + buf.height + 80) / cs);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      if (cx < 0 || cy < 0 || cx * CHUNK >= W.L.w || cy * CHUNK >= W.L.h) continue;
      g.drawImage(chunk(cx, cy), Math.round(cx * cs - r.cam.x), Math.round(cy * cs - r.cam.y));
    }
    // blood and oil on the floor
    for (const drops of W.decals) for (const d of drops) {
      const X = Math.round(d.x - r.cam.x), Y = Math.round(d.y - r.cam.y);
      if (X < -10 || Y < -10 || X > buf.width + 10 || Y > buf.height + 10) continue;
      g.fillStyle = d.c; g.fillRect(X - (d.s >> 1), Y - (d.s >> 2), d.s, Math.max(1, d.s >> 1));
    }
    // everything that stands, back to front
    drawList.length = 0;
    collectWorld(sim);
    collectFigures(sim, dt);
    drawList.sort((a, b) => a.y - b.y);
    for (const d of drawList) d.fn();
    // Rook behind a wall still shows, as a shade
    const behind = r.playerScreen && s.phase !== 'ended' ? hiddenByWall(s.player) : null;
    if (behind !== null) {
      // only the part of Rook the wall covers shows, as a shade
      const f = W.figs.get('player');
      if (f) {
        g.save(); g.beginPath(); g.rect(0, behind, buf.width, buf.height); g.clip();
        g.globalAlpha = 0.35; figureAt('rook', f.anim, f.t, f.face, r.playerScreen.X, r.playerScreen.Y, { white: true });
        g.restore();
      }
    }
    drawSigns();
    drawSystem(dust);
    for (const b of s.bullets) drawBullet(b);
    // light, then what shines through it
    drawLight(sim, dt);
    g.globalCompositeOperation = 'multiply';
    g.drawImage(lightC, 0, 0);
    g.globalCompositeOperation = 'source-over';
    drawSystem(sparks);
    // neon halos and lit bullets: additive over the dark
    g.globalCompositeOperation = 'lighter';
    for (const l of W.lights) {
      if (l.kind !== 'neon' && l.kind !== 'glow') continue;
      const X = l.x - r.cam.x, Y = l.y - r.cam.y - l.h * PPM * WALLK;
      if (X < -60 || Y < -60 || X > buf.width + 60 || Y > buf.height + 60) continue;
      const gr = g.createRadialGradient(X, Y, 0, X, Y, 28);
      gr.addColorStop(0, `rgba(${(l.c[0] * 255) | 0},${(l.c[1] * 255) | 0},${(l.c[2] * 255) | 0},0.35)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(X - 28, Y - 28, 56, 56);
    }
    for (const b of s.bullets) drawBullet(b);
    g.globalCompositeOperation = 'source-over';

    // the freight lift: the floor goes dark as the car sinks, and comes up out of the dark on arrival
    if (r.lift) {
      const k = clamp((r.lift.t || 0) / (r.lift.dur || 1), 0, 1);
      g.fillStyle = '#000'; g.globalAlpha = r.lift.phase === 'arrive' ? 1 - k : k; g.fillRect(0, 0, buf.width, buf.height); g.globalAlpha = 1;
    }
    // to the screen, scaled by whole pixels
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, 0, 0, buf.width, buf.height, 0, 0, buf.width * r.zoom * r.view.dpr, buf.height * r.zoom * r.view.dpr);
    hud.setTransform(r.view.dpr, 0, 0, r.view.dpr, 0, 0);
    hud.clearRect(0, 0, r.view.w, r.view.h);
    if (!ui.noHud) drawHUD(r, hud, sim, dt, ui);
  };

  r.resize();
  return r;
}
