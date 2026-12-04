// What the world is made of, and how it is lit per pixel. Presentation only.
//
// Surfaces: a small library of scanned CC0 surfaces (tools/surfaces.py builds assets/tex/surf-a.jpg and
// surf-n.jpg, one square layer per entry of SURFACES, in this order). The world has no UVs: the shader
// projects the layer from three sides (triplanar) in world space. Which layer a vertex wears is a byte in
// the spare fourth colour channel: 0 or 255 = automatic (floors concrete, walls plate), else layer + 1.
// It is set when a level is built (Merger.add, by model name: SURFACE_RULES; ground tiles: GROUND_SURF),
// so the kits never need rebaking. Add a surface: a scan in tools/surfaces.py, an entry here, a rule.
//
// Light grid: every lamp, sign and window in L.lights is summed once, at level build, into a top-down
// texture (one texel per tile) plus the main direction the light comes from, with walls blocking it.
// World and characters sample it per pixel, so neon colours the runner, the floor and the walls smoothly
// (it replaced the old per-vertex bake, which was blotchy on big quads).
import { SOLID, TILE, PX } from '../content.js';

export const SURFACES = [
  // scale: metres one layer covers; metal: metalness; rough: how much of the scan's roughness is used
  { id: 'concrete', scale: 2.4, metal: 0.0 },
  { id: 'plate', scale: 2.0, metal: 0.45 },
  { id: 'grate', scale: 1.2, metal: 0.55 },
  { id: 'tiles', scale: 2.0, metal: 0.0 },
  { id: 'painted', scale: 1.6, metal: 0.2 },
  { id: 'asphalt', scale: 3.2, metal: 0.0 },
  { id: 'corrugated', scale: 2.2, metal: 0.35 },
  { id: 'rock', scale: 3.0, metal: 0.0 },
];
export const SURF = Object.fromEntries(SURFACES.map((s, i) => [s.id, i + 1]));
SURF.auto = 255;

// Model name -> surface, first match wins. Names are "<pack>/<model>".
export const SURFACE_RULES = [
  [/^cave\/|^nat\/(rock_|stone_)|^forest\/rocks|cliff|boulder/, 'rock'],
  [/catwalk|grate|grating|platform-rails|conveyor-bars|rail-narrow|stairs-small/, 'grate'],
  [/floor-panel|floor-detail|^shop\/floor|tiles?\b|table-display/, 'tiles'],
  [/corrug|roof|shutter|^cyber\/fence|^shop\/fence|container|skip/, 'corrugated'],
  [/barrel|crate|box-|lootbox|chest|tank|ac(-|$)|machine|hopper|locker|freezer|cash-register|gacha|computer|tv-|screen|turret|sign|cone|warning|piston|crane|robot-arm|scanner|bed|chair|table|cart|wheel|bucket|bottle/, 'painted'],
  [/structure|wall|column|door|support|pipe|vent|top|pillar|frame|balcony|railing|rail|post|antenna|light|platform/, 'plate'],
  [/floor|foundation|stairs|staircase|ramp/, 'concrete'],
];
const ruleCache = new Map();
/** The surface code (byte) for a model, or SURF.auto. */
export function surfaceOf(name) {
  let s = ruleCache.get(name);
  if (s === undefined) {
    s = SURF.auto;
    for (const [re, id] of SURFACE_RULES) if (re.test(name)) { s = SURF[id]; break; }
    ruleCache.set(name, s);
  }
  return s;
}
/**
 * Per vertex: bright saturated paint on a metal piece (hazard stripes, panels) reads as painted metal;
 * near-black parts keep the piece's own surface. Returns a surface code.
 */
