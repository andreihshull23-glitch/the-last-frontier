// Post-processing without extra libraries, on the two better quality tiers. The scene renders into a linear
// HDR target; the bright parts are blurred at four sizes for bloom (neon, bolts, screens) and for haze (light
// scattered in the air round every lamp, tinted per place); the last pass does the film tone curve, the
// place's colour grade (places.js), a vignette, film grain and the conversion to sRGB.
// The top tier also gets ambient occlusion from the depth buffer (SSAO, at half size) and FXAA in place of
// MSAA (a multisampled target has no depth texture to read).

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `uniform sampler2D tSrc; uniform float threshold; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(threshold, threshold * 1.8, l), 1.0);
}`;

// 9-tap gaussian along one axis
const BLUR = `uniform sampler2D tSrc; uniform vec2 dir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += texture2D(tSrc, vUv + dir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv - dir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv + dir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSrc, vUv - dir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

// Alchemy-style ambient occlusion from depth alone: view positions are rebuilt from the depth buffer, the
// normal from their screen derivatives; samples on a spiral within `radius` metres darken what they hide.
const SSAO = `uniform sampler2D tDepth; uniform mat4 invProj; uniform vec2 texel; uniform float radius; uniform float intensity; uniform float projScale; varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 p = invProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv);
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  float rs = radius * projScale / -p.z;           // the radius in pixels
  float ang = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
  float ao = 0.0;
  const int N = 12;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N);
    float a = ang + t * 6.2831 * 3.0;
    vec2 o = vec2(cos(a), sin(a)) * rs * t * texel;
    vec3 q = viewPos(vUv + o) - p;
    float qq = dot(q, q);
    ao += max(0.0, dot(q, n) - 0.02 * -p.z) / (qq + 0.01) * step(qq, radius * radius * 4.0);
  }
  ao = max(0.0, 1.0 - intensity * ao / float(N));
  gl_FragColor = vec4(vec3(ao), 1.0);
}`;

const FINAL = `uniform sampler2D tScene; uniform sampler2D tB0; uniform sampler2D tB1; uniform sampler2D tB2; uniform sampler2D tB3; uniform sampler2D tAO;
uniform float bloom; uniform float exposure; uniform float vignette; uniform vec3 lift; uniform float sat; uniform float time; uniform float fringe;
uniform vec3 gShadows; uniform vec3 gMids; uniform vec3 gHighs; uniform float gStrength; uniform float gContrast;
uniform vec3 hazeColor; uniform float haze; uniform float useAO;
varying vec2 vUv;
vec3 lfRrtOdt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 lfAces(vec3 color) {
  const mat3 ACESInputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 ACESOutputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  color *= exposure / 0.6;
  color = ACESInputMat * color; color = lfRrtOdt(color); color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}
