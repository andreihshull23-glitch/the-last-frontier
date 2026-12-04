// The look of each place, as data: colour grade, haze, how surfaces wear, how light falls, what the
// shiny things reflect. renderer.js picks an entry by the level's theme (placeOf) and hands it to
// assets.setLook (surfaces, light grid), post.js (grade, haze) and the environment map.
//
// Art direction, in short:
//   Mercy Deck and the Low Tide: lived-in, retro-industrial noir. Warm tungsten against the cold neon
//     outside, worn and faded surfaces, smoke in the air, low key light.
//   The Stacks (districts): the cyberpunk street under a city miles tall. Wet asphalt, magenta and cyan
//     with an amber accent, rain, haze that swallows the towers.
//   The Works, the Foundry, the Hull (descent floors): cold corporate-industrial. Steel, teal-white
//     strip light, little colour, clean haze.
//   The Hollow: the alien counterpoint. Violet and sick green, thick still air.
//
// To retune a place from a reference image: `python3 -I tools/grade-from-image.py <image>` prints a
// `grade` (shadow, mid and highlight colours, saturation, contrast) and a `haze` colour to paste here.
//
// grade: shadows/mids/highs are the colours the dark, middle and bright thirds of the picture are pulled
//   toward (their brightness is ignored, only the hue and saturation count), by `strength`; `sat` and
//   `contrast` act after; `lift` adds to the blacks (linear rgb); `exposure` multiplies the scene.
// haze: light scattered in the air round every lamp (a wide blur of the bright parts, tinted), `density`
//   0..1; `fog` multiplies the fog colour the renderer would use.
// look: surface library strength, bump, `wet` (puddles 0..1, `wetGain` their reflections), `grime`
//   (walls darkened toward the floor, streaks), `grid` (gain of the level's light grid), `env`
//   (reflection strength), `rim` [r, g, b] (the figures' rim light).
// env: the environment map, painted: `sky` and `floor` colours, `bands` of neon [colour, height 0..1,
//   width], `bulbs` (a row of warm lamps) or none.
export const PLACES = {
  deck: {
    // the market floor blew out to orange under the lamps at grid 1.15 / exposure 1.04: pulled back so the warmth stays in the light, not the floor
    grade: { shadows: '#2b2440', mids: '#b8957c', highs: '#ffd6a0', strength: 0.26, sat: 0.9, contrast: 1.08, lift: [0.010, 0.007, 0.014], exposure: 0.95 },
    haze: { color: '#d4925a', density: 0.36, fog: 1.0 },
    look: { surface: 0.9, bump: 1.0, wet: 0.12, wetGain: 1.6, grime: 0.75, grid: 0.92, env: 0.35, rim: [0.42, 0.3, 0.22] },
    env: { sky: '#1a1420', floor: '#0e0a0c', bands: [['#ff3fa4', 0.56, 0.015], ['#3fe0ff', 0.62, 0.01]], bulbs: '#ffb468' },
    // the air: tungsten-warm hemisphere and lamps; the neon outside keeps its own colour
    light: { sky: '#8a7060', ground: '#2e2220', hemi: 0.5, sun: '#ffc890', sunI: 0.14, tint: [1.06, 0.97, 0.84], kinds: { lantern: '#ffb672', window: '#ffc07a' } },
    interior: 'lowtide',     // any other roofed room
    // the deck's rooms by L.areas id (town.js ROOMS): each eases in as Rook walks through its door
    interiors: { lowtide: 'lowtide', clinic: 'clinic', backroom: 'backroom', wall: 'wall' },
  },
  // inside on the deck (the Low Tide, the back rooms): smoke, tungsten, blind-slat light
  lowtide: {
    grade: { shadows: '#2a1a1c', mids: '#d29a62', highs: '#ffcf8a', strength: 0.45, sat: 0.9, contrast: 1.1, lift: [0.012, 0.006, 0.004], exposure: 1.06 },
    haze: { color: '#e09a58', density: 0.8, fog: 1.0 },
    light: { sky: '#9a6a48', ground: '#2a1a14', hemi: 0.42 },
  },
  // Doc's back room: a clinic under one cold tube, the only clean white on the deck
  clinic: {
    grade: { shadows: '#1a2622', mids: '#a8b8a8', highs: '#f0fff4', strength: 0.3, sat: 0.85, contrast: 1.06, lift: [0.006, 0.009, 0.008], exposure: 1.04 },
    haze: { color: '#b8e0c8', density: 0.3, fog: 1.0 },
    look: { surface: 0.8, bump: 0.9, wet: 0.0, wetGain: 1.0, grime: 0.45, grid: 1.2, env: 0.45, rim: [0.3, 0.45, 0.4] },
    light: { sky: '#8a9a90', ground: '#1e2622', hemi: 0.5 },
  },
  // Quill's back room: a planning table under green glass, a desk lamp, smoke
  backroom: {
    grade: { shadows: '#16201a', mids: '#a89068', highs: '#e8ffd0', strength: 0.4, sat: 0.9, contrast: 1.12, lift: [0.006, 0.008, 0.004], exposure: 1.04 },
    haze: { color: '#c0b080', density: 0.65, fog: 1.0 },
    look: { surface: 0.9, bump: 1.0, wet: 0.0, wetGain: 1.0, grime: 0.8, grid: 1.3, env: 0.3, rim: [0.4, 0.42, 0.25] },
    light: { sky: '#7a7050', ground: '#1c1a12', hemi: 0.38 },
  },
  // the Wall: names under cold light, candle-amber below
  wall: {
    grade: { shadows: '#1c1a30', mids: '#9a92b0', highs: '#ffe0b0', strength: 0.32, sat: 0.85, contrast: 1.08, lift: [0.008, 0.007, 0.016], exposure: 1.0 },
    haze: { color: '#a898d0', density: 0.5, fog: 1.0 },
    look: { surface: 0.9, bump: 1.0, wet: 0.1, wetGain: 1.4, grime: 0.6, grid: 1.2, env: 0.4, rim: [0.4, 0.36, 0.6] },
    light: { sky: '#6a6488', ground: '#1e1a26', hemi: 0.45 },
    light: { sky: '#9a6a48', ground: '#2a1a14', hemi: 0.42 },
  },
  stacks: {
    grade: { shadows: '#241c48', mids: '#9a7aa0', highs: '#ffc27a', strength: 0.24, sat: 1.04, contrast: 1.08, lift: [0.008, 0.006, 0.022], exposure: 1.0 },
    haze: { color: '#7a5cc8', density: 0.55, fog: 1.0 },
    look: { surface: 0.85, bump: 1.0, wet: 0.85, wetGain: 2.2, grime: 0.55, grid: 1.2, env: 0.45, rim: [0.22, 0.52, 0.72] },
    env: { sky: '#120f2a', floor: '#07060c', bands: [['#ff3fa4', 0.52, 0.02], ['#3fe0ff', 0.58, 0.015], ['#ffb43f', 0.64, 0.01], ['#a070ff', 0.7, 0.012]] },
  },
  works: {
    grade: { shadows: '#16222a', mids: '#8a9aa2', highs: '#e8f6ff', strength: 0.3, sat: 0.82, contrast: 1.1, lift: [0.004, 0.008, 0.012], exposure: 1.02 },
    haze: { color: '#8ab8c8', density: 0.3, fog: 1.0 },
    look: { surface: 0.95, bump: 1.1, wet: 0.15, wetGain: 1.4, grime: 0.45, grid: 1.1, env: 0.6, rim: [0.5, 0.3, 0.36] },
    env: { sky: '#1a2228', floor: '#0a0d10', bands: [['#dff4ff', 0.6, 0.02], ['#dff4ff', 0.66, 0.02], ['#ff6a3a', 0.54, 0.006]] },
    // strip light, cold and even; the level's warm lamps cooled toward it
    light: { sky: '#7a8898', ground: '#1e242a', hemi: 0.6, sun: '#dfeeff', sunI: 0.3, fog: '#0b0f14', tint: [0.86, 0.96, 1.1], kinds: { lantern: '#e4f2ff' } },
  },
  foundry: {
    grade: { shadows: '#14202c', mids: '#86929e', highs: '#ffe2c0', strength: 0.28, sat: 0.86, contrast: 1.1, lift: [0.004, 0.007, 0.012], exposure: 1.02 },
    haze: { color: '#c08a60', density: 0.38, fog: 1.0 },
    look: { surface: 0.95, bump: 1.1, wet: 0.1, wetGain: 1.4, grime: 0.6, grid: 1.1, env: 0.6, rim: [0.3, 0.45, 0.6] },
    env: { sky: '#1c2026', floor: '#0a0b0e', bands: [['#ffd0a0', 0.6, 0.02], ['#dff4ff', 0.66, 0.015]] },
  },
  ship: {
    grade: { shadows: '#1a1630', mids: '#8a8aa8', highs: '#e6e2ff', strength: 0.3, sat: 0.85, contrast: 1.1, lift: [0.006, 0.006, 0.016], exposure: 1.02 },
    haze: { color: '#8a7ad8', density: 0.35, fog: 1.0 },
    look: { surface: 0.95, bump: 1.1, wet: 0.05, wetGain: 1.4, grime: 0.35, grid: 1.1, env: 0.7, rim: [0.45, 0.3, 0.75] },
    env: { sky: '#181628', floor: '#09080e', bands: [['#9670ff', 0.58, 0.02], ['#dff4ff', 0.65, 0.015]] },
  },
  mine: {
    grade: { shadows: '#1a1410', mids: '#9a7a5a', highs: '#ffd09a', strength: 0.3, sat: 0.9, contrast: 1.08, lift: [0.006, 0.004, 0.003], exposure: 1.04 },
    haze: { color: '#b07a4a', density: 0.4, fog: 1.0 },
    look: { surface: 0.95, bump: 1.2, wet: 0.2, wetGain: 1.4, grime: 0.6, grid: 1.2, env: 0.3, rim: [0.3, 0.24, 0.2] },
    env: { sky: '#0e0b08', floor: '#060504', bands: [], bulbs: '#ffb060' },
  },
  hollow: {
    grade: { shadows: '#1a1030', mids: '#6a7a8a', highs: '#c8ffd8', strength: 0.36, sat: 0.72, contrast: 1.05, lift: [0.010, 0.004, 0.020], exposure: 1.0 },
    haze: { color: '#7a58c0', density: 0.6, fog: 1.0 },
    look: { surface: 0.9, bump: 1.3, wet: 0.35, wetGain: 2.0, grime: 0.2, grid: 1.0, env: 0.45, rim: [0.45, 0.3, 0.75] },
    env: { sky: '#160e26', floor: '#08060e', bands: [['#7dffb0', 0.55, 0.01], ['#a070ff', 0.62, 0.03]] },
    // the air: dimmer and greyer than the level's violet, so the Hollow's own glow (green, violet) carries it
    light: { sky: '#58507a', ground: '#141020', hemi: 0.36 },
  },
};

/** Which entry of PLACES a level wears. */
export function placeOf(L) {
  if (L.theme === 'deck') return 'deck';
  if (L.theme === 'hollow') return 'hollow';
  if (L.theme === 'mine') return 'mine';
  if (L.theme === 'works' || L.theme === 'foundry' || L.theme === 'ship') return L.theme;
  return 'stacks';
}

/** The environment map's picture (an equirectangular canvas) for a place. */
export function paintEnvironment(env, w = 256, h = 128) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, env.sky); grad.addColorStop(0.5, env.sky); grad.addColorStop(0.55, env.floor); grad.addColorStop(1, env.floor);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  // neon bands: broken strips round the horizon, as signs along a street would be
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const [c, y, bw] of env.bands || []) {
    g.fillStyle = c;
    for (let x = 0; x < w;) {
      const len = 6 + rnd() * 40;
      if (rnd() < 0.6) g.fillRect(x, (1 - y) * h, len, Math.max(1, bw * h));
      x += len + rnd() * 14;
    }
  }
  if (env.bulbs) {
    g.fillStyle = env.bulbs;
    for (let x = 4; x < w; x += 16 + rnd() * 10) g.fillRect(x, h * 0.3, 3, 3);
  }
  return cv;
}
