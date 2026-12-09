// Loads the baked model packs (see tools/bake-assets.mjs) and hands out geometry and materials.
// Models are vertex-coloured; the world's surface detail is the triplanar library in surfaces.js.
import { ASSET_PACKS } from '../data/models.js';
import { SURF, surfaceOf, refineSurface, SURFACES, GRID_PARS, SURF_PARS, SURF_ALBEDO, SURF_ROUGH, SURF_METAL, SURF_NORMAL, SURF_WET_REFLECT } from './surfaces.js';

const T = () => window.THREE;

// Colours are stored rgb + one spare byte; expose them as a 3-component
// attribute (a 4-component one would switch three.js to vertex alpha).
export function colorAttribute(bytes) {
  const THREE = T();
  return new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(bytes, 4), 3, 0, true);
}

// The spare byte is the surface code (surfaces.js): the same bytes, read as a 1-component attribute.
export function surfAttribute(bytes) {
  const THREE = T();
  return new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(bytes, 4), 1, 3, true);
}
// A model placed on its own (doors, props): its surface by name, refined per vertex by colour.
const surfCache = new Map();
function modelSurf(name, col, n) {
  const THREE = T();
  let b = surfCache.get(name);
  if (!b) {
    const sc = surfaceOf(name);
    b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = refineSurface(sc, col[i * 4], col[i * 4 + 1], col[i * 4 + 2]);
    surfCache.set(name, b);
  }
  return new THREE.BufferAttribute(b, 1, true);
}

function decodeBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---- recolouring -----------------------------------------------------------
// A tint is a function (r, g, b) -> [r, g, b] on sRGB bytes, applied per vertex.
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (mx === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h, s, l];
}
function rgb(h, s, l) {
  const f = (p, q, t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}
export const color = { hsl, rgb };

// Replace a hue band with another colour family, keeping the light/dark ramp.
// from: [hueMin, hueMax] (0..1, may wrap), to: {h, s, l} multipliers/targets.
export function remap(rules) {
  return (r, g, b) => {
    const [h, s, l] = hsl(r, g, b);
    for (const rule of rules) {
      const inHue = rule.hue ? (rule.hue[0] <= rule.hue[1] ? h >= rule.hue[0] && h <= rule.hue[1] : h >= rule.hue[0] || h <= rule.hue[1]) : true;
      const inSat = rule.sat ? s >= rule.sat[0] && s <= rule.sat[1] : true;
      const inLit = rule.lit ? l >= rule.lit[0] && l <= rule.lit[1] : true;
      if (inHue && inSat && inLit) {
        const nh = rule.h !== undefined ? rule.h : h;
        const ns = rule.s !== undefined ? rule.s : Math.min(1, s * (rule.sMul ?? 1));
        const nl = Math.min(1, Math.max(0, (rule.l !== undefined ? rule.l : l) * (rule.lMul ?? 1) + (rule.lAdd ?? 0)));
        return rgb(nh, ns, nl);
      }
    }
    return [r, g, b];
  };
}
export function multiply(mr, mg, mb) {
  return (r, g, b) => [Math.min(255, r * mr), Math.min(255, g * mg), Math.min(255, b * mb)];
}
export function chain(...fns) {
  return (r, g, b) => { let c = [r, g, b]; for (const f of fns) if (f) c = f(c[0], c[1], c[2]); return c; };
}

export function createAssets() {
  const packs = new Map();
  const people = new Map();
  const rawCache = new Map();
  const geoCache = new Map();
  const tints = new Map();
  let material = null, skinned = null, glass = null, texBase = 'assets/';

  async function load(base = 'assets/', onProgress = () => {}) {
    texBase = base;
    let done = 0;
    const families = ['man', 'woman', 'robot', 'cyber', 'alien', 'rook', 'tin', 'wsoldier', 'wheavy', 'amos', 'quill', 'nell', 'june', 'tess', 'doc', 'hattie', 'opal', 'ashby', 'engraver', 'winslow', 'ganger', 'gunhand', 'breacher', 'saint', 'walker', 'husk', 'voss', 'sentry', 'enforcer', 'crusher', 'wardenboss', 'eli', 'turret', 'scoutdog', 'overseer'];
    // Packs that are baked but that no level uses yet are not downloaded.
    const NOT_YET = ['chr', 'spacemod'];
    // 'ph': photo-scanned props drawn in place of kit pieces and as clutter (tools/bake-props.py, js/gfx/props.js)
    const packIds = [...ASSET_PACKS.filter((p) => !NOT_YET.includes(p)), 'qg', 'ph']; // the old mini figures are no longer drawn
    const totalFiles = packIds.length + families.length;
    // the people packs and the world packs download side by side
    const peopleLoad = Promise.all(families.map(async (id) => {
      const res = await fetch(base + 'people-' + id + '.json');
      if (!res.ok) throw new Error('Could not load people-' + id + ' (' + res.status + ')');
      const json = await res.json();
      const bytes = decodeBase64(json.bin);
      json.bin = null;
      const pb = json.verts * 6, ib = json.indices * 2;
      people.set(id, {
        json,
        pos: new Int16Array(bytes.buffer, 0, json.verts * 3),
        idx: new Uint16Array(bytes.buffer, pb, json.indices),
        nrm: new Int8Array(bytes.buffer, pb + ib, json.verts * 3),
        col: new Uint8Array(bytes.buffer, pb + ib + json.verts * 3, json.verts * 4),
        skin: new Uint8Array(bytes.buffer, pb + ib + json.verts * 7, json.verts * 3),
      });
      done++;
      onProgress(done / totalFiles);
    }));
    const worldLoad = Promise.all(packIds.map(async (id) => {
      const res = await fetch(base + id + '.json');
      if (!res.ok) throw new Error('Could not load ' + id + ' (' + res.status + ')');
      const json = await res.json();
      const bytes = decodeBase64(json.bin);
      json.bin = null;
      const posBytes = json.verts * 6, idxBytes = json.indices * 2;
      packs.set(id, {
        json,
        pos: new Int16Array(bytes.buffer, 0, json.verts * 3),
        idx: new Uint16Array(bytes.buffer, posBytes, json.indices),
        nrm: new Int8Array(bytes.buffer, posBytes + idxBytes, json.verts * 3),
        col: new Uint8Array(bytes.buffer, posBytes + idxBytes + json.verts * 3, json.verts * 4),
      });
      done++;
      onProgress(done / totalFiles);
    }));
    await Promise.all([peopleLoad, worldLoad]);
    // a pack can borrow another family's clips (Rook moves on the human rig's animations)
    for (const p of people.values()) if (!p.json.clips && p.json.clipsFrom) p.json.clips = people.get(p.json.clipsFrom).json.clips;
  }

  function has(name) {
    const [id, key] = split(name);
    return packs.has(id) && !!packs.get(id).json.models[key];
  }
  function split(name) {
    const i = name.indexOf('/');
    return [name.slice(0, i), name.slice(i + 1)];
  }

  // Plain arrays for one model, positions in metres.
  function raw(name) {
    let r = rawCache.get(name);
    if (r) return r;
    const [id, key] = split(name);
    const pack = packs.get(id);
    const m = pack && pack.json.models[key];
    if (!m) throw new Error('Unknown model ' + name);
    const pos = new Float32Array(m.vc * 3);
    const src = pack.pos, inv = 1 / m.q;
    for (let i = 0; i < m.vc * 3; i++) pos[i] = src[m.vo * 3 + i] * inv;
    r = {
      name, vc: m.vc, ic: m.ic, pos,
      nrm: pack.nrm.subarray(m.vo * 3, m.vo * 3 + m.vc * 3),
      col: pack.col.subarray(m.vo * 4, m.vo * 4 + m.vc * 4),
      idx: pack.idx.subarray(m.io, m.io + m.ic),
      bb: m.bb, pivot: m.pivot || null,
    };
    rawCache.set(name, r);
    return r;
  }

  function registerTint(name, fn) { tints.set(name, fn); }
  // Vertex colours of a model after a named tint (cached).
  function colors(name, tint) {
    const r = raw(name);
    if (!tint) return r.col;
    const key = name + '|' + tint;
    let c = rawCache.get(key);
    if (c) return c;
    const fn = typeof tint === 'function' ? tint : tints.get(tint);
    if (!fn) throw new Error('Unknown tint ' + tint);
    c = new Uint8Array(r.col.length);
    const memo = new Map();
    for (let i = 0; i < r.vc; i++) {
      const k = (r.col[i * 4] << 16) | (r.col[i * 4 + 1] << 8) | r.col[i * 4 + 2];
      let v = memo.get(k);
      if (!v) { v = fn(r.col[i * 4], r.col[i * 4 + 1], r.col[i * 4 + 2]); memo.set(k, v); }
      c[i * 4] = v[0]; c[i * 4 + 1] = v[1]; c[i * 4 + 2] = v[2]; c[i * 4 + 3] = r.col[i * 4 + 3];
    }
    if (typeof tint !== 'function') rawCache.set(key, c);
    return c;
  }

  function geometry(name, tint) {
    const key = name + '|' + (typeof tint === 'string' ? tint : '');
    if (typeof tint !== 'function' && geoCache.has(key)) return geoCache.get(key);
    const THREE = T();
    const r = raw(name);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(r.nrm, 3, true));
    const cb = colors(name, tint);
    g.setAttribute('color', colorAttribute(cb));
    g.setAttribute('surf', modelSurf(name, cb, r.vc));
    g.setIndex(new THREE.BufferAttribute(r.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    if (typeof tint !== 'function') geoCache.set(key, g);
    return g;
  }

  // ---- materials ------------------------------------------------------------------------------
  // Two families, one per kind of machine. On the two better quality tiers ("pbr"): MeshStandardMaterial,
  // lit per pixel, with roughness, metalness and the scene's environment map; the world wears the surface
  // library (surfaces.js). On the lowest tier (phones, SwiftShader): MeshLambertMaterial, lit per vertex,
  // with the old one-texture detail. Both read the level's light grid per pixel. Every material made here
  // exists in both forms; swapMaterials() moves a scene between them when the tier changes.
  let pbr = true, webgl2 = true, tierNow = 0;
  const twins = new Map();            // material -> { lo, hi }
  // a rim of light round characters, so they read against dark streets; one colour for the whole scene
  const rim = { color: { value: null }, power: { value: 2.6 } };
  // the old tileable detail texture (assets/tex/detail.png): red (plated metal) on walls, green (worn
  // concrete) on floors; the lowest tier's only surface detail (tools/detail-from-photos.py)
  const detail = { map: { value: null }, scale: { value: 0.25 }, amount: { value: 0.32 } };
  const blank = () => { const t = new (T().DataTexture)(new Uint8Array([0, 0, 0, 255]), 1, 1, T().RGBAFormat); t.needsUpdate = true; return t; };
  // the light grid of the level being drawn (surfaces.js buildLightGrid)
  const grid = { gridTex: { value: null }, gridDirTex: { value: null }, gridXf: { value: null }, gridGain: { value: 1 }, gridCut: { value: null } };
  const surf = {
    surfA: { value: null }, surfN: { value: null },
    surfScale: { value: SURFACES.map((x) => x.scale) }, surfMetal: { value: SURFACES.map((x) => x.metal) },
    surfAmount: { value: 0.8 }, surfBump: { value: 1.0 }, surfWet: { value: 0 }, surfGrime: { value: 0.5 }, wetGain: { value: 2.5 },
  };
  let surfState = 'none';     // none | loading | ready | failed
  let gridBase = 1, gridK = 1;
  function initUniforms() {
    if (grid.gridTex.value) return;
    const THREE = T();
    grid.gridTex.value = blank(); grid.gridDirTex.value = blank();
    grid.gridXf.value = new THREE.Vector4(0, 0, 1, 1); grid.gridCut.value = new THREE.Vector4(0, 0, 0, 1);
  }
  function detailTexture() {
    if (detail.map.value) return;
    const THREE = T();
    const grey = new THREE.DataTexture(new Uint8Array([160, 160, 160, 255]), 1, 1, THREE.RGBAFormat);
    grey.needsUpdate = true;
    detail.map.value = grey;
    new THREE.TextureLoader().load(texBase + 'tex/detail.png', (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      detail.map.value = tex;
    }, undefined, () => {});
  }
  /** The surface library as two texture arrays (WebGL2 only). Resolves true when ready. */
  let surfLoad = null;
  function loadSurfaces() {
    if (surfLoad) return surfLoad;
    const THREE = T();
    if (!webgl2 || !THREE.DataTexture2DArray) { surfState = 'failed'; surfLoad = Promise.resolve(false); return surfLoad; }
    surfState = 'loading';
    const img = (name) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = texBase + 'tex/' + name; });
    const toArray = (im) => {
      const n = SURFACES.length, w = im.width, h = Math.round(im.height / n);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h * n;
      const g = cv.getContext('2d');
      g.drawImage(im, 0, 0);
      const data = new Uint8Array(g.getImageData(0, 0, w, h * n).data.buffer);
      const t = new THREE.DataTexture2DArray(data, w, h, n);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      return t;
    };
    surfLoad = Promise.all([img('surf-a.jpg'), img('surf-n.jpg')]).then(([a, n]) => {
      surf.surfA.value = toArray(a); surf.surfN.value = toArray(n);
      surfState = 'ready';
      for (const m of twins.keys()) if (m.userData.surf) m.needsUpdate = true;
      return true;
    }).catch(() => { surfState = 'failed'; return false; });
    return surfLoad;
  }

  function patch(mat, flags = {}) {
    const { rim: withRim = false, world = false, lit = true } = flags;
    const standard = !!mat.isMeshStandardMaterial;
    mat.userData.surf = world && standard;
    // three.js caches programs by the onBeforeCompile source: each variant must say what it is
    mat.customProgramCacheKey = () => [standard ? 'std' : 'lam', withRim ? 'rim' : '', world ? 'world' : '', lit ? 'lit' : '', world && standard && surfState === 'ready' ? (tierNow === 1 ? 'surf-lite' : 'surf') : ''].join('|');
    mat.onBeforeCompile = (shader) => {
      const useSurf = world && standard && surfState === 'ready';
      const useDetail = world && !useSurf;
      const vDecl = [], fDecl = [], vBody = [];
      if (lit || useDetail) {
        initUniforms();
        vDecl.push('varying vec3 vWPos;', 'varying vec3 vWN;');
        fDecl.push('varying vec3 vWPos;', 'varying vec3 vWN;');
        vBody.push('  vWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;', '  vWN = normalize( mat3( modelMatrix ) * objectNormal );');
      }
      if (useSurf) {
        vDecl.push('attribute float surf;', 'varying float vSurf;'); fDecl.push('varying float vSurf;');
        vBody.push('  vSurf = surf * 255.0;');
        Object.assign(shader.uniforms, surf);
      }
      if (lit) { Object.assign(shader.uniforms, grid); fDecl.push(GRID_PARS); }
      if (useSurf) fDecl.push((tierNow === 1 ? '#define SURF_LITE\n' : '') + SURF_PARS);
      shader.vertexShader = vDecl.join('\n') + '\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + vBody.join('\n'));
      let fs = shader.fragmentShader;
      if (useDetail) {
        detailTexture();
        shader.uniforms.detailMap = detail.map; shader.uniforms.detailScale = detail.scale; shader.uniforms.detailAmount = detail.amount;
        fDecl.push('uniform sampler2D detailMap;', 'uniform float detailScale;', 'uniform float detailAmount;');
        fs = fs.replace('#include <color_fragment>', [
          '#include <color_fragment>',
          '  vec3 dW = pow( abs( normalize( vWN ) ), vec3( 4.0 ) ); dW /= ( dW.x + dW.y + dW.z );',
          '  vec3 dP = vWPos * detailScale;',
          '  float dTex = texture2D( detailMap, dP.zy ).r * dW.x + texture2D( detailMap, dP.xz ).g * dW.y + texture2D( detailMap, dP.xy ).r * dW.z;',
          '  diffuseColor.rgb *= mix( 1.0, dTex * 1.6, detailAmount );',
        ].join('\n'));
      }
      if (useSurf) {
        fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + SURF_ALBEDO)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + SURF_ROUGH)
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + SURF_METAL)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SURF_NORMAL);
      }
      if (lit && standard) {
        // the light grid is indirect light: it goes in with the hemisphere and the environment
        fs = fs.replace('#include <lights_fragment_end>', [
          '  irradiance += lfGrid( vWPos, normalize( vWN ) ) * PI;',
          useSurf ? SURF_WET_REFLECT : '',
          '#include <lights_fragment_end>',
        ].join('\n'));
      } else if (lit) {
        fs = fs.replace('#include <lightmap_fragment>', '#include <lightmap_fragment>\n  reflectedLight.indirectDiffuse += lfGrid( vWPos, normalize( vWN ) ) * PI;');
      }
      if (withRim) {
        if (!rim.color.value) rim.color.value = new (T().Color)(0.25, 0.55, 0.7);
        shader.uniforms.rimColor = rim.color; shader.uniforms.rimPower = rim.power;
        shader.vertexShader = 'varying vec3 vRimN;\nvarying vec3 vRimV;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vRimN = normalize( transformedNormal );\n  vRimV = -mvPosition.xyz;');
        fDecl.push('uniform vec3 rimColor;', 'uniform float rimPower;', 'varying vec3 vRimN;', 'varying vec3 vRimV;');
        fs = fs.replace('#include <output_fragment>', '#include <output_fragment>\n  float rimK = pow( 1.0 - clamp( abs( dot( normalize( vRimN ), normalize( vRimV ) ) ), 0.0, 1.0 ), rimPower );\n  gl_FragColor.rgb += rimColor * rimK;');
      }
      shader.fragmentShader = fDecl.join('\n') + '\n' + fs;
      // sRGB vertex colours -> linear, in the shader
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', [
        '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )',
        '  vColor = vec3( 1.0 );',
        '#endif',
        '#ifdef USE_COLOR',
        '  vColor.xyz *= pow( color.xyz, vec3( 2.2 ) );',
        '#endif',
        '#ifdef USE_INSTANCING_COLOR',
        '  vColor.xyz *= instanceColor.xyz;',
        '#endif',
      ].join('\n'));
    };
    return mat;
  }
  // Standard materials' defaults, per use
  const STD = { world: { roughness: 0.8, metalness: 0.0, envMapIntensity: 0.6 }, figure: { roughness: 0.6, metalness: 0.0, envMapIntensity: 0.5 }, glass: { roughness: 0.08, metalness: 0.2, envMapIntensity: 1.4 } };
  function twin(opts, flags, std = STD.world) {
    const THREE = T();
    const { roughness, metalness, envMapIntensity, ...lambert } = opts;   // Lambert has none of these
    const lo = patch(new THREE.MeshLambertMaterial({ vertexColors: true, ...lambert }), flags);
    const hi = patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...std, ...opts }), flags);
    hi.userData.std = std;
    const rec = { lo, hi };
    twins.set(lo, rec); twins.set(hi, rec);
    return pbr ? hi : lo;
  }
  const pick = (m) => { const rec = twins.get(m); return pbr ? rec.hi : rec.lo; };
  function worldMaterial() {
    if (!material) material = twin({}, { world: true });
    return pick(material);
  }
  function skinnedMaterial() {
    if (!skinned) skinned = twin({ skinning: true }, {}, STD.figure);
    return pick(skinned);
  }
  function glassMaterial() {
    if (!glass) glass = twin({ transparent: true, opacity: 0.38, depthWrite: false }, {}, STD.glass);
    return pick(glass);
  }
  /** Unlit, for neon and screens: the same sRGB handling as everything else, no shading. */
  let glow = null;
  function glowMaterial() {
    if (!glow) glow = patch(new (T().MeshBasicMaterial)({ vertexColors: true }), { lit: false });
    return glow;
  }
  /** A material of its own, in both forms. `world: true` gives it the surface library (roofs, water). */
  function makeMaterial(opts, withRim = false) {
    const { world = false, ...rest } = opts;
    return twin(rest, { rim: withRim, world }, rest.skinning ? STD.figure : STD.world);
  }
  /** The rim light's colour, set per level to match its lighting. */
  function setRim(r, g, b, power = 2.6) { if (!rim.color.value) rim.color.value = new (T().Color)(); rim.color.value.setRGB(r, g, b); rim.power.value = power; }
  /** This level's light grid (surfaces.js buildLightGrid), or null for none. */
  function setGrid(g) {
    initUniforms();
    const old = grid.gridTex.value, oldDir = grid.gridDirTex.value;
    if (g) { grid.gridTex.value = g.light; grid.gridDirTex.value = g.dir; grid.gridXf.value.copy(g.xf); }
    else { grid.gridTex.value = blank(); grid.gridDirTex.value = blank(); }
    if (old && old !== grid.gridTex.value) { old.dispose(); oldDir.dispose(); }
  }
  /** The look of the place (places.js): surface strength, wetness, grime, light-grid gain, reflections. */
  function setLook(look = {}) {
    initUniforms();
    if (look.surface != null) surf.surfAmount.value = look.surface;
    if (look.bump != null) surf.surfBump.value = look.bump;
    if (look.wet != null) surf.surfWet.value = look.wet;
    if (look.grime != null) surf.surfGrime.value = look.grime;
    if (look.wetGain != null) surf.wetGain.value = look.wetGain;
    if (look.grid != null) { gridBase = look.grid; grid.gridGain.value = gridBase * gridK; }
    if (look.env != null) {
      STD.world.envMapIntensity = look.env; STD.figure.envMapIntensity = look.envFigure ?? look.env * 0.8;
      for (const [m, rec] of twins) if (m === rec.hi && m.userData.std !== STD.glass) m.envMapIntensity = m.userData.std.envMapIntensity;
    }
  }
  /** Scale the light grid by k (the tower's power); inside the circle {x, z, r} (metres) times `keep`. */
  function setGridPower(k, cut = null) {
    initUniforms();
    gridK = k; grid.gridGain.value = gridBase * gridK;
    grid.gridCut.value.set(cut ? cut.x : 0, cut ? cut.z : 0, cut ? cut.r : 0, cut ? cut.keep : 1);
  }
  /** Choose the material family for a quality tier (0 best .. 2 lowest); move everything under `root` onto it. */
  function setTier(tier, root = null) {
    tierNow = tier;
    const want = tier < 2;
    if (want && !surfLoad) loadSurfaces();
    if (want === pbr) return false;
    pbr = want;
    if (root) swapMaterials(root);
    return true;
  }
  function swapMaterials(root) {
    root.traverse((o) => {
      if (!o.material || Array.isArray(o.material)) return;
      const rec = twins.get(o.material);
      if (!rec) return;
      const to = pbr ? rec.hi : rec.lo, from = o.material;
      if (to === from) return;
      to.color.copy(from.color); to.emissive.copy(from.emissive);
      to.opacity = from.opacity; to.transparent = from.transparent; to.depthWrite = from.depthWrite;
      o.material = to;
    });
  }
  function disposeMaterial(m) { const rec = twins.get(m); if (!rec) { m.dispose(); return; } twins.delete(rec.lo); twins.delete(rec.hi); rec.lo.dispose(); rec.hi.dispose(); }
  function setContext(gl) { webgl2 = !!gl.capabilities.isWebGL2; }

  function mesh(name, tint) {
    const m = new (T().Mesh)(geometry(name, tint), name.endsWith('#glass') ? glassMaterial() : worldMaterial());
    return m;
  }

  function rig() { return packs.get('chr').json.rig; }
  function clips() { return packs.get('chr').json.clips; }
  function names(id) { return Object.keys(packs.get(id).json.models).map((k) => id + '/' + k); }

  return {
    load, has, raw, people, tint: (name) => tints.get(name), colors, geometry, mesh, registerTint, worldMaterial, skinnedMaterial, glassMaterial, glowMaterial, makeMaterial, setRim, rig, clips, names, packs,
    setGrid, setLook, setGridPower, setTier, swapMaterials, disposeMaterial, setContext, loadSurfaces, get pbr() { return pbr; }, get surfaces() { return surfState; },
  };
}

