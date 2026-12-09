// The third-person view: an over-the-shoulder camera on the 2D sim. The sim's
// plane is the ground (sim x -> world x, sim y -> world z, 32 units = 1 m).
// This module reads the sim and never writes it.
import { TILE as TS, PX, ENEMIES, WEAPONS, GUNS, RELICS, JUMP, SOLID, OPAQUE, BLOCKS_SHOT, ITEMS, ELITES } from '../content.js';
import { castRay, isVisible, visionRadius, nightFactor, darkness, clockTime, CLOCK, PLAYER, haunted, focusPrompt, infraStatus, inBlackout, towerValue, extractTime } from '../sim.js';
import { TOWER } from '../content.js';
import { buildWorld } from './world.js';
import { createActors, LOOKS, drifterLook, lookHeight } from './actors.js';
import { Merger } from './assets.js';
import { registerTints } from './tints.js';
import { createPost } from './post.js';
import { PLACES, placeOf, paintEnvironment } from './places.js';
import { buildWrecks, measureWreck } from './wrecks.js';
import { makeCase } from './cases.js';
import { createGore } from './gore.js';
import { drawHUD, toast } from '../hud.js';

const U = 1 / PX;            // sim units -> metres
const TM = TS / PX;          // metres per tile
const TAU = Math.PI * 2;
const EYE = 1.5;
const GUN_Y = 1.08;
// Two cameras: close over the shoulder, and high above the fight so every shot in the room can be seen.
const CAMERAS = {
  shoulder: { min: -0.34, max: 0.6, start: 0.14, dist: 1, side: 1 },
  high: { min: 0.62, max: 1.18, start: 0.86, dist: 2.25, side: 0.25 },
};
const QUALITY = [
  { dpr: 2, shadows: 2048, fx: 1 },
  { dpr: 1.5, shadows: 1024, fx: 0.7 },
  { dpr: 1, shadows: 0, fx: 0.4 },
];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
/**
 * A critically damped spring toward `target` (Unity's SmoothDamp): reaches it in about `T` seconds with no
 * overshoot, and its velocity is carried from frame to frame, so a target that jumps does not jerk the value.
 * Returns [value, velocity]. dt 0 changes nothing.
 */
function damp(cur, target, vel, T, dt) {
  if (!(dt > 0)) return [cur, vel];
  const w = 2 / T, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const ch = cur - target, tmp = (vel + w * ch) * dt;
  return [target + (ch + tmp) * e, (vel - w * tmp) * e];
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}