export function refineSurface(code, r, g, b) {
  if (code === SURF.plate || code === SURF.corrugated) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 90 && (mx - mn) / mx > 0.45) return SURF.painted;
  }
  return code;
}
// ground type names (content.js GROUND) -> surface
export const GROUND_SURF = {
  sand: 'asphalt', trail: 'concrete', rockfloor: 'rock', wood: 'painted', grass: 'asphalt', camp: 'concrete',
  water: 'concrete', paving: 'tiles', mine: 'rock', hollow: 'rock', field: 'painted', plank: 'grate', gravel: 'concrete',
  deck: 'plate', grate: 'grate', hull: 'plate', glow: 'tiles',
};

// ---- the light grid -----------------------------------------------------------------------------
const SPILL = { neon: 1.0, lantern: 0.6, window: 0.45, glow: 0.8, fire: 0.9, shaft: 1.1 };
export const GRID_MAX = 4;   // texels hold sqrt(light / GRID_MAX)
/**
 * Sum L.lights into two RGBA textures over the level (one texel per tile, a zero border round it):
 * light colour and its mean direction. Walls (solid tiles of 2 m or more) stop light.
 */
export function buildLightGrid(THREE, L, light = {}) {
  const tint = light.tint || [1, 1, 1], kinds = light.kinds || {};
  const hexC = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const kindC = Object.fromEntries(Object.entries(kinds).map(([k, h]) => [k, hexC(h)]));
  const TM = TILE / PX, B = 2;
  const w = L.w + B * 2, h = L.h + B * 2;
  const acc = new Float32Array(w * h * 3), dir = new Float32Array(w * h * 3), tot = new Float32Array(w * h);
  const wall = (tx, ty) => { if (tx < 0 || ty < 0 || tx >= L.w || ty >= L.h) return false; const i = ty * L.w + tx; return (L.flags[i] & SOLID) && L.hgt[i] >= 20; };
  const Y = 1.2;   // the height the grid is taken at: a runner's chest
  for (const l of L.lights || []) {
    const k = SPILL[l.kind] ?? 0.6;
    // the place may recolour a kind of lamp (the deck's tungsten) and warm or cool them all
    const lc = kindC[l.kind] || l.c, cr = lc[0] * tint[0], cg = lc[1] * tint[1], cb = lc[2] * tint[2];
    const R = Math.min(16, (l.r || 8) * 1.2);
    const ly = l.y ?? 2;
    const lx = l.x / TM, lz = l.z / TM;   // in tiles
    const RT = R / TM;
    const x0 = Math.max(-B, Math.floor(lx - RT)), x1 = Math.min(L.w + B - 1, Math.ceil(lx + RT));
    const z0 = Math.max(-B, Math.floor(lz - RT)), z1 = Math.min(L.h + B - 1, Math.ceil(lz + RT));
    const ltx = Math.floor(lx), ltz = Math.floor(lz);
    // a light set into a wall shines out of it: start the visibility rays from its own tile only if open
    const startOpen = !wall(ltx, ltz);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const cx = tx + 0.5, cz = tz + 0.5;
      const dx = (lx - cx) * TM, dz = (lz - cz) * TM, dy = ly - Y;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= R) continue;
      if (wall(tx, tz)) continue;
      // walk the tiles from the texel toward the light; a wall in between blocks it
      let blocked = false;
      const steps = Math.ceil(Math.max(Math.abs(lx - cx), Math.abs(lz - cz)) * 2);
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const sx = Math.floor(cx + (lx - cx) * t), sz = Math.floor(cz + (lz - cz) * t);
        if (sx === ltx && sz === ltz && !startOpen) break;
        if (wall(sx, sz)) { blocked = true; break; }
      }
      if (blocked) continue;
      const f = (1 - d / R) ** 2 * k;
      const o = (tz + B) * w + (tx + B);
      acc[o * 3] += cr * f; acc[o * 3 + 1] += cg * f; acc[o * 3 + 2] += cb * f;
      const lum = (cr * 0.3 + cg * 0.55 + cb * 0.15) * f;
      const inv = d > 0.01 ? lum / d : 0;
      dir[o * 3] += dx * inv; dir[o * 3 + 1] += dy * inv; dir[o * 3 + 2] += dz * inv;
      tot[o] += lum;
    }
  }
  const c = new Uint8Array(w * h * 4), dd = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let j = 0; j < 3; j++) c[i * 4 + j] = Math.round(255 * Math.sqrt(Math.min(1, acc[i * 3 + j] / GRID_MAX)));
    c[i * 4 + 3] = 255;
    const t = tot[i] > 1e-5 ? 1 / tot[i] : 0;
    for (let j = 0; j < 3; j++) dd[i * 4 + j] = Math.round(127.5 + 127 * Math.max(-1, Math.min(1, dir[i * 3 + j] * t)));
    dd[i * 4 + 3] = 255;
  }
  const tex = (data) => {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  // uv = (world xz - origin) * scale
  const xf = new THREE.Vector4(-B * TM, -B * TM, 1 / (w * TM), 1 / (h * TM));
  return { light: tex(c), dir: tex(dd), xf, w, h };
}