// ---- merging ---------------------------------------------------------------
// Collects many placed models into one geometry (one draw call).
export class Merger {
  constructor(assets) {
    this.assets = assets;
    this.cap = 4096; this.icap = 8192;
    this.pos = new Float32Array(this.cap * 3);
    this.nrm = new Int8Array(this.cap * 3);
    this.col = new Uint8Array(this.cap * 4);
    this.idx = new Uint32Array(this.icap);
    this.n = 0; this.ni = 0;
    this.surface = SURF.auto;   // the surface code for quads, boxes and cylinders added next (surfaces.js)
  }
  _grow(v, i) {
    if (this.n + v > this.cap) {
      while (this.n + v > this.cap) this.cap *= 2;
      const p = new Float32Array(this.cap * 3); p.set(this.pos.subarray(0, this.n * 3)); this.pos = p;
      const nn = new Int8Array(this.cap * 3); nn.set(this.nrm.subarray(0, this.n * 3)); this.nrm = nn;
      const c = new Uint8Array(this.cap * 4); c.set(this.col.subarray(0, this.n * 4)); this.col = c;
    }
    if (this.ni + i > this.icap) {
      while (this.ni + i > this.icap) this.icap *= 2;
      const x = new Uint32Array(this.icap); x.set(this.idx.subarray(0, this.ni)); this.idx = x;
    }
  }
  // Place a model: position (x, y, z), rotation about Y (radians), scale (number or [sx, sy, sz]).
  add(name, x, y, z, ry = 0, scale = 1, tint = null, shade = 1) {
    const r = this.assets.raw(name);
    const col = this.assets.colors(name, tint);
    const sc = surfaceOf(name);
    this._grow(r.vc, r.ic);
    const c = Math.cos(ry), s = Math.sin(ry);
    const sx = typeof scale === 'number' ? scale : scale[0], sy = typeof scale === 'number' ? scale : scale[1], sz = typeof scale === 'number' ? scale : scale[2];
    const base = this.n;
    const P = this.pos, N = this.nrm, C = this.col;
    for (let i = 0; i < r.vc; i++) {
      const px = r.pos[i * 3] * sx, py = r.pos[i * 3 + 1] * sy, pz = r.pos[i * 3 + 2] * sz;
      const o = (base + i) * 3;
      P[o] = x + px * c + pz * s; P[o + 1] = y + py; P[o + 2] = z - px * s + pz * c;
      const nx = r.nrm[i * 3], nz = r.nrm[i * 3 + 2];
      N[o] = nx * c + nz * s; N[o + 1] = r.nrm[i * 3 + 1]; N[o + 2] = -nx * s + nz * c;
      const k = (base + i) * 4;
      if (shade === 1) { C[k] = col[i * 4]; C[k + 1] = col[i * 4 + 1]; C[k + 2] = col[i * 4 + 2]; }
      else { C[k] = Math.min(255, col[i * 4] * shade); C[k + 1] = Math.min(255, col[i * 4 + 1] * shade); C[k + 2] = Math.min(255, col[i * 4 + 2] * shade); }
      C[k + 3] = refineSurface(sc, C[k], C[k + 1], C[k + 2]);
    }
    const flip = (sx * sy * sz) < 0;
    for (let i = 0; i < r.ic; i += 3) {
      this.idx[this.ni + i] = r.idx[i] + base;
      this.idx[this.ni + i + 1] = r.idx[i + (flip ? 2 : 1)] + base;
      this.idx[this.ni + i + 2] = r.idx[i + (flip ? 1 : 2)] + base;
    }
    this.n += r.vc; this.ni += r.ic;
  }
  // Raw triangles: positions [x,y,z...], one normal and colour per vertex.
  addQuad(p, normal, colors) {
    this._grow(4, 6);
    const base = this.n;
    for (let i = 0; i < 4; i++) {
      const o = (base + i) * 3, k = (base + i) * 4;
      this.pos[o] = p[i * 3]; this.pos[o + 1] = p[i * 3 + 1]; this.pos[o + 2] = p[i * 3 + 2];
      this.nrm[o] = normal[0] * 127; this.nrm[o + 1] = normal[1] * 127; this.nrm[o + 2] = normal[2] * 127;
      this.col[k] = colors[i * 3]; this.col[k + 1] = colors[i * 3 + 1]; this.col[k + 2] = colors[i * 3 + 2]; this.col[k + 3] = this.surface;
    }
    this.idx.set([base, base + 1, base + 2, base, base + 2, base + 3], this.ni);
    this.n += 4; this.ni += 6;
  }
  // A box centred on x/z, sitting on y. Colours are [r,g,b] bytes: top and (optional) bottom.
  addBox(x, y, z, sx, sy, sz, ry, cTop, cBot = null) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const hx = sx / 2, hz = sz / 2;
    const bot = cBot || [cTop[0] * 0.8, cTop[1] * 0.8, cTop[2] * 0.8];
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const N = (nx, ny, nz) => [nx * c + nz * s, ny, -nx * s + nz * c];
    const face = (a, b, d, e, n, top) => {
      const col = top === 2 ? [...cTop, ...cTop, ...cTop, ...cTop] : top === 0 ? [...bot, ...bot, ...bot, ...bot] : [...bot, ...bot, ...cTop, ...cTop];
      this.addQuad([...a, ...b, ...d, ...e], n, col);
    };
    const p000 = P(-hx, 0, -hz), p100 = P(hx, 0, -hz), p101 = P(hx, 0, hz), p001 = P(-hx, 0, hz);
    const p010 = P(-hx, sy, -hz), p110 = P(hx, sy, -hz), p111 = P(hx, sy, hz), p011 = P(-hx, sy, hz);
    face(p011, p111, p110, p010, N(0, 1, 0), 2);
    face(p000, p100, p101, p001, N(0, -1, 0), 0);
    face(p001, p101, p111, p011, N(0, 0, 1), 1);
    face(p100, p000, p010, p110, N(0, 0, -1), 1);
    face(p101, p100, p110, p111, N(1, 0, 0), 1);
    face(p000, p001, p011, p010, N(-1, 0, 0), 1);
  }
  // A face from 4 points (the last may repeat the third for a triangle), its normal from its own corners.
  _face(p, colors) {
    const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2], bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    this.addQuad(p, [nx / l, ny / l, nz / l], colors);
  }
  // A box like addBox with its upright edges and top edges chamfered by `b` metres, so light catches an
  // edge instead of a hard corner (the surface library's normal map does the rest).
  addBevelBox(x, y, z, sx, sy, sz, ry, cTop, cBot = null, b = 0.03) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const hx = sx / 2, hz = sz / 2, y1 = sy - b;
    const bot = cBot || [cTop[0] * 0.8, cTop[1] * 0.8, cTop[2] * 0.8];
    const mid = [0, 1, 2].map((i) => bot[i] + (cTop[i] - bot[i]) * (y1 / sy));
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    // the outline, corners cut, anticlockwise seen from above (-z first)
    const oct = [[-hx + b, -hz], [hx - b, -hz], [hx, -hz + b], [hx, hz - b], [hx - b, hz], [-hx + b, hz], [-hx, hz - b], [-hx, -hz + b]];
    const inner = [[-hx + b, -hz + b], [hx - b, -hz + b], [hx - b, -hz + b], [hx - b, hz - b], [hx - b, hz - b], [-hx + b, hz - b], [-hx + b, hz - b], [-hx + b, -hz + b]];
    for (let i = 0; i < 8; i++) {
      const a = oct[i], d = oct[(i + 1) % 8];
      // the side, floor to the start of the bevel
      this._face([...P(d[0], 0, d[1]), ...P(a[0], 0, a[1]), ...P(a[0], y1, a[1]), ...P(d[0], y1, d[1])], [...bot, ...bot, ...mid, ...mid]);
      // the bevel up to the top face (a triangle at the corners)
      const ia = inner[i], id = inner[(i + 1) % 8];
      if (ia[0] === id[0] && ia[1] === id[1]) this._face([...P(d[0], y1, d[1]), ...P(a[0], y1, a[1]), ...P(ia[0], sy, ia[1]), ...P(ia[0], sy, ia[1])], [...mid, ...mid, ...cTop, ...cTop]);
      else this._face([...P(d[0], y1, d[1]), ...P(a[0], y1, a[1]), ...P(ia[0], sy, ia[1]), ...P(id[0], sy, id[1])], [...mid, ...mid, ...cTop, ...cTop]);
    }
    this._face([...P(-hx + b, sy, hz - b), ...P(hx - b, sy, hz - b), ...P(hx - b, sy, -hz + b), ...P(-hx + b, sy, -hz + b)], [...cTop, ...cTop, ...cTop, ...cTop]);
    this._face([...P(-hx, 0, -hz), ...P(hx, 0, -hz), ...P(hx, 0, hz), ...P(-hx, 0, hz)], [...bot, ...bot, ...bot, ...bot]);
  }
  // A tapered cylinder (radius r0 at the base, r1 at the top), flat shaded. With axis 'x' it lies on
  // its side, centred on (x, y, z), turned by ry: a wheel. Then cTop colours the faces, cBot the rim.
  addCyl(x, y, z, r0, h, r1, cTop, cBot = null, seg = 10, axis = 'y', ry = 0) {
    const bot = cBot || [cTop[0] * 0.8, cTop[1] * 0.8, cTop[2] * 0.8];
    if (axis === 'x') {
      const c = Math.cos(ry), s = Math.sin(ry);
      const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
      const N = (nx, ny, nz) => [nx * c + nz * s, ny, -nx * s + nz * c];
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
        const y0 = Math.cos(a0) * r0, z0 = Math.sin(a0) * r0, y1 = Math.cos(a1) * r0, z1 = Math.sin(a1) * r0;
        this.addQuad([...P(-h / 2, y0, z0), ...P(-h / 2, y1, z1), ...P(h / 2, y1, z1), ...P(h / 2, y0, z0)], N(0, Math.cos(am), Math.sin(am)), [...bot, ...bot, ...bot, ...bot]);
        this.addQuad([...P(h / 2, 0, 0), ...P(h / 2, y0, z0), ...P(h / 2, y1, z1), ...P(h / 2, 0, 0)], N(1, 0, 0), [...cTop, ...cTop, ...cTop, ...cTop]);
        this.addQuad([...P(-h / 2, 0, 0), ...P(-h / 2, y1, z1), ...P(-h / 2, y0, z0), ...P(-h / 2, 0, 0)], N(-1, 0, 0), [...cTop, ...cTop, ...cTop, ...cTop]);
      }
      return;
    }
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      this.addQuad([x + c1 * r0, y, z + s1 * r0, x + c0 * r0, y, z + s0 * r0, x + c0 * r1, y + h, z + s0 * r1, x + c1 * r1, y + h, z + s1 * r1],
        [Math.cos(am), 0, Math.sin(am)], [...bot, ...bot, ...cTop, ...cTop]);
      if (r1 > 0.001) this.addQuad([x, y + h, z, x + c1 * r1, y + h, z + s1 * r1, x + c0 * r1, y + h, z + s0 * r1, x, y + h, z], [0, 1, 0], [...cTop, ...cTop, ...cTop, ...cTop]);
    }
  }
  get empty() { return this.ni === 0; }
  build() {
    const THREE = T();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, this.n * 3), 3, true));
    const cb = this.col.slice(0, this.n * 4);
    g.setAttribute('color', colorAttribute(cb));
    g.setAttribute('surf', surfAttribute(cb));
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? this.idx.slice(0, this.ni) : new Uint16Array(this.idx.subarray(0, this.ni)), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