vec3 lfToSRGB(vec3 c) { return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
void main() {
  // a lens fringe that grows toward the corners: red and blue pulled apart a little
  vec2 dc = vUv - 0.5;
  vec2 off = dc * dot(dc, dc) * fringe;
  vec3 c = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
  if (useAO > 0.5) c *= texture2D(tAO, vUv).r;
  vec3 b0 = texture2D(tB0, vUv).rgb, b1 = texture2D(tB1, vUv).rgb, b2 = texture2D(tB2, vUv).rgb, b3 = texture2D(tB3, vUv).rgb;
  c += (b0 * 0.5 + b1 * 0.8 + b2 * 1.1) * bloom;
  // haze: the widest blurs again, pulled toward the place's air colour (lamps glow through smoke or rain)
  float hl = dot(b2 * 0.6 + b3 * 1.4, vec3(0.3, 0.55, 0.15));
  c += mix(b2 * 0.6 + b3 * 1.4, hazeColor * hl * 1.6, 0.55) * haze;
  c = lfAces(c);
  // grading: the dark, middle and bright parts pulled toward the place's colours
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float ws = 1.0 - smoothstep(0.0, 0.3, l), wh = smoothstep(0.35, 0.85, l), wm = max(0.0, 1.0 - ws - wh);
  c = mix(c, c * (gShadows * ws + gMids * wm + gHighs * wh), gStrength);
  c = 0.18 * pow(max(c, vec3(0.0)) / 0.18, vec3(gContrast));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, sat);
  c += lift * (1.0 - smoothstep(0.0, 0.35, l));
  vec2 d = vUv - 0.5;
  c *= 1.0 - vignette * smoothstep(0.35, 0.85, length(d * vec2(1.25, 1.0)));
  // fine film grain, strongest in the mid-tones
  float n = fract(sin(dot(vUv * 1000.0 + fract(time * 7.13) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  c += n * 0.035 * (1.0 - abs(l * 2.0 - 1.0));
  gl_FragColor = vec4(lfToSRGB(clamp(c, 0.0, 1.0)), 1.0);
}`;

// FXAA 3.11, the console version's quality preset, simplified
const FXAA = `uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 rgbNW = texture2D(tSrc, vUv + vec2(-1.0, -1.0) * texel).rgb;
  vec3 rgbNE = texture2D(tSrc, vUv + vec2(1.0, -1.0) * texel).rgb;
  vec3 rgbSW = texture2D(tSrc, vUv + vec2(-1.0, 1.0) * texel).rgb;
  vec3 rgbSE = texture2D(tSrc, vUv + vec2(1.0, 1.0) * texel).rgb;
  vec3 rgbM = texture2D(tSrc, vUv).rgb;
  float lNW = luma(rgbNW), lNE = luma(rgbNE), lSW = luma(rgbSW), lSE = luma(rgbSE), lM = luma(rgbM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * texel;
  vec3 a = 0.5 * (texture2D(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tSrc, vUv + dir * -0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
  float lB = luma(b);
  gl_FragColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
}`;

const hexLin = (THREE, h) => new THREE.Color(h).convertSRGBToLinear();
/** A grade colour as a hue: brightness taken out, so it only tints. */
function tintOf(THREE, hex) {
  const c = hexLin(THREE, hex);
  const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  return l > 1e-4 ? c.multiplyScalar(1 / l) : new THREE.Color(1, 1, 1);
}

export function createPost(gl) {
  const THREE = window.THREE;
  const caps = gl.capabilities;
  const half = caps.isWebGL2 || gl.extensions.has('OES_texture_half_float');
  const type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type, depthBuffer: false, stencilBuffer: false };
  const MS = caps.isWebGL2 && THREE.WebGLMultisampleRenderTarget;
  const canDepth = caps.isWebGL2 || gl.extensions.has('WEBGL_depth_texture');
  let scene = null, levels = [], w = 0, h = 0, mode = '', ao = null, aoB = null, ldr = null;

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = (frag, uniforms, ext) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, extensions: ext });
  const bright = mat(BRIGHT, { tSrc: { value: null }, threshold: { value: 1.05 } });
  const blur = mat(BLUR, { tSrc: { value: null }, dir: { value: new THREE.Vector2() } });
  const ssao = mat(SSAO, { tDepth: { value: null }, invProj: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, radius: { value: 0.6 }, intensity: { value: 0.9 }, projScale: { value: 500 } }, { derivatives: true });
  const fxaa = mat(FXAA, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); white.needsUpdate = true;
  const final = mat(FINAL, {
    tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tAO: { value: white },
    bloom: { value: 0.9 }, exposure: { value: 0.98 }, vignette: { value: 0.28 }, lift: { value: new THREE.Vector3(0.012, 0.01, 0.03) }, sat: { value: 1.08 }, time: { value: 0 }, fringe: { value: 0.008 },
    gShadows: { value: new THREE.Color(1, 1, 1) }, gMids: { value: new THREE.Color(1, 1, 1) }, gHighs: { value: new THREE.Color(1, 1, 1) }, gStrength: { value: 0 }, gContrast: { value: 1 },
    hazeColor: { value: new THREE.Color(1, 1, 1) }, haze: { value: 0 }, useAO: { value: 0 },
  });
  const U = final.uniforms;
  let expMul = 1;

  function setSize(width, height, want) {
    if (width === w && height === h && want === mode && scene) return;
    w = width; h = height; mode = want;
    if (scene) scene.dispose();
    for (const l of levels) { l.a.dispose(); l.b.dispose(); }
    for (const t of [ao, aoB, ldr]) if (t) t.dispose();
    ao = aoB = ldr = null;
    if (mode === 'top') {
      // no MSAA: the depth goes to a texture for the ambient occlusion, FXAA smooths the edges after
      scene = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: true });
      scene.depthTexture = new THREE.DepthTexture(w, h);
      scene.depthTexture.type = caps.isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
      const hw = Math.max(1, Math.round(w / 2)), hh = Math.max(1, Math.round(h / 2));
      const o8 = { ...opts, type: THREE.UnsignedByteType };
      ao = new THREE.WebGLRenderTarget(hw, hh, o8); aoB = new THREE.WebGLRenderTarget(hw, hh, o8);
      ldr = new THREE.WebGLRenderTarget(w, h, o8);
    } else if (MS) {
      scene = new MS(w, h, { ...opts, depthBuffer: true });
      scene.samples = 4;
    } else scene = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: true });
    levels = [2, 4, 8, 16].map((k) => {
      const lw = Math.max(1, Math.round(w / k)), lh = Math.max(1, Math.round(h / k));
      return { w: lw, h: lh, a: new THREE.WebGLRenderTarget(lw, lh, opts), b: new THREE.WebGLRenderTarget(lw, lh, opts) };
    });
  }
  function pass(material, target) { quad.material = material; gl.setRenderTarget(target); gl.render(qScene, qCam); }

  return {
    final,
    /**
     * The place's grade and haze (places.js), already blended by the caller if it is between two.
     * grade { shadows, mids, highs (hex), strength, sat, contrast, lift [r, g, b], exposure }, haze { color, density }.
     */
    setLook(grade, haze) {
      if (grade) {
        U.gShadows.value.copy(tintOf(THREE, grade.shadows)); U.gMids.value.copy(tintOf(THREE, grade.mids)); U.gHighs.value.copy(tintOf(THREE, grade.highs));
        U.gStrength.value = grade.strength; U.sat.value = grade.sat; U.gContrast.value = grade.contrast;
        U.lift.value.set(...grade.lift);
        expMul = grade.exposure ?? 1;
      }
      if (haze) { U.hazeColor.value.copy(hexLin(THREE, haze.color)); U.haze.value = haze.density; }
    },
    /** Render `world` through the chain. Sizes are drawing-buffer pixels. top: SSAO and FXAA instead of MSAA. */
    render(world, camera, width, height, { msaa: wantMsaa = true, top = false, bloom = 0.9 } = {}) {
      const useTop = top && canDepth;
      setSize(width, height, useTop ? 'top' : wantMsaa ? 'msaa' : 'plain');
      const tm = gl.toneMapping;
      gl.setRenderTarget(scene);
      gl.render(world, camera);
      if (useTop) {
        ssao.uniforms.tDepth.value = scene.depthTexture;
        ssao.uniforms.invProj.value.copy(camera.projectionMatrixInverse);
        ssao.uniforms.texel.value.set(1 / ao.width, 1 / ao.height);
        ssao.uniforms.projScale.value = ao.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
        pass(ssao, ao);
        blur.uniforms.tSrc.value = ao.texture; blur.uniforms.dir.value.set(1 / ao.width, 0); pass(blur, aoB);
        blur.uniforms.tSrc.value = aoB.texture; blur.uniforms.dir.value.set(0, 1 / ao.height); pass(blur, ao);
        U.tAO.value = ao.texture; U.useAO.value = 1;
      } else { U.tAO.value = white; U.useAO.value = 0; }
      let src = scene.texture;
      for (const l of levels) {
        bright.uniforms.tSrc.value = src; pass(bright, l.a);
        blur.uniforms.tSrc.value = l.a.texture; blur.uniforms.dir.value.set(1 / l.w, 0); pass(blur, l.b);
        blur.uniforms.tSrc.value = l.b.texture; blur.uniforms.dir.value.set(0, 1 / l.h); pass(blur, l.a);
        src = l.a.texture;
      }
      U.tScene.value = scene.texture;
      U.tB0.value = levels[0].a.texture; U.tB1.value = levels[1].a.texture; U.tB2.value = levels[2].a.texture; U.tB3.value = levels[3].a.texture;
      U.bloom.value = bloom;
      U.time.value = performance.now() / 1000;
      U.exposure.value = gl.toneMappingExposure * expMul;
      if (useTop) {
        pass(final, ldr);
        fxaa.uniforms.tSrc.value = ldr.texture; fxaa.uniforms.texel.value.set(1 / w, 1 / h);
        pass(fxaa, null);
      } else pass(final, null);
      gl.toneMapping = tm;
    },
    dispose() { if (scene) scene.dispose(); for (const l of levels) { l.a.dispose(); l.b.dispose(); } for (const t of [ao, aoB, ldr]) if (t) t.dispose(); },
  };
}