// ---- shader chunks -----------------------------------------------------------------------------
export const GRID_PARS = `
uniform sampler2D gridTex; uniform sampler2D gridDirTex; uniform vec4 gridXf; uniform float gridGain; uniform vec4 gridCut;
vec3 lfGrid( vec3 p, vec3 n ) {
  vec2 uv = ( p.xz + n.xz * 0.3 - gridXf.xy ) * gridXf.zw;
  vec3 c = texture2D( gridTex, uv ).rgb; c = c * c * ${GRID_MAX.toFixed(1)};
  vec3 d = texture2D( gridDirTex, uv ).rgb * 2.0 - 1.0;
  float dl = length( d );
  float w = dl > 0.02 ? mix( 1.0, clamp( dot( n, d / dl ) * 0.85 + 0.45, 0.06, 1.35 ), min( 1.0, dl * 1.2 ) ) : 1.0;
  float hf = 1.0 - smoothstep( 4.5, 10.0, p.y );
  float cut = 1.0 - ( 1.0 - gridCut.w ) * step( distance( p.xz, gridCut.xy ), gridCut.z );
  return c * w * hf * cut * gridGain;
}`;

export const SURF_PARS = `
precision highp sampler2DArray;
uniform sampler2DArray surfA; uniform sampler2DArray surfN;
uniform float surfScale[${SURFACES.length}]; uniform float surfMetal[${SURFACES.length}];
uniform float surfAmount; uniform float surfBump; uniform float surfWet; uniform float surfGrime; uniform float wetGain;
float lfHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float lfNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( lfHash( i ), lfHash( i + vec2( 1, 0 ) ), f.x ), mix( lfHash( i + vec2( 0, 1 ) ), lfHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}`;