export function createRenderer(glCanvas, hudCanvas, assets) {
  const THREE = window.THREE;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const gl = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: !coarse, powerPreference: 'high-performance' });
  gl.outputEncoding = THREE.sRGBEncoding;
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 0.98;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;
  // bloom and grading on the better quality tiers; the cheapest tier renders straight to the screen
  let post = null;
  try { post = createPost(gl); } catch (err) { console.warn('No post-processing', err); }
  const bufSize = new THREE.Vector2();
  registerTints(assets);
  assets.setContext(gl);
  // reflections for the standard materials: the place's painted environment, prefiltered (places.js)
  let pmrem = null, envTex = null, envKey = '';
  function setEnvironment(name) {
    const place = PLACES[name];
    if (!assets.pbr || !place?.env) { scene.environment = null; return; }
    if (envKey === name && envTex) { scene.environment = envTex; return; }
    try {
      pmrem = pmrem || new THREE.PMREMGenerator(gl);
      const src = new THREE.CanvasTexture(paintEnvironment(place.env));
      src.mapping = THREE.EquirectangularReflectionMapping;
      src.encoding = THREE.sRGBEncoding;
      const rt = pmrem.fromEquirectangular(src);
      src.dispose();
      if (envTex) envTex.dispose();
      envTex = rt.texture; envKey = name;
      scene.environment = envTex;
    } catch (err) { console.warn('No environment map', err); scene.environment = null; }
  }
  const actors = createActors(assets);

  const col = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(t, 0, 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);
  const hud = hudCanvas.getContext('2d');
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), pos = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const r = {
    kind: '3d', view: { w: 1, h: 1, dpr: 1 }, insets: { top: 0, right: 0, bottom: 0, left: 0 },
    toasts: [], floaters: [], banner: null, touch: false, keyHints: true, kick: 0, hitMarker: 0, time: 0,
    yaw: 0, pitch: 0.14, camScale: 1, camReady: false, pivot: new THREE.Vector3(), shake: 0, hitDirs: [], marks: new Map(),
    deathFade: 0, quality: coarse ? 1 : 0, frameAvg: 1 / 60, slowT: 0, warmup: 0, world: null, envT: 0, vignette: null,
    sens: 1, shakeOn: true, mapOpen: false, sim: null,
  };

  // ---------------------------------------------------------------- lights and sky
  scene.fog = new THREE.Fog(0xe6d0b2, 45, 150);
  const hemi = new THREE.HemisphereLight(0xbcd4f2, 0x8a6a48, 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e2, 1.2);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const lantern = new THREE.PointLight(0xffc98a, 0, 16, 1.4);
  scene.add(lantern);
  const worldLights = Array.from({ length: 6 }, () => { const l = new THREE.PointLight(0xff9a4a, 0, 12, 1.6); scene.add(l); return l; });
  const flashes = Array.from({ length: 3 }, () => { const l = new THREE.PointLight(0xffd9a0, 0, 9, 1.5); scene.add(l); return { light: l, t: 0 }; });

  const skyGeo = new THREE.SphereGeometry(600, 24, 14);
  const skyColors = new Float32Array(skyGeo.attributes.position.count * 3);
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10;
  scene.add(sky);
  const skyFlat = sky.material;
  // panoramas rendered in Blender (tools/blender/skyline.py): the Spire's inside, and the Hollow
  const panos = new Map();
  const panoFor = (name) => {
    if (!panos.has(name)) {
      const tex = new THREE.TextureLoader().load(`assets/sky/${name}.jpg`, () => { tex.ready = true; }, undefined, () => { tex.failed = true; });
      tex.encoding = THREE.sRGBEncoding;
      tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1;   // seen from inside the sphere
      panos.set(name, { tex, mat: new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }) });
    }
    const p = panos.get(name);
    return p.tex.ready ? p.mat : null;
  };
  const dotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.4, 'rgba(255,255,255,0.55)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(26, 20), new THREE.MeshBasicMaterial({ color: 0xfff0c0, fog: false, depthWrite: false, toneMapped: false }));
  const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(14, 20), new THREE.MeshBasicMaterial({ color: 0xcfd6ee, fog: false, depthWrite: false, toneMapped: false }));
  sunDisc.renderOrder = moonDisc.renderOrder = -9;
  scene.add(sunDisc, moonDisc);
  const stars = (() => {
    const n = 500, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, e = Math.acos(Math.random() * 0.95);
      p[i * 3] = Math.cos(a) * Math.sin(e) * 560; p[i * 3 + 1] = Math.cos(e) * 560; p[i * 3 + 2] = Math.sin(a) * Math.sin(e) * 560;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    pts.renderOrder = -8;
    scene.add(pts);
    return pts;
  })();
  // far mesas: a ring of flat-topped blocks on the horizon
  const mesaMat = new THREE.MeshLambertMaterial({ color: 0x8a5a44 });
  const mesas = (() => {
    const g = new THREE.Group();
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU + rnd() * 0.2, d = 250 + rnd() * 120;
      const w = 40 + rnd() * 90, h = 16 + rnd() * 34, dp = 30 + rnd() * 50;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), mesaMat);
      m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d);
      m.rotation.y = -a + Math.PI / 2 + (rnd() - 0.5) * 0.5;
      g.add(m);
      if (rnd() < 0.5) { const t = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, h * 0.4, dp * 0.6), mesaMat); t.position.set(m.position.x, h + h * 0.2 - 2, m.position.z); t.rotation.y = m.rotation.y; g.add(t); }
    }
    scene.add(g);
    return g;
  })();
  const outerGround = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: col('#c99a6a') }));
  outerGround.position.y = -0.6;
  scene.add(outerGround);

  // ---------------------------------------------------------------- particles
  const VERT = `
    attribute vec3 pcolor; attribute float psize; attribute float palpha;
    uniform float uScale; varying vec3 vColor; varying float vAlpha;
    void main() {
      vColor = pcolor; vAlpha = palpha;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = psize * uScale / max(0.1, -mv.z);
      gl_Position = projectionMatrix * mv;
    }`;
  const FRAG = `
    uniform sampler2D uMap; varying vec3 vColor; varying float vAlpha;
    void main() {
      float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vColor, a);
    }`;
  function makeSystem(capacity, additive) {
    const geo = new THREE.BufferGeometry();
    const P = new Float32Array(capacity * 3), C = new Float32Array(capacity * 3), S = new Float32Array(capacity), A = new Float32Array(capacity);
    const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr(P, 3)); geo.setAttribute('pcolor', attr(C, 3)); geo.setAttribute('psize', attr(S, 1)); geo.setAttribute('palpha', attr(A, 1));
    const mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 400 }, uMap: { value: dotTex } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    scene.add(pts);
    return { pts, geo, P, C, S, A, list: [], capacity };
  }
  const sparks = makeSystem(900, true);
  const dust = makeSystem(600, false);
  const glows = makeSystem(160, true);     // lamp and fire halos, rebuilt per level
  const gore = createGore(THREE, scene);
  /** What a kind of enemy bleeds. */
  const fluidOf = (kind) => (ENEMIES[kind]?.robot ? 'oil' : ENEMIES[kind]?.hollow ? 'ichor' : 'blood');
  /** Sparks for machines: a bright fan thrown back along the shot. */
  const machineSparks = (x, y, z, ang, n) => { for (let i = 0; i < n; i++) { const an = ang + (Math.random() - 0.5) * 2.2, sp = 2 + Math.random() * 6; emit(sparks, { x, y, z, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 4, vz: Math.sin(an) * sp, grav: 14, life: 0.3 + Math.random() * 0.4, size: 0.05, color: i % 4 ? '#ffd58a' : '#9fdcff', drag: 1.5 }); } };
  // ---- weather: rain over the open districts, drifting motes everywhere else (presentation only) ----
  const RAIN_N = 900, MOTE_N = 260, RAIN_BOX = 26, MOTE_BOX = 14;
  const rainPos = new Float32Array(RAIN_N * 6), rainSeed = new Float32Array(RAIN_N * 3);
  for (let i = 0; i < RAIN_N; i++) { rainSeed[i * 3] = Math.random(); rainSeed[i * 3 + 1] = Math.random(); rainSeed[i * 3 + 2] = Math.random(); }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9fb8e8, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 6;
  scene.add(rain);
  const motePos = new Float32Array(MOTE_N * 3), moteSeed = new Float32Array(MOTE_N * 4);
  for (let i = 0; i < MOTE_N * 4; i++) moteSeed[i] = Math.random();
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xffd9b0, size: 0.045, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  motes.frustumCulled = false; motes.visible = false; motes.renderOrder = 6;
  scene.add(motes);
  const wrap = (v, c, half) => c - half + ((((v - (c - half)) % (2 * half)) + 2 * half) % (2 * half));
  // ---- traffic: streams of flying cars in lanes above a district (white coming, red going) ----------
  const CAR_N = 90;
  const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.32, 1.0), new THREE.MeshBasicMaterial({ toneMapped: false, fog: true }), CAR_N);
  carMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAR_N * 3), 3);
  carMesh.frustumCulled = false; carMesh.count = 0; scene.add(carMesh);
  let lanes = null, lanesFor = null;
  const carM = new THREE.Matrix4(), carQ = new THREE.Quaternion(), carP = new THREE.Vector3(), carS = new THREE.Vector3(1, 1, 1), upY = new THREE.Vector3(0, 1, 0);
  function updateTraffic(sim) {
    const L = sim.level;
    if (lanesFor !== L) {
      lanesFor = L; lanes = [];
      if (L.city && L.theme !== 'hollow') {
        let s = ((L.seed || 1) * 2654435761) >>> 0;
        const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
        const W = L.w * TS * U, D = L.h * TS * U;
        for (let k = 0; k < 9; k++) {
          const alongX = k % 2 === 0, y = 16 + rnd() * 22, across = (alongX ? D : W) * (0.1 + rnd() * 0.8);
          const len = (alongX ? W : D) + 160, dir = rnd() < 0.5 ? 1 : -1, speed = 14 + rnd() * 14, n = 6 + Math.floor(rnd() * 5);
          for (let c = 0; c < n; c++) lanes.push({ alongX, y: y + (rnd() - 0.5) * 1.5, across: across + (rnd() - 0.5) * 2, len, dir, speed, off: rnd() * len, col: dir > 0 ? [1, 0.96, 0.88] : [1, 0.22, 0.3] });
        }
        lanes = lanes.slice(0, CAR_N);
      } else if (L.outlook?.length) {
        // Mercy Deck's outer gantry: lanes going past out beyond its rail, some below the deck, some level with it
        let s = 977;
        const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
        for (const o of L.outlook) {
          const alongX = o.dir[0] === 0, D = alongX ? L.w * TS * U : L.h * TS * U;
          for (let k = 0; k < 6; k++) {
            const y = -14 + rnd() * 30, off = 14 + k * 12 + rnd() * 8;
            const across = alongX ? (o.dir[1] < 0 ? o.z0 - off : o.z1 + off) : (o.dir[0] < 0 ? o.x0 - off : o.x1 + off);
            const len = D + 240, dir = k % 2 ? 1 : -1, speed = 10 + rnd() * 14, n = 4 + Math.floor(rnd() * 4);
            for (let c = 0; c < n; c++) lanes.push({ alongX, y: y + (rnd() - 0.5) * 1.5, across: across + (rnd() - 0.5) * 2, len, dir, speed, off: rnd() * len, col: dir > 0 ? [1, 0.96, 0.88] : [1, 0.22, 0.3] });
          }
        }
        lanes = lanes.slice(0, CAR_N);
      }
    }
    carMesh.count = lanes.length;
    if (!lanes.length) return;
    const t = r.time, cc = carMesh.instanceColor.array;
    lanes.forEach((c, i) => {
      const u = ((c.off + t * c.speed) % c.len) - 80;
      const pos = c.dir > 0 ? u : c.len - 160 - u;
      if (c.alongX) carP.set(pos, c.y, c.across); else carP.set(c.across, c.y, pos);
      carQ.setFromAxisAngle(upY, c.alongX ? 0 : Math.PI / 2);
      carM.compose(carP, carQ, carS);
      carMesh.setMatrixAt(i, carM);
      cc[i * 3] = c.col[0] * 1.6; cc[i * 3 + 1] = c.col[1] * 1.6; cc[i * 3 + 2] = c.col[2] * 1.6;
    });
    carMesh.instanceMatrix.needsUpdate = true;
    carMesh.instanceColor.needsUpdate = true;
  }
  function updateWeather(sim) {
    updateTraffic(sim);
    const L = sim.level, raining = Boolean(L.city) && L.theme !== 'hollow' && QUALITY[r.quality].fx >= 0.5;
    const cx = camera.position.x, cz = camera.position.z, t = r.time;
    rain.visible = raining; motes.visible = !raining && QUALITY[r.quality].fx >= 0.5;
    if (raining) {
      // each streak falls 14 m/s with a little wind, wrapped into a box that follows the camera
      for (let i = 0; i < RAIN_N; i++) {
        const sx = rainSeed[i * 3], sz = rainSeed[i * 3 + 2], sy = rainSeed[i * 3 + 1];
        const y = 14 - (((t * 14 + sy * 14) % 14));
        const x = wrap(sx * 400 + t * 1.5, cx, RAIN_BOX), z = wrap(sz * 400 + t * 0.6, cz, RAIN_BOX);
        const o = i * 6;
        rainPos[o] = x; rainPos[o + 1] = y; rainPos[o + 2] = z;
        rainPos[o + 3] = x - 0.05; rainPos[o + 4] = y - 0.55; rainPos[o + 5] = z - 0.02;
      }
      rainGeo.attributes.position.needsUpdate = true;
    } else if (motes.visible) {
      const hollow = L.theme === 'hollow';
      motes.material.color.set(hollow ? 0xbcc8b4 : L.theme === 'deck' ? 0x9fdcff : 0xffd9b0);
      for (let i = 0; i < MOTE_N; i++) {
        const q = moteSeed.subarray(i * 4, i * 4 + 4);
        motePos[i * 3] = wrap(q[0] * 300 + Math.sin(t * 0.3 + q[3] * 6) * 0.8 + t * 0.15, cx, MOTE_BOX);
        motePos[i * 3 + 1] = 0.3 + ((q[1] * 5 + t * 0.08 * (0.5 + q[2])) % 5);
        motePos[i * 3 + 2] = wrap(q[2] * 300 + Math.cos(t * 0.25 + q[0] * 6) * 0.8, cz, MOTE_BOX);
      }
      moteGeo.attributes.position.needsUpdate = true;
    }
  }
  const cTmp = new THREE.Color();
  function emit(sys, p) {
    if (sys.list.length >= sys.capacity * QUALITY[r.quality].fx) sys.list.shift();
    cTmp.set(p.color ?? '#ffffff');
    sys.list.push({ vx: 0, vy: 0, vz: 0, drag: 2, grav: 0, a: 1, size: 0.1, ...p, r: cTmp.r, g: cTmp.g, b: cTmp.b, max: p.life });
  }
  function stepSystem(sys, dt) {
    let n = 0;
    const keep = [];
    for (const q of sys.list) {
      q.life -= dt;
      if (q.life <= 0) continue;
      const k = Math.max(0, 1 - q.drag * dt);
      q.vx *= k; q.vz *= k;
      q.vy = q.vy * k - q.grav * dt;
      q.x += q.vx * dt; q.y = Math.max(0.02, q.y + q.vy * dt); q.z += q.vz * dt;
      const fade = clamp(q.life / q.max, 0, 1);
      sys.P[n * 3] = q.x; sys.P[n * 3 + 1] = q.y; sys.P[n * 3 + 2] = q.z;
      sys.C[n * 3] = q.r; sys.C[n * 3 + 1] = q.g; sys.C[n * 3 + 2] = q.b;
      sys.S[n] = q.size * (q.grow ? 1 + (1 - fade) * q.grow : 1);
      sys.A[n] = q.a * fade;
      n += 1;
      keep.push(q);
    }
    sys.list = keep;
    sys.geo.setDrawRange(0, n);
    for (const k of ['position', 'pcolor', 'psize', 'palpha']) sys.geo.attributes[k].needsUpdate = true;
  }

  // shared bits
  const G = {
    box: new THREE.BoxGeometry(1, 1, 1),
    boxX: new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0),
    sphere: new THREE.SphereGeometry(1, 10, 8),
    ring: new THREE.RingGeometry(0.94, 1, 40).rotateX(-Math.PI / 2),
    disc: new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2),
    stick: new THREE.CylinderGeometry(0.045, 0.045, 0.34, 6),
    coin: new THREE.CylinderGeometry(0.13, 0.13, 0.04, 10),
    crystal: new THREE.OctahedronGeometry(0.3, 0),
  };
  const basic = (hex, opts = {}) => new THREE.MeshBasicMaterial({ color: col(hex), transparent: true, depthWrite: false, toneMapped: false, ...opts });
  // Every shot is a laser bolt: a near-white core inside a coloured glow, both drawn additively.
  const boltMesh = (opacity) => {
    const m = new THREE.InstancedMesh(G.box, new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }), 320);
    m.frustumCulled = false; m.count = 0;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(320 * 3), 3);
    scene.add(m);
    return m;
  };
  const tracers = boltMesh(0.9);    // the glow
  const cores = boltMesh(1.0);      // the core
  const decalMat = new THREE.MeshBasicMaterial({ color: col('#3a120d'), transparent: true, opacity: 0.55, depthWrite: false });
  const echoGunMat = assets.makeMaterial({ transparent: true, opacity: 0.42, depthWrite: false, emissive: new THREE.Color(0.1, 0.3, 0.45) });

  // ---------------------------------------------------------------- the look of the place
  const lerpHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
  const lerpObj = (a, b, t) => {
    if (!a || !b || t <= 0) return a; if (t >= 1) return b;
    const o = {};
    for (const k of Object.keys(a)) {
      const x = a[k], y = b[k] ?? x;
      o[k] = typeof x === 'number' ? lerp(x, y, t) : typeof x === 'string' && x[0] === '#' ? lerpHex(x, y, t) : Array.isArray(x) && typeof x[0] === 'number' ? x.map((v, i) => lerp(v, y[i], t)) : t < 0.5 ? x : y;
    }
    return o;
  };
  /** Wear place `a`, or partway (t) toward `b` (the deck's interiors). */
  function applyPlace(a, b, t) {
    const look = lerpObj(a.look, b.look, t);
    assets.setLook(look);
    assets.setRim(...look.rim);
    if (post) post.setLook(lerpObj(a.grade, b.grade, t), lerpObj(a.haze, b.haze, t));
    r.hazeFog = lerpObj(a.haze, b.haze, t).fog ?? 1;
    r.hazeHex = lerpObj(a.haze, b.haze, t).color;
    setEnvironment(r.place);
  }

  // ---------------------------------------------------------------- world
  function disposeWorld() {
    const W = r.world;
    if (!W) return;
    boltFx.clear();
    scene.remove(W.group);
    W.built.dispose();
    for (const a of W.actors.values()) actors.dispose(a);
    for (const a of W.npcs.values()) actors.dispose(a);
    for (const c of W.corpses) actors.dispose(c.a);
    if (W.player) actors.dispose(W.player);
    if (W.echo) actors.dispose(W.echo);
    if (W.buddy) actors.dispose(W.buddy);
    W.group.traverse((o) => { if (o.userData.own) { o.geometry?.dispose?.(); } });
    gore.clear();
    r.world = null;
  }

  function procMesh(build, opts = {}) {
    const m = new Merger(assets);
    build(m);
    const mesh = new THREE.Mesh(m.build(), opts.material || assets.worldMaterial());
    mesh.userData.own = true;
    mesh.castShadow = opts.shadow !== false;
    return mesh;
  }
  const C = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  function makeProp(it) {
    const g = new THREE.Group();
    g.position.set(it.x * U, 0, it.y * U);
    const o = { group: g, it, lid: null, spin: null, open: 0 };
    if (it.kind === 'cache') {
      // a hard case (cases.js): the tier is its trim stripe and lamp, not its body
      const { body, lid, lamp } = makeCase(THREE, assets, it.tier || 0);
      const inner = new THREE.Group();
      inner.add(body, lid);
      if (lamp) { inner.add(lamp); o.caseLamp = lamp; }
      if (it.armory) { const ring = new THREE.Mesh(G.ring, basic('#ffb43f', { opacity: 0.8, side: THREE.DoubleSide })); ring.scale.setScalar(0.9); ring.position.y = 0.05; g.add(ring); const beam = new THREE.Mesh(G.box, basic('#ffb43f', { opacity: 0.25, blending: THREE.AdditiveBlending })); beam.scale.set(0.16, 18, 0.16); beam.position.y = 9; g.add(beam); o.beam = beam; }
      inner.rotation.y = it.a || 0;
      g.add(inner);
      o.lid = lid;
      // a secret cache: a ring in the colour of what it waits for (amber the power, violet a code or the sync plates)
      if (it.secret) { const lr = new THREE.Mesh(G.ring, basic(it.secret === 'power' ? '#ffb43f' : '#b98cff', { opacity: 0.75, side: THREE.DoubleSide })); lr.scale.setScalar(0.75); lr.position.y = 0.06; g.add(lr); o.lockRing = lr; }
    } else if (it.kind === 'objective') {
      const k = it.item;
      if (k === 'strongbox' || k === 'payroll') {
        const { body, lid, lamp } = makeCase(THREE, assets, k === 'strongbox' ? 2 : 1);
        const inner = new THREE.Group(); inner.add(body, lid); if (lamp) inner.add(lamp); inner.scale.setScalar(1.3); inner.rotation.y = 0.5; g.add(inner);
      } else if (k === 'satchel') {
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.5, 0.34, 0.24, 0.3, C('#8a5a36'), C('#5c3e2a')); m.addBox(0, 0.3, 0.02, 0.52, 0.1, 0.27, 0.3, C('#6e4a30')); m.addBox(0.02, 0.14, 0.13, 0.1, 0.1, 0.03, 0.3, C('#d9a83a')); }));
      } else if (k === 'ledger') {
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.8, 0.85, 0.6, 0, C('#6e4a30'), C('#4a3220')); m.addBox(0, 0.85, 0, 0.42, 0.08, 0.3, 0.3, C('#8e3428'), C('#6a2219')); m.addBox(0, 0.93, 0, 0.36, 0.01, 0.26, 0.3, C('#ece2c8')); }));
      } else if (k === 'medicine') {
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.6, 0.42, 0.44, 0.2, C('#ece6d8'), C('#c4bcaa')); m.addBox(0, 0.43, 0, 0.36, 0.01, 0.1, 0.2, C('#b5483a')); m.addBox(0, 0.43, 0, 0.1, 0.012, 0.36, 0.2, C('#b5483a')); }));
      } else if (k === 'stake') {
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.1, 1.5, 0.1, 0, C('#a9794b'), C('#5c3e2a')); m.addBox(0.2, 1.1, 0, 0.36, 0.26, 0.03, 0, C('#b5483a'), C('#8e3428')); }));
      } else if (k === 'relay') {
        // a signal mast: tripod, pole, dish and a lit core
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.9, 0.3, 0.9, 0.4, C('#4a4f5a'), C('#2e323a')); m.addBox(0, 0.3, 0, 0.16, 3.4, 0.16, 0, C('#8a8f9a'), C('#5a5f6a')); m.addBox(0, 2.6, 0.22, 0.9, 0.6, 0.06, 0, C('#b9bec8'), C('#7a808c')); m.addBox(0, 3.7, 0, 0.5, 0.08, 0.5, 0.78, C('#5a5f6a')); m.addBox(0, 1.2, 0, 0.42, 0.5, 0.42, 0.78, C('#3a3f4a')); }));
        const lamp = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#6fd6ff'), toneMapped: false }));
        lamp.scale.set(0.5, 0.6, 0.5); lamp.position.y = 4.1; g.add(lamp); o.spin = lamp; o.lamp = lamp;
      } else if (k === 'core') {
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.7, 0.18, 0.5, 0.3, C('#5a5f6a'), C('#3a3f4a')); m.addBox(0.1, 0.18, 0, 0.3, 0.22, 0.3, 0.3, C('#7a808c')); }));
        const lamp = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#ffb45a'), toneMapped: false }));
        lamp.scale.set(0.42, 0.42, 0.42); lamp.position.y = 0.75; g.add(lamp); o.spin = lamp;
      } else if (k === 'borekey') {
        const mesh = procMesh((m) => { m.addBox(0, 0, 0, 0.12, 0.5, 0.12, 0, C('#2e2e36')); m.addBox(0, 0.5, 0, 0.34, 0.12, 0.12, 0, C('#3a3a46')); for (const dx of [-0.11, 0, 0.11]) m.addBox(dx, 0.62, 0, 0.07, 0.2, 0.08, 0, C('#2e2e36')); }, { shadow: false });
        mesh.position.y = 0.95;
        g.add(mesh);
        o.spin = mesh;
      } else if (k === 'shard') {
        const mesh = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#b9a8ff'), toneMapped: false }));
        mesh.scale.set(1, 1.9, 1);
        mesh.position.y = 1.55;
        g.add(mesh);
        o.spin = mesh;
      }
    } else if (it.kind === 'infra') {
      // the tower's own systems, each from kit parts with a coloured lamp: amber plant, cyan terminal, green chute
      const lampCol = it.sys === 'chute' ? '#5dff9a' : it.sys === 'terminal' || it.sys === 'records' || it.sys === 'conduit' ? '#3fe0ff' : it.sys === 'relay' ? '#6fd6ff' : it.sys === 'node' || it.sys === 'corrupt' || it.sys === 'sync' ? '#b98cff' : it.sys === 'beacon' ? '#ff5a3a' : '#ffb43f';
      const add = (m, sc = 1, t = 'street') => { const x = assets.mesh(m, t); x.scale.multiplyScalar(sc); x.castShadow = true; g.add(x); return x; };
      if (it.sys === 'relay') add('cyber/antenna-1', 1.2);
      else if (it.sys === 'generator') add('cyber/tank', 0.9);
      else if (it.sys === 'fabricator') add('station/container-tall', 0.8, 'freight');
      else if (it.sys === 'hatch') { const h = procMesh((m) => { m.addBox(0, 0, 0, 1.3, 0.12, 1.3, 0.1, C('#3a3f4a'), C('#22262e')); m.addBox(0, 0.12, 0, 1.0, 0.04, 1.0, 0.2, C('#c9a23a'), C('#8a6e28')); }); g.add(h); }
      else if (it.sys === 'terminal') add('cyber/computer-large', 0.7);
      else if (it.sys === 'chute') add('station/container-flat-open', 0.75, 'freight');
      else if (it.sys === 'junction') {
        // a breaker cabinet with a hazard band and a throw lever
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.95, 1.7, 0.55, 0.1, C('#4a4f5a'), C('#2a2e36')); m.addBox(0, 1.25, 0.28, 0.8, 0.12, 0.02, 0, C('#d9a83a')); m.addBox(0, 0.4, 0.28, 0.5, 0.5, 0.02, 0, C('#1a1d24')); }));
        const lv = add('cyber/lever', 0.9); lv.position.set(0.7, 0, 0);
      } else if (it.sys === 'beacon') {
        // the Saints' flare beacon: a short mast on a drum, a red flare pot on top
        add('cyber/antenna-1', 0.75);
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.8, 0.5, 0.8, 0.3, C('#5a2a26'), C('#2e1a18')); m.addBox(0, 0.5, 0, 0.9, 0.06, 0.9, 0, C('#ff3fa4')); }));
        const pot = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#ff5a3a'), toneMapped: false }));
        pot.scale.set(0.35, 0.45, 0.35); pot.position.y = 2.7; g.add(pot); o.spin = pot;
      } else if (it.sys === 'conduit') {
        // a power conduit: a breaker cabinet with a lit cyan core and cables into the floor
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.8, 2.1, 0.6, 0.1, C('#2e3446'), C('#151926')); m.addBox(0, 0, 0.45, 0.3, 0.12, 0.6, 0, C('#1a1d24')); m.addBox(0, 0, -0.45, 0.3, 0.12, 0.6, 0, C('#1a1d24')); }));
        const core = new THREE.Mesh(G.box, basic('#3fe0ff', { opacity: 0.95 }));
        core.scale.set(0.5, 1.2, 0.04); core.position.set(0, 0.5, 0.31); g.add(core); o.core = core;
      } else if (it.sys === 'node') {
        // a Hollow node: a violet growth, pulsing, on a root of black matter
        g.add(procMesh((m) => { m.addBox(0, 0, 0, 0.9, 0.3, 0.9, 0.6, C('#2a1e3a'), C('#120c1c')); m.addBox(0.1, 0.3, -0.05, 0.4, 0.5, 0.45, 0.6, C('#3a2a52'), C('#1a1426')); }));
        const gem = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#b98cff'), toneMapped: false }));
        gem.scale.set(0.55, 1.1, 0.55); gem.position.y = 1.3; g.add(gem); o.spin = gem;
      } else if (it.sys === 'records') add('cyber/computer', 0.8);
      else if (it.sys === 'corrupt') {
        // a terminal the Hollow got into: a violet screen that will not hold still
        add('cyber/computer-large', 0.7);
        const scr = new THREE.Mesh(G.box, basic('#b98cff', { opacity: 0.85 })); scr.scale.set(0.7, 0.45, 0.04); scr.position.set(0, 1.3, 0.36); g.add(scr); o.screen = scr;
      } else if (it.sys === 'sync') {
        // two floor plates, one circuit; the second sits where it.bx, it.by is
        const dx = (it.bx - it.x) * U, dz = (it.by - it.y) * U;
        const plate = (x, z) => procMesh((m) => { m.addBox(x, 0, z, 1.1, 0.07, 1.1, 0, C('#2e3240'), C('#1c1f28')); m.addBox(x, 0.07, z, 0.8, 0.02, 0.8, 0, C('#5a4a7a'), C('#3a2e52')); }, { shadow: false });
        g.add(plate(0, 0), plate(dx, dz));
        const ringB = new THREE.Mesh(G.ring, basic(lampCol, { opacity: 0.6, side: THREE.DoubleSide })); ringB.position.set(dx, 0.05, dz); g.add(ringB); o.ringB = ringB;
        const wire = new THREE.Mesh(G.box, basic(lampCol, { opacity: 0.35 })); wire.scale.set(Math.hypot(dx, dz), 0.02, 0.05); wire.position.set(dx / 2, 0.03, dz / 2); wire.rotation.y = -Math.atan2(dz, dx); g.add(wire); o.wire = wire;
      } else if (it.sys === 'shortcut') {
        // a sealed shortcut (SHORTCUTS): a service door frame with a striped shutter that rolls up when it opens,
        // over a floor hatch; the tower's colours on the lintel lamp say what it takes
        g.add(procMesh((m) => {
          m.addBox(0, 0, 0, 1.9, 0.1, 1.5, 0.1, C('#3a3f4a'), C('#22262e'));
          m.addBox(0, 0.1, 0.1, 1.3, 0.04, 1.0, 0.2, C('#2a2e36'), C('#1a1d24'));
          for (const x of [-0.85, 0.85]) m.addBox(x, 0, -0.55, 0.2, 2.5, 0.3, 0.1, C('#4a4f5a'), C('#2e323a'));
          m.addBox(0, 2.5, -0.55, 1.9, 0.3, 0.32, 0.1, C('#4a4f5a'), C('#2e323a'));
          for (let k = 0; k < 6; k++) m.addBox(-0.6 + k * 0.24, 2.55, -0.38, 0.12, 0.18, 0.02, 0, C(k % 2 ? '#1a1d24' : '#ffb43f'));
        }));
        const shutter = procMesh((m) => { for (let k = 0; k < 8; k++) m.addBox(0, k * 0.3, 0, 1.5, 0.28, 0.08, 0, C(k % 2 ? '#5a5f6a' : '#4a4f5a'), C('#2e323a')); m.addBox(0, 1.1, 0.05, 1.5, 0.14, 0.02, 0, C('#ffb43f')); }, { shadow: false });
        shutter.position.set(0, 0.05, -0.55); g.add(shutter); o.shutter = shutter; o.shutterY = 0;
      } else if (it.sys === 'checkpoint') {
        // a gate terminal and its barrier arm, striped
        add('cyber/computer', 0.8);
        g.add(procMesh((m) => { m.addBox(0.75, 0, 0, 0.22, 1.05, 0.22, 0, C('#3a3f4a')); for (let k = 0; k < 5; k++) m.addBox(1.05 + k * 0.4, 0.95, 0, 0.4, 0.1, 0.1, 0, C(k % 2 ? '#1a1d24' : '#ffb43f')); }));
      }
      const lamp = new THREE.Mesh(G.box, basic(lampCol, { opacity: 0.95 }));
      lamp.scale.set(0.3, 0.08, 0.3); lamp.position.y = it.sys === 'hatch' || it.sys === 'sync' ? 0.3 : it.sys === 'relay' ? 3.2 : it.sys === 'shortcut' ? 2.85 : it.sys === 'checkpoint' ? 1.75 : it.sys === 'conduit' ? 2.2 : 2.0; g.add(lamp);
      const ring = new THREE.Mesh(G.ring, basic(lampCol, { opacity: 0.6, side: THREE.DoubleSide })); ring.scale.setScalar(1.0); ring.position.y = 0.05; g.add(ring);
      o.lamp = lamp; o.ring = ring;
    } else if (it.kind === 'uplink') {
      // a street terminal with a pink screen: the black market
      const t = assets.mesh('cyber/computer', 'street'); t.castShadow = true; g.add(t);
      const scr = new THREE.Mesh(G.box, basic('#ff3fa4', { opacity: 0.9 }));
      scr.scale.set(0.55, 0.4, 0.04); scr.position.set(0, 1.45, 0.42); g.add(scr);
      const ring = new THREE.Mesh(G.ring, basic('#ff3fa4', { opacity: 0.7, side: THREE.DoubleSide })); ring.scale.setScalar(1.1); ring.position.y = 0.05; g.add(ring);
      o.lamp = scr;
    } else if (it.kind === 'log') {
      // a data spike in the floor, glowing gold
      const spike = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#ffd23f'), toneMapped: false }));
      spike.scale.set(0.35, 0.8, 0.35); spike.position.y = 0.9; g.add(spike); o.spin = spike;
      const ring = new THREE.Mesh(G.ring, basic('#ffd23f', { opacity: 0.7, side: THREE.DoubleSide })); ring.scale.setScalar(0.6); ring.position.y = 0.05; g.add(ring);
    } else if (it.kind === 'gun' || it.kind === 'relic' || it.kind === 'ware') {
      const tier = it.gun ? GUNS[it.gun].tier || 1 : it.relic ? RELICS[it.relic].tier : 1;
      const glow = it.heal ? '#ff6a6a' : ['', '#e8dcc0', '#7fe0ff', '#ff9af0'][tier];
      const ring = new THREE.Mesh(G.ring, basic(glow, { opacity: 0.7, side: THREE.DoubleSide }));
      ring.scale.setScalar(0.55); ring.position.y = 0.05; g.add(ring);
      let item;
      if (it.gun) {
        item = assets.mesh(GUNS[it.gun].gunModel);
        item.scale.setScalar(GUNS[it.gun].gunModel.startsWith('gun/') ? 0.8 : 1.25);
      } else if (it.relic) {
        item = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col(glow), toneMapped: false }));
        item.scale.set(0.5, 0.7, 0.5);
      } else {
        item = procMesh((m) => { m.addBox(0, -0.16, 0, 0.42, 0.32, 0.3, 0, C('#ece6d8'), C('#c4bcaa')); m.addBox(0, 0.17, 0, 0.3, 0.012, 0.09, 0, C('#d0403a')); m.addBox(0, 0.17, 0, 0.09, 0.013, 0.3, 0, C('#d0403a')); });
      }
      item.position.y = 0.95;
      g.add(item);
      o.spin = item; o.ring = ring; o.glow = glow;
    } else if (it.kind === 'exit') {
      const ring = new THREE.Mesh(G.ring, basic('#a9c98f', { opacity: 0.5, side: THREE.DoubleSide }));
      ring.scale.setScalar(PLAYER.extractRadius * U);
      ring.position.y = 0.05;
      g.add(ring);
      const fill = new THREE.Mesh(G.disc, basic('#a9c98f', { opacity: 0.0, side: THREE.DoubleSide }));
      fill.position.y = 0.04;
      g.add(fill);
      o.ring = ring; o.fill = fill;
    } else return null;
    return o;
  }

  function buildLevel(sim) {
    disposeWorld();
    const L = sim.level;
    const built = buildWorld(assets, L, { seed: (L.seed || 1) & 0xffff, light: PLACES[placeOf(L)].light, place: placeOf(L) });
    // the place's look (places.js): grade, haze, surfaces, light; the level's light grid
    r.place = placeOf(L); r.interior = null; r.indoor = 0; r.placeMix = 0;
    applyPlace(PLACES[r.place], PLACES[r.place], 0);
    assets.setGrid(built.grid);
    const group = new THREE.Group();
    group.add(built.group);
    // wrecked machines and the fallen, posed from the cast and baked static (wrecks.js)
    try { const wr = buildWrecks(THREE, assets, actors, L); if (wr) { group.add(wr); r.wreckSpots = wr.userData.spots; } else r.wreckSpots = []; } catch (err) { console.warn('No wrecks', err); }
    scene.add(group);
    const W = {
      built, group, level: L, actors: new Map(), npcs: new Map(), corpses: [], props: new Map(), pickups: new Map(), bombs: new Map(),
      telegraphs: new Map(), targets: new Map(), player: null, echo: null, decals: [], decalNext: 0, fires: [],
      haze: L.haze || [],   // smoke in the deck's bars and back rooms (town.js furnish)
      // steam: vents and AC units breathe in the city and the works (presentation only)
      vents: (L.city || /^(works|foundry|deck)$/.test(L.theme)) ? L.pieces.filter((p) => /vent|\/ac|hopper|pipe/.test(p.m)).slice(0, 40).map((p) => ({ x: p.x, y: (p.y || 0) + 0.4, z: p.z })) : [],
    };
    for (let i = 0; i < 24; i++) {
      const d = new THREE.Mesh(G.disc, decalMat);
      d.visible = false;
      group.add(d);
      W.decals.push(d);
    }
    for (const it of sim.state.interactables) {
      const pr = makeProp(it);
      if (pr) { group.add(pr.group); W.props.set(it.id, pr); }
    }
    // halos for every lamp, fire and window
    glows.list = [];
    W.glowSrc = L.lights.map((l) => ({ x: l.x, y: l.y, z: l.z, c: l.c, r: l.r, kind: l.kind }));
    W.fires = L.lights.filter((l) => l.kind === 'fire');
    r.world = W;
  }

  function ensurePlayer(sim) {
    const W = r.world, s = sim.state;
    const ch = s.config.character;
    const key = `${ch.look}|${ch.gear.join(',')}|${ch.trait || ''}`;
    if (!W.player || W.player.key !== key) {
      if (W.player) actors.dispose(W.player);
      W.player = actors.make(drifterLook(ch.look ?? 0, ch.gear, ch.trait || null), { player: true });
      W.player.key = key;
      W.group.add(W.player.root);
    }
    return W.player;
  }

  // ---------------------------------------------------------------- telegraphs
  function telegraph(e, key, build) {
    const W = r.world;
    let t = W.telegraphs.get(key);
    if (!t) { t = build(); W.group.add(t.group); W.telegraphs.set(key, t); }
    t.seen = true;
    t.group.visible = true;
    t.group.position.set(e.x * U, 0, e.y * U);
    return t;
  }
  function updateTelegraphs(sim) {
    const W = r.world;
    for (const t of W.telegraphs.values()) t.seen = false;
    for (const e of sim.state.enemies) {
      if (e.dead) continue;
      if (e.state === 'flare') {
        const t = telegraph(e, `${e.id}:flare`, () => {
          const group = new THREE.Group();
          const ball = new THREE.Mesh(G.sphere, basic('#ff5a3a', { depthWrite: true }));
          group.add(ball);
          return { group, ball };
        });
        const prog = clamp(1 - e.atk.t / 1.3, 0, 1);
        t.ball.position.set(Math.cos(e.facing) * 0.3, 2.2 + prog * 0.4, Math.sin(e.facing) * 0.3);
        t.ball.scale.setScalar(0.07 + prog * 0.14);
        continue;
      }
      if (e.atk.phase !== 'windup') continue;
      const kind = e.atk.w || WEAPONS[ENEMIES[e.kind].weapon]?.kind;
      const w = kind === 'claw' ? WEAPONS.claw : ENEMIES[e.kind].boss ? { shotgun: { range: 300, spread: 0.3, windup: 0.62 }, charge: { range: 420, windup: 0.8 }, dynamite: { windup: 0.7 } }[kind] : WEAPONS[ENEMIES[e.kind].weapon];
      if (!w || kind === 'dynamite') continue;
      const prog = clamp(1 - e.atk.t / w.windup, 0, 1);
      if (kind === 'shotgun') {
        const t = telegraph(e, `${e.id}:cone`, () => {
          const group = new THREE.Group();
          const geo = new THREE.CircleGeometry(w.range * U * 1.05, 18, -(w.spread + 0.04), 2 * (w.spread + 0.04)).rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(geo, basic('#e2735c', { side: THREE.DoubleSide }));
          mesh.position.y = 0.06;
          mesh.userData.own = true;
          group.add(mesh);
          return { group, mesh, geo };
        });
        t.group.rotation.y = -e.atk.angle;
        t.mesh.material.opacity = 0.14 + prog * 0.34;
      } else if (kind === 'claw') {
        const t = telegraph(e, `${e.id}:claw`, () => {
          const group = new THREE.Group();
          const geo = new THREE.RingGeometry(w.reach * U * 0.6, w.reach * U * 1.25, 16, 1, -w.arc, 2 * w.arc).rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(geo, basic(ENEMIES[e.kind].ai === 'swarm' ? '#c9bfff' : '#e2735c', { side: THREE.DoubleSide }));
          mesh.position.y = 0.07;
          group.add(mesh);
          return { group, mesh, geo };
        });
        t.group.rotation.y = -e.atk.angle;
        t.mesh.material.opacity = 0.25 + prog * 0.6;
      } else {
        const charge = kind === 'charge';
        const t = telegraph(e, `${e.id}:line`, () => {
          const group = new THREE.Group();
          const mesh = new THREE.Mesh(G.boxX, basic('#ff5a3c'));
          group.add(mesh);
          return { group, mesh };
        });
        const locked = e.atk.t <= (w.lock ?? 0.12);
        const len = castRay(sim, e.x, e.y, Math.cos(e.atk.angle), Math.sin(e.atk.angle), charge ? 260 : w.range, BLOCKS_SHOT) * U;
        t.group.rotation.y = -e.atk.angle;
        const thick = charge ? 0.7 : locked ? 0.05 : 0.025;
        const ma = charge ? null : r.world.actors.get(e.id);
        t.mesh.position.y = charge ? 0.06 : ma && ma.gun ? actors.muzzle(ma, muzzleV).y : lookHeight(LOOKS[ENEMIES[e.kind].look] || LOOKS.bandit) * 0.6;
        t.mesh.scale.set(Math.max(0.1, len), charge ? 0.02 : thick, thick);
        t.mesh.material.opacity = charge ? 0.2 + prog * 0.4 : locked ? 0.95 : 0.3 + prog * 0.4;
      }
    }
    for (const [key, t] of W.telegraphs) {
      if (t.seen) continue;
      t.group.visible = false;
      const id = Number(key.split(':')[0]);
      if (!sim.state.enemies.some((e) => e.id === id)) {
        W.group.remove(t.group);
        t.geo?.dispose();
        for (const o of [t.mesh, t.ball]) o?.material.dispose();
        W.telegraphs.delete(key);
      }
    }
  }

  // ---------------------------------------------------------------- camera and aim
  function cameraBasis() {
    const cy = Math.cos(r.yaw), sy = Math.sin(r.yaw), cp = Math.cos(r.pitch), sp = Math.sin(r.pitch);
    return { fx: cy * cp, fy: -sp, fz: sy * cp, rx: -sy, rz: cy };
  }
  r.look = (dYaw, dPitch) => {
    r.yaw += dYaw;
    if (r.yaw > Math.PI) r.yaw -= TAU;
    if (r.yaw < -Math.PI) r.yaw += TAU;
    const cam = CAMERAS[r.camMode] || CAMERAS.shoulder;
    r.pitch = clamp(r.pitch + dPitch, cam.min, cam.max);
  };
  /** Move axes (forward/right, -1..1) to a world-space move vector for the sim. */
  r.moveToWorld = (fwd, right) => {
    const cy = Math.cos(r.yaw), sy = Math.sin(r.yaw);
    return { mx: fwd * cy - right * sy, my: fwd * sy + right * cy };
  };
  /**
   * The shoulder camera. Called twice a frame by main: with dt 0 before the sim steps (only the new look
   * direction, so the aim ray is this frame's), then with the frame's dt once Rook's drawn position is
   * interpolated. Everything that eases is a critically damped spring on real dt (`damp`), so it behaves the same
   * at any refresh rate and never starts or stops moving in one frame. The pivot itself is not smoothed: it rides
   * the interpolated Rook exactly, so aiming never lags.
   */
  /** A figure drawn between the last two fixed steps (main fills `r.prevFig` and `r.figAlpha`); a jump is not smoothed. */
  const figAt = (key, x, y) => {
    const pv = r.prevFig?.get(key);
    if (!pv || Math.abs(x - pv[0]) + Math.abs(y - pv[1]) > 60) return [x, y];
    const a = r.figAlpha ?? 1;
    return [pv[0] + (x - pv[0]) * a, pv[1] + (y - pv[1]) * a];
  };
  const cs = r.camState = { side: undefined, sideV: 0, scale: 1, scaleV: 0, dist: 1, distV: 0, indoor: 0, indoorV: 0, hold: 0 };
  r.updateCamera = (sim, dt) => {
    const cam = CAMERAS[r.camMode] || CAMERAS.shoulder;
    const pl = sim.state.player;
    const p = r.playerPos || pl;
    const px = p.x * U, pz = p.y * U;
    r.pivot.set(px, EYE, pz);
    r.camReady = true;
    const b = cameraBasis();
    // where Rook will be in a moment: walls are felt a little before they arrive, so nothing has to snap
    const lead = 0.18, ax = (p.x + (pl.vx || 0) * lead) * U, az = (p.y + (pl.vy || 0) * lead) * U;
    r.camDist = r.camDist === undefined ? cam.dist : lerp(r.camDist, cam.dist, 1 - Math.exp(-dt * 6));
    // inside the deck's rooms (8 m deep, low ceilings) the camera comes in closer and rises less, rather than
    // craning over the partition and looking down into the room
    [cs.indoor, cs.indoorV] = damp(cs.indoor, r.camMode === 'high' ? 0 : r.indoor || 0, cs.indoorV, 0.35, dt);
    r.indoorK = clamp(cs.indoor, 0, 1);
    // sprinting pulls the camera back a touch: eased, not switched
    [cs.dist, cs.distV] = damp(cs.dist, pl.sprinting ? 1.07 : 1, cs.distV, 0.3, dt);
    const dist = (r.view.w < r.view.h ? 5.4 : 4.9) * cs.dist * r.camDist * lerp(1, 0.7, r.indoorK);
    const dx = -b.fx * dist, dz = -b.fz * dist;
    const hd = Math.hypot(dx, dz) || 1, ux = dx / hd, uz = dz / hd;
    const reach = (hd + 0.4) / U;
    const ray = (x, z) => castRay(sim, x / U, z / U, ux, uz, reach, OPAQUE) * U;
    // Shoulder offset, shortened if a wall is right beside the drifter (now, or a step ahead), and slid in toward
    // Rook when the line back from that shoulder would cross a pillar or a door frame: the camera looks past it
    // instead of diving in to the back of Rook's head.
    const sideNow = castRay(sim, px / U, pz / U, b.rx, b.rz, 1.2 / U, OPAQUE) * U;
    const sideAhead = castRay(sim, ax / U, az / U, b.rx, b.rz, 1.2 / U, OPAQUE) * U;
    let sideWant = Math.min(0.92, Math.max(0, Math.min(sideNow, sideAhead) - 0.22));
    if (r.camMode !== 'high') {
      let best = sideWant, bestFree = -1;
      for (const k of [1, 0.66, 0.33, 0]) {
        const c = sideWant * k;
        // the same thick probe the pull-in uses below (the outer ray, and from a step ahead)
        const o = c + clamp(sideNow - c - 0.08, 0, 0.15);
        const f = Math.min(ray(px + b.rx * c, pz + b.rz * c), ray(px + b.rx * o, pz + b.rz * o), ray(ax + b.rx * c, az + b.rz * c));
        if (f >= hd + 0.3) { best = c; bestFree = f; break; }
        if (f > bestFree + 0.25) { best = c; bestFree = f; }
      }
      sideWant = best;
    }
    if (cs.side === undefined || r.camCut) { cs.side = sideWant; cs.sideV = 0; }
    [cs.side, cs.sideV] = damp(cs.side, sideWant, cs.sideV, sideWant < cs.side ? 0.1 : 0.35, dt);
    // the one hard limit: never through the wall that is beside Rook right now
    const side = clamp(cs.side, 0, Math.max(0, sideNow - 0.12)) * cam.side;
    const sx = r.pivot.x + b.rx * side, sz = r.pivot.z + b.rz * side;
    // Walls behind: a thick probe (rays either side of the shoulder line, and one from a step ahead) so a ray
    // grazing a corner does not flick the camera in and out. The outer ray stays inside the gap the shoulder
    // offset left to the wall beside Rook, or every wall walked along would count as one behind.
    const freeNow = ray(sx, sz);
    const outer = clamp(sideNow - side - 0.08, 0, 0.15), inner = Math.min(0.15, side);
    const free = Math.min(freeNow, ray(sx + b.rx * outer, sz + b.rz * outer), ray(sx - b.rx * inner, sz - b.rz * inner), ray(ax + b.rx * side, az + b.rz * side));
    // the high camera looks over walls, so nothing squeezes it
    const fit = (f) => (f < hd + 0.3 ? clamp((f - 0.3) / hd, 0.08, 1) : 1);
    const want = r.camMode === 'high' ? 1 : fit(free);
    // pull in fast; ease back out slowly, and only once the way has stayed clear for a moment (hysteresis)
    if (want < cs.scale - 0.02) cs.hold = 0.3; else cs.hold = Math.max(0, cs.hold - dt);
    const target = want < cs.scale || cs.hold <= 0 ? want : cs.scale;
    if (r.camCut) { cs.scale = want; cs.scaleV = 0; }
    [cs.scale, cs.scaleV] = damp(cs.scale, target, cs.scaleV, target < cs.scale ? 0.09 : 0.45, dt);
    // the one hard limit: never behind the wall that is there right now
    r.camScale = r.camMode === 'high' ? cs.scale : Math.min(cs.scale, freeNow < hd + 0.1 ? clamp((freeNow - 0.1) / hd, 0.08, 1) : 1);
    r.camCut = false;
    // Squeezed by a wall: rise over it and tip down toward the drifter (roofs hide while you are inside).
    const crane = (1 - r.camScale) * 2.2 * lerp(1, 0.3, r.indoorK);
    const shake = reduced || !r.shakeOn ? 0 : r.shake * 0.012;
    camera.position.set(
      sx + dx * r.camScale + (Math.random() - 0.5) * shake,
      EYE + 0.62 - b.fy * dist * r.camScale + crane + (Math.random() - 0.5) * shake,
      sz + dz * r.camScale + (Math.random() - 0.5) * shake,
    );
    camera.lookAt(camera.position.x + b.fx, camera.position.y + b.fy - crane * 0.42, camera.position.z + b.fz);
    camera.updateMatrixWorld();
  };

  /** Title screen: a slow drift down Main Street instead of the shoulder camera. */
  // ---- the freight lift: a car that carries Rook down out of one level and into the next ----------
  // `r.lift` is set by main: { phase: 'depart' | 'arrive', t, dur, x, z } (metres). Presentation only.
  let liftCar = null;
  function buildLiftCar() {
    const g = new THREE.Group();
    const steel = new THREE.MeshLambertMaterial({ color: col('#2a2d40') }), dark = new THREE.MeshLambertMaterial({ color: col('#14151f') });
    const gold = basic('#ffd23f', { opacity: 1 }), cyan = basic('#3fe0ff', { opacity: 1 });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.75, 0.22, 24), steel); floor.position.y = -0.11; g.add(floor);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.68, 0.04, 6, 32), gold); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; g.add(rim);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.18, 24, 1, true), dark); roof.position.y = 3.2; g.add(roof);
    const roofRim = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.035, 6, 32), cyan); roofRim.rotation.x = Math.PI / 2; roofRim.position.y = 3.12; g.add(roofRim);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.05, 16), basic('#fff0d8', { opacity: 1 })); lamp.position.y = 3.1; g.add(lamp);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + Math.PI / 4;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.14), steel); post.position.set(Math.cos(a) * 1.62, 1.6, Math.sin(a) * 1.62); g.add(post);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.9, 0.04), gold); strip.position.set(Math.cos(a) * 1.7, 1.6, Math.sin(a) * 1.7); g.add(strip);
    }
    // the gate: bars of light around the car, which rise before it moves and drop when it lands
    const gate = new THREE.Group();
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * TAU;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 2.4, 0.025), basic('#ffb43f', { opacity: 0.6, blending: THREE.AdditiveBlending }));
      bar.position.set(Math.cos(a) * 1.64, 1.2, Math.sin(a) * 1.64); gate.add(bar);
    }
    g.add(gate); g.userData.gate = gate;
    // the cables it hangs from, up into the dark
    for (const dx of [-0.5, 0.5]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.05, 60, 0.05), dark); c.position.set(dx, 33, 0); g.add(c); }
    const light = new THREE.PointLight(col('#ffe2c0'), 3.2, 10, 2); light.position.y = 2.6; g.add(light);
    return g;
  }
  const easeIn = (k) => k * k * k, easeOut = (k) => 1 - (1 - k) ** 3;
  /** Advance the lift and point the camera at it. Call instead of updateCamera while a lift is moving. */
  r.liftCam = (sim, dt) => {
    const L = r.lift;
    if (!L) return;
    L.t += dt;
    const k = Math.min(1, L.t / L.dur);
    // depart: the gate rises (first 30%), then the car sinks; arrive: the car comes down, then the gate drops
    let y, gateUp;
    if (L.phase === 'depart') { const m = Math.max(0, (k - 0.3) / 0.7); y = -7.5 * easeIn(m); gateUp = Math.min(1, k / 0.3); }
    else if (L.phase === 'up') { const m = Math.max(0, (k - 0.3) / 0.7); y = 9 * easeIn(m); gateUp = Math.min(1, k / 0.3); }
    else { const m = Math.min(1, k / 0.78); y = 7.5 * (1 - easeOut(m)); gateUp = 1 - Math.max(0, (k - 0.82) / 0.18); }
    L.y = y;
    if (!liftCar) liftCar = buildLiftCar();
    if (liftCar.parent !== scene) scene.add(liftCar);
    liftCar.position.set(L.x, y, L.z);
    liftCar.userData.gate.scale.y = Math.max(0.01, gateUp);
    liftCar.userData.gate.position.y = -1.2 * (1 - gateUp);
    // a fixed camera to one side: on departure it stays on the deck and watches the car go down
    const side = L.phase === 'depart' ? { dx: 5.2, dy: 3.4, dz: 4.2 } : { dx: 4.6, dy: 2.1, dz: 4.8 };
    camera.position.set(L.x + side.dx, side.dy, L.z + side.dz);
    camera.lookAt(L.x, L.phase === 'depart' ? Math.max(-1.5, y + 1.0) : L.phase === 'up' ? Math.min(5, y + 1.3) : y + 1.3, L.z);
    camera.updateMatrixWorld();
    r.camReady = false;
    if (L.phase === 'depart' && k > 0.3 && Math.random() < 0.5) emit(sparks, { x: L.x + (Math.random() - 0.5) * 3.4, y: 0.05, z: L.z + (Math.random() - 0.5) * 3.4, vy: 1.5, life: 0.4, size: 0.07, color: '#ffd23f' });
    if (L.phase === 'arrive' && k > 0.74 && k < 0.8) { r.shake = Math.max(r.shake, 4); for (let i = 0; i < 6; i++) emit(dust, { x: L.x + (Math.random() - 0.5) * 4, y: 0.1, z: L.z + (Math.random() - 0.5) * 4, vx: (Math.random() - 0.5) * 2, vy: 0.4, vz: (Math.random() - 0.5) * 2, life: 1, size: 0.5, grow: 2, a: 0.4, color: '#5a5868', drag: 2 }); }
    return k >= 1;
  };
  r.endLift = () => { r.lift = null; if (liftCar?.parent) liftCar.parent.remove(liftCar); };

  r.cinematic = (sim, t) => {
    const x = 20 + (Math.sin(t * 0.05 - 1.2) * 0.5 + 0.5) * 44, z = 40 + Math.sin(t * 0.08) * 2;
    camera.position.set(x, 4.6 + Math.sin(t * 0.06) * 0.7, z + 1.2);
    camera.lookAt(x + 30, 2.4, 38.6);
    camera.updateMatrixWorld();
    r.camReady = false;
  };

  /** Walk a 3D ray through the tile grid (with heights) and the enemies; returns the hit distance in metres. */
  function traceWorld(sim, O, D, maxT) {
    const s = sim.state, L = sim.level;
    const flags = sim.cache.flags, hgt = L.hgt, w = L.w, h = L.h;
    let best = maxT;
    if (D.y < -1e-4) best = Math.min(best, -O.y / D.y);
    const dxz = Math.hypot(D.x, D.z);
    if (dxz > 1e-6) {
      const ux = D.x / dxz, uz = D.z / dxz;
      const ox = O.x / TM, oz = O.z / TM;        // tile units
      let tx = Math.floor(ox), tz = Math.floor(oz);
      const stepX = ux > 0 ? 1 : -1, stepZ = uz > 0 ? 1 : -1;
      const tdx = Math.abs(ux) > 1e-9 ? 1 / Math.abs(ux) : Infinity;
      const tdz = Math.abs(uz) > 1e-9 ? 1 / Math.abs(uz) : Infinity;
      let nx = Math.abs(ux) > 1e-9 ? (ux > 0 ? tx + 1 - ox : ox - tx) / Math.abs(ux) : Infinity;
      let nz = Math.abs(uz) > 1e-9 ? (uz > 0 ? tz + 1 - oz : oz - tz) / Math.abs(uz) : Infinity;
      let along = 0;
      for (let guard = 0; guard < 700; guard++) {
        const enter = along, exit = Math.min(nx, nz);
        if (tx >= 0 && tz >= 0 && tx < w && tz < h) {
          const i = tz * w + tx;
          if (flags[i] & BLOCKS_SHOT) {
            const top = hgt[i] / 10;
            const t0 = (enter * TM) / dxz, t1 = (exit * TM) / dxz;
            const y0 = O.y + D.y * t0, y1 = O.y + D.y * t1;
            if (y0 <= top) { best = Math.min(best, t0); break; }
            if (y1 <= top) { best = Math.min(best, (top - O.y) / D.y); break; }
          }
        }
        if ((exit * TM) / dxz > best) break;
        along = exit;
        if (nx < nz) { nx += tdx; tx += stepX; } else { nz += tdz; tz += stepZ; }
      }
    }
    for (const e of s.enemies) {
      if (e.dead) continue;
      const cx = e.x * U, cz = e.y * U, rad = e.r * U + 0.1;
      const ox = O.x - cx, oz = O.z - cz;
      const a = D.x * D.x + D.z * D.z, b2 = ox * D.x + oz * D.z, c = ox * ox + oz * oz - rad * rad;
      const disc = b2 * b2 - a * c;
      if (disc < 0 || a < 1e-9) continue;
      const t = (-b2 - Math.sqrt(disc)) / a;
      if (t <= 0 || t >= best) continue;
      const y = O.y + D.y * t;
      if (y >= 0 && y <= lookHeight(LOOKS[ENEMIES[e.kind].look] || LOOKS.bandit) * 1.04) best = t;
    }
    return best;
  }

  /** Where the crosshair (or the free cursor) points, in sim units. */
  r.aimPoint = (sim, cursor) => {
    const p = sim.state.player;
    let O, D;
    if (cursor) {
      ndc.set((cursor.x / r.view.w) * 2 - 1, -(cursor.y / r.view.h) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      O = raycaster.ray.origin; D = raycaster.ray.direction;
    } else { O = camera.position; D = camera.getWorldDirection(tmp2); }
    const toPlayer = (p.x * U - O.x) * D.x + (EYE - O.y) * D.y + (p.y * U - O.z) * D.z;
    const minT = Math.max(0.5, toPlayer + 0.7);
    let t = traceWorld(sim, O, D, 110);
    if (t < minT) t = Math.max(minT, 6);
    return { x: (O.x + D.x * t) / U, y: (O.z + D.z * t) / U };
  };

  /** Touch aim assist: the visible enemy nearest the crosshair, if any is close enough. */
  r.assistTarget = (sim) => {
    let best = null, bestD = Math.min(r.view.w, r.view.h) * 0.17;
    for (const e of sim.state.enemies) {
      if (e.dead || !isVisible(sim, e.x, e.y)) continue;
      const q = project(e.x * U, 1.1, e.y * U);
      if (!q.front) continue;
      const d = Math.hypot(q.x - r.view.w / 2, q.y - r.view.h / 2);
      if (d < bestD) { bestD = d; best = { x: e.x, y: e.y }; }
    }
    return best;
  };

  function project(x, y, z) {
    tmp.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const front = tmp.z < -0.15;
    const depth = -tmp.z;
    tmp.applyMatrix4(camera.projectionMatrix);
    return { x: (tmp.x * 0.5 + 0.5) * r.view.w, y: (-tmp.y * 0.5 + 0.5) * r.view.h, front, depth };
  }
  r.project = project;
  /** Screen position of a sim point, or (off screen) the direction to it for an edge arrow. */
  r.locate = (x, y, height = 1.2) => {
    const q = project(x * U, height, y * U);
    if (q.front) return q;
    tmp.set(x * U, height, y * U).applyMatrix4(camera.matrixWorldInverse);
    return { front: false, dx: tmp.x, dy: Math.abs(tmp.y) + Math.abs(tmp.z), depth: q.depth };
  };

  // ---------------------------------------------------------------- lifecycle
  r.resize = () => {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    const dprHud = Math.min(window.devicePixelRatio || 1, 2);
    r.view = { w, h, dpr: dprHud };
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[r.quality].dpr));
    gl.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 74 : 60;
    camera.updateProjectionMatrix();
    hudCanvas.width = Math.round(w * dprHud);
    hudCanvas.height = Math.round(h * dprHud);
    const scale = gl.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const sys of [sparks, dust, glows]) sys.pts.material.uniforms.uScale.value = scale;
    const v = document.createElement('canvas');
    v.width = Math.ceil(w / 2); v.height = Math.ceil(h / 2);
    const g = v.getContext('2d');
    const grad = g.createRadialGradient(v.width / 2, v.height / 2, Math.min(v.width, v.height) * 0.4, v.width / 2, v.height / 2, Math.hypot(v.width, v.height) * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = grad; g.fillRect(0, 0, v.width, v.height);
    r.vignette = v;
  };

  function setQuality(q) {
    r.quality = clamp(q, 0, QUALITY.length - 1);
    const Q = QUALITY[r.quality];
    gl.shadowMap.enabled = Q.shadows > 0;
    if (Q.shadows) {
      sun.shadow.mapSize.set(Q.shadows, Q.shadows);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    assets.setTier(r.quality, scene);       // Lambert on the lowest tier, standard materials above it
    if (r.place) setEnvironment(r.place);
    scene.traverse((o) => { if (o.material) for (const mt of [].concat(o.material)) mt.needsUpdate = true; });
    r.resize();
  }
  r.setQuality = setQuality;
  r.camMode = 'shoulder';
  r.setCamera = (mode) => {
    if (mode === r.camMode || !CAMERAS[mode]) return;
    r.camMode = mode;
    r.pitch = CAMERAS[mode].start;
  };
  r.autoQuality = true;

  r.prepare = (sim) => {
    buildLevel(sim);
    r.sim = sim;
    r.toasts = []; r.floaters = []; r.banner = null;
    r.marks.clear(); r.hitDirs = [];
    r.deathFade = 0; r.camReady = false; r.camScale = 1; r.camCut = true; r.prevFig = null;
    r.yaw = sim.state.player.aim; r.pitch = 0.14;
    r.warmup = 3; r.envT = 0; r.miniKey = null;
    sparks.list = []; dust.list = [];
    setQuality(r.quality);
  };
  r.dispose = () => disposeWorld();
  r.camera = camera; r.scene = scene; r.gl = gl;

  // ---------------------------------------------------------------- events
  function decal(x, z, size) {
    const W = r.world;
    const d = W.decals[W.decalNext];
    W.decalNext = (W.decalNext + 1) % W.decals.length;
    d.visible = true;
    d.position.set(x, 0.02 + W.decalNext * 0.0004, z);
    d.scale.setScalar(size);
  }
  function flashAt(x, y, z, intensity = 3, color = '#ffd9a0', time = 0.07) {
    const f = flashes.reduce((a, b) => (a.t < b.t ? a : b));
    f.t = time;
    f.light.position.set(x, y, z);
    f.light.color.copy(col(color));
    f.light.intensity = intensity;
  }
  function floatText(x, y, text, color, size = 14, z = 2.0) {
    r.floaters.push({ x, y, z, text, color, size, life: 1.1, max: 1.1 });
    if (r.floaters.length > 40) r.floaters.shift();
  }
  const actorOf = (id) => r.world?.actors.get(id);
  // Where a shot visibly leaves its shooter: the front of the gun in the figure's hands. Falls back to the
  // sim's point at gun height when the figure has not been drawn yet.
  const muzzleV = new THREE.Vector3();
  function muzzleOf(a, X, Z, angle, ahead = 0) {
    const m = a && a.root.visible ? actors.muzzle(a, muzzleV) : null;
    return m || muzzleV.set(X + Math.cos(angle) * ahead, GUN_Y, Z + Math.sin(angle) * ahead);
  }
  r.muzzleOf = (a) => (a ? actors.muzzle(a, new THREE.Vector3()) : null);

  r.consume = (events, sim) => {
    const W = r.world;
    if (!W) return;
    const p = sim.state.player;
    for (const e of events) {
      const X = Number.isFinite(e.x) ? e.x * U : 0, Z = Number.isFinite(e.y) ? e.y * U : 0;
      switch (e.type) {
        case 'shot': {
          const bolt = GUNS[e.kind]?.bolt;
          const heavy = e.heavy ? 2 : e.kind === 'longrifle' ? 2.4 : e.kind === 'shotgun' ? 1.8 : e.kind === 'rifle' ? 1.4 : e.kind === 'smg' ? 0.55 : e.kind === 'pulse' ? 0.45 : 1;
          r.kick = Math.min(1.9, heavy);
          r.shake = Math.max(r.shake, 2.4 * heavy);
          const M = muzzleOf(W.player, X, Z, e.angle), MX = M.x, MY = M.y, MZ = M.z;
          flashAt(MX, MY, MZ, 3.5 * heavy, bolt || undefined);
          if (W.player) W.player.kickK = Math.min(2, 0.6 + heavy * 0.6);
          if (bolt) {
            // muzzle flash: a white-hot core, a coloured bloom, and a few sparks spat forward
            emit(sparks, { x: MX, y: MY, z: MZ, life: 0.05, size: 0.35 * Math.max(1, heavy), color: '#ffffff' });
            emit(sparks, { x: MX, y: MY, z: MZ, life: 0.08, size: 0.75 * Math.max(1, heavy), color: bolt });
            for (let i = 0; i < 4 + 2 * heavy; i++) { const a = e.angle + (Math.random() - 0.5) * 0.5, sp = 5 + Math.random() * 6; emit(sparks, { x: MX, y: MY, z: MZ, vx: Math.cos(a) * sp, vy: (Math.random() - 0.3) * 1.5, vz: Math.sin(a) * sp, life: 0.07 + Math.random() * 0.06, size: 0.05, color: bolt, drag: 8 }); }
            if (W.player) W.player.shootT = 0;
            break;
          }
          for (let i = 0; i < 8 * heavy; i++) {
            const a = e.angle + (Math.random() - 0.5) * (e.kind === 'shotgun' ? 1.1 : 0.7);
            const sp = 4 + Math.random() * 7;
            emit(sparks, { x: MX, y: MY, z: MZ, vx: Math.cos(a) * sp, vy: (Math.random() - 0.3) * 2, vz: Math.sin(a) * sp, life: 0.1 + Math.random() * 0.08, size: 0.07, color: '#ffe3a0', drag: 6 });
          }
          emit(sparks, { x: MX, y: MY, z: MZ, life: 0.06, size: 0.6 * heavy, color: '#fff3c4' });
          emit(dust, { x: MX, y: MY, z: MZ, vx: Math.cos(e.angle) * 1.5, vy: 0.4, vz: Math.sin(e.angle) * 1.5, life: 0.7, size: 0.35, grow: 2, a: 0.3, color: '#b8a898', drag: 2 });
          if (W.player) W.player.shootT = 0;
          break;
        }
        case 'enemy_shot': {
          const a = actorOf(e.id);
          if (a) a.shootT = 0;
          const M = muzzleOf(a, X, Z, e.angle, 0.6);
          flashAt(M.x, M.y, M.z, 3, '#ffc27a');
          emit(sparks, { x: M.x, y: M.y, z: M.z, life: 0.06, size: e.weapon === 'shotgun' ? 0.8 : 0.5, color: '#ffd29a' });
          if (isVisible(sim, e.x, e.y)) r.shake = Math.max(r.shake, 1);
          break;
        }
        case 'arc': {
          // lightning between two enemies: a string of sparks along a jagged line
          const ax = e.x0 * U, az = e.y0 * U, bx = e.x1 * U, bz = e.y1 * U;
          for (let i = 0; i <= 10; i++) { const k = i / 10; emit(sparks, { x: ax + (bx - ax) * k + (Math.random() - 0.5) * 0.3, y: 1.1 + (Math.random() - 0.5) * 0.4, z: az + (bz - az) * k + (Math.random() - 0.5) * 0.3, life: 0.14 + Math.random() * 0.1, size: 0.22, color: '#d9c2ff' }); }
          flashAt(bx, 1.1, bz, 2.5, '#c9a2ff');
          break;
        }
        case 'pulse': {
          r.shake = Math.max(r.shake, 6);
          flashAt(X, 1.2, Z, 9, '#8fe6ff', 0.18);
          for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2, sp = 16 + Math.random() * 6; emit(sparks, { x: X, y: 0.9 + Math.random() * 0.4, z: Z, vx: Math.cos(a) * sp, vy: 0.4, vz: Math.sin(a) * sp, life: 0.45, size: 0.22, color: '#aaf0ff', drag: 1.2 }); }
          break;
        }
        case 'beam_in':
          for (let i = 0; i < 16; i++) emit(sparks, { x: X + (Math.random() - 0.5) * 0.5, y: Math.random() * 2.6, z: Z + (Math.random() - 0.5) * 0.5, vx: 0, vy: 3 + Math.random() * 3, vz: 0, life: 0.6, size: 0.14, color: '#ff8a5a' });
          flashAt(X, 1.2, Z, 2.5, '#ff8a5a', 0.3);
          break;
        case 'room_sealed': r.shake = Math.max(r.shake, e.boss ? 7 : 3); break;
        case 'room_cleared': r.shake = Math.max(r.shake, 2); break;
        case 'jump': emit(dust, { x: X, y: 0.1, z: Z, vx: 0, vy: 0.5, vz: 0, life: 0.5, size: 0.4, grow: 2, a: 0.3, color: '#b8a898', drag: 2 }); break;
        case 'land': for (let i = 0; i < 5; i++) emit(dust, { x: X, y: 0.1, z: Z, vx: (Math.random() - 0.5) * 2, vy: 0.4, vz: (Math.random() - 0.5) * 2, life: 0.5, size: 0.35, grow: 2, a: 0.3, color: '#b8a898', drag: 2 }); break;
        case 'buddy_shot': {
          // TIN's shots, or a turned machine's: a small cyan flash at the gun
          const a = e.ally ? actorOf(e.ally) : W.buddy;
          if (a) a.shootT = 0;
          const M = muzzleOf(a, X, Z, e.angle, 0.4);
          flashAt(M.x, M.y, M.z, 1.6, '#8fe6ff', 0.05);
          emit(sparks, { x: M.x, y: M.y, z: M.z, life: 0.06, size: 0.4, color: '#bff4ff' });
          break;
        }
        case 'echo_shot': {
          const M = muzzleOf(W.echo, X, Z, e.angle);
          flashAt(M.x, M.y, M.z, 2, '#9fe8ff');
          emit(sparks, { x: M.x, y: M.y, z: M.z, life: 0.08, size: 0.5, color: '#9fe8ff' });
          if (W.echo) W.echo.shootT = 0;
          break;
        }
        case 'impact':
          // a bolt hitting a wall: a flash, a spray of sparks bouncing back off it
          emit(sparks, { x: X, y: GUN_Y, z: Z, life: 0.06, size: 0.45, color: '#fff2d8' });
          for (let i = 0; i < 11; i++) {
            const a = e.angle + Math.PI + (Math.random() - 0.5) * 2.2, sp = 1.5 + Math.random() * 5;
            emit(sparks, { x: X, y: GUN_Y, z: Z, vx: Math.cos(a) * sp, vy: Math.random() * 4, vz: Math.sin(a) * sp, grav: 12, life: 0.25 + Math.random() * 0.3, size: 0.05, color: e.owner === 'echo' ? '#9fe8ff' : i % 3 ? '#ffd58a' : '#ff8a4a', drag: 1.5 });
          }
          if (e.owner === 'player' && isVisible(sim, e.x, e.y)) flashAt(X, GUN_Y, Z, 1.6, '#ffc890', 0.05);
          emit(dust, { x: X, y: GUN_Y, z: Z, vy: 0.3, life: 0.8, size: 0.3, grow: 2.5, a: 0.4, color: '#b08660', drag: 3 });
          break;
        case 'shield_hit': {
          for (let i = 0; i < (e.broke ? 18 : 4); i++) emit(sparks, { x: X + (Math.random() - 0.5) * 0.6, y: 0.8 + Math.random() * 1.2, z: Z + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 4, life: 0.3, size: 0.12, color: '#3fe0ff' });
          break;
        }
        case 'shield_up': {
          for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; emit(sparks, { x: X + Math.cos(a) * 0.7, y: 0.2, z: Z + Math.sin(a) * 0.7, vx: 0, vy: 3.5, vz: 0, life: 0.5, size: 0.1, color: '#3fe0ff' }); }
          break;
        }
        case 'hacked': {
          for (let i = 0; i < 30; i++) { const an = (i / 30) * TAU; emit(sparks, { x: X + Math.cos(an) * 0.5, y: 0.3 + (i % 5) * 0.35, z: Z + Math.sin(an) * 0.5, vx: Math.cos(an) * 1.5, vy: 1.5, vz: Math.sin(an) * 1.5, life: 0.5, size: 0.09, color: '#3fe0ff' }); }
          flashAt(X, 1.5, Z, 4, '#3fe0ff', 0.12);
          break;
        }
        case 'hack_end': {
          for (let i = 0; i < 12; i++) emit(sparks, { x: X, y: 1.2, z: Z, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 3, life: 0.4, size: 0.07, color: '#ff5a4a' });
          break;
        }
        case 'surge': {
          r.shake = Math.max(r.shake, 6);
          flashAt(X, 2, Z, 9, '#9fdcff', 0.2);
          for (let i = 0; i < 70; i++) { const an = Math.random() * TAU, sp = 3 + Math.random() * 9; emit(sparks, { x: X, y: 1 + Math.random(), z: Z, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 4, vz: Math.sin(an) * sp, grav: 8, life: 0.5 + Math.random() * 0.3, size: 0.08, color: i % 3 ? '#9fdcff' : '#ffffff', drag: 1.2 }); }
          break;
        }
        case 'overclock':
          r.shake = Math.max(r.shake, 4);
          flashAt(X, 1.2, Z, 6, '#ff3fa4', 0.25);
          for (let i = 0; i < 40; i++) { const an = (i / 40) * TAU; emit(sparks, { x: X, y: 0.2, z: Z, vx: Math.cos(an) * 6, vy: 2, vz: Math.sin(an) * 6, life: 0.5, size: 0.12, color: '#ff3fa4' }); }
          break;
        case 'overclock_end':
          for (let i = 0; i < 24; i++) emit(dust, { x: X, y: 1.4, z: Z, vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random(), vz: (Math.random() - 0.5) * 2, life: 1.2, size: 0.3, grow: 2, a: 0.5, color: '#3a3a48', drag: 1 });
          break;
        case 'system': {
          r.shake = Math.max(r.shake, e.sys === 'fabricator' ? 8 : 3);
          const c = e.sys === 'chute' ? '#5dff9a' : e.sys === 'relay' ? '#9fdcff' : '#ffb43f';
          flashAt(X, 2, Z, 7, c, 0.2);
          for (let i = 0; i < 40; i++) { const an = Math.random() * TAU, sp = 2 + Math.random() * 6; emit(sparks, { x: X, y: 1 + Math.random() * 1.5, z: Z, vx: Math.cos(an) * sp, vy: 2 + Math.random() * 4, vz: Math.sin(an) * sp, grav: 9, life: 0.6, size: 0.09, color: c, drag: 1 }); }
          break;
        }
        case 'blackout':
          // the junction (or relay) blows: sparks, then the lights go
          r.shake = Math.max(r.shake, e.kind === 'full' ? 5 : 3);
          for (let i = 0; i < 30; i++) { const an = Math.random() * TAU, sp = 1 + Math.random() * 4; emit(sparks, { x: X, y: 1.2 + Math.random(), z: Z, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 3, vz: Math.sin(an) * sp, grav: 9, life: 0.5, size: 0.08, color: e.corrupt ? '#b98cff' : '#ffd27a', drag: 1 }); }
          break;
        case 'power_restored': flashAt(X, 3, Z, 4, '#9fdcff', 0.25); break;
        case 'tether': {
          // a boss's tether: a thin line of sparks from the working part to the boss
          const ax = e.x0 * U, az = e.y0 * U, bx = e.x1 * U, bz = e.y1 * U;
          for (let i = 0; i <= 8; i++) { const k = i / 8; emit(sparks, { x: ax + (bx - ax) * k + (Math.random() - 0.5) * 0.2, y: 1.2 + Math.sin(k * Math.PI) * 0.8 + (Math.random() - 0.5) * 0.2, z: az + (bz - az) * k + (Math.random() - 0.5) * 0.2, life: 0.3 + Math.random() * 0.15, size: 0.16, color: e.colour }); }
          break;
        }
        case 'node_hit': for (let i = 0; i < 10; i++) emit(sparks, { x: X, y: 1.3, z: Z, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 4, life: 0.35, size: 0.12, color: '#b98cff' }); break;
        case 'boss_stunned': r.shake = Math.max(r.shake, 6); flashAt(X, 1.5, Z, 5, '#ffd23f', 0.2); for (let i = 0; i < 24; i++) { const an = (i / 24) * TAU; emit(sparks, { x: X + Math.cos(an) * 0.6, y: 2.2, z: Z + Math.sin(an) * 0.6, vx: -Math.sin(an) * 2, vy: 0.2, vz: Math.cos(an) * 2, life: 0.8, size: 0.12, color: '#ffd23f' }); } break;
        case 'severed': flashAt(X, 1.5, Z, 4, '#3fe0ff', 0.2); break;
        case 'kickback': for (let i = 0; i < 12; i++) { const an = (i / 12) * TAU; emit(sparks, { x: X, y: 0.4, z: Z, vx: Math.cos(an) * 3, vy: 0.6, vz: Math.sin(an) * 3, life: 0.3, size: 0.08, color: '#5dff9a' }); } break;
        // the echo and the floor's terminals: violet, the Hollow's colour
        case 'sync': {
          r.shake = Math.max(r.shake, 4);
          const bx = e.bx * U, bz = e.by * U;
          flashAt(X, 1, Z, 7, '#b98cff', 0.25); flashAt(bx, 1, bz, 7, '#b98cff', 0.25);
          for (let i = 0; i <= 24; i++) { const k = i / 24; emit(sparks, { x: X + (bx - X) * k, y: 0.15, z: Z + (bz - Z) * k, vx: 0, vy: 2 + Math.random() * 3, vz: 0, life: 0.7, size: 0.14, color: i % 2 ? '#b98cff' : '#9fe8ff' }); }
          break;
        }
        case 'corrupt': case 'echo_memory': case 'echo_interfere': case 'records': {
          const c = e.type === 'records' ? '#3fe0ff' : '#b98cff';
          flashAt(X, 1.4, Z, 4, c, 0.15);
          for (let i = 0; i < 18; i++) { const an = (i / 18) * TAU; emit(sparks, { x: X + Math.cos(an) * 0.4, y: 0.4 + (i % 4) * 0.35, z: Z + Math.sin(an) * 0.4, vx: Math.cos(an) * 1.2, vy: 1.2, vz: Math.sin(an) * 1.2, life: 0.6, size: 0.09, color: c }); }
          if (e.type === 'echo_interfere') for (let i = 0; i <= 12; i++) { const k = i / 12, ex = e.ex * U, ez = e.ey * U; emit(sparks, { x: ex + (X - ex) * k, y: 1.2, z: ez + (Z - ez) * k, life: 0.3, size: 0.1, color: '#9fe8ff' }); }
          break;
        }
        case 'synergy': {
          for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; emit(sparks, { x: X, y: 1.2, z: Z, vx: Math.cos(a) * 5, vy: 1 + Math.random() * 2, vz: Math.sin(a) * 5, life: 0.6, size: 0.14, color: i % 2 ? '#ff3fa4' : '#3fe0ff' }); }
          break;
        }
        case 'enemy_hit': {
          r.hitMarker = 0.14;
          const a = actorOf(e.id);
          if (a) a.flash = 1;
          const hollow = Boolean(ENEMIES[e.kind]?.hollow), big = e.amount >= 50;
          r.shake = Math.max(r.shake, big ? 2.6 : 1.4);
          // a hot pop where the shot landed, and sparks thrown back along the shot
          const hx = X - Math.cos(e.angle) * 0.25, hz = Z - Math.sin(e.angle) * 0.25;
          emit(sparks, { x: hx, y: 1.05, z: hz, life: 0.07, size: big ? 0.9 : 0.6, color: '#fff4e0' });
          for (let i = 0; i < (big ? 14 : 8); i++) {
            const an = e.angle + Math.PI + (Math.random() - 0.5) * 1.6;
            const sp = 3 + Math.random() * 5;
            emit(sparks, { x: hx, y: 0.9 + Math.random() * 0.4, z: hz, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 3, vz: Math.sin(an) * sp, grav: 12, life: 0.18 + Math.random() * 0.16, size: 0.06, color: hollow ? '#c9b8ff' : i % 3 ? '#ffd27a' : '#ff8a4a', drag: 2 });
          }
          const fluid = fluidOf(e.kind);
          if (fluid === 'oil') machineSparks(hx, 1.0, hz, e.angle, big ? 22 : 12);
          else {
            // a spray thrown through and out the back, a mark where the shot went in, drops on the floor
            if (a) gore.mark(a, fluid, e.angle + Math.PI);
            const spray = fluid === 'ichor' ? '#9a70ff' : '#6e0a08';
            for (let i = 0; i < (big ? 12 : 7); i++) {
              const an = e.angle + (Math.random() - 0.5) * 0.9, sp = 2 + Math.random() * 4;
              emit(dust, { x: X, y: 1.1 + Math.random() * 0.3, z: Z, vx: Math.cos(an) * sp, vy: Math.random() * 1.5, vz: Math.sin(an) * sp, grav: 11, life: 0.35 + Math.random() * 0.2, size: 0.09, a: 0.95, color: spray, drag: 1.5 });
            }
            if (Math.random() < (big ? 0.8 : 0.35)) gore.floor(fluid, X + Math.cos(e.angle) * (0.4 + Math.random() * 0.6), Z + Math.sin(e.angle) * (0.4 + Math.random() * 0.6), 0.25 + Math.random() * 0.3, e.angle);
          }
          for (let i = 0; i < 6; i++) {
            const an = e.angle + (Math.random() - 0.5) * 1.3;
            emit(dust, { x: X, y: 1.0, z: Z, vx: Math.cos(an) * (1 + Math.random() * 2.5), vy: Math.random() * 1.5, vz: Math.sin(an) * (1 + Math.random() * 2.5), grav: 9, life: 0.4, size: 0.07, a: 0.9, color: hollow ? '#b9a8ff' : '#8a2a1e', drag: 3 });
          }
          floatText(e.x + (Math.random() - 0.5) * 14, e.y, String(e.amount), e.amount >= 50 ? '#ffd27a' : '#fff3e0', e.amount >= 50 ? 17 : 13, 1.9 + Math.random() * 0.3);
          break;
        }
        case 'enemy_killed': {
          r.shake = Math.max(r.shake, e.boss ? 9 : 3);
          const a = W.actors.get(e.id);
          if (a) {
            W.actors.delete(e.id);
            a.dead = true;
            a.deadT = 0;
            a.root.rotation.y = Math.PI / 2 - (e.angle + Math.PI);
            W.corpses.push({ a, t: 0 });
            if (W.corpses.length > 18) { const old = W.corpses.shift(); actors.dispose(old.a); }
          }
          {
            // where they fell: a pool under them, a streak thrown back along the killing shot, and on the
            // wall behind them if there is one close enough
            const fluid = fluidOf(e.kind), ca = Math.cos(e.angle), sa = Math.sin(e.angle);
            gore.floor(fluid, X + ca * 0.5, Z + sa * 0.5, 1.0 + Math.random() * 0.6, e.angle);
            gore.floor(fluid, X + ca * 1.4, Z + sa * 1.4, 1.2 + Math.random() * 0.5, e.angle, true);
            const d = castRay(sim, e.x, e.y, ca, sa, 3 * 32);
            if (d < 3 * 32) {
              const wx = (e.x + ca * (d - 2)) * U, wz = (e.y + sa * (d - 2)) * U;
              gore.wall(fluid, wx, 0.8 + Math.random() * 0.7, wz, 0.8 + Math.random() * 0.6, e.angle);
            }
            if (fluid === 'oil') { machineSparks(X, 1.0, Z, e.angle, 40); if (a) a.sparkT = 6; }
          }
          if (ENEMIES[e.kind]?.hollow) for (let i = 0; i < 18; i++) emit(sparks, { x: X, y: 0.3 + Math.random() * 1.5, z: Z, vx: (Math.random() - 0.5) * 2, vy: 0.5 + Math.random(), vz: (Math.random() - 0.5) * 2, life: 0.9, size: 0.08, color: '#b9a8ff', drag: 1 });
          break;
        }
        case 'target_hit':
          r.hitMarker = 0.14;
          for (let i = 0; i < 10; i++) { const an = Math.random() * TAU; emit(sparks, { x: X, y: 1.0, z: Z, vx: Math.cos(an) * 2, vy: 1 + Math.random() * 2, vz: Math.sin(an) * 2, grav: 9, life: 0.4, size: 0.06, color: '#ffd27a', drag: 2 }); }
          floatText(e.x, e.y, 'HIT', '#ffd27a', 13);
          break;
        case 'player_hit':
          r.shake = Math.max(r.shake, 7);
          if (e.fromAngle !== null && e.fromAngle !== undefined) r.hitDirs.push({ a: e.fromAngle, t: 1.1 });
          if (W.player) W.player.flash = 1;
          r.blood = Math.min(1, (r.blood || 0) + 0.35 + e.amount / 60);
          if (W.player) {
            const from = e.fromAngle ?? W.player.face ?? 0;
            gore.mark(W.player, 'blood', from);
            const p = W.player.root.position;
            gore.floor('blood', p.x + (Math.random() - 0.5) * 0.5, p.z + (Math.random() - 0.5) * 0.5, 0.2 + Math.random() * 0.2, from + Math.PI);
          }
          break;
        case 'dodge':
          if (W.player) W.player.roll = 1;
          for (let i = 0; i < 8; i++) emit(dust, { x: X + (Math.random() - 0.5) * 0.4, y: 0.1, z: Z + (Math.random() - 0.5) * 0.4, vx: -Math.cos(e.angle) * 1.2 + (Math.random() - 0.5), vy: 0.4, vz: -Math.sin(e.angle) * 1.2 + (Math.random() - 0.5), life: 0.7, size: 0.4, grow: 1.5, a: 0.4, color: '#c4a076', drag: 2.5 });
          break;
        case 'dodged':
          floatText(e.x, e.y, 'close', '#ece1cb', 11);
          break;
        case 'alert':
          r.marks.set(e.id, { kind: '!', t: 1.4 });
          break;
        case 'heard':
          if (r.marks.get(e.id)?.kind !== '!') r.marks.set(e.id, { kind: '?', t: 1.6 });
          break;
        case 'wake':
          r.marks.set(e.id, { kind: '!', t: 1.2 });
          for (let i = 0; i < 10; i++) emit(sparks, { x: X, y: 0.6 + Math.random(), z: Z, vx: (Math.random() - 0.5) * 2, vy: 1, vz: (Math.random() - 0.5) * 2, life: 0.6, size: 0.07, color: '#b9a8ff', drag: 1 });
          break;
        case 'windup': {
          const a = actorOf(e.id);
          if (a && e.weapon === 'claw') a.meleeT = 0;
          break;
        }
        case 'throw': {
          const a = e.enemy ? null : W.player;
          if (a) a.meleeT = 0.1;
          break;
        }
        case 'charge':
          for (let i = 0; i < 10; i++) emit(dust, { x: X + (Math.random() - 0.5) * 0.6, y: 0.1, z: Z + (Math.random() - 0.5) * 0.6, vx: -Math.cos(e.angle) * 2, vy: 0.5, vz: -Math.sin(e.angle) * 2, life: 0.8, size: 0.5, grow: 1.6, a: 0.45, color: '#c4a076', drag: 2 });
          break;
        case 'claw':
          for (let i = 0; i < 5; i++) { const an = e.angle + (Math.random() - 0.5) * 1.6; emit(sparks, { x: X + Math.cos(an) * 0.9, y: 1.0, z: Z + Math.sin(an) * 0.9, life: 0.14, size: 0.12, color: '#e8dcff' }); }
          break;
        case 'bomb_land':
          emit(dust, { x: X, y: 0.1, z: Z, vy: 0.4, life: 0.5, size: 0.4, grow: 1.5, a: 0.4, color: '#c4a076', drag: 2 });
          break;
        case 'explosion': {
          const d = Math.hypot(p.x - e.x, p.y - e.y) * U;
          r.shake = Math.max(r.shake, clamp(16 - d * 0.7, 2, 14));
          flashAt(X, 1.2, Z, 9, '#ffb060', 0.16);
          decal(X, Z, e.r * U * 0.7);
          emit(sparks, { x: X, y: 0.8, z: Z, life: 0.16, size: e.r * U * 1.6, color: '#ffe0a0' });
          for (let i = 0; i < 26; i++) {
            const an = Math.random() * TAU, sp = 3 + Math.random() * 9;
            emit(sparks, { x: X, y: 0.5, z: Z, vx: Math.cos(an) * sp, vy: 2 + Math.random() * 6, vz: Math.sin(an) * sp, grav: 12, life: 0.4 + Math.random() * 0.5, size: 0.09, color: '#ffb35c', drag: 1.5 });
          }
          for (let i = 0; i < 14; i++) {
            const an = Math.random() * TAU, sp = 1 + Math.random() * 3;
            emit(dust, { x: X + Math.cos(an) * 0.5, y: 0.4 + Math.random(), z: Z + Math.sin(an) * 0.5, vx: Math.cos(an) * sp, vy: 1 + Math.random() * 2, vz: Math.sin(an) * sp, life: 1.2 + Math.random() * 0.8, size: 0.9, grow: 2.2, a: 0.5, color: i % 3 ? '#6a5a4c' : '#b08660', drag: 1.5 });
          }
          break;
        }
        case 'boss_phase':
          r.shake = Math.max(r.shake, 8);
          break;
        case 'flare':
          for (let i = 0; i < 30; i++) {
            const a = Math.random() * TAU;
            emit(sparks, { x: X, y: 2.4, z: Z, vx: Math.cos(a) * 3, vy: 3 + Math.random() * 3, vz: Math.sin(a) * 3, grav: 2, life: 1.2 + Math.random() * 0.8, size: 0.09, color: '#ff8a5c', drag: 1 });
          }
          break;
        case 'loot':
          floatText(e.x, e.y, `+$${e.value}`, '#e8a33d', 15, 1.4);
          if (e.text) toast(r, `Found ${e.text}.`, 'good');
          break;
        case 'pickup':
          floatText(e.x, e.y, e.text, e.what === 'cash' ? '#e8a33d' : '#ece1cb', 12, 1.2);
          break;
        case 'healed':
          floatText(e.x, e.y, `+${e.amount}`, '#a9c98f');
          break;
        case 'bandage':
          if (W.player) { W.player.oneShot = 'interact-right'; W.player.oneT = 0; gore.clean(W.player); }
          break;
        case 'extract_start':
          for (let i = 0; i < 36; i++) {
            const a = (i / 36) * TAU;
            emit(sparks, { x: X + Math.cos(a) * 2.6, y: 0.1, z: Z + Math.sin(a) * 2.6, vy: 1.5, life: 0.8, size: 0.1, color: '#a9c98f', drag: 1 });
          }
          break;
        case 'extract_cancel':
          toast(r, e.reason, 'warn');
          break;
        case 'interact_done':
          if (e.item === 'stake') for (let i = 0; i < 16; i++) emit(sparks, { x: X, y: 0.4, z: Z, vx: (Math.random() - 0.5), vy: 1 + Math.random() * 2, vz: (Math.random() - 0.5), life: 1, size: 0.08, color: '#ffb35c', drag: 1 });
          if (W.player && e.kind !== 'cache') { W.player.oneShot = 'pick-up'; W.player.oneT = 0; }
          break;
        case 'toast':
          toast(r, e.text, e.tone, e.long);
          break;
        case 'comms':
          r.comms = { who: e.who, text: e.text, age: 0, life: 4 + e.text.length * 0.045 };
          break;
        case 'enter_zone':
          if (e.name) r.banner = { text: e.name.toUpperCase(), life: 2.6, max: 2.6 };
          break;
        case 'player_died':
          r.shake = 10;
          if (W.player) { W.player.dead = true; W.player.deadT = 0; }
          break;
        default:
          break;
      }
    }
  };

  // ---------------------------------------------------------------- per-frame sync
  function turn(a, b, max) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return Math.abs(d) <= max ? b : a + Math.sign(d) * max;
  }

  function syncPlayer(sim, dt) {
    const s = sim.state, p = s.player;
    const a = ensurePlayer(sim);
    actors.setGun(a, GUNS[p.gun].gunModel, false);
    const speed = Math.hypot(p.vx, p.vy) * U;
    const town = s.mode === 'town';
    const armed = !a.dead && !p.sprinting && p.healT <= 0 && p.dodgeT <= 0 && (!town || s.t - p.shotT < 2.5);
    const want = p.sprinting && speed > 2 ? Math.atan2(p.vy, p.vx) : town && !armed && speed > 0.6 ? Math.atan2(p.vy, p.vx) : p.aim;
    a.face = a.face === undefined ? want : turn(a.face, want, dt * 24);
    const pp = r.playerPos || p;
    actors.place(a, pp.x * U, pp.y * U, a.face);
    a.root.position.y = (p.jumpT > 0 ? Math.sin(Math.PI * (1 - p.jumpT / JUMP.time)) * 1.05 : 0) + (r.lift ? r.lift.y : 0);
    actors.update(a, dt, { speed, armed, facing: a.face, moveAngle: speed > 0.5 ? Math.atan2(p.vy, p.vx) : undefined });
    if (a.gun) a.gun.visible = !town || armed;
    a.root.visible = true;
  }

  function syncEnemies(sim, dt) {
    const s = sim.state, p = s.player, W = r.world;
    const seen = new Set();
    for (const e of s.enemies) {
      if (e.dead) continue;
      seen.add(e.id);
      const def = ENEMIES[e.kind];
      if (def.ai === 'none') {
        let t = W.targets.get(e.id);
        if (!t) {
          t = assets.mesh('forest/target');
          t.castShadow = true;
          t.position.set(e.x * U, 0.9, e.y * U);
          t.rotation.y = 0;
          W.group.add(t);
          W.targets.set(e.id, t);
        }
        continue;
      }
      let a = W.actors.get(e.id);
      if (!a) {
        a = actors.make(LOOKS[def.look] || LOOKS.bandit, { enemy: true });
        a.face = e.facing;
        W.group.add(a.root);
        W.actors.set(e.id, a);
      }
      const far = (e.x - p.x) ** 2 + (e.y - p.y) ** 2 > 2600 * 2600;
      if (e.stunT > 0 && Math.random() < 0.35) emit(sparks, { x: e.x * U + (Math.random() - 0.5) * 0.6, y: 0.6 + Math.random() * 1.2, z: e.y * U + (Math.random() - 0.5) * 0.6, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 3, life: 0.18, size: 0.1, color: '#d9c2ff' });
      const hot = e.state === 'engage' || e.state === 'flare' || e.state === 'retreat' || e.state === 'dash';
      const want = e.atk.phase === 'windup' || e.state === 'dash' ? e.atk.angle : e.facing;
      a.face = turn(a.face, want, dt * 12);
      const [ex, ey] = figAt(e.id, e.x, e.y);
      actors.place(a, ex * U, ey * U, a.face);
      if (e.elite && !a.eliteRing) {
        // an elite wears its modifier: a ring at its feet, and a bubble while its shield holds
        const c = ELITES[e.elite].colour;
        a.eliteRing = new THREE.Mesh(G.ring, basic(c, { opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
        a.eliteRing.scale.setScalar(e.r * U * 1.9);
        a.root.add(a.eliteRing);
        if (e.elite === 'shielded') {
          a.bubble = new THREE.Mesh(G.sphere, basic(c, { opacity: 0.18, blending: THREE.AdditiveBlending }));
          // sized to the body: from the shins to just over the head, at least as wide as the footprint
          const h = lookHeight(LOOKS[def.look] || LOOKS.bandit), w = Math.max(e.r * U * 2.2, h * 0.36);
          a.bubble.scale.set(w, h * 0.62, w);
          a.bubble.position.y = h * 0.5;
          a.root.add(a.bubble);
        }
      }
      if (e.hackT > 0) {
        if (!a.hackRing) { a.hackRing = new THREE.Mesh(G.ring, basic('#3fe0ff', { opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); a.hackRing.scale.setScalar(e.r * U * 2.3); a.hackRing.position.y = 0.07; a.root.add(a.hackRing); }
        a.hackRing.visible = true;
        a.hackRing.rotation.z += dt * 3;
        a.material.emissive.setRGB(0.05, 0.35 + Math.sin(r.time * 10) * 0.1, 0.45);
        if (Math.random() < 0.3) emit(sparks, { x: e.x * U + (Math.random() - 0.5) * 0.5, y: 0.4 + Math.random() * 1.6, z: e.y * U + (Math.random() - 0.5) * 0.5, vy: 1.2, life: 0.35, size: 0.07, color: '#3fe0ff' });
      } else if (a.hackRing?.visible) { a.hackRing.visible = false; a.material.emissive.setRGB(0, 0, 0); }
      if (Boolean(e.offline) !== Boolean(a.dark)) {
        // offline: cooled toward grey-blue rather than darkened (the realistic bodies are dark already), with a
        // faint blue glow that stutters now and then like a dying power cell
        a.dark = Boolean(e.offline);
        a.material.color.setRGB(...(a.dark ? [0.78, 0.82, 0.92] : [1, 1, 1]));
        if (!a.dark && !(e.hackT > 0)) a.material.emissive.setRGB(0, 0, 0);
      }
      if (a.dark && !(a.flash > 0) && !(e.hackT > 0)) {
        a.stutter = (a.stutter ?? 0) - dt;
        if (a.stutter < -0.08) a.stutter = 0.6 + Math.random() * 2.4;
        const k = a.stutter < 0 ? 2.6 : 1 + Math.sin(r.time * 1.7 + e.id) * 0.15;
        a.material.emissive.setRGB(0.045 * k, 0.06 * k, 0.1 * k);
      }
      if (a.eliteRing) {
        a.eliteRing.position.y = 0.05;
        a.eliteRing.material.opacity = 0.6 + Math.sin(r.time * 6 + e.id) * 0.25;
        if (a.bubble) { a.bubble.visible = e.shield > 0; a.bubble.material.opacity = 0.08 + 0.2 * (e.shield / (e.shieldMax || 1)); }
      }
      if (!far || (r.frame & 3) === 0) {
        actors.update(a, far ? dt * 4 : dt, {
          speed: Math.hypot(e.vx, e.vy) * U, armed: hot || e.atk.phase === 'windup',
          reach: def.ai === 'swarm' || def.ai === 'charger', sit: e.state === 'dormant',
          // for the hand-animated machines (actors.js creaturePose): what it is doing, what it is looking at, boss parts down
          state: e.state, windup: e.atk.phase === 'windup' ? e.atk.w || 'shot' : null, aimX: p.x * U, aimZ: p.y * U,
          parts: s.bossSys && s.bossSys.id === e.id ? s.bossSys.down || 0 : 0,
        });
      }
    }
    for (const [id, a] of W.actors) if (!seen.has(id)) { actors.dispose(a); W.actors.delete(id); }
    for (const [id, t] of W.targets) if (!seen.has(id)) { W.group.remove(t); W.targets.delete(id); }
    // the fallen lie where they fell for a while, then sink away
    W.corpses = W.corpses.filter((c) => {
      c.t += dt;
      if (c.t < (c.a.deathDur || 1.2)) actors.update(c.a, dt, {});   // a machine's fall can run longer (deathDur)
      // a dead machine keeps shorting out for a few seconds
      if (c.a.sparkT > 0 && c.t < c.a.sparkT && Math.random() < dt * 6) { const p = c.a.root.position; machineSparks(p.x + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.6, p.z + (Math.random() - 0.5) * 0.6, Math.random() * TAU, 5); }
      if (c.t > 11) c.a.root.position.y -= dt * 0.35;
      if (c.t > 14) { actors.dispose(c.a); return false; }
      return true;
    });
    // Deputy Tin
    const B = s.buddy;
    if (B) {
      if (!W.buddy) { W.buddy = actors.make(LOOKS.deputy, {}); W.group.add(W.buddy.root); W.buddy.face = B.facing; }
      const a = W.buddy;
      a.dead = B.downT > 0;
      if (!a.dead) a.deadT = 0;
      a.face = turn(a.face, B.facing, dt * 12);
      const [bx, by] = figAt('buddy', B.x, B.y);
      actors.place(a, bx * U, by * U, a.face);
      const v = simSpeed(a, s, B.x, B.y);
      actors.update(a, dt, { speed: B.moving || v > 0.3 ? v : 0, armed: s.mode !== 'town', facing: a.face, moveAngle: a.mvA });
    }
    // the echo
    const E = s.echo;
    if (E.visible) {
      if (!W.echo) { W.echo = actors.make(drifterLook(s.config.character.look ?? 0, []), { ghost: true }); W.group.add(W.echo.root); }
      const a = W.echo;
      // it carries what Rook carries, see-through like the rest of it
      actors.setGun(a, GUNS[p.gun]?.gunModel || 'qg/Revolver_1');
      if (a.gun && a.gun.material !== echoGunMat) { a.gun.material = echoGunMat; a.gun.castShadow = false; a.gun.renderOrder = 8; }
      a.root.visible = true;
      actors.place(a, E.x * U, E.y * U, E.a);
      const v = simSpeed(a, s, E.x, E.y);
      actors.update(a, dt, { speed: E.dev?.hold ? 0 : v, armed: true, facing: E.a, moveAngle: a.mvA });
    } else if (W.echo) W.echo.root.visible = false;
  }

  /**
   * How fast something the sim moves without a velocity (TIN, the echo) is going, in m/s: the distance it
   * covered over the sim time that passed, smoothed. A jump of more than 3 m is a teleport, not a stride.
   */
  function simSpeed(a, s, x, y) {
    if (a.mT === undefined || s.t < a.mT) { a.mT = s.t; a.mx = x; a.my = y; a.mv = 0; return 0; }
    const dt = s.t - a.mT;
    if (dt <= 0) return a.mv;
    const d = Math.hypot(x - a.mx, y - a.my) * U;
    if (d > 0.01) a.mvA = Math.atan2(y - a.my, x - a.mx);
    a.mT = s.t; a.mx = x; a.my = y;
    if (d > 3) return a.mv;
    a.mv += (Math.min(16, d / dt) - a.mv) * Math.min(1, dt * 12);
    return a.mv;
  }

  /** Only figures within 25 m of the camera cast shadows: a skinned body is skinned again for the shadow map. */
  const SHADOW_NEAR = 25 * 25;
  function actorShadows() {
    const W = r.world, c = camera.position;
    const set = (a) => {
      const near = a.root.position.distanceToSquared(c) < SHADOW_NEAR;
      if (a.mesh.castShadow === near) return;
      a.mesh.castShadow = near;
      if (a.gun) a.gun.castShadow = near;
    };
    for (const a of W.actors.values()) set(a);
    for (const a of W.npcs.values()) set(a);
    for (const k of W.corpses) set(k.a);
    if (W.buddy) set(W.buddy);
    // contact shadows: a soft dark pool under every standing figure near the camera, so feet sit on the
    // floor under neon that casts no shadow map (and on the lowest tier, which has none at all)
    let n = 0;
    const blob = (a, k = 1) => {
      if (n >= BLOBS || !a.root.visible || a.ghost) return;
      const p = a.root.position;
      if (p.distanceToSquared(c) > 30 * 30) return;
      const s = 0.62 * (a.scale || 1) * k;
      m4.makeRotationX(-Math.PI / 2).setPosition(p.x, p.y + 0.018, p.z);
      m4.scale(scl.set(s, s, 1));
      blobs.setMatrixAt(n++, m4);
    };
    if (W.player && W.player.root.visible) blob(W.player);
    for (const a of W.actors.values()) if (!a.dead) blob(a);
    for (const a of W.npcs.values()) blob(a);
    if (W.buddy) blob(W.buddy);
    blobs.count = n;
    blobs.instanceMatrix.needsUpdate = true;
  }
  const BLOBS = 48;
  const blobs = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)'); grad.addColorStop(0.45, 'rgba(0,0,0,0.38)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false, fog: false }), BLOBS);
    m.count = 0; m.frustumCulled = false; m.renderOrder = 1;
    scene.add(m);
    return m;
  })();

  function syncNpcs(sim, dt) {
    const s = sim.state, W = r.world;
    for (const n of s.npcs) {
      let a = W.npcs.get(n.id);
      if (!a) {
        a = actors.make(LOOKS[n.look] || LOOKS.townsman, { enemy: false });
        W.group.add(a.root);
        W.npcs.set(n.id, a);
        a.face = n.facing;
      }
      a.face = turn(a.face, n.facing, dt * 8);
      const [nx, ny] = figAt(n.id, n.x, n.y);
      actors.place(a, nx * U, ny * U, a.face);
      // life on the deck: keepers work their counters, customers talk with their hands, and anyone
      // standing still waves when Rook comes close (presentation only, so plain Math.random is fine)
      if (!n.moving && !a.oneShot) {
        a.busyT = (a.busyT ?? 2 + Math.random() * 6) - dt;
        const near = Math.hypot(s.player.x - n.x, s.player.y - n.y) < 90;
        if (near && !a.waved) { a.oneShot = 'wave'; a.waved = true; }
        else if (a.busyT <= 0 && (n.patron || n.role === 'keeper' || n.fixed)) { a.oneShot = Math.random() < 0.8 ? 'interact' : 'wave'; a.busyT = 4 + Math.random() * 7; }
        if (!near && Math.hypot(s.player.x - n.x, s.player.y - n.y) > 200) a.waved = false;
      }
      actors.update(a, dt, { speed: n.moving ? 1.8 : 0, armed: false });
    }
  }

  const ENEMY_BOLT = [1, 0.32, 0.18], HOLLOW_BOLT = [0.66, 0.42, 1], ALLY_BOLT = [0.4, 0.9, 1];
  const boltRgb = new Map();
  function boltColour(b) {
    if (b.hollow) return HOLLOW_BOLT;
    if (b.owner === 'enemy') return b.ground ? [1, 0.72, 0.2] : ENEMY_BOLT;
    if (b.owner === 'echo' || b.kind === 'buddy') return ALLY_BOLT;
    const hex = GUNS[b.kind]?.bolt || '#ff4a5a';
    if (!boltRgb.has(hex)) { const c = col(hex); boltRgb.set(hex, [c.r, c.g, c.b]); }
    return boltRgb.get(hex);
  }
  /**
   * Bolts leave the gun, not the sim's point: each new bolt remembers how far its shooter's muzzle sits from
   * the sim's line (sideways and in height), and that offset fades out over its first few metres.
   */
  const boltFx = new Map(), xAxis = new THREE.Vector3(1, 0, 0), bHead = new THREE.Vector3(), bTail = new THREE.Vector3();
  const BLEND = 5;   // metres of flight over which a bolt joins the sim's line
  function shooterOf(b, s) {
    const W = r.world;
    if (b.owner === 'echo') return W.echo;
    if (b.owner === 'enemy') return b.src?.id !== undefined ? W.actors.get(b.src.id) : null;
    if (b.kind !== 'buddy') return W.player;
    // TIN, or a machine turned to Rook's side: whichever figure is nearest the bolt
    let best = null, bd = 4;
    const x = b.x * U, z = b.y * U;
    for (const a of [W.buddy, ...W.actors.values()]) {
      if (!a) continue;
      const d = Math.hypot(a.root.position.x - x, a.root.position.z - z);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }
  function boltStart(b, s) {
    const a = shooterOf(b, s);
    const m = a && a.root.visible ? actors.muzzle(a, muzzleV) : null;
    const sp = Math.hypot(b.vx, b.vy);
    if (!m || sp < 1) return null;
    const dx = b.vx / sp, dz = b.vy / sp, hx = b.x * U, hz = b.y * U;
    // the point on the sim's line level with the muzzle
    const t = (m.x - hx) * dx + (m.z - hz) * dz;
    const sx = hx + dx * t, sz = hz + dz * t;
    if (Math.abs(t) > 4 || Math.hypot(m.x - sx, m.z - sz) > 1.5) return null;   // a stale or unrelated figure
    return { sx, sz, dx, dz, ox: m.x - sx, oy: m.y - (b.ground ? 0.28 : GUN_Y), oz: m.z - sz };
  }
  const fade = (u) => { const k = clamp(u / BLEND, 0, 1); return 1 - k * k * (3 - 2 * k); };
  function syncBullets(sim) {
    const s = sim.state;
    let n = 0;
    const gc = tracers.instanceColor.array, cc = cores.instanceColor.array;
    const put = (mesh, colours, i, c, k) => { mesh.setMatrixAt(i, m4); colours[i * 3] = c[0] * k + (1 - k); colours[i * 3 + 1] = c[1] * k + (1 - k); colours[i * 3 + 2] = c[2] * k + (1 - k); };
    const frame = r.frame;
    for (const b of s.bullets) {
      if (n >= 320) break;
      const c = boltColour(b);
      let fx = boltFx.get(b.id);
      if (fx === undefined) { fx = r.world ? boltStart(b, s) : null; boltFx.set(b.id, fx); }
      if (fx) {
        // a bounce leaves the line: the bolt is on its own from there
        const sp = Math.hypot(b.vx, b.vy) || 1;
        if ((b.vx / sp) * fx.dx + (b.vy / sp) * fx.dz < 0.999) { fx = null; boltFx.set(b.id, null); }
      }
      if (b.big) {
        // orbs: a soft ball with a hot centre
        const pulse = 0.3 + Math.sin(r.time * 18 + b.id) * 0.04;
        pos.set(b.x * U, b.ground ? 0.28 : GUN_Y, b.y * U);
        if (fx) { const w = fade((b.x * U - fx.sx) * fx.dx + (b.y * U - fx.sz) * fx.dz); pos.x += fx.ox * w; pos.y += fx.oy * w; pos.z += fx.oz * w; }
        quat.identity();
        scl.set(pulse * 1.5, (b.ground ? 0.55 : 1) * pulse * 1.5, pulse * 1.5); m4.compose(pos, quat, scl); put(tracers, gc, n, c, 1);
        scl.set(pulse * 0.6, (b.ground ? 0.55 : 1) * pulse * 0.6, pulse * 0.6); m4.compose(pos, quat, scl); put(cores, cc, n, c, 0.35);
        n++;
        continue;
      }
      const ang = Math.atan2(b.vy, b.vx);
      const heavy = b.heavy || b.kind === 'longrifle' || b.kind === 'rail';
      let len = Math.min(2.6, Math.max(0.9, Math.hypot(b.x - b.px, b.y - b.py) * U * 1.6));
      const w = heavy ? 0.28 : b.kind === 'smg' || b.kind === 'pulse' ? 0.13 : 0.17;
      if (fx) {
        // head and tail each sit on the blended path; the tail never starts behind the muzzle
        const uh = (b.x * U - fx.sx) * fx.dx + (b.y * U - fx.sz) * fx.dz, ut = Math.max(0, uh - len), kh = fade(uh), kt = fade(ut);
        bHead.set(fx.sx + fx.dx * uh + fx.ox * kh, GUN_Y + fx.oy * kh, fx.sz + fx.dz * uh + fx.oz * kh);
        bTail.set(fx.sx + fx.dx * ut + fx.ox * kt, GUN_Y + fx.oy * kt, fx.sz + fx.dz * ut + fx.oz * kt);
        pos.subVectors(bHead, bTail);
        len = Math.max(0.05, pos.length());
        quat.setFromUnitVectors(xAxis, pos.divideScalar(len));
        pos.addVectors(bHead, bTail).multiplyScalar(0.5);
      } else {
        pos.set(b.x * U - Math.cos(ang) * len / 2, GUN_Y, b.y * U - Math.sin(ang) * len / 2);
        quat.setFromAxisAngle(yAxis, -ang);
      }
      scl.set(len, w, w); m4.compose(pos, quat, scl); put(tracers, gc, n, c, 1);
      scl.set(len * 0.94, w * 0.3, w * 0.3); m4.compose(pos, quat, scl); put(cores, cc, n, c, 0.45);
      n++;
    }
    for (const m of [tracers, cores]) { m.count = n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    if ((frame & 15) === 0 && boltFx.size) { const live = new Set(s.bullets.map((b) => b.id)); for (const id of boltFx.keys()) if (!live.has(id)) boltFx.delete(id); }
  }

  function syncBombs(sim, dt) {
    const s = sim.state, W = r.world;
    const seen = new Set();
    for (const b of s.bombs) {
      seen.add(b.id);
      let o = W.bombs.get(b.id);
      if (!o) {
        const stick = new THREE.Mesh(G.stick, new THREE.MeshLambertMaterial({ color: col('#b5483a') }));
        stick.castShadow = true;
        const ring = new THREE.Mesh(G.ring, basic(b.owner === 'player' ? '#e8a33d' : '#ff5a3c', { opacity: 0.6, side: THREE.DoubleSide }));
        const fill = new THREE.Mesh(G.disc, basic(b.owner === 'player' ? '#e8a33d' : '#ff5a3c', { opacity: 0.12, side: THREE.DoubleSide }));
        ring.position.set(b.x * U, 0.07, b.y * U); fill.position.set(b.x * U, 0.06, b.y * U);
        ring.scale.setScalar(b.r * U); fill.scale.setScalar(b.r * U);
        W.group.add(stick, ring, fill);
        o = { stick, ring, fill };
        W.bombs.set(b.id, o);
      }
      const u = clamp(b.t / b.flight, 0, 1);
      const d = Math.hypot(b.x - b.x0, b.y - b.y0) * U;
      const y = b.landed ? 0.1 : 1.2 * (1 - u) + 4 * u * (1 - u) * (1.6 + d * 0.12) + 0.1;
      const x = lerp(b.x0, b.x, u) * U, z = lerp(b.y0, b.y, u) * U;
      o.stick.position.set(x, y, z);
      o.stick.rotation.set(b.landed ? Math.PI / 2 : r.time * 14, 0, b.landed ? 0.6 : r.time * 9);
      const left = b.flight + b.fuse - b.t;
      o.fill.material.opacity = 0.1 + (1 - clamp(left / (b.flight + b.fuse), 0, 1)) * 0.28 + (left < 0.5 ? Math.sin(r.time * 40) * 0.08 : 0);
      if (Math.random() < 0.6) emit(sparks, { x, y: y + 0.18, z, vx: (Math.random() - 0.5) * 1.5, vy: 1 + Math.random(), vz: (Math.random() - 0.5) * 1.5, grav: 6, life: 0.25, size: 0.06, color: '#ffe3a0', drag: 1 });
    }
    for (const [id, o] of W.bombs) {
      if (seen.has(id)) continue;
      W.group.remove(o.stick, o.ring, o.fill);
      o.stick.material.dispose(); o.ring.material.dispose(); o.fill.material.dispose();
      W.bombs.delete(id);
    }
  }

  /** Energy barriers across the doors of a room that is sealed for a fight. */
  function syncRooms(sim) {
    const s = sim.state, W = r.world, L = sim.level;
    if (!s.rooms || !L.rooms) return;
    W.barriers ||= new Map();
    for (const st of s.rooms) {
      const on = st.state === 'active';
      let g = W.barriers.get(st.id);
      if (!g && on) {
        g = new THREE.Group();
        for (const [x0, y0, x1, y1] of L.rooms[st.id].seal) {
          const w = (x1 - x0 + 1) * TS * U, d = (y1 - y0 + 1) * TS * U;
          const m = new THREE.Mesh(G.box, basic('#d8642e', { opacity: 0.3, side: THREE.DoubleSide }));
          m.scale.set(w, 3.4, d);
          m.position.set((x0 + x1 + 1) / 2 * TS * U, 1.7, (y0 + y1 + 1) / 2 * TS * U);
          g.add(m);
        }
        W.group.add(g);
        W.barriers.set(st.id, g);
      }
      if (g) {
        g.visible = on;
        if (on) for (const m of g.children) m.material.opacity = 0.24 + Math.sin(r.time * 6 + m.position.x) * 0.08;
      }
    }
  }

  function syncProps(sim, dt) {
    syncRooms(sim);
    const s = sim.state, W = r.world;
    for (const it of s.interactables) {
      let o = W.props.get(it.id);
      if (!o) {
        // dropped during the ride (or an exit opened by a hatch, a sync, a run event): make it now
        if (it.done || !(it.kind === 'gun' || it.kind === 'relic' || it.kind === 'ware' || it.kind === 'exit')) continue;
        o = makeProp(it);
        if (!o) continue;
        W.group.add(o.group);
        W.props.set(it.id, o);
        for (let i = 0; i < 14; i++) emit(sparks, { x: it.x * U, y: 0.2, z: it.y * U, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3, life: 0.5, size: 0.12, color: o.glow });
      }
      if (it.kind === 'gun' || it.kind === 'relic' || it.kind === 'ware') {
        o.group.visible = !it.done;
        o.spin.rotation.y += dt * 1.6;
        o.spin.position.y = 0.95 + Math.sin(r.time * 2.4 + it.id) * 0.08;
        o.ring.material.opacity = 0.5 + Math.sin(r.time * 4 + it.id) * 0.2;
      } else if (it.kind === 'cache') {
        if (o.beam) o.beam.visible = !it.done;
        if (o.lockRing) { o.lockRing.visible = Boolean(it.secret) && !it.done; o.lockRing.material.opacity = 0.5 + Math.sin(r.time * 3 + it.id) * 0.25; }
        const target = it.done ? 1 : 0;
        if (o.open !== target) { o.open += Math.sign(target - o.open) * Math.min(Math.abs(target - o.open), dt * 3); o.lid.rotation.z = o.open * 2.2; }
      } else if (it.kind === 'objective') {
        if (it.item === 'relay') {
          if (it.done) { if (o.lamp) o.lamp.visible = false; if (Math.random() < 0.6) emit(sparks, { x: it.x * U + (Math.random() - 0.5) * 0.4, y: 1 + Math.random() * 3, z: it.y * U + (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 2, life: 0.3, size: 0.12, color: '#9fe8ff' }); if (Math.random() < 0.12) emit(dust, { x: it.x * U, y: 3.6, z: it.y * U, vx: 0.4, vy: 1.6, vz: 0.1, life: 3, size: 0.8, grow: 3, a: 0.35, color: '#30343c', drag: 0.2 }); }
        } else if (it.item === 'stake') {
          if (it.done && Math.random() < 0.5) emit(sparks, { x: it.x * U + (Math.random() - 0.5) * 0.2, y: 0.9 + Math.random() * 0.6, z: it.y * U + (Math.random() - 0.5) * 0.2, vx: (Math.random() - 0.5) * 0.4, vy: 1.2 + Math.random(), vz: (Math.random() - 0.5) * 0.4, life: 0.9, size: 0.12, color: '#ffb35c', drag: 0.5 });
          if (it.done && Math.random() < 0.15) emit(dust, { x: it.x * U, y: 1.6, z: it.y * U, vx: 0.4, vy: 1.6, vz: 0.1, life: 3, size: 0.8, grow: 3, a: 0.35, color: '#4a4038', drag: 0.2 });
        } else o.group.visible = !it.done;
        if (o.spin) { o.spin.rotation.y += dt * 1.2; o.spin.position.y += Math.sin(r.time * 2) * dt * 0.08; }
      } else if (it.kind === 'exit') {
        const active = s.extract.active && s.extract.id === it.id, xt = extractTime(s);
        o.ring.material.opacity = active ? 0.9 : 0.35 + Math.sin(r.time * 2) * 0.1;
        o.fill.material.opacity = active ? 0.12 + (s.extract.t / xt) * 0.3 : 0;
        o.fill.scale.setScalar(active ? PLAYER.extractRadius * U * Math.min(1, s.extract.t / xt) : 0.01);
        // sealed by containment: the ring goes red
        const sealed = it.sealT > 0;
        if (o.sealed !== sealed) { o.sealed = sealed; o.ring.material.color.copy(col(sealed ? '#ff3a3a' : '#a9c98f')); }
      } else if (it.kind === 'infra' && o.lamp) {
        // the tower's colours: cyan connected, amber restricted, green by hand, violet corrupted, grey offline
        const st = infraStatus(sim, it);
        if (o.status !== st.id) { o.status = st.id; const c = col(st.colour); o.lamp.material.color.copy(c); if (o.ring) o.ring.material.color.copy(c); }
        const flick = st.id === 'corrupted' ? (Math.random() < 0.12 ? 0.15 : 1) : 1;
        o.lamp.material.opacity = (st.id === 'offline' ? 0.25 : 0.95) * flick;
        if (o.ring) o.ring.material.opacity = (st.id === 'offline' ? 0.15 : 0.45 + Math.sin(r.time * 2.5 + it.id) * 0.15) * flick;
        // a boss's parts: the flare pot and the node spin while they work, the conduit's core goes dark with it
        if (o.spin) { o.spin.visible = !it.done; o.spin.rotation.y += dt * (it.sys === 'node' ? 0.8 : 2.5); o.spin.scale.y = (it.sys === 'node' ? 1.1 : 0.45) * (1 + Math.sin(r.time * 3 + it.id) * 0.08); }
        if (o.core) o.core.material.opacity = st.id === 'offline' ? 0.1 : 0.6 + Math.sin(r.time * 9) * 0.3;
        if (it.done && it.sys === 'beacon' && Math.random() < 0.3) emit(dust, { x: it.x * U, y: 2.4, z: it.y * U, vx: 0.3, vy: 1.4, vz: 0.1, life: 2.4, size: 0.6, grow: 3, a: 0.3, color: '#3a2a2a', drag: 0.2 });
        if (o.ringB) { o.ringB.material.color.copy(o.ring.material.color); o.ringB.material.opacity = o.ring.material.opacity; o.wire.material.opacity = st.id === 'offline' ? 0.08 : 0.25 + (it.syncT > 0 ? 0.5 : 0); }
        if (o.screen) o.screen.material.opacity = it.done ? 0.12 : 0.85 * flick;
        // a shortcut's shutter rolls up into the lintel once it is open
        if (o.shutter) { const up = it.done && !it.survey ? 1 : 0; o.shutterY += Math.sign(up - o.shutterY) * Math.min(Math.abs(up - o.shutterY), dt * 0.8); o.shutter.position.y = 0.05 + o.shutterY * 2.3; o.shutter.scale.y = 1 - o.shutterY * 0.85; }
      }
    }
    // pickups
    const seen = new Set();
    for (const k of s.pickups) {
      seen.add(k.id);
      let m = W.pickups.get(k.id);
      if (!m) {
        if (k.kind === 'cash') m = new THREE.Mesh(G.coin, new THREE.MeshLambertMaterial({ color: col('#e8b84a'), emissive: col('#5a3a08') }));
        else if (k.kind === 'heart') { m = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#ff5a6a'), toneMapped: false })); m.scale.set(0.3, 0.3, 0.3); }
        else if (k.kind === 'pulse') { m = new THREE.Mesh(G.crystal, new THREE.MeshBasicMaterial({ color: col('#6fd6ff'), toneMapped: false })); m.scale.set(0.3, 0.42, 0.3); }
        else if (k.kind === 'ammo') { m = new THREE.Mesh(G.box, new THREE.MeshLambertMaterial({ color: col(k.ammo === 'shells' ? '#b5483a' : '#c9a05a'), emissive: col('#3a2408') })); m.scale.set(0.26, 0.16, 0.18); }
        else { m = new THREE.Mesh(G.box, new THREE.MeshLambertMaterial({ color: col('#8a5a36'), emissive: col('#3a2408') })); m.scale.set(0.4, 0.28, 0.2); }
        m.castShadow = true;
        W.group.add(m);
        W.pickups.set(k.id, m);
      }
      m.position.set(k.x * U, 0.32 + Math.sin(r.time * 3 + k.id) * 0.07, k.y * U);
      m.rotation.y = r.time * 2 + k.id;
      if (k.kind === 'cash') m.rotation.x = Math.PI / 2;
    }
    for (const [id, m] of W.pickups) if (!seen.has(id)) { W.group.remove(m); m.material.dispose(); W.pickups.delete(id); }
  }

  /** How lit the level's own lamps are at a spot: out in a blackout, low on emergency power, flickering when corrupted. */
  function powerAt(s, x, z) {
    const B = s.blackout;
    if (B && inBlackout(s, x / U, z / U)) return B.corrupt && Math.random() < 0.05 ? 0.8 : 0.04;
    return towerValue(s, 'power') < TOWER.low ? 0.6 : 1;
  }
  function syncLights(sim, dt) {
    const s = sim.state, p = s.player, W = r.world;
    const dark = sim.level.neon ? 0.85 : sim.level.city ? Math.max(0.7, darkness(sim)) : darkness(sim);
    const ride = s.mode !== 'town';
    for (const f of flashes) { f.t = Math.max(0, f.t - dt); if (f.t <= 0) f.light.intensity = 0; }
    const px = p.x * U, pz = p.y * U;
    const sources = [];
    for (const l of s.lights) {
      const flick = l.kind === 'flare' ? 1 : 0.85 + Math.sin(r.time * 11 + l.x) * 0.08 + Math.random() * 0.07;
      const fade = l.t > 0 && l.t < 1.5 ? l.t / 1.5 : 1;
      const blast = l.kind === 'blast';
      sources.push({ x: l.x * U, y: l.kind === 'flare' ? 3 : 0.8, z: l.y * U, color: l.kind === 'flare' ? '#ff5a3a' : '#ff9a4a', i: (l.kind === 'flare' ? 4 : blast ? 5 : 1.4 + dark * 1.2) * flick * fade, d: l.r * U * 1.7, pri: 1 });
    }
    if (dark > 0.12) {
      for (const l of W.glowSrc) {
        if (l.kind === 'fire') continue;
        const d2 = (l.x - px) ** 2 + (l.z - pz) ** 2;
        if (d2 > 34 * 34) continue;
        const pw = ride ? powerAt(s, l.x, l.z) : 1;
        if (pw < 0.1) continue;
        sources.push({ x: l.x, y: l.y, z: l.z, rgb: l.c, i: (l.kind === 'window' ? 0.9 : l.kind === 'glow' ? 1.6 : l.kind === 'shaft' ? 2.2 : 1.7) * dark * pw, d: l.r * 1.25, pri: 0, d2 });
      }
    }
    for (const it of s.interactables) {
      if (it.kind === 'objective' && it.item === 'shard' && !it.done) sources.push({ x: it.x * U, y: 2, z: it.y * U, color: '#9b8cff', i: 2.2 + Math.sin(r.time * 2) * 0.4, d: 11, pri: 1 });
      if (it.kind === 'exit' && s.extract.active && s.extract.id === it.id) sources.push({ x: it.x * U, y: 2.2, z: it.y * U, color: '#ffb35c', i: 1.2 + dark * 1.4, d: 9, pri: 1 });
      // emergency lighting: the exits glow red in the dark, and while containment holds them sealed
      if (it.kind === 'exit' && !it.done && ride && (inBlackout(s, it.x, it.y) || it.sealT > 0)) sources.push({ x: it.x * U, y: 2.6, z: it.y * U, color: '#ff2a2a', i: 2.2 + Math.sin(r.time * 4) * 0.6, d: 11, pri: 1 });
    }
    sources.sort((a, b) => (b.pri - a.pri) || (((a.x - px) ** 2 + (a.z - pz) ** 2) - ((b.x - px) ** 2 + (b.z - pz) ** 2)));
    worldLights.forEach((light, i) => {
      const src = sources[i];
      if (!src) { light.intensity = 0; return; }
      light.position.set(src.x, src.y, src.z);
      if (src.rgb) light.color.setRGB(src.rgb[0], src.rgb[1], src.rgb[2]).convertSRGBToLinear();
      else light.color.copy(col(src.color));
      light.intensity = src.i;
      light.distance = src.d;
    });
    // halos
    let n = 0;
    for (const l of W.glowSrc) {
      if (n >= glows.capacity) break;
      if ((l.x - px) ** 2 + (l.z - pz) ** 2 > 70 * 70) continue;
      const fire = l.kind === 'fire';
      const pw = ride && !fire ? powerAt(s, l.x, l.z) : 1;
      if (pw < 0.1) continue;
      const flick = (fire ? 0.8 + Math.sin(r.time * 13 + l.x) * 0.12 + Math.random() * 0.1 : 1) * pw;
      glows.P[n * 3] = l.x; glows.P[n * 3 + 1] = l.y; glows.P[n * 3 + 2] = l.z;
      const neon = l.kind === 'neon';
      glows.C[n * 3] = l.c[0]; glows.C[n * 3 + 1] = l.c[1] * (neon ? 1 : 0.8); glows.C[n * 3 + 2] = l.c[2] * (neon ? 1 : 0.6);
      glows.S[n] = (fire ? 1.5 : l.kind === 'window' ? 1.3 : l.kind === 'shaft' ? 3.2 : neon ? 1.5 : 0.9) * flick;
      glows.A[n] = ((fire ? 0.5 : 0.16) + dark * (fire ? 0.3 : 0.5)) * (post && QUALITY[r.quality].fx >= 0.7 ? 0.55 : 1);   // bloom does most of the work when it is on
      n++;
      if (fire && Math.random() < 0.3 && n < glows.capacity) emit(sparks, { x: l.x + (Math.random() - 0.5) * 0.3, y: 0.4, z: l.z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.3, vy: 1 + Math.random(), vz: (Math.random() - 0.5) * 0.3, life: 1, size: 0.07, color: '#ffb35c', drag: 0.5 });
    }
    // red emergency halos over the exits in a blackout
    if (ride) for (const it of s.interactables) {
      if (n >= glows.capacity || it.kind !== 'exit' || it.done || !(inBlackout(s, it.x, it.y) || it.sealT > 0)) continue;
      glows.P[n * 3] = it.x * U; glows.P[n * 3 + 1] = 2.6; glows.P[n * 3 + 2] = it.y * U;
      glows.C[n * 3] = 1; glows.C[n * 3 + 1] = 0.12; glows.C[n * 3 + 2] = 0.1;
      glows.S[n] = 2.2; glows.A[n] = 0.55 + Math.sin(r.time * 4) * 0.2;
      n++;
    }
    glows.geo.setDrawRange(0, n);
    for (const k of ['position', 'pcolor', 'psize', 'palpha']) glows.geo.attributes[k].needsUpdate = true;
    syncLinks(sim);
  }

  // support links: a thin cyan line from each support unit to the allies it covers
  const linkGeo = new THREE.BufferGeometry();
  linkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
  const links = new THREE.LineSegments(linkGeo, new THREE.LineBasicMaterial({ color: col(TOWER.status.connected.colour), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  links.frustumCulled = false;
  scene.add(links);
  function syncLinks(sim) {
    const s = sim.state, P = linkGeo.attributes.position.array;
    let n = 0;
    if (s.mode !== 'town') {
      const byId = new Map(s.enemies.map((e) => [e.id, e]));
      for (const e of s.enemies) {
        if (!e.link || e.dead || n >= 64 || !(e.spotted || isVisible(sim, e.x, e.y))) continue;
        const sup = byId.get(e.link);
        if (!sup || sup.dead) continue;
        P.set([sup.x * U, 1.35, sup.y * U, e.x * U, 1.2, e.y * U], n * 6);
        n++;
      }
    }
    linkGeo.setDrawRange(0, n * 2);
    linkGeo.attributes.position.needsUpdate = true;
    links.material.opacity = 0.45 + Math.sin(r.time * 6) * 0.2;
    links.visible = n > 0;
  }

  function setSky(top, horizon, bottom) {
    const pa = skyGeo.attributes.position;
    const ct = col(top), ch = col(horizon), cb = col(bottom);
    const c = new THREE.Color();
    for (let i = 0; i < pa.count; i++) {
      const y = pa.getY(i) / 600;
      if (y >= 0) c.copy(ch).lerp(ct, Math.pow(y, 0.55));
      else c.copy(ch).lerp(cb, Math.min(1, -y * 5));
      skyColors[i * 3] = c.r; skyColors[i * 3 + 1] = c.g; skyColors[i * 3 + 2] = c.b;
    }
    skyGeo.attributes.color.needsUpdate = true;
  }

  function updateEnvironment(sim, dt) {
    const s = sim.state, p = s.player, L = sim.level;
    // under a roof on the deck (the Low Tide, the back rooms) the look eases into the interior's
    // (places.js `interiors`, by L.areas id; `interior` for any other roofed room)
    const placeDef = r.place && PLACES[r.place];
    if ((placeDef?.interior || placeDef?.interiors) && r.world) {
      const area = (L.areas || []).find((a) => a.open && p.x > a.x0 && p.x < a.x1 && p.y > a.y0 && p.y < a.y1);
      const inName = (area && placeDef.interiors?.[area.id]) || (r.world.built.insideRoof?.(p.x * U, p.y * U) ? placeDef.interior : null);
      if (inName && inName !== r.interior && r.placeMix <= 0.01) r.interior = inName;   // switch only from outside
      const want = inName && inName === r.interior ? 1 : 0;
      r.indoor = area ? (placeDef.interiors?.[area.id] ? 1 : 0) || (r.world.built.insideRoof?.(p.x * U, p.y * U) ? 1 : 0) : 0;
      if (want !== r.placeMix && r.interior) {
        r.placeMix = clamp(r.placeMix + Math.sign(want - r.placeMix) * dt * 1.5, 0, 1);
        applyPlace(placeDef, PLACES[r.interior], r.placeMix);
      }
    }
    const town = s.mode === 'town';
    const mine = L.dark || Boolean(L.ambient);
    const hollow = L.theme === 'hollow';
    const n = L.ambient ? 0 : hollow ? 1 : mine ? 1 : nightFactor(s);
    const bonus = s.config.sundownBonus ?? 0;
    const pre = town ? 0.55 : s.noClock ? 0.2 : clamp(clockTime(s) / (CLOCK.dusk + bonus), 0, 1);
    const R = visionRadius(sim) * U;
    const a = clamp(n * 2, 0, 1), b = clamp(n * 2 - 1, 0, 1);
    let sunCol, sunI, hemiSky, hemiGround, hemiI, fogCol, fogNear, fogFar, skyTop, skyHor, elev;
    if (n <= 0) {
      sunCol = mix('#fff4e2', '#ffd29a', pre * pre);
      sunI = lerp(1.08, 0.92, pre);
      hemiSky = mix('#bcd4f2', '#e8c09a', pre);
      hemiGround = new THREE.Color('#9a7450');
      hemiI = 0.56;
      fogCol = mix('#e9d6ba', '#ecc096', pre);
      fogNear = 55; fogFar = 170;
      skyTop = mix('#4f86c6', '#6a7fb0', pre);
      skyHor = mix('#f2e2c8', '#f6c690', pre);
      elev = lerp(1.0, 0.42, pre);
    } else {
      sunCol = b > 0 ? mix('#ff8a4a', '#8fa6ff', b) : mix('#ffd29a', '#ff8a4a', a);
      sunI = lerp(lerp(0.92, 0.62, a), 0.2, b);
      hemiSky = mix(mix('#e8c09a', '#d07a6a', a), '#222c52', b);
      hemiGround = mix('#6a4a38', '#0d0d16', b);
      hemiI = lerp(0.5, 0.32, b);
      fogCol = mix(mix('#ecc096', '#c97a5e', a), '#0a0e1a', b);
      fogNear = lerp(34, 3, n);
      fogFar = lerp(120, R * 1.8 + 6, n);
      skyTop = mix(mix('#6a7fb0', '#3a3f78', a), '#05070f', b);
      skyHor = mix(mix('#f6c690', '#ff8a5a', a), '#141a30', b);
      elev = b > 0 ? 0.9 : lerp(0.42, 0.05, a);
    }
    if (hollow) {
      // cold stone murk; the violet and green are the Hollow's own glow, not the air
      fogCol = fogCol.clone().lerp(new THREE.Color('#1e1c1e'), 0.85);
      fogNear = 4; fogFar = Math.max(22, R * 2.1);
      hemiSky = new THREE.Color('#5c5a64'); hemiGround = new THREE.Color('#17140f'); hemiI = 0.5;
      sunCol = new THREE.Color('#8e8a9c'); sunI = 0.32;
      skyTop = new THREE.Color('#0a0909'); skyHor = new THREE.Color('#242022');
    }
    if (mine && !L.ambient) {
      fogCol = new THREE.Color('#070605'); fogNear = 2.5; fogFar = Math.max(17, R * 1.7 + 4);
      hemiSky = new THREE.Color('#6a5a4a'); hemiGround = new THREE.Color('#141010'); hemiI = 0.2;
      sunI = 0;
      skyTop = new THREE.Color('#000000'); skyHor = new THREE.Color('#070605');
    }
    if (L.city) {
      // inside the Spire: house lights before lockdown, emergency red after
      sunCol = mix('#9aa8ff', '#ff5a6a', n); sunI = lerp(0.46, 0.2, n);
      hemiSky = mix('#6c7098', '#6a3048', n); hemiGround = new THREE.Color('#2a2430'); hemiI = lerp(0.58, 0.4, n);   // the light grid brings the colour now
      fogCol = mix('#1a1734', '#170a10', n); fogNear = lerp(16, 3, n); fogFar = lerp(88, R * 1.8 + 6, n);
      skyTop = new THREE.Color('#07060f'); skyHor = mix('#2a1f4a', '#3a1018', n);
      elev = 0.95;
    }
    const amb = L.ambient || null;
    if (amb) {
      fogCol = new THREE.Color(amb.fog); fogNear = amb.near; fogFar = amb.far;
      hemiSky = new THREE.Color(amb.sky); hemiGround = new THREE.Color(amb.ground); hemiI = amb.hemi;
      sunCol = new THREE.Color(amb.sun); sunI = amb.sunI;
      skyTop = new THREE.Color(amb.fog); skyHor = new THREE.Color(amb.fog);
      elev = 1.25;
    }
    // the place may set its own air (places.js light: the deck's warm tungsten rather than the level's blue)
    const PL = r.place && PLACES[r.place].light;
    if (PL && PL.sky) {
      const inner = r.placeMix > 0 && r.interior && PLACES[r.interior]?.light;
      const pick = (k) => (inner && inner[k] != null ? mix(PL[k], inner[k], r.placeMix) : new THREE.Color(PL[k]));
      hemiSky = pick('sky'); hemiGround = pick('ground'); hemiI = lerp(PL.hemi, inner?.hemi ?? PL.hemi, r.placeMix || 0);
      if (PL.sun) { sunCol = new THREE.Color(PL.sun); sunI = PL.sunI ?? sunI; }
      if (PL.fog) fogCol = pick('fog');
    }
    // the tower's power: a full blackout (or Rook inside a partial one) takes most of the light; low power some
    let pw = 1;
    if (!town && s.blackout && inBlackout(s, p.x, p.y)) pw = s.blackout.corrupt && Math.random() < 0.06 ? 0.85 : s.blackout.kind === 'full' ? 0.32 : 0.5;
    else if (!town && towerValue(s, 'power') < TOWER.low) pw = 0.75;
    hemiI *= pw; sunI *= pw;
    if (pw < 1) { fogCol = fogCol.clone().multiplyScalar(0.4 + pw * 0.6); if (s.blackout) fogCol.lerp(new THREE.Color('#200406'), (1 - pw) * 0.5); }
    {
      const full = !town && s.blackout?.kind === 'full';
      const g = full ? (s.blackout.corrupt && Math.random() < 0.08 ? 0.7 : 0.1) : pw < 1 ? 0.55 + pw * 0.45 : 1;
      assets.glowMaterial().color.setScalar(g);       // neon, signs, lit windows
      // the light grid (every lamp in the level): out in a full blackout, cut inside a partial one, low on low power
      const B = !town && s.blackout;
      assets.setGridPower(full ? 0.08 : !town && towerValue(s, 'power') < TOWER.low ? 0.6 : 1,
        B && B.kind !== 'full' ? { x: B.x * U, z: B.y * U, r: (B.r || 0) * U, keep: B.corrupt && Math.random() < 0.05 ? 0.8 : 0.04 } : null);
    }
    const lin = (c) => c.clone().convertSRGBToLinear();
    scene.fog.color.copy(lin(fogCol)).multiplyScalar(r.hazeFog ?? 1);   // places.js haze.fog
    scene.fog.near = fogNear; scene.fog.far = fogFar;
    scene.background = scene.fog.color;
    hemi.color.copy(lin(hemiSky)); hemi.groundColor.copy(lin(hemiGround)); hemi.intensity = hemiI;
    sun.color.copy(lin(sunCol)); sun.intensity = sunI;
    const az = b > 0 ? 2.2 : -2.3;
    const dir = tmp2.set(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)).normalize();
    const px = p.x * U, pz = p.y * U;
    sun.position.set(px + dir.x * 70, dir.y * 70, pz + dir.z * 70);
    sun.target.position.set(px, 0, pz);
    sun.target.updateMatrixWorld();
    sun.castShadow = QUALITY[r.quality].shadows > 0 && !mine && sunI > 0.24;
    sunDisc.visible = b < 0.5 && !mine && !hollow && !L.city;
    sunDisc.position.copy(camera.position).addScaledVector(dir, 520);
    sunDisc.lookAt(camera.position);
    sunDisc.material.color.copy(lin(sunCol)).multiplyScalar(1.5);
    moonDisc.visible = b >= 0.5 && !mine && !L.city;
    moonDisc.position.copy(camera.position).addScaledVector(dir, 520);
    moonDisc.lookAt(camera.position);
    stars.material.opacity = mine || L.city ? 0 : b * 0.95;
    stars.position.copy(camera.position);
    sky.position.copy(camera.position);
    mesas.position.set(camera.position.x, 0, camera.position.z);
    mesas.visible = !mine;
    const panoName = L.city || L.theme === 'deck' ? 'city' : L.theme === 'hollow' ? 'hollow' : null;
    const pano = panoName ? panoFor(panoName) : null;
    if (pano) {
      sky.material = pano;
      // dimmer from the deck, and the whole tower goes red at lockdown
      const k = L.theme === 'deck' ? 0.7 : 1;
      if (hollow) pano.color.setRGB(0.9, 0.88, 0.88);
      else pano.color.setRGB(k * (1 - n * 0.15), k * (1 - n * 0.55), k * (1 - n * 0.5));
      mesas.visible = false;
    } else sky.material = skyFlat;
    mesaMat.color.copy(lin(mix(mix('#a8705a', '#6a3a48', a), '#0c0e18', b)));
    if (hollow) mesaMat.color.copy(col('#151314'));
    outerGround.material.color.copy(lin(mix(mix('#c99a6a', '#8a5a44', a), '#0a0c14', b)));
    if (L.city) { mesaMat.color.copy(col('#0b0a14')); outerGround.material.color.copy(col('#0b0a14')); }
    outerGround.visible = !mine;
    r.envT -= dt;
    if (r.envT <= 0) {
      r.envT = 0.5;
      setSky(`#${skyTop.getHexString()}`, `#${skyHor.getHexString()}`, `#${fogCol.getHexString()}`);
    }
    // The drifter's own light in the dark. It hangs above and a little behind them, so the camera
    // sees them lit rather than as a silhouette.
    lantern.intensity = L.ambient ? 0.9 : mine ? 2.3 : Math.max(L.city ? 0.8 : 0, n * 1.9) + (hollow ? 0.5 : 0);
    lantern.distance = R * 1.35 + 3;
    lantern.color.copy(col(hollow ? '#dcd6d0' : '#ffc98a'));
    lantern.position.set(px - Math.cos(r.yaw) * 0.7, 2.3, pz - Math.sin(r.yaw) * 0.7);
  }

  // ---------------------------------------------------------------- frame
  r.frame = 0;
  r.draw = (sim, dt, ui = {}) => {
    const W = r.world;
    if (!W) return;
    r.frame++;
    r.time += dt;
    r.touch = Boolean(ui.touch);
    r.pad = ui.pad || null;
    r.kick = Math.max(0, r.kick - dt * 9);
    r.blood = Math.max(0, (r.blood || 0) - dt * 0.45);
    {
      const P = sim.state.player;
      if (P.oc > 0 && Math.random() < 0.7) emit(sparks, { x: P.x * U + (Math.random() - 0.5) * 0.4, y: 0.3 + Math.random() * 1.4, z: P.y * U + (Math.random() - 0.5) * 0.4, vy: 0.4, life: 0.35, size: 0.08, color: '#ff3fa4' });
      if (P.crash > 0 && Math.random() < 0.25) emit(sparks, { x: P.x * U, y: 1.5, z: P.y * U, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 2, vz: (Math.random() - 0.5) * 2, life: 0.2, size: 0.06, color: '#ff5a4a' });
      // smoke hanging in the rooms that have it (L.haze), lit in the place's air colour
      for (const h of W.haze) if (Math.random() < h.density * 0.3 && (h.x - P.x * U) ** 2 + (h.z - P.y * U) ** 2 < 500) { const an = Math.random() * TAU, rr = Math.sqrt(Math.random()) * h.r * 0.5; emit(dust, { x: h.x + Math.cos(an) * rr, y: 1.1 + Math.random() * 1.6, z: h.z + Math.sin(an) * rr, vx: (Math.random() - 0.5) * 0.12, vy: 0.04, vz: (Math.random() - 0.5) * 0.12, life: 7, size: 0.9, grow: 2.2, a: 0.045 + h.density * 0.04, color: r.hazeHex || '#c8a080', drag: 0.1 }); }
      // steam from the vents near Rook
      for (const v of W.vents) if (Math.random() < 0.18 && (v.x - P.x * U) ** 2 + (v.z - P.y * U) ** 2 < 600) emit(dust, { x: v.x + (Math.random() - 0.5) * 0.4, y: v.y, z: v.z + (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * 0.2, vy: 0.5 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.2, life: 2.6, size: 0.5, grow: 2.6, a: 0.1, color: '#9aa0b8', drag: 0.3 });
      // burning wreckage
      for (const h of sim.state.hazards || []) if (Math.random() < 0.8) { const an = Math.random() * TAU, rr = Math.random() * h.r * U; emit(sparks, { x: h.x * U + Math.cos(an) * rr, y: 0.1, z: h.y * U + Math.sin(an) * rr, vx: (Math.random() - 0.5) * 0.5, vy: 1.5 + Math.random() * 2, vz: (Math.random() - 0.5) * 0.5, life: 0.6 + Math.random() * 0.4, size: 0.16, color: Math.random() < 0.5 ? '#ff8a3a' : '#ffd27a', drag: 0.6 }); }
    }
    r.hitMarker = Math.max(0, r.hitMarker - dt);
    r.shake = Math.max(0, r.shake - dt * 30);
    if (!ui.cameraUpdated) r.updateCamera(sim, dt);
    syncPlayer(sim, dt);
    if (ui.noHud && !ui.showPlayer && W.player) W.player.root.visible = false;
    syncEnemies(sim, dt);
    syncNpcs(sim, dt);
    actorShadows();
    updateTelegraphs(sim);
    syncBullets(sim);
    syncBombs(sim, dt);
    syncProps(sim, dt);
    syncLights(sim, dt);
    const p = sim.state.player;
    const near = [{ x: p.x * U, z: p.y * U }];
    for (const n of sim.state.npcs) near.push({ x: n.x * U, z: n.y * U });
    W.built.update(dt, p.x * U, p.y * U, near);
    stepSystem(sparks, dt);
    stepSystem(dust, dt);
    updateEnvironment(sim, dt);
    updateWeather(sim);
    const fx = QUALITY[r.quality].fx;
    if (post && fx >= 0.7 && r.post !== false) {
      gl.getDrawingBufferSize(bufSize);
      try { post.render(scene, camera, bufSize.x, bufSize.y, { msaa: r.quality === 0, top: r.quality === 0, bloom: sim.level.neon || sim.level.city ? 0.9 : sim.level.ambient ? 0.7 : 0.55 }); }
      catch (err) { console.warn('Post-processing failed; drawing directly', err); post = null; gl.setRenderTarget(null); gl.render(scene, camera); }
    } else gl.render(scene, camera);
    hud.setTransform(r.view.dpr, 0, 0, r.view.dpr, 0, 0);
    hud.clearRect(0, 0, r.view.w, r.view.h);
    if (!ui.noHud) drawHUD(r, hud, sim, dt, ui);
    // Drop to a cheaper tier if the frame rate stays low.
    if (r.warmup > 0) r.warmup -= dt;
    else if (dt > 0 && r.autoQuality) {
      r.frameAvg = lerp(r.frameAvg, dt, 0.05);
      if (r.frameAvg > 1 / 34 && r.quality < QUALITY.length - 1) {
        r.slowT += dt;
        if (r.slowT > 2.5) { setQuality(r.quality + 1); r.slowT = 0; r.warmup = 1.5; }
      } else r.slowT = Math.max(0, r.slowT - dt);
    }
  };

  r.resize();
  // tests/wreckfoot.mjs: how much floor a posed wreck covers
  r.measureWreck = (look, pose, off, turn) => measureWreck(THREE, actors, look, pose, off, turn);
  return r;
}
