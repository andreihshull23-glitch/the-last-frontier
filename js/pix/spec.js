// The pixel game's numbers, shared by the sprite baker (tools/pixel/bake.html) and the 2D renderer.

export const PIX = {
  ppm: 46,               // screen pixels per metre of figure height
  ss: 5,                 // the baker renders this many times larger, then shrinks by coverage
  elevation: 10,         // degrees the camera looks down at the figures (near front-on, as the reference art)
  refColours: 36,        // palette for a figure painted from its reference art (it carries the art's detail)
  colours: 22,           // base palette per figure (each also gets an inked shade and a highlight)
  head: 1.0,             // head bone scale (the reference art keeps true proportions)
  neck: 1.4,             // the head bone's offset from the neck, stretched: the borrowed idle hunches, the art stands tall
  shoulderDrop: 0.035,   // metres the shoulders are let down, for the same reason
  exposure: 1.15,        // the bake's light: bright, so the figures stand out on dark floors
  gamma: 1.0,            // mids lifted after the render
  sat: 1.15,             // colour pushed after the render
  crease: 0.55,          // normals that differ more than this (dot) mark a crease
  creaseCover: 0.14,     // share of a pixel's samples on a crease for it to be inked
  ink: 0.55,             // how dark an inked inner line is
  chroma: 2.2,           // how much the palette search cares about hue against brightness
  eye: [16, 12, 22],     // the two face pixels
  outline: [10, 9, 13],  // the dark line round every sprite
  floor: 22,             // the darkest body shade (brightness 0-255); every shade is lifted to keep above it
  lineFloor: 15,         // inner lines: dark, but still apart from the outline and the floor
  refTol: 7,             // background tolerance when cutting a figure out of its reference art (tools/pixel/ref)
  house: 0.5,            // how far a figure without reference art is moved to the references' value curve
  partInk: 0.42,         // the line where one body part passes over another (an arm over the chest)
  partGap: 0.05,         // metres of depth between joined parts (upper and lower arm) before they get a line
  colourEdge: 95,        // brightness step inside one part that gets a line on its dark side (jacket on shirt)
  shine: 1.28,           // the lit edge: pixels along the top-left of the silhouette and of each part
  // facings baked: south (toward the camera), south-east, east, north-east, north; the west side is mirrored
  dirs: [Math.PI / 2, Math.PI / 4, 0, -Math.PI / 4, -Math.PI / 2],
};

/** Animations baked for each figure: frames and playback speed. Missing ones fall back at run time. */
export const FIGURE_ANIMS = {
  idle: { frames: 4, fps: 5, loop: true },
  walk: { frames: 6, fps: 10, loop: true },
  run: { frames: 6, fps: 13, loop: true },
  roll: { frames: 5, fps: 16, loop: false },
  hit: { frames: 1, fps: 1, loop: false },
  attack: { frames: 4, fps: 10, loop: false },
  dead: { frames: 6, fps: 10, loop: false },
};