// After <color_fragment>: albedo detail, and the values the later chunks use.
export const SURF_ALBEDO = `
  vec3 sN = normalize( vWN );
  vec3 sW = pow( abs( sN ), vec3( 4.0 ) ); sW /= ( sW.x + sW.y + sW.z );
  float sId = floor( vSurf + 0.5 );
  int sL = ( sId < 0.5 || sId > ${SURFACES.length}.5 ) ? ( sN.y > 0.7 ? 0 : 1 ) : int( sId ) - 1;
  float sLf = float( sL );
  vec3 sP = vWPos / surfScale[ sL ];
  // sampled unconditionally: texture fetches in divergent branches lose their mip derivatives
  vec3 sAx = texture( surfA, vec3( sP.zy, sLf ) ).rgb, sAy = texture( surfA, vec3( sP.xz, sLf ) ).rgb, sAz = texture( surfA, vec3( sP.xy, sLf ) ).rgb;
  // the medium tier (SURF_LITE) skips the normal and roughness layers: half the fetches, flat but grained
  #ifdef SURF_LITE
  vec3 sNx = vec3( 0.5, 0.5, 0.7 ), sNy = sNx, sNz = sNx;
  #else
  vec3 sNx = texture( surfN, vec3( sP.zy, sLf ) ).rgb, sNy = texture( surfN, vec3( sP.xz, sLf ) ).rgb, sNz = texture( surfN, vec3( sP.xy, sLf ) ).rgb;
  #endif
  vec3 sAlb = sAx * sW.x + sAy * sW.y + sAz * sW.z;
  float sRough = sNx.b * sW.x + sNy.b * sW.y + sNz.b * sW.z;
  // fade the detail out with distance, where it would only shimmer
  float sFar = 1.0 - smoothstep( 28.0, 60.0, length( vWPos - cameraPosition ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), sAlb * 2.0, surfAmount * ( 0.35 + 0.65 * sFar ) );
  // whiteout-blended triplanar normal
  vec2 tX = ( sNx.rg * 2.0 - 1.0 ) * surfBump, tY = ( sNy.rg * 2.0 - 1.0 ) * surfBump, tZ = ( sNz.rg * 2.0 - 1.0 ) * surfBump;
  vec3 nX = vec3( tX + sN.zy, abs( sN.x ) ), nY = vec3( tY + sN.xz, abs( sN.y ) ), nZ = vec3( tZ + sN.xy, abs( sN.z ) );
  vec3 sNW = normalize( vec3( sign( sN.x ) * nX.z, nX.y, nX.x ) * sW.x + vec3( nY.x, sign( sN.y ) * nY.z, nY.y ) * sW.y + vec3( nZ.x, nZ.y, sign( sN.z ) * nZ.z ) * sW.z );
  // grime: walls darken toward the floor, with long vertical streaks
  if ( sN.y < 0.6 && surfGrime > 0.0 ) {
    float along = dot( vWPos.xz, normalize( vec2( -sN.z, sN.x ) + 1e-4 ) );
    float streak = lfNoise( vec2( along * 1.7, vWPos.y * 0.12 ) ) * lfNoise( vec2( along * 0.4, 3.1 ) );
    float base = 1.0 - smoothstep( 0.0, 1.1, vWPos.y );
    diffuseColor.rgb *= 1.0 - surfGrime * ( 0.45 * base + 0.35 * streak );
  }
  // puddles on what faces up, where the street is low (the scan's dark parts) and the noise says so
  float sWet = 0.0;
  if ( surfWet > 0.0 && sN.y > 0.7 && vWPos.y < 0.3 ) {
    float m = lfNoise( vWPos.xz * 0.23 ) * 0.7 + lfNoise( vWPos.xz * 0.9 ) * 0.3 - dot( sAlb, vec3( 0.33 ) ) * 0.35;
    sWet = smoothstep( 0.42, 0.5, m + surfWet * 0.25 - 0.18 ) * surfWet;
    diffuseColor.rgb *= 1.0 - 0.5 * sWet;
    sNW = normalize( mix( sNW, sN, sWet ) );
  }`;

export const SURF_ROUGH = `
  roughnessFactor = mix( roughnessFactor, sRough, 0.85 );
  roughnessFactor = mix( roughnessFactor, 0.05, sWet );`;
export const SURF_METAL = `
  metalnessFactor = surfMetal[ sL ] * ( 1.0 - sWet );`;
export const SURF_NORMAL = `
  normal = normalize( ( viewMatrix * vec4( sNW, 0.0 ) ).xyz );`;
// Before <lights_fragment_end>: the neon reflected in wet ground. The reflected ray is followed up to
// lamp height and the light grid read there, so the colours smear the right way as the camera moves.
export const SURF_WET_REFLECT = `
  #if defined( RE_IndirectSpecular )
  if ( sWet > 0.01 ) {
    vec3 sV = normalize( vWPos - cameraPosition );
    vec3 sR = reflect( sV, sNW );
    float sT = ( 2.6 - vWPos.y ) / max( sR.y, 0.12 );
    vec3 sQ = vWPos + sR * min( sT, 14.0 );
    radiance += lfGrid( sQ, -sR ) * sWet * wetGain;
  }
  #endif`;
