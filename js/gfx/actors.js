// Characters: Quaternius people, robots and zombies on their own skeletons,
// playing the animations that ship with each pack. Hats, masks and badges are
// built in code and ride the head bone; guns ride the right hand.
import { MODEL_BOX } from '../data/models.js';
import { Merger, colorAttribute, remap, multiply, chain } from './assets.js';

const T = () => window.THREE;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const dark = (c, k = 0.72) => c.map((v) => v * k);

// which of a family's clips plays each part. [name, fraction] freezes a clip at that point.
const HUMAN = {
  idle: 'Idle', walk: 'Walk', run: 'Run', aim: 'Idle_Gun_Pointing', shoot: 'Idle_Gun_Shoot', runAim: 'Run_Shoot',
  back: 'Run_Back', left: 'Run_Left', right: 'Run_Right', roll: 'Roll', death: 'Death', hit: 'HitRecieve',
  interact: 'Interact', punch: 'Punch_Right', wave: 'Wave', hand: 'Wrist.R',
};
// The cyberpunk kit: the runner shares the human clip names; each machine chassis has its own short set.
const MACHINE = { idle: 'Idle', walk: 'Walk', run: 'Run', aim: ['Shoot', 0.15], shoot: 'Shoot', death: 'Death', punch: 'Attack', hand: null };
const MODEL_CLIPS = {
  Character: { ...HUMAN, idle: 'Idle_Neutral', hand: 'Hand.R' },
  Enemy_Flying: { ...MACHINE, death: 'Dead' }, Enemy_Flying_Gun: { ...MACHINE, death: 'Dead' },
};
const FAMILY = {
  // the Hollow's creatures: one idle clip each; walking, striking and dying are done by hand (see update)
  alien: { idle: 'Alien_Idle', walk: 'Walk', run: 'Walk', aim: ['Attack', 0.2], shoot: 'Attack', punch: 'Attack', death: 'Death', hand: null },
  cyber: MACHINE,
  man: HUMAN,
  rook: HUMAN,
  tin: HUMAN,
  amos: HUMAN,
  quill: HUMAN,
  nell: HUMAN,
  june: HUMAN,
  tess: HUMAN,
  doc: HUMAN,
  hattie: HUMAN,
  opal: HUMAN,
  ashby: HUMAN,
  engraver: HUMAN,
  winslow: HUMAN,
  ganger: HUMAN,
  gunhand: HUMAN,
  breacher: HUMAN,
  saint: HUMAN,
  walker: HUMAN,
  husk: HUMAN,
  voss: HUMAN,
  sentry: HUMAN,
  enforcer: HUMAN,
  crusher: HUMAN,
  wardenboss: HUMAN,
  eli: HUMAN,
  wsoldier: HUMAN,
  wheavy: HUMAN,
  // a static model cut into parts on its own small rig (tools/rig/turret.py): turned and kicked by turretPose
  turret: { idle: 'Idle', hand: 'Muzzle' },
  // machines on rigs of their own with no clips at all (tools/rig/creature.py): every move is made by creaturePose.
  // `creature` names the parts; legs are [id, [home x, z] or null for the rest pose] (UpperLeg/LowerLeg/Foot.<id>)
  scoutdog: { idle: 'Idle', hand: 'Muzzle', creature: {
    kind: 'quad', body: 'Chest', neck: 'Neck', head: 'Head', antenna: ['Antenna', 'AntennaTip'], tail: 'Tail', deathDur: 1.6,
    legs: [['FL', [0.27, 0.36]], ['FR', [-0.27, 0.36]], ['BL', [0.24, -0.47]], ['BR', [-0.24, -0.47]]],
  } },
  overseer: { idle: 'Idle', hand: 'Muzzle', creature: {
    kind: 'tripod', body: 'Pelvis', torso: 'Torso', head: 'Head', deathDur: 2.6, torch: 0xffa040,
    legs: [['L', null], ['R', null], ['B', null]],
    arms: ['UL', 'UR', 'LL', 'LR'],   // upper claw (with the spike), upper claw, the torch (it shoots), the blade
  } },
  woman: HUMAN,
  robot: {
    idle: 'Idle', walk: 'Walk', run: 'Run', aim: ['Shoot', 0.12], shoot: 'Shoot', runAim: 'Run_Holding', death: 'Death', hit: 'HitRecieve_1',
    interact: 'Pickup', punch: 'Punch', wave: 'Hello', hand: 'LowerArm.R',
  },
  toon: {
    idle: 'Idle', walk: 'Walk', run: 'Run', aim: ['Shoot_OneHanded', 0.3], shoot: 'Shoot_OneHanded', roll: 'Roll', death: 'Death', hit: 'RecieveHit',
    interact: 'PickUp', punch: 'Punch', wave: 'Victory', sit: ['SitDown', 1], hand: 'Fist.R',
  },
};

// ---- looks -----------------------------------------------------------------
const cowboy = (c, band = '#2e241c') => ({ type: 'cowboy', c, band });
// Only models that suit a sci-fi western are used: adventurers, farmers, cowboys, old-west townsfolk,
// company troopers in armour and space suits, robots, and the Hollow's dead. Clothes are recoloured for variety.
// Space cowboys: one set of realistic bodies, dressed with modelled hats from the western kit and
// recoloured clothes. Machines are the Meridian Company's; the Hollow's dead are the same people, gone grey.
const hat = (model, c = null) => ({ type: 'model', model: 'west/hat-' + model, c });
export const LOOKS = {
  // the Rust Saints: gangers in dark leathers with one loud colour each
  bandit: { fam: 'ganger', model: 'Ganger', gun: 'qg/Shotgun_SawedOff', stride: 1, hold: 'hip' },
  gunman: { fam: 'gunhand', model: 'Gunhand', gun: 'qg/Revolver_3' },
  dynamiter: { fam: 'breacher', model: 'Breacher' },
  brute: { fam: 'saint', model: 'Saint', scale: 1.2, stride: 1 },
  bounty: { fam: 'ganger', model: 'Ganger', gun: 'qg/Revolver_5', stride: 1, scale: 1.06 },
  // Meridian: the machines WARDEN took, and the shells and troopers it still pays
  guard: { fam: 'sentry', model: 'Sentry', gun: null, stride: 0.9, legIK: true },
  // the scout walker: a four-legged robot dog, back at about 0.7 m, antenna to 1 m (tools/rig/models/scoutdog.json)
  scout: { fam: 'scoutdog', model: 'Scoutdog', scale: 1.1 },
  enforcer: { fam: 'enforcer', model: 'Enforcer', gun: 'gun/blaster-h', grip: [1.4, 0.12, 0], scale: 1.15, stride: 1, legIK: true, fall: 0.25 },
  crusher: { fam: 'crusher', model: 'Crusher', gun: null, scale: 1.15, stride: 1, legIK: true, fall: 0.3 },
  trooper: { fam: 'wsoldier', model: 'Wsoldier', gun: 'qg/AssaultRifle_1', hold: 'shoulder' },
  heavy: { fam: 'wheavy', model: 'Wheavy', gun: 'qg/AssaultRifle2_2', scale: 1.22, hold: 'hip' },
  // the Foundry's boss: a three-legged, four-armed foundry machine, 3 m tall (tools/rig/models/overseer.json)
  overseer: { fam: 'overseer', model: 'Overseer', scale: 1.0 },
  foreman: { fam: 'voss', model: 'Voss', gun: 'qg/Shotgun_4', scale: 1.15, stride: 1, hold: 'hip' },
  warden: { fam: 'wardenboss', model: 'Wardenboss', gun: 'gun/blaster-e', scale: 1.25, stride: 0.9, legIK: true },
  turret: { fam: 'turret', model: 'Turret', scale: 1.1 },
  // the Hollow: people from the intake list, still walking
  walker: { fam: 'walker', model: 'Walker', stride: 1 },
  mite: { fam: 'alien', model: 'Alien_Scolitex', tint: 'hollow_mite' },
  seer: { fam: 'alien', model: 'Alien_Oculichrysalis', tint: 'hollow_seer', hover: 0.55 },
  gazer: { fam: 'alien', model: 'Alien_Cyclop', tint: 'hollow_gazer' },
  husk: { fam: 'husk', model: 'Husk', stride: 1 },
  // Mercy Deck
  // TIN: a small rebuilt security unit, about 1.2 m, lopsided and a little wonky; the grunt is the same frame, still Meridian's
  deputy: { fam: 'tin', model: 'Tin', gun: 'gun/blaster-n', scale: 0.7, wonky: 1, stride: 0.8, legIK: true, slump: { drop: 0.24, nod: 0.5, lean: 0.22 }, grip: [1.3, 0.1, -0.01], eyes: { c: 0x52e8ff, r: 0.045, at: [[-0.125, 1.408, 0.365]] } },
  grunt: { fam: 'tin', model: 'Tin', gun: 'gun/blaster-c', scale: 0.8, tint: 'grunt', wonky: 0.4, stride: 0.8, legIK: true, fall: 0.26, grip: [1.3, 0.1, -0.01], eyes: { c: 0xff2a1a, r: 0.045, at: [[-0.125, 1.408, 0.365], [0.07, 1.398, 0.365, 0.8]] } },
  keeper_store: { fam: 'hattie', model: 'Hattie', armsIn: 4 },
  keeper_gunsmith: { fam: 'tess', model: 'Tess', armsIn: 9 },
  keeper_outfitter: { fam: 'opal', model: 'Opal', armsIn: 9 },
  keeper_clinic: { fam: 'doc', model: 'Doc', armsIn: 4 },
  keeper_telegraph: { fam: 'eli', model: 'Eli', stride: 0.9, legIK: true },
  keeper_saloon: { fam: 'june', model: 'June' },
  keeper_stable: { fam: 'amos', model: 'Amos' },   // Amos Keel, the freight lift's operator (tools/rig/models/amos.json)
  clerk: { fam: 'winslow', model: 'Winslow', armsIn: 9 },
  marshal: { fam: 'quill', model: 'Quill' },
  rider: { fam: 'nell', model: 'Nell', armsIn: 9 },
  agent: { fam: 'ashby', model: 'Ashby', armsIn: 9 },
  undertaker: { fam: 'engraver', model: 'Engraver', armsIn: 6 },
  // the deck's people: the worker and courier bodies, recoloured so nobody reads as the Hollow walker or as Nell
  // (the vest and the jacket are their only saturated colours, so the tints change clothes and hair and leave skin)
  townsman: { fam: 'walker', model: 'Walker', tint: 'tf_w1', stride: 1 },
  townswoman: { fam: 'nell', model: 'Nell', tint: 'tf_n1', armsIn: 9 },
  towns2: { fam: 'walker', model: 'Walker', tint: 'tf_w2', stride: 1 },
  towns3: { fam: 'nell', model: 'Nell', tint: 'tf_n2', armsIn: 9 },
  towns5: { fam: 'nell', model: 'Nell', tint: 'tf_n4', armsIn: 9 },
  towns6: { fam: 'walker', model: 'Walker', tint: 'tf_w3', stride: 1 },
  towns7: { fam: 'nell', model: 'Nell', tint: 'tf_n3', armsIn: 9 },
};
// One runner. The index is kept for old saves; everybody is Rook now.
const DRIFTER_BODIES = [['rook', 'Rook', null, null]];
const ROOK_ARMS_IN = 9;   // degrees: Rook is slimmer than the body the clips were made for
export function drifterLook(index, gear = [], plugin = null) {
  const n = DRIFTER_BODIES.length;
  const i = ((index % n) + n) % n;
  const [fam, model, tint, h] = DRIFTER_BODIES[i];
  // `plugin`: one plug-in id or a list of them (every fitted one shows)
  const plugs = plugin ? [].concat(plugin) : [];
  return { fam, model, tint, armsIn: fam === 'rook' ? ROOK_ARMS_IN : 0, hat: h ? hat(h) : null, plugin: plugs.length ? plugs : null, key: 'drifter' + i + (plugs.length ? '|' + plugs.join(',') : '') };
}

function registerCharacterTints(assets) {
  const R = (name, fn) => assets.registerTint(name, fn);
  R('outlaw', multiply(0.8, 0.72, 0.72));
  R('brute', remap([{ sat: [0.25, 1], lit: [0.2, 0.75], hue: [0.4, 0.8], h: 0.0, s: 0.5, lMul: 0.8 }]));
  R('hollowskin', remap([{ hue: [0.15, 0.5], h: 0.74, s: 0.2, lMul: 1.1 }, { sat: [0, 1], sMul: 0.6, lMul: 0.75 }]));
  R('husk', remap([{ hue: [0.15, 0.5], h: 0.1, s: 0.14, lMul: 1.3 }, { sat: [0, 1], sMul: 0.4, lMul: 0.6 }]));
  R('iron', chain(remap([{ sat: [0.3, 1], h: 0.02, s: 0.7, lMul: 0.8 }]), multiply(0.62, 0.6, 0.62)));
  R('deputy', remap([{ sat: [0.3, 1], hue: [0.9, 0.1], h: 0.11, s: 0.75, lMul: 1.05 }]));
  // TIN's frame ships near-black gunmetal, all grey: plates and works part by lightness alone.
  // TIN wears the deck's salvage paint, a worn ochre over warm dark works, and reads against blue and magenta neon;
  // the grunt keeps Meridian's cold grey-blue over near-black, with a red eye (look.eyes) to say which is which.
  // townsfolk: a worker's hi-vis vest (yellow-green) and a courier's magenta jacket and cyan hair, each recoloured
  const vest = (h, sat, lMul = 1) => ({ hue: [0.11, 0.32], sat: [0.2, 1], h, s: sat, lMul });
  const coat = (h, sat, lMul = 1) => ({ hue: [0.78, 1.0], sat: [0.2, 1], h, s: sat, lMul });
  const hair = (h, sat, lMul) => ({ hue: [0.42, 0.66], sat: [0.15, 1], h, s: sat, lMul });
  R('tf_w1', remap([vest(0.03, 0.5, 0.85)]));
  R('tf_w2', remap([vest(0.5, 0.32, 0.8)]));
  R('tf_w3', remap([vest(0.6, 0.06, 0.75)]));
  R('tf_n1', remap([coat(0.2, 0.32, 0.9), hair(0.07, 0.4, 0.5)]));
  R('tf_n2', remap([coat(0.04, 0.48, 0.95), hair(0.6, 0.04, 0.32)]));
  R('tf_n3', remap([coat(0.5, 0.36, 0.95), hair(0.12, 0.45, 1.5)]));
  R('tf_n4', remap([coat(0.62, 0.18, 0.85), hair(0.03, 0.55, 0.7)]));
  R('grunt', remap([{ lit: [0.17, 1], h: 0.6, s: 0.15, lMul: 0.88 }, { lit: [0, 0.17], h: 0.62, s: 0.1, lMul: 0.7 }]));
  R('brass', remap([{ sat: [0.15, 1], hue: [0.25, 0.55], h: 0.1, s: 0.55, lMul: 0.95 }]));
  // clothes only: greens and blues are cloth on these models, while skin, leather and hair sit in the oranges
  const cloth = (h, sat, lMul = 1) => remap([{ hue: [0.125, 0.78], sat: [0.12, 1], h, s: sat, lMul }]);
  R('cloth_black', remap([{ hue: [0.125, 0.78], sat: [0.12, 1], s: 0.06, lMul: 0.6 }]));
  R('cloth_red', cloth(0.01, 0.55, 0.95));
  R('cloth_blue', cloth(0.6, 0.4, 1.0));
  R('cloth_green', cloth(0.3, 0.35, 0.95));
  R('cloth_rust', cloth(0.06, 0.6, 1.0));
  R('saint', remap([{ sat: [0, 1], lit: [0, 0.45], h: 0.03, s: 0.55, lMul: 0.9 }]));
  R('cloth_violet', cloth(0.75, 0.5, 1.0));
  R('cloth_teal', cloth(0.5, 0.55, 0.95));
  R('cloth_pink', cloth(0.9, 0.65, 1.05));
  R('trooper', chain(remap([{ hue: [0.125, 0.78], sat: [0.12, 1], h: 0.0, s: 0.5, lMul: 0.6 }]), multiply(0.6, 0.6, 0.66)));
  // the kit's machines ship white and orange: Meridian paints them gunmetal with a red eye
  R('meridian', remap([{ sat: [0, 0.3], h: 0.63, s: 0.14, lMul: 0.52 }, { sat: [0.3, 1], h: 0.0, s: 0.85, lMul: 1.0 }]));
  R('meridian_heavy', remap([{ sat: [0, 0.3], h: 0.08, s: 0.2, lMul: 0.5 }, { sat: [0.3, 1], h: 0.09, s: 0.9, lMul: 1.0 }]));
  R('shell', remap([{ sat: [0, 0.3], h: 0.6, s: 0.1, lMul: 0.95 }, { sat: [0.3, 1], h: 0.0, s: 0.8, lMul: 0.95 }]));
  R('suit', remap([{ sat: [0, 0.3], h: 0.6, s: 0.06, lMul: 1.15 }, { sat: [0.3, 1], h: 0.58, s: 0.5, lMul: 1.0 }]));
  R('crusher', chain(remap([{ sat: [0.3, 1], h: 0.09, s: 0.8, lMul: 1.0 }]), multiply(0.85, 0.82, 0.8)));
  R('overseer', remap([{ sat: [0, 0.3], h: 0.76, s: 0.2, lMul: 0.42 }, { sat: [0.3, 1], h: 0.82, s: 0.85, lMul: 1.0 }]));
  R('warden', chain(remap([{ sat: [0.3, 1], h: 0.52, s: 0.75, lMul: 0.95 }]), multiply(0.5, 0.62, 0.78)));
  R('turret', remap([{ sat: [0, 0.3], h: 0.6, s: 0.1, lMul: 0.45 }, { sat: [0.3, 1], h: 0.03, s: 0.9, lMul: 1.0 }]));
  R('cloth_white', remap([{ hue: [0.125, 0.78], sat: [0.12, 1], s: 0.08, lMul: 1.7 }]));
  // the dead: everything drained toward grey-violet, skin included
  R('hollow_dead', chain(remap([{ sat: [0, 1], h: 0.72, s: 0.16, lMul: 0.82 }]), multiply(0.86, 0.9, 1.0)));
  R('husk_dead', chain(remap([{ sat: [0, 1], h: 0.1, s: 0.1, lMul: 0.95 }]), multiply(0.9, 0.9, 0.86)));
  // the Hollow's creatures, pulled toward its violet; the eyes are left to glow in update
  R('hollow_mite', remap([{ sat: [0.3, 1], hue: [0.0, 0.2], h: 0.8, s: 0.4, lMul: 0.5 }, { sat: [0.3, 1], hue: [0.3, 0.6], h: 0.86, s: 0.45, lMul: 0.75 }]));
  R('hollow_seer', remap([{ sat: [0.3, 1], hue: [0.0, 0.2], h: 0.76, s: 0.35, lMul: 0.7 }]));
  R('hollow_gazer', remap([{ sat: [0.3, 1], hue: [0.5, 0.7], h: 0.72, s: 0.35, lMul: 0.7 }]));
  R('ghost', chain(remap([{ sat: [0, 1], h: 0.54, s: 0.45, lMul: 1.2 }]), multiply(0.8, 1, 1.1)));
}

// ---- sizes -----------------------------------------------------------------
let restBoundsOf = null;   // set by createActors: the rest-pose extent of a pack model
/** How tall a look stands, in metres: the pack model's rest-pose height times look.scale, hover included. */
export function lookHeight(look) {
  if (!look) return 1.8;
  const s = look.scale || 1, b = restBoundsOf?.(look);
  return (b ? b.h : 1.8) * s + (look.hover || 0) * s;
}

// ---- the factory -----------------------------------------------------------
export function createActors(assets) {
  const THREE = T();
  const geoCache = new Map();
  const gunGeo = new Map();
  const restCache = new Map();
  registerCharacterTints(assets);
  const m4 = new THREE.Matrix4(), recoilT = new THREE.Matrix4(), v3 = new THREE.Vector3(), n3 = new THREE.Vector3();

  /** Rest-pose matrix (bone world x inverse bind) of every bone: bind space -> character space. */
  const rigOf = (look) => { const j = assets.people.get(look.fam).json; return j.rigs?.[look.model] || j.rig; };
  const clipsOf = (look) => { const j = assets.people.get(look.fam).json; return j.clipsets?.[look.model] || j.clips; };
  function restMatrices(look) {
    const fam = look.fam + '/' + look.model;
    if (restCache.has(fam)) return restCache.get(fam);
    const rig = rigOf(look);
    const world = [];
    const loc = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    rig.forEach((b, i) => {
      loc.compose(p.fromArray(b.t), q.fromArray(b.r), s.fromArray(b.s));
      const w = new THREE.Matrix4();
      if (b.parent >= 0) w.multiplyMatrices(world[b.parent], loc);
      else if (b.pre) w.multiplyMatrices(new THREE.Matrix4().fromArray(b.pre), loc);
      else w.copy(loc);
      world.push(w);
    });
    const out = rig.map((b, i) => new THREE.Matrix4().multiplyMatrices(world[i], new THREE.Matrix4().fromArray(b.inv)));
    restCache.set(fam, out);
    return out;
  }
  /**
   * The rest pose's extent in the figure's own (unscaled) space, and its height in metres at look.scale 1.
   * Gives lookHeight() its numbers and every figure a bounding sphere for frustum culling.
   */
  const boundsCache = new Map();
  function restBounds(look) {
    const key = look.fam + '/' + look.model;
    if (boundsCache.has(key)) return boundsCache.get(key);
    const pk = assets.people.get(look.fam), m = pk?.json.models[look.model];
    if (!m) return null;
    const M = restMatrices(look), p = new THREE.Vector3(), q = new THREE.Vector3();
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < m.vc; i += 2) {
      const o = (m.vo + i) * 3, w = pk.skin[o + 2] / 255;
      p.set(pk.pos[o] / m.q, pk.pos[o + 1] / m.q, pk.pos[o + 2] / m.q);
      q.copy(p).applyMatrix4(M[pk.skin[o + 1]]).multiplyScalar(1 - w);
      p.applyMatrix4(M[pk.skin[o]]).multiplyScalar(w).add(q);
      for (let k = 0; k < 3; k++) { const v = p.getComponent(k); if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    }
    const hm = hi[1] - m.base;   // the feet stand at m.base
    const half = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2;
    // centred low and wide enough for a figure lying flat after its death clip, or lunging, or rolling
    const sphere = new THREE.Sphere(new THREE.Vector3((lo[0] + hi[0]) / 2, m.base + hm * 0.4, (lo[2] + hi[2]) / 2), 1.15 * Math.max(hm, half));
    const b = { h: hm * m.scale, sphere };
    boundsCache.set(key, b);
    return b;
  }
  restBoundsOf = restBounds;

  function buildGeometry(look, ghost) {
    const pk = assets.people.get(look.fam);
    const m = pk.json.models[look.model];
    if (!m) throw new Error('Unknown character ' + look.fam + '/' + look.model);
    const rig = rigOf(look);
    const head = rig.findIndex((b) => b.name === 'Head');
    const M = restMatrices(look);
    const n0 = m.vc;
    const tint = ghost ? assets.tint('ghost') : look.tint ? assets.tint(look.tint) : null;
    // extras are modelled in metres around the head, then carried back into the head's bind space
    const acc = new Merger(assets);
    const sc = m.scale;
    let hx0 = 1e9, hx1 = -1e9, hy0 = 1e9, hy1 = -1e9, hz1 = -1e9, hz0 = 1e9;
    for (let i = 0; i < n0; i++) {
      if (pk.skin[(m.vo + i) * 3] !== head || pk.skin[(m.vo + i) * 3 + 2] < 200) continue;
      v3.set(pk.pos[(m.vo + i) * 3] / m.q, pk.pos[(m.vo + i) * 3 + 1] / m.q, pk.pos[(m.vo + i) * 3 + 2] / m.q).applyMatrix4(M[head]);
      const x = v3.x * sc, y = (v3.y - m.base) * sc, z = v3.z * sc;
      hx0 = Math.min(hx0, x); hx1 = Math.max(hx1, x); hy0 = Math.min(hy0, y); hy1 = Math.max(hy1, y); hz0 = Math.min(hz0, z); hz1 = Math.max(hz1, z);
    }
    const cx = (hx0 + hx1) / 2, hw = Math.min((hx1 - hx0) / 2, 0.19 * (look.fam === 'toon' ? 2 : 1)), cz = (hz0 + hz1) / 2, top = hy1, hh = hy1 - hy0;
    if (look.hat && look.hat.type === 'model') {
      const box = MODEL_BOX[look.hat.model];
      // the kit's hats are a little small for these heads: fit the crown to the skull
      const sc = (hw * 2.25) / (box[3] - box[0]) * 1.9;
      acc.add(look.hat.model, cx, top - hh * 0.3 - box[1] * sc, cz, 0, sc);
    } else if (look.hat) {
      const c = hex(look.hat.c), y = top - hh * 0.2;
      if (look.hat.type === 'cowboy') {
        acc.addCyl(cx, y, cz, hw * 1.9, 0.02, hw * 2.0, c, dark(c, 0.8), 12);
        acc.addCyl(cx, y + 0.02, cz, hw * 1.08, 0.035, hw * 1.08, hex(look.hat.band || '#2e241c'), null, 10);
        acc.addCyl(cx, y + 0.055, cz, hw * 1.05, hw * 0.75, hw * 0.85, c, dark(c, 0.85), 10);
      } else {
        const tall = look.hat.type === 'top' ? 1.25 : 0.72;
        acc.addCyl(cx, y, cz, hw * 1.45, 0.02, hw * 1.5, c, null, 12);
        acc.addCyl(cx, y + 0.02, cz, hw * 1.02, hw * tall, hw * (look.hat.type === 'top' ? 1.0 : 0.8), c, dark(c, 0.85), 10);
      }
    }
    const na = acc.n, n = n0 + na;
    const pos = new Float32Array(n * 3), nrm = new Int8Array(n * 3), col = new Uint8Array(n * 4);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const memo = new Map();
    for (let i = 0; i < n0; i++) {
      const o = (m.vo + i) * 3, c4 = (m.vo + i) * 4;
      pos[i * 3] = pk.pos[o] / m.q; pos[i * 3 + 1] = pk.pos[o + 1] / m.q; pos[i * 3 + 2] = pk.pos[o + 2] / m.q;
      nrm[i * 3] = pk.nrm[o]; nrm[i * 3 + 1] = pk.nrm[o + 1]; nrm[i * 3 + 2] = pk.nrm[o + 2];
      let r = pk.col[c4], g = pk.col[c4 + 1], b = pk.col[c4 + 2];
      if (tint) {
        const k = (r << 16) | (g << 8) | b;
        let t = memo.get(k);
        if (!t) { t = tint(r, g, b); memo.set(k, t); }
        [r, g, b] = t;
      }
      col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = 255;
      const w = pk.skin[o + 2] / 255;
      si[i * 4] = pk.skin[o]; si[i * 4 + 1] = pk.skin[o + 1]; sw[i * 4] = w; sw[i * 4 + 1] = 1 - w;
    }
    if (na) {
      const inv = m4.copy(M[head]).invert();
      for (let i = 0; i < na; i++) {
        v3.set(acc.pos[i * 3] / sc, acc.pos[i * 3 + 1] / sc + m.base, acc.pos[i * 3 + 2] / sc).applyMatrix4(inv);
        n3.set(acc.nrm[i * 3], acc.nrm[i * 3 + 1], acc.nrm[i * 3 + 2]).transformDirection(inv);
        const k = n0 + i;
        pos[k * 3] = v3.x; pos[k * 3 + 1] = v3.y; pos[k * 3 + 2] = v3.z;
        nrm[k * 3] = n3.x * 127; nrm[k * 3 + 1] = n3.y * 127; nrm[k * 3 + 2] = n3.z * 127;
        col[k * 4] = acc.col[i * 4]; col[k * 4 + 1] = acc.col[i * 4 + 1]; col[k * 4 + 2] = acc.col[i * 4 + 2]; col[k * 4 + 3] = 255;
        si[k * 4] = head; sw[k * 4] = 1;
      }
    }
    const idx = new Uint32Array(m.ic + acc.ni);
    idx.set(pk.idx.subarray(m.io, m.io + m.ic));
    for (let i = 0; i < acc.ni; i++) idx[m.ic + i] = acc.idx[i] + n0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    g.setAttribute('color', colorAttribute(col));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : new Uint16Array(idx), 1));
    return g;
  }

  function geometryFor(look, ghost) {
    const key = (look.key || JSON.stringify(look)) + (ghost ? '|ghost' : '');
    let g = geoCache.get(key);
    if (!g) { g = buildGeometry(look, ghost); geoCache.set(key, g); }
    return g;
  }

  function clipOf(a, part) {
    const spec = a.map[part];
    if (!spec) return null;
    const name = Array.isArray(spec) ? spec[0] : spec;
    const clip = a.clips[name];
    return clip ? { clip, hold: Array.isArray(spec) ? spec[1] : null } : null;
  }

  /** Write a clip at time t into the pose buffer (rest pose first). */
  function sample(a, clip, t, loop, out) {
    out.set(a.rest);
    if (!clip) return;
    const f = clip.frames - 1;
    let u = clip.dur > 0 ? t / clip.dur : 0;
    u = loop ? u - Math.floor(u) : Math.min(1, Math.max(0, u));
    const x = u * f, i0 = Math.min(f, Math.floor(x)), i1 = Math.min(f, i0 + 1), k = x - i0;
    for (const tr of clip.tracks) {
      const w = tr.p === 't' ? 3 : 4, v = tr.v, o = tr.b * 7 + (w === 3 ? 0 : 3);
      const p0 = v.length === w ? 0 : i0 * w, p1 = v.length === w ? 0 : i1 * w;
      if (w === 3) {
        for (let i = 0; i < 3; i++) out[o + i] = v[p0 + i] + (v[p1 + i] - v[p0 + i]) * k;
        // borrowed clips move Body and the feet in the lending rig's metres: a body with other legs (look.stride)
        // takes those moves as offsets from its own rest, scaled to its legs, so its feet neither sink nor over-stride
        if (a.srcT && !Number.isNaN(a.srcT[tr.b * 3])) for (let i = 0; i < 3; i++) out[o + i] = a.rest[o + i] + (out[o + i] - a.srcT[tr.b * 3 + i]) * a.stride[i === 1 ? 1 : 0];
      }
      else {
        const s = v[p0] * v[p1] + v[p0 + 1] * v[p1 + 1] + v[p0 + 2] * v[p1 + 2] + v[p0 + 3] * v[p1 + 3] < 0 ? -1 : 1;
        let l = 0;
        for (let i = 0; i < 4; i++) { const q = v[p0 + i] + (v[p1 + i] * s - v[p0 + i]) * k; out[o + i] = q; l += q * q; }
        l = Math.sqrt(l) || 1;
        for (let i = 0; i < 4; i++) out[o + i] /= l;
      }
    }
  }

  function applyPose(a, pose) {
    for (let b = 0; b < a.bones.length; b++) {
      const o = b * 7, bn = a.bones[b];
      bn.position.set(pose[o], pose[o + 1], pose[o + 2]);
      bn.quaternion.set(pose[o + 3], pose[o + 4], pose[o + 5], pose[o + 6]);
    }
  }

  /** A figure in the scene. `look` is an entry of LOOKS or a drifterLook(). */
  function make(look, opts = {}) {
    const pk = assets.people.get(look.fam);
    const model = pk.json.models[look.model];
    const rig = rigOf(look);
    const root = new THREE.Group();          // position + facing
    const inner = new THREE.Group();         // size
    const scale = model.scale * (look.scale || 1);
    inner.scale.setScalar(scale);
    inner.position.y = -model.base * scale;
    root.add(inner);
    const bones = rig.map((b) => { const bn = new THREE.Bone(); bn.name = b.name; bn.position.fromArray(b.t); bn.quaternion.fromArray(b.r); bn.scale.fromArray(b.s); return bn; });
    rig.forEach((b, i) => {
      if (b.parent >= 0) bones[b.parent].add(bones[i]);
      else if (b.pre) { const h = new THREE.Group(); h.matrixAutoUpdate = false; h.matrix.fromArray(b.pre); inner.add(h); h.add(bones[i]); }
      else inner.add(bones[i]);
    });
    const material = opts.ghost
      ? assets.makeMaterial({ skinning: true, transparent: true, opacity: 0.42, depthWrite: false, emissive: new THREE.Color(0.1, 0.3, 0.45) })
      : assets.makeMaterial({ skinning: true }, true);
    const mesh = new THREE.SkinnedMesh(geometryFor(look, opts.ghost), material);
    mesh.castShadow = !opts.ghost;
    cullable(mesh, look);
    inner.add(mesh);
    mesh.bind(new THREE.Skeleton(bones, rig.map((b) => new THREE.Matrix4().fromArray(b.inv))), new THREE.Matrix4());
    if (opts.ghost) depthPrepass(mesh, look);
    const rest = new Float32Array(rig.length * 7);
    rig.forEach((b, i) => { rest.set(b.t, i * 7); rest.set(b.r, i * 7 + 3); });
    const clips = clipsOf(look);
    // look.stride (a number, or [across and along, up]): how far this body's legs carry the lending rig's Body
    // and foot moves (see sample). Only looks that set it are touched.
    let stride = null, srcT = null;
    const lender = look.stride && pk.json.clipsFrom ? assets.people.get(pk.json.clipsFrom).json.rig : null;
    if (lender) {
      stride = Array.isArray(look.stride) ? look.stride : [look.stride, look.stride];
      srcT = new Float32Array(rig.length * 3).fill(NaN);
      rig.forEach((b, i) => { const s = lender.find((x) => x.name === b.name); if (s && /^(Body|Foot\.)/.test(b.name)) srcT.set(s.t, i * 3); });
    }
    const map = {};
    for (const [k, v] of Object.entries(MODEL_CLIPS[look.model] || FAMILY[look.fam])) if (k === 'hand' || clips[Array.isArray(v) ? v[0] : v]) map[k] = v;
    const handIdx = rig.findIndex((b) => b.name === map.hand);
    const armIdx = rig.map((b, i) => (/Shoulder|UpperArm|LowerArm|Wrist|Palm|Fist|Hand/.test(b.name) ? i : -1)).filter((i) => i >= 0);
    const a = {
      root, inner, bones, mesh, material, look, scale: look.scale || 1, rig, rest, map, clips, stride, srcT, innerY: inner.position.y,
      humanoid: !!pk.json.humanoid, torso: pk.json.torso || null,   // from the pack (build.py): shoulders long guns; trunk outline for gore marks
      hand: handIdx >= 0 ? bones[handIdx] : null, armIdx, aimPose: null, gunBase: null,
      pose: new Float32Array(rest), from: new Float32Array(rest), target: new Float32Array(rest),
      part: 'idle', t: Math.random() * 2, fade: 1,
      gun: null, gunKind: null, speed: 0, shootT: 9, meleeT: 9, oneShot: null, oneT: 0,
      dead: false, deadT: 0, roll: 0, flash: 0, face: undefined,
    };
    // look.legIK: borrowed clips bend the knees for a human's leg lengths, so another body's shins miss its feet;
    // each frame the knees bend again to land the shin's end (an anchor on the shin, at the rest-pose ankle) on the foot
    if (look.legIK) {
      root.updateMatrixWorld(true);
      a.legs = ['L', 'R'].map((s) => {
        const up = boneOf(a, 'UpperLeg.' + s), lo = boneOf(a, 'LowerLeg.' + s), ft = boneOf(a, 'Foot.' + s);
        if (!up || !lo || !ft) return null;
        const end = new THREE.Object3D();
        end.position.copy(lo.worldToLocal(ft.getWorldPosition(new THREE.Vector3())));
        lo.add(end);
        return { up, lo, ft, end };
      }).filter(Boolean);
    }
    // a pack cut into turntable parts (tools/rig/turret.py) names its bones; turretPose moves them
    const tj = pk.json.turret;
    if (tj) a.turret = { base: bones[0], turn: boneOf(a, tj.turn), gun: boneOf(a, tj.gun), yaw0: null };
    // a pack on a rig of its own with no clips (tools/rig/creature.py): creaturePose moves every part
    const cs = pk.json.creature && FAMILY[look.fam]?.creature;
    if (cs && !opts.ghost) creatureSetup(a, cs);
    if (look.plugin && !opts.ghost) for (const id of [].concat(look.plugin)) addPlugin(a, id);
    if (look.eyes && !opts.ghost) addEyes(a, look.eyes);
    if (look.gun) setGun(a, look.gun);
    return a;
  }

  /**
   * Let three.js cull a skinned figure. The sphere is in the figure's own space (the mesh sits at the
   * inner group's origin, so it follows the root), from the rest pose and wide enough for any clip.
   */
  function cullable(mesh, look) {
    const b = restBounds(look);
    if (!b) { mesh.frustumCulled = false; return; }
    mesh.geometry.boundingSphere = b.sphere;
    mesh.frustumCulled = true;
  }
  /**
   * A see-through figure drawn as one body: a depth-only copy (same geometry and skeleton) goes first,
   * so the translucent pass only keeps the nearest surface and never shows the limbs and inner layers.
   */
  let depthOnly = null;
  function depthPrepass(mesh, look) {
    depthOnly = depthOnly || new THREE.MeshBasicMaterial({ skinning: true, colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const d = new THREE.SkinnedMesh(mesh.geometry, depthOnly);
    cullable(d, look);
    d.renderOrder = 7;          // after the ordinary see-through things (rain is 6) ...
    mesh.renderOrder = 8;       // ... and just before the ghost's colour
    mesh.parent.add(d);
    d.bind(mesh.skeleton, mesh.bindMatrix);
    mesh.userData.depth = d;
  }

  /** Where shots leave a figure, in world metres: the front of its gun, else its hand, else null. */
  const muzzleAt = new Map();
  function muzzle(a, out = new THREE.Vector3()) {
    if (a.gun && a.gunKind) {
      let p = muzzleAt.get(a.gunKind);
      if (!p) {
        const g = a.gun.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const b = g.boundingBox;
        // the barrel runs along the top of the box; blasters are turned round in the hand (setGun), so their front is -z
        p = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y + (b.max.y - b.min.y) * 0.72, a.gunKind.startsWith('gun/') ? b.min.z : b.max.z);
        muzzleAt.set(a.gunKind, p);
      }
      a.gun.updateWorldMatrix(true, false);
      return out.copy(p).applyMatrix4(a.gun.matrixWorld);
    }
    if (a.hand) { a.hand.updateWorldMatrix(true, false); return out.setFromMatrixPosition(a.hand.matrixWorld); }
    return null;
  }

  // Guns held in one hand. Everything longer is shouldered and steadied with the left hand.
  const ONE_HAND = /^(qg\/(Revolver|Pistol)|gun\/blaster-[bikow])/;
  const twoHanded = (kind) => !ONE_HAND.test(kind);
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), vd = new THREE.Vector3(), ve = new THREE.Vector3();
  /** Turn a bone by a rotation given in world space. */
  function rotateWorld(bone, q) {
    bone.getWorldQuaternion(qa);
    bone.parent.getWorldQuaternion(qb);
    bone.quaternion.copy(qb.invert().multiply(q.clone().multiply(qa)));
    bone.updateMatrixWorld(true);
  }
  /**
   * Two-bone reach: bend upper and lower so that `end` lands on `target`, the elbow bending toward
   * `pole`. All positions are in the figure's space (the figure stands at the origin).
   */
  function reach(upper, lower, end, target, pole) {
    const A = upper.getWorldPosition(new THREE.Vector3()), B = lower.getWorldPosition(new THREE.Vector3()), C = end.getWorldPosition(new THREE.Vector3());
    const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    const toT = vd.copy(target).sub(A);
    const d = Math.min(toT.length(), (l1 + l2) * 0.999), dir = toT.normalize();
    const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const u = ve.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = A.clone().addScaledVector(dir, l1 * cosA).addScaledVector(u, l1 * Math.sqrt(1 - cosA * cosA));
    rotateWorld(upper, qc.setFromUnitVectors(va.copy(B).sub(A).normalize(), vb.copy(elbow).sub(A).normalize()));
    const B2 = lower.getWorldPosition(new THREE.Vector3()), C2 = end.getWorldPosition(new THREE.Vector3());
    const goal = A.clone().addScaledVector(dir, d);
    rotateWorld(lower, qc.setFromUnitVectors(va.copy(C2).sub(B2).normalize(), vb.copy(goal).sub(B2).normalize()));
  }
  const boneOf = (a, name) => { const i = a.rig.findIndex((b) => b.name === name); return i >= 0 ? a.bones[i] : null; };
  /** Shoulder the gun: both arms reach for it. Returns false when this rig has no left arm to use. */
  function shoulder(a, kind) {
    const fam = a.look.fam;
    // the human families, a pack built as a humanoid (build.py, kind: humanoid; it plays the man's clips on the man's
    // skeleton), or a look that says how it carries a long gun (look.hold)
    if (fam !== 'man' && fam !== 'woman' && !a.humanoid && !a.look.hold && !(fam === 'cyber' && a.look.model === 'Character')) return false;
    const uR = boneOf(a, 'UpperArm.R'), lR = boneOf(a, 'LowerArm.R'), uL = boneOf(a, 'UpperArm.L'), lL = boneOf(a, 'LowerArm.L');
    const eL = boneOf(a, 'Wrist.L') || boneOf(a, 'Hand.L');
    if (!uR || !lR || !uL || !lL || !eL) return false;
    const sR = uR.getWorldPosition(new THREE.Vector3()), sL = uL.getWorldPosition(new THREE.Vector3());
    const span = sR.distanceTo(sL), side = Math.sign(sR.x - sL.x) || -1, s = a.scale;
    // the grip sits in front of the right shoulder, a little in toward the chest and below it
    let grip = new THREE.Vector3(sR.x - side * span * 0.3, sR.y - 0.1 * s, sR.z + 0.2 * s);
    // look.hold 'hip': a heavy gun carried low, at the hip, measured in this arm's own length (a broad, armoured
    // body cannot bring a gun up to its cheek without its arms covering the helmet)
    if (a.look.hold === 'hip') {
      const lenR = sR.distanceTo(lR.getWorldPosition(va)) + lR.getWorldPosition(va).distanceTo(a.hand.getWorldPosition(vb));
      grip = new THREE.Vector3(sR.x - side * span * 0.05, sR.y - 0.75 * lenR, sR.z + 0.45 * lenR);
    }
    reach(uR, lR, a.hand, grip, new THREE.Vector3(side * 0.7, -1, -0.2));
    const blaster = kind.startsWith('gun/');
    const box = blaster ? MODEL_BOX[kind] : assets.raw(kind).bb;
    const sz = blaster ? 0.66 : 1;
    const front = Math.max(0.12, box[5] * sz * s);
    // the support hand goes as far up the gun as this arm will reach
    const armLen = uL.getWorldPosition(va).distanceTo(lL.getWorldPosition(vb)) + lL.getWorldPosition(vb).distanceTo(eL.getWorldPosition(vc));
    const fore = new THREE.Vector3(grip.x, grip.y + (blaster ? 0.02 : 0.0) * s, grip.z);
    for (let t = Math.min(0.42 * s, front * 0.62); t >= 0.08 * s; t -= 0.01 * s) {
      fore.z = grip.z + t;
      if (fore.distanceTo(sL) <= armLen * 0.97) break;
    }
    // carried at the hip, the gun is held by the gun hand alone; the other arm swings free
    if (a.look.hold !== 'hip') reach(uL, lL, eL, fore, new THREE.Vector3(-side * 0.6, -1, -0.3));
    return true;
  }
  /** Copy the arm bones' current rotations into a pose. */
  function readArms(a, pose) {
    for (const b of a.armIdx) { const q = a.bones[b].quaternion, o = b * 7 + 3; pose[o] = q.x; pose[o + 1] = q.y; pose[o + 2] = q.z; pose[o + 3] = q.w; }
  }

  // ---- plug-ins you can see ---------------------------------------------------
  // Each fitted plug-in shows as hardware on Rook: lit parts drawn unshaded, plate drawn shaded.
  // Parts are laid out on the body's own bind pose (the mesh's coordinates: metres, facing +z, right hand at -x,
  // as in tools/rook/joints.py) and hung on a bone through that bone's inverse bind matrix, so a part moves
  // exactly as the skin under it does. The numbers fit Rook's mesh (people-rook.json).
  // plate is light gunmetal with a faint sheen of its own, so it reads against a black jacket in the dark
  const glowMat = new Map(), plateMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(0x6f7889).convertSRGBToLinear(), emissive: new THREE.Color(0x1a1e26) });
  const glowOf = (c) => { if (!glowMat.has(c)) glowMat.set(c, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).convertSRGBToLinear() })); return glowMat.get(c); };
  const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  function onBody(a, boneName, geo, mat, p, q = null) {
    const i = a.rig.findIndex((b) => b.name === boneName);
    if (i < 0) return;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(a.rig[i].inv).multiply(new THREE.Matrix4().compose(new THREE.Vector3(...p), q || new THREE.Quaternion(), ONE));
    mesh.castShadow = mat === plateMat;
    a.bones[i].add(mesh);
    (a.parts = a.parts || []).push(mesh);
  }
  const box = (a, bone, p, size, mat) => onBody(a, bone, new THREE.BoxGeometry(...size), mat, p);
  /** A plate from p0 to p1, `thick` deep toward `out` and `wide` across. */
  function strip(a, bone, p0, p1, thick, wide, mat, out) {
    const A = new THREE.Vector3(...p0), B = new THREE.Vector3(...p1), y = B.clone().sub(A), len = y.length();
    y.normalize();
    const x = new THREE.Vector3(...out); x.addScaledVector(y, -x.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    onBody(a, bone, new THREE.BoxGeometry(thick, len, wide), mat, A.add(B).multiplyScalar(0.5).toArray(), q);
  }
  /** A lit band of radius r round a limb at p, the limb running along `dir`. */
  function band(a, bone, p, dir, r, c, h = 0.014) {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
    onBody(a, bone, new THREE.CylinderGeometry(r, r, h, 16, 1, true), glowOf(c), p, q);
  }
  const FOREARM_L = [0.03, -0.15, 0.035], FOREARM_R = [-0.025, -0.15, 0.03];   // elbow-to-wrist directions on Rook
  const PLUGIN_PARTS = {
    backdoor(a) { // a data spine down the back, over the hood, lit cyan, and its socket under the hairline
      box(a, 'Head', [0.015, 1.625, -0.085], [0.06, 0.05, 0.03], plateMat);
      strip(a, 'Chest', [0.02, 1.56, -0.178], [0.02, 1.38, -0.172], 0.026, 0.055, plateMat, [0, 0, -1]);
      strip(a, 'Chest', [0.02, 1.545, -0.193], [0.02, 1.395, -0.187], 0.008, 0.02, glowOf(0x3fe0ff), [0, 0, -1]);
    },
    nighteyes(a) { // a visor across the eyes: a lit slit in a frame, a lens unit at each temple
      box(a, 'Head', [0.015, 1.676, 0.147], [0.2, 0.034, 0.012], plateMat);
      box(a, 'Head', [0.015, 1.676, 0.154], [0.17, 0.013, 0.006], glowOf(0x3fe0ff));
      for (const x of [-0.09, 0.115]) box(a, 'Head', [x, 1.678, 0.075], [0.03, 0.045, 0.08], plateMat);
    },
    steady(a) { // a targeting eyepiece over the right eye, its pod at the temple and an aerial
      box(a, 'Head', [-0.018, 1.677, 0.146], [0.048, 0.044, 0.012], plateMat);
      box(a, 'Head', [-0.018, 1.677, 0.153], [0.034, 0.03, 0.006], glowOf(0xff3a3a));
      box(a, 'Head', [-0.094, 1.68, 0.07], [0.03, 0.07, 0.08], plateMat);
      strip(a, 'Head', [-0.094, 1.672, 0.11], [-0.04, 1.677, 0.146], 0.012, 0.012, plateMat, [0, 1, 0]);
      box(a, 'Head', [-0.097, 1.755, 0.055], [0.009, 0.09, 0.009], glowOf(0xff3a3a));
    },
    fleet(a) { // servo struts down the backs of the calves
      for (const [x0, x1, z] of [[0.19, 0.215, -0.15], [-0.16, -0.185, -0.182]]) {
        const bone = 'LowerLeg.' + (x0 > 0 ? 'L' : 'R');
        strip(a, bone, [x0, 0.43, z + 0.012], [x1, 0.18, z], 0.024, 0.04, plateMat, [0, 0, -1]);
        strip(a, bone, [x0, 0.41, z - 0.002], [x1, 0.2, z - 0.014], 0.006, 0.012, glowOf(0xffb43f), [0, 0, -1]);
      }
    },
    leather(a) { // pauldrons over the shoulders (a cap and a side plate, both riding the upper arm so they stay one piece; the seam lit) and a plate on the chest
      for (const [s, z, cap, side] of [['L', -0.06, [[0.185, 1.545], [0.252, 1.52]], [[0.272, 1.505], [0.31, 1.37]]],
                                        ['R', -0.03, [[-0.185, 1.538], [-0.242, 1.492]], [[-0.258, 1.478], [-0.29, 1.355]]]]) {
        const k = s === 'L' ? 1 : -1;
        strip(a, 'UpperArm.' + s, [cap[0][0], cap[0][1], z], [cap[1][0], cap[1][1], z], 0.014, 0.11, plateMat, [k * 0.3, 1, 0]);
        strip(a, 'UpperArm.' + s, [side[0][0], side[0][1], z], [side[1][0], side[1][1], z], 0.014, 0.11, plateMat, [k, 0.25, 0]);
        strip(a, 'UpperArm.' + s, [side[1][0] + k * 0.011, side[1][1] + 0.012, z], [side[1][0] + k * 0.011, side[1][1] + 0.004, z], 0.004, 0.095, glowOf(0x3fe0ff), [k, 0.25, 0]);
      }
      box(a, 'Chest', [0.02, 1.335, 0.172], [0.15, 0.1, 0.018], plateMat);
      box(a, 'Chest', [0.02, 1.335, 0.182], [0.12, 0.008, 0.004], glowOf(0x3fe0ff));
    },
    scavenger(a) { // a scanner strapped to the back of the left forearm, its screen lit green
      strip(a, 'LowerArm.L', [0.338, 1.115, -0.058], [0.332, 0.99, -0.03], 0.022, 0.06, plateMat, [1, 0, 0]);
      strip(a, 'LowerArm.L', [0.35, 1.09, -0.052], [0.346, 1.015, -0.036], 0.004, 0.042, glowOf(0x5dff9a), [1, 0, 0]);
      band(a, 'LowerArm.L', [0.288, 1.1, -0.052], FOREARM_L, 0.052, 0x5dff9a, 0.008);
    },
    loader(a) { // coils round the right forearm
      for (const [x, y, z] of [[-0.27, 1.0, -0.004], [-0.263, 1.045, -0.012], [-0.257, 1.09, -0.024]]) band(a, 'LowerArm.R', [x, y, z], FOREARM_R, 0.05, 0xff3fa4);
    },
    coolhead(a) { // a cooling pack on the back, piped up to the neck
      box(a, 'Chest', [0.02, 1.35, -0.2], [0.16, 0.19, 0.06], plateMat);
      for (const x of [-0.025, 0.065]) box(a, 'Chest', [x, 1.35, -0.232], [0.018, 0.15, 0.006], glowOf(0x6fa8ff));
      strip(a, 'Chest', [0.02, 1.44, -0.19], [0.02, 1.57, -0.172], 0.03, 0.035, plateMat, [0, 0, -1]);
    },
    jtap(a) { // a junction tap: a jack on the left forearm, its plug lit amber, the lead run up the arm to the neck
      strip(a, 'LowerArm.L', [0.336, 1.06, -0.046], [0.33, 0.985, -0.03], 0.03, 0.05, plateMat, [1, 0, 0]);
      band(a, 'LowerArm.L', [0.3, 1.0, -0.026], FOREARM_L, 0.046, 0xffb43f);
      strip(a, 'UpperArm.L', [0.258, 1.2, -0.138], [0.228, 1.45, -0.158], 0.01, 0.01, glowOf(0xffb43f), [0, 0, -1]);
      box(a, 'Head', [0.075, 1.6, -0.03], [0.028, 0.035, 0.028], glowOf(0xffb43f));
    },
    kickback(a) { // a kickback loop: a pump on the right hip, lit green, and a coil round the right calf
      box(a, 'Hips', [-0.15, 0.975, 0.13], [0.06, 0.08, 0.04], plateMat);
      box(a, 'Hips', [-0.15, 0.975, 0.152], [0.034, 0.05, 0.006], glowOf(0x5dff9a));
      band(a, 'LowerLeg.R', [-0.165, 0.34, -0.085], [0.027, 0.24, 0.037], 0.083, 0x5dff9a);
    },
    powder(a) { // charges racked along the chest strap
      for (const [x, y] of [[-0.05, 1.4], [0.0, 1.335], [0.05, 1.27]]) {
        box(a, 'Chest', [x, y, 0.178], [0.034, 0.07, 0.03], plateMat);
        box(a, 'Chest', [x, y + 0.04, 0.178], [0.024, 0.012, 0.022], glowOf(0xffb43f));
      }
    },
  };
  function addPlugin(a, id) {
    // every runner carries the jack the plug-ins go into, under the hairline at the back of the head
    box(a, 'Head', [0.015, 1.6, -0.072], [0.03, 0.03, 0.02], glowOf(0x3fe0ff));
    PLUGIN_PARTS[id]?.(a);
  }

  /**
   * look.eyes { c, r, at: [[x, y, z], ...] }: lit lenses on the head, so a dark machine reads in the dark.
   * `at` is where each lens sits on the model as built (its own metres, facing +z) and, fourth, its size; r is the radius.
   */
  function addEyes(a, eyes) {
    const i = a.rig.findIndex((b) => b.name === 'Head');
    if (i < 0) return;
    const inv = new THREE.Matrix4().fromArray(a.rig[i].inv);
    const dir = new THREE.Vector3(0, 0, 1).transformDirection(inv);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const geo = new THREE.CircleGeometry(eyes.r, 16);
    for (const [x, y, z, k = 1] of eyes.at) {
      const m = new THREE.Mesh(geo, glowOf(eyes.c));
      m.position.set(x, y, z).applyMatrix4(inv);
      m.quaternion.copy(q);
      if (k !== 1) m.scale.setScalar(k);
      a.bones[i].add(m);
      (a.parts = a.parts || []).push(m); (a.eyeMeshes = a.eyeMeshes || []).push(m);
    }
  }

  /** Put a gun in the right hand so that it points straight ahead in the aiming pose. */
  function setGun(a, kind) {
    if (a.gunKind === kind) return;
    if (a.gun) { a.hand.remove(a.gun); a.gun = null; }
    a.gunKind = kind;
    if (!kind || !a.hand) return;
    let g = gunGeo.get(kind);
    if (!g) { g = assets.geometry(kind); gunGeo.set(kind, g); }
    const mesh = new THREE.Mesh(g, assets.worldMaterial());
    mesh.castShadow = true;
    // pose the skeleton as if aiming, with the figure at the origin, and read where the hand ends up
    const keepPos = a.root.position.clone(), keepRot = a.root.rotation.y;
    a.root.position.set(0, 0, 0); a.root.rotation.y = 0;
    const aim = clipOf(a, 'aim') || clipOf(a, 'idle');
    sample(a, aim.clip, aim.hold !== null ? aim.hold * aim.clip.dur : 0, false, a.target);
    applyPose(a, a.target);
    a.root.updateMatrixWorld(true);
    a.twoHands = twoHanded(kind) && shoulder(a, kind);
    if (a.twoHands) { readArms(a, a.target); a.root.updateMatrixWorld(true); }
    const handW = a.hand.matrixWorld;
    const p = new THREE.Vector3().setFromMatrixPosition(handW);
    const s = a.scale;
    const blaster = kind.startsWith('gun/');
    const box = blaster ? MODEL_BOX[kind] : null;
    // look.grip [size, forward, up] (metres before the look's scale): a big fist would swallow a gun set at the wrist
    const grip = a.look.grip || [1, 0, 0];
    const sz = (blaster ? (a.look.fam === 'robot' ? 0.95 : 0.66) : (a.look.fam === 'robot' ? 1.25 : 1)) * grip[0]; // blasters are oversized for people; machines have big hands
    const fwd = (blaster ? (box[5] - box[2]) * 0.2 * sz : 0.07) + grip[1];
    const want = new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, p.y + ((blaster ? 0.05 : 0.02) + grip[2]) * s, p.z + fwd * s),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), blaster ? Math.PI : 0),
      new THREE.Vector3(s * sz, s * sz, s * sz));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(handW).invert().multiply(want);
    a.gunBase = mesh.matrix.clone();
    a.aimPose = new Float32Array(a.target);
    a.hand.add(mesh);
    a.gun = mesh;
    applyPose(a, a.pose);
    a.root.position.copy(keepPos); a.root.rotation.y = keepRot;
  }

  /**
   * Advance a figure's pose.
   * st: { speed (m/s), armed, moveAngle (sim radians, for strafing), facing, sit, reach }
   */
  function update(a, dt, st) {
    a.speed += ((st.speed || 0) - a.speed) * Math.min(1, dt * 10);
    // the clips' strides are for scale 1 (and the lending rig's legs, look.stride): a smaller figure steps faster for the same speed
    const v = a.speed / (a.scale * (a.stride ? a.stride[0] : 1));
    a.shootT += dt; a.meleeT += dt;
    let part = 'idle', loop = true, rate = 1, time = null;
    if (a.dead && a.look.slump) { part = 'idle'; a.deadT += dt; }   // a machine knocked offline slumps where it stands (see slump)
    else if (a.dead) { part = 'death'; loop = false; a.deadT += dt; time = a.deadT; }
    else if (a.roll > 0 && a.map.roll) { a.roll = Math.max(0, a.roll - dt / 0.3); part = 'roll'; loop = false; time = (1 - a.roll) * (clipOf(a, 'roll')?.clip.dur ?? 1) * 0.8; }
    else if (a.oneShot && a.map[a.oneShot]) {
      a.oneT += dt; part = a.oneShot; loop = false; time = a.oneT;
      if (a.oneT >= (clipOf(a, part)?.clip.dur ?? 0)) a.oneShot = null;
    } else if (a.meleeT < (clipOf(a, 'punch')?.clip.dur ?? 0) * 0.8) { part = 'punch'; loop = false; time = a.meleeT * 1.3; }
    else if (st.sit && a.map.sit) { part = 'sit'; }
    else if (st.armed || st.reach) {
      if (v > 0.7) {
        part = a.map.runAim ? 'runAim' : 'run';
        if (st.moveAngle !== undefined && a.map.left) {
          let d = (st.moveAngle - st.facing) % (Math.PI * 2);
          if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
          if (Math.abs(d) > 2.3) part = 'back'; else if (d > 0.9) part = 'right'; else if (d < -0.9) part = 'left';
        }
        rate = Math.max(0.5, v / 4.6);
      } else part = st.reach && !a.gun ? 'idle' : 'aim';
    } else if (v > 3.6) { part = 'run'; rate = Math.max(0.6, v / 5.2); }
    else if (v > 0.4) { part = 'walk'; rate = Math.max(0.6, v / 1.7); }
    if (a.oneT > 0 && !a.oneShot) a.oneT = 0;
    a.partT = (a.partT ?? 1) + dt;
    const urgent = part === 'death' || part === 'roll' || part === 'hit' || part === 'punch' || part === 'interact' || a.part === 'roll' || a.part === 'punch';
    if (part !== a.part && !urgent && a.partT < 0.16) part = a.part; // hold the pose: no twitching between two states
    if (part !== a.part) { a.from.set(a.pose); a.fade = 0; a.part = part; a.t = 0; a.partT = 0; }
    a.t += dt * rate;
    const c = clipOf(a, part) || clipOf(a, 'idle');
    const tt = c.hold !== null ? c.hold * c.clip.dur : time !== null ? time : a.t;
    sample(a, c.clip, tt, loop && c.hold === null, a.target);
    if (a.fade < 1) {
      a.fade = Math.min(1, a.fade + dt / 0.14);
      const k = a.fade, P = a.pose, F = a.from, G = a.target;
      for (let b = 0; b < a.bones.length; b++) {
        const o = b * 7;
        for (let i = 0; i < 3; i++) P[o + i] = F[o + i] + (G[o + i] - F[o + i]) * k;
        const s = F[o + 3] * G[o + 3] + F[o + 4] * G[o + 4] + F[o + 5] * G[o + 5] + F[o + 6] * G[o + 6] < 0 ? -1 : 1;
        let l = 0;
        for (let i = 3; i < 7; i++) { const q = F[o + i] + (G[o + i] * s - F[o + i]) * k; P[o + i] = q; l += q * q; }
        l = Math.sqrt(l) || 1;
        for (let i = 3; i < 7; i++) P[o + i] /= l;
      }
    } else a.pose.set(a.target);
    const holding = a.gun && a.gun.visible && a.aimPose && !a.dead && part !== 'roll' && part !== 'punch' && part !== 'interact' && part !== 'hit' && part !== 'wave' && part !== 'sit';
    if (holding) {
      // Arms stay in the aiming pose whatever the legs are doing, so the gun always points where the figure faces.
      const P = a.pose, A = a.aimPose;
      for (const b of a.armIdx) { const o = b * 7 + 3; P[o] = A[o]; P[o + 1] = A[o + 1]; P[o + 2] = A[o + 2]; P[o + 3] = A[o + 3]; }
    }
    applyPose(a, a.pose);
    // the human clips hold the arms wide enough to clear a bulky body; a slim one (look.armsIn, degrees) brings
    // its hanging arms in, but never the gun arm or the hand that steadies a long gun
    if (a.look.armsIn && !a.dead) {
      const th = a.look.armsIn * Math.PI / 180;
      if (!holding) { armIn(a, 'UpperArm.L', -th); armIn(a, 'UpperArm.R', th); }
      else if (!a.twoHands) armIn(a, 'UpperArm.L', -th);
    }
    if (a.look.wonky && !a.dead) wonky(a, dt, holding);
    if (a.look.slump) slump(a, dt);
    if (a.legs) plantLegs(a);
    // look.fall: a body bulkier than the clip's lies higher when it is down (model units, eased in as it falls)
    if (a.look.fall) {
      const d = a.dead ? Math.min(1, Math.max(0, a.deadT / (clipOf(a, 'death')?.clip.dur || 1) * 1.6 - 0.3)) : 0;
      a.inner.position.y = a.innerY + a.look.fall * a.inner.scale.y * d * d * (3 - 2 * d);
    }
    if (a.look.fam === 'alien') creature(a, dt);
    if (a.turret) turretPose(a, dt);
    if (a.cr) creaturePose(a, dt, st);
    if (a.gun && a.gunBase) {
      // recoil: the gun kicks back and up, then settles
      // `kickK` is set per shot: a shotgun or rifle kicks harder than an SMG
      const kk = a.kickK ?? 1, dur = 0.12 + 0.06 * Math.min(2, kk);
      const k = a.shootT < dur ? Math.sin((a.shootT / dur) * Math.PI) * (1 - a.shootT / dur) : 0;
      if (k > 0.001 || a.kicked) {
        a.gun.matrix.copy(a.gunBase).multiply(m4.makeRotationX(-k * 0.42 * kk)).multiply(recoilT.makeTranslation(0, 0, -k * 0.12 * kk));
        a.kicked = k > 0.001;
      }
    }
    if (a.flash > 0) {
      a.flash = Math.max(0, a.flash - dt * 8);
      // a white-hot flash that cools through orange
      const f = a.flash, f2 = f * f;
      a.mesh.material.emissive.setRGB(1.1 * f, 0.55 * f + 0.45 * f2, 0.25 * f + 0.6 * f2);   // mesh.material: the tier may have swapped it
    }
  }

  /** A lopsided machine: the head sits at a tilt and nods, the body rocks side to side as it walks. */
  // look.wonky (0..1): how lopsided. Full: a head that sits askew and looks about, a servo that catches now and then
  // (a jerk of the head that wobbles back), a rolling waddle with a hitch on the right leg. A little: just the tilt
  // and the waddle, steady and level-headed, which reads as menace rather than charm.
  function wonky(a, dt, holding) {
    const k = a.look.wonky;
    const w = a.wonk || (a.wonk = { t: Math.random() * 9, tw: 0, twA: 1, twT: 1.5 + Math.random() * 4, look: 0, lookTo: 0, lookT: 1 + Math.random() * 3 });
    w.t += dt;
    let roll = k * (0.16 + Math.sin(w.t * 1.1) * 0.035), nod = k * Math.sin(w.t * 0.7 + 1) * 0.03, yaw = 0;
    // the catch: only a properly wonky frame has it
    if (k > 0.6) {
      w.twT -= dt;
      if (w.twT <= 0) { w.tw = 1; w.twA = Math.random() < 0.6 ? 1 : -1; w.twT = 2.5 + Math.random() * 5; }
      if (w.tw > 0) {
        w.tw = Math.max(0, w.tw - dt * 1.8);
        const j = w.tw * w.tw * Math.cos((1 - w.tw) * 16);
        roll += w.twA * 0.16 * j; nod += 0.08 * Math.abs(j);
      }
      // standing about, it looks around; with a gun up it watches the front
      w.lookT -= dt;
      if (w.lookT <= 0) { w.lookTo = holding || a.speed > 0.5 ? 0 : (Math.random() - 0.5) * 1.1; w.lookT = 1.5 + Math.random() * 3.5; }
      if (holding) w.lookTo = 0;
      w.look += (w.lookTo - w.look) * Math.min(1, dt * 5);
      yaw = w.look * k;
    }
    // the waddle follows the stride (the clip's phase): weight rolls onto the planted foot, the right step hitches
    let bodyRoll = 0, bodyNod = 0;
    if ((a.part === 'walk' || a.part === 'run' || a.part === 'runAim') && a.speed > 0.3) {
      const c = clipOf(a, a.part), ph = c ? (a.t / c.clip.dur) * Math.PI * 2 : 0;
      const s = Math.min(1, a.speed / 3);
      bodyRoll = -Math.cos(ph) * 0.07 * s * (0.5 + k * 0.5);
      bodyNod = Math.pow(Math.max(0, -Math.cos(ph)), 6) * 0.07 * k * s;     // a lurch on the right step
      roll -= bodyRoll * 0.6;                                                  // the head lags the body, so it bobbles
    }
    turnBone(a, 'Body', 0, 0, 1, bodyRoll);
    if (bodyNod) turnBone(a, 'Body', 1, 0, 0, bodyNod);
    turnBone(a, 'Head', 0, 0, 1, roll);
    turnBone(a, 'Head', 1, 0, 0, nod);
    if (yaw) turnBone(a, 'Head', 0, 1, 0, yaw);
  }

  /**
   * look.slump { drop, nod, lean }: knocked offline, the frame sinks onto bent knees (Body drops, legIK bends them),
   * leans forward, the head drops and the arms hang; brought back, it rises the same way. Drop is in model units.
   */
  function slump(a, dt) {
    const sl = a.look.slump;
    a.slumpK = Math.max(0, Math.min(1, (a.slumpK || 0) + (a.dead ? dt / 0.7 : -dt / 0.9)));
    const k = a.slumpK * a.slumpK * (3 - 2 * a.slumpK);
    // the lamp goes out as it drops, and flickers back on the way up
    if (a.eyeMeshes) for (const m of a.eyeMeshes) m.visible = a.dead ? k < 0.3 : k < 0.05 || Math.sin(k * 40) > 0;
    if (!k) return;
    const body = boneOf(a, 'Body');
    if (body) body.position.y -= sl.drop * k;
    turnBone(a, 'Body', 1, 0, 0, sl.lean * k);
    turnBone(a, 'Head', 1, 0, 0, sl.nod * k);
    turnBone(a, 'Head', 0, 0, 1, 0.22 * k);
    armIn(a, 'UpperArm.L', -0.12 * k); armIn(a, 'UpperArm.R', 0.12 * k);
  }

  /**
   * A turret (a pack with `turret` bones): the base keeps the facing it was placed with while the turret's upper part
   * turns with the figure; a shot slides the gun back and lets it return; knocked out, the gun droops.
   */
  const UPY = new THREE.Vector3(0, 1, 0), RIGHTX = new THREE.Vector3(1, 0, 0);
  function turretPose(a, dt) {
    const t = a.turret, yaw = a.root.rotation.y;
    if (t.yaw0 === null) t.yaw0 = yaw;
    t.base.quaternion.setFromAxisAngle(UPY, t.yaw0 - yaw);
    t.turn.quaternion.setFromAxisAngle(UPY, yaw - t.yaw0);
    const dur = 0.16, k = a.shootT < dur ? Math.sin((a.shootT / dur) * Math.PI) * (1 - a.shootT / dur) : 0;
    t.gun.position.z -= k * 0.09;
    if (a.dead) {
      const d = Math.min(1, a.deadT / 0.6);
      t.gun.quaternion.setFromAxisAngle(RIGHTX, 0.38 * d * d * (3 - 2 * d));
    }
  }

  // ---- machines on rigs of their own (tools/rig/creature.py) ------------------------------------------------
  // The rest pose is translations only, so every bone's frame is the figure's own axes at its pivot (x: its left,
  // y: up, z: forward) and a part turns by setting its quaternion. Positions here are in the inner group's space:
  // the pack's metres, before look.scale. Legs are placed by two-bone reach (the same `reach` as legIK) on foot
  // targets that a gait moves; the feet in stance travel against the figure's measured velocity and turn, so they
  // stay put on the floor whichever way the machine moves.
  const smooth01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const wrapA = (x) => { x %= Math.PI * 2; return x > Math.PI ? x - Math.PI * 2 : x < -Math.PI ? x + Math.PI * 2 : x; };
  const crQ = new THREE.Quaternion(), crQ2 = new THREE.Quaternion(), crE = new THREE.Euler(), crV = new THREE.Vector3(), crW = new THREE.Vector3(), crP = new THREE.Vector3();
  /** A bone's pivot in the inner group's space at rest: the sum of the rig's translations down to it. */
  function restAt(a, bone) {
    let i = a.bones.indexOf(bone); const p = new THREE.Vector3();
    while (i >= 0) { p.x += a.rig[i].t[0]; p.y += a.rig[i].t[1]; p.z += a.rig[i].t[2]; i = a.rig[i].parent; }
    return p;
  }
  /** Set a bone's turn (radians about the parent's x, y, z, applied y then x then z) and its offset from rest. */
  function setBone(b, rx, ry, rz, dx = 0, dy = 0, dz = 0) {
    if (!b) return;
    b.quaternion.setFromEuler(crE.set(rx, ry, rz, 'YXZ'));
    if (dx || dy || dz) b.position.set(b.userData.t0.x + dx, b.userData.t0.y + dy, b.userData.t0.z + dz);
  }
  function creatureSetup(a, spec) {
    const B = (n) => (n ? boneOf(a, n) : null);
    for (const b of a.bones) b.userData.t0 = b.position.clone();
    const c = a.cr = {
      spec, t: Math.random() * 20, ph: Math.random(), f: 1, duty: 0.6, v: new THREE.Vector3(), w: 0, last: null, lastYaw: 0,
      body: B(spec.body), torso: B(spec.torso), neck: B(spec.neck), head: B(spec.head), tail: B(spec.tail),
      ant: spec.antenna ? spec.antenna.map(B) : null, antS: { x: 0, z: 0, vx: 0, vz: 0 },
      yaw: 0, pitch: 0, hit: 0, hitDir: 1, lastFlash: 0, flareT: -1, crouch: 0, spring: 0, stag: 0, parts: null, wind: 0, windKind: null, fight: 0,
      side: Math.random() < 0.5 ? -1 : 1, legs: [], arms: [],
    };
    a.deathDur = spec.deathDur;
    for (const [id, home] of spec.legs) {
      const up = B('UpperLeg.' + id), lo = B('LowerLeg.' + id), ft = B('Foot.' + id);
      if (!up || !lo || !ft) continue;
      const hip = restAt(a, up), knee = restAt(a, lo), ank = restAt(a, ft);
      const pole = knee.clone().sub(hip.clone().add(ank).multiplyScalar(0.5)).normalize();
      const h = home ? new THREE.Vector3(home[0], ank.y, home[1]) : ank.clone();
      c.legs.push({ id, up, lo, ft, home: h, pole, off: 0, len: hip.distanceTo(knee) + knee.distanceTo(ank), u: 0, front: h.z > 0 });
    }
    for (const id of spec.arms || []) {
      const up = B('UpperArm.' + id), lo = B('ForeArm.' + id), hand = B('Hand.' + id);
      if (up && lo && hand) c.arms.push({ id, up, lo, hand, sh: restAt(a, up), el: restAt(a, lo), wr: restAt(a, hand), ph: Math.random() * 9, tgt: restAt(a, hand) });
    }
    if (spec.torch && a.hand) {
      // the torch's flame: a small hot bead at the muzzle that flickers while it works and goes out when it dies
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(spec.torch).convertSRGBToLinear(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      a.hand.add(m); c.flame = m; (a.parts = a.parts || []).push(m);
    }
  }
  /** Inner-space point -> world, for reach(). */
  const toWorld = (a, p, out) => a.inner.localToWorld(out.copy(p));
  function legIK(a, c, l, target) {
    a.inner.getWorldQuaternion(crQ);
    const T = toWorld(a, target, crW), pole = crP.copy(l.pole).applyQuaternion(crQ);
    reach(l.up, l.lo, l.ft, T, pole);
    // the foot stays level with the floor (the figure's own frame), tipped a little by `l.tip`
    l.lo.getWorldQuaternion(crQ2);
    l.ft.quaternion.copy(crQ2.invert().multiply(crQ)).multiply(crQ2.setFromAxisAngle(RIGHTX, l.tip || 0));
  }
  function armIK(a, arm, target, poleDir) {
    a.inner.getWorldQuaternion(crQ);
    reach(arm.up, arm.lo, arm.hand, toWorld(a, target, crW), crP.copy(poleDir).applyQuaternion(crQ));
  }
  /** Both kinds: work out the motion the sim gave the figure this frame (world velocity and turn rate, inner units). */
  function creatureMotion(a, c, dt) {
    const r = a.root, s = a.inner.scale.x || 1;
    let vx = 0, vz = 0, w = 0;
    if (c.last && dt > 0) {
      vx = (r.position.x - c.last.x) / dt; vz = (r.position.z - c.last.z) / dt;
      w = wrapA(r.rotation.y - c.lastYaw) / dt;
      if (Math.hypot(vx, vz) > 25) { vx = vz = 0; }          // a teleport, not a step
      if (Math.abs(w) > 20) w = 0;
    }
    c.last = c.last || new THREE.Vector3(); c.last.copy(r.position); c.lastYaw = r.rotation.y;
    // into the figure's frame; a figure that is told it moves but stays put (the viewer, a far one) walks forward
    const cy = Math.cos(-r.rotation.y), sy = Math.sin(-r.rotation.y);
    let lx = vx * cy + vz * sy, lz = -vx * sy + vz * cy;
    if (Math.hypot(lx, lz) < a.speed * 0.3) { lx = 0; lz = a.speed; }
    if (a.dead) { lx = lz = 0; w = 0; }
    const k = Math.min(1, dt * 8);
    c.v.x += (lx / s - c.v.x) * k; c.v.z += (lz / s - c.v.z) * k; c.v.y = 0;
    c.w += (w - c.w) * k;
    // hits (the renderer sets flash to 1 on each), a flare, a windup, boss parts down
    if (a.flash > c.lastFlash + 0.3 && !a.dead) { c.hit = 1; c.hitDir = Math.random() < 0.5 ? -1 : 1; }
    c.lastFlash = a.flash;
    c.hit = Math.max(0, c.hit - dt / 0.45);
  }
  /** Leg phases: each leg's place in the cycle, moved toward the gait's offsets the short way round. */
  function stepLegs(c, dt, offs, duty, f) {
    c.f += (f - c.f) * Math.min(1, dt * 3); c.duty += (duty - c.duty) * Math.min(1, dt * 3);
    c.ph = (c.ph + c.f * dt) % 1;
    c.legs.forEach((l, i) => { l.off += wrapA((offs[i] - l.off) * Math.PI * 2) / (Math.PI * 2) * Math.min(1, dt * 2.5); l.u = (c.ph + l.off + 1) % 1; });
  }
  /** Where a leg's foot goes this frame (inner space): stance slides it back against the motion, swing lifts it over. */
  function footAt(c, l, lift, travelMax, out) {
    const rx = l.home.x, rz = l.home.z;
    // the foot's own velocity in the figure's frame: the body's, plus the turn's sweep at this foot
    const fx = c.v.x + c.w * rz, fz = c.v.z - c.w * rx;
    let tx = fx / c.f * c.duty, tz = fz / c.f * c.duty;
    const tl = Math.hypot(tx, tz); if (tl > travelMax) { tx *= travelMax / tl; tz *= travelMax / tl; }
    let along, up = 0;
    if (l.u < c.duty) { along = 0.5 - l.u / c.duty; l.tip = 0; }
    else { const s = (l.u - c.duty) / (1 - c.duty); along = -0.5 + smooth01(s); up = lift * Math.sin(Math.PI * s); l.tip = -0.35 * Math.sin(Math.PI * s); }
    return out.set(rx + tx * along, l.home.y + up, rz + tz * along);
  }
  /** Where the head looks: yaw and pitch (radians, in the body's frame) toward the aim point, eased. */
  function trackAim(a, c, st, dt, head, maxYaw, maxPitch, idleLook) {
    let yaw = 0, pitch = 0;
    if (Number.isFinite(st.aimX) && (st.armed || st.windup) && !a.dead) {
      crV.set(st.aimX, 1.0, st.aimZ); a.inner.worldToLocal(crV);
      const h = restAt(a, head);
      yaw = Math.atan2(crV.x - h.x, crV.z - h.z); pitch = -Math.atan2(crV.y - h.y, Math.hypot(crV.x - h.x, crV.z - h.z));
    } else if (!a.dead) { yaw = Math.sin(c.t * 0.37) * idleLook + Math.sin(c.t * 0.91 + 2) * idleLook * 0.4; pitch = Math.sin(c.t * 0.53) * 0.08; }
    yaw = Math.max(-maxYaw, Math.min(maxYaw, yaw)); pitch = Math.max(-maxPitch, Math.min(maxPitch, pitch));
    const k = Math.min(1, dt * 7); c.yaw += (yaw - c.yaw) * k; c.pitch += (pitch - c.pitch) * k;
  }
  function creaturePose(a, dt, st) {
    const c = a.cr;
    c.t += dt;
    creatureMotion(a, c, dt);
    if (c.spec.kind === 'quad') quadPose(a, c, dt, st); else tripodPose(a, c, dt, st);
  }

  /**
   * The scout dog: a walk (one leg at a time) when slow, a trot (diagonal pairs) at a jog, a rotary gallop (front pair,
   * then back pair, the body pitching) at a run. The head follows its target, the antenna whips on a spring. It
   * crouches while it readies its flare and springs up as it fires; a shot snaps the head back, a hit makes it flinch,
   * and dead it folds down onto its belly, legs splayed, head on the floor, with a last kick.
   */
  const QUAD_GAITS = {   // leg order: FL, FR, BL, BR
    walk: { offs: [0.25, 0.75, 0, 0.5], duty: 0.68 }, trot: { offs: [0, 0.5, 0.5, 0], duty: 0.5 }, gallop: { offs: [0, 0.12, 0.52, 0.64], duty: 0.34 },
  };
  function quadPose(a, c, dt, st) {
    const sp = Math.hypot(c.v.x, c.v.z), moving = smooth01((sp - 0.05) / 0.35);
    const g = sp < 0.9 ? QUAD_GAITS.walk : sp < 2.6 ? QUAD_GAITS.trot : QUAD_GAITS.gallop, gal = smooth01((sp - 2.4) / 0.8);
    const f = sp < 0.9 ? 1.3 + sp * 0.9 : sp < 2.6 ? 1.7 + sp * 0.45 : Math.min(3.4, 2.5 + sp * 0.2);
    stepLegs(c, dt, g.offs, g.duty, moving > 0.01 ? f : 1.2);
    // the flare: a crouch while it readies (1.3 s in the sim), then a spring up as it goes
    if (st.state === 'flare' && !a.dead) {
      c.flareT = c.flareT < 0 ? 0 : c.flareT + dt;
      if (c.flareT < 1.05) c.crouch += (1 - c.crouch) * Math.min(1, dt * 4);
      else { if (c.crouch > 0.5) c.spring = 1; c.crouch += (0 - c.crouch) * Math.min(1, dt * 14); }
    } else { c.flareT = -1; c.crouch += (0 - c.crouch) * Math.min(1, dt * 6); }
    c.spring = Math.max(0, c.spring - dt / 0.55);
    const sprK = Math.sin(Math.min(1, (1 - c.spring) * 2.2) * Math.PI) * (c.spring > 0 ? 1 : 0);
    const shot = a.shootT < 0.22 ? Math.sin((a.shootT / 0.22) * Math.PI) : 0;
    const P2 = Math.PI * 2;
    // the body
    let y = -0.03 * Math.min(1, sp / 4) * moving, pitch = 0, roll = 0, z = 0;
    y += -0.012 * Math.abs(Math.sin(c.ph * P2 * 2)) * moving * (1 - gal);              // the trot's double dip
    y += 0.03 * Math.sin(c.ph * P2 - 0.6) * gal; pitch += 0.11 * Math.sin(c.ph * P2) * gal; // the gallop's rock
    pitch += 0.05 * Math.min(1, sp / 4);                                                // leaning into the run
    roll += Math.max(-0.16, Math.min(0.16, -c.w * 0.05)) + 0.025 * Math.sin(c.ph * P2) * moving * (1 - gal);
    y += Math.sin(c.t * 1.9) * 0.004;                                                    // a servo hum at rest
    y -= 0.1 * c.crouch; pitch -= 0.2 * c.crouch; z -= 0.03 * c.crouch;                 // haunches down, nose up
    y += 0.05 * sprK; pitch -= 0.18 * sprK;
    z -= 0.035 * shot; pitch -= 0.06 * shot;
    roll += c.hitDir * 0.16 * c.hit * Math.sin(c.hit * 9); y -= 0.03 * c.hit; z -= 0.03 * c.hit;
    // dead: down onto its belly, a slight roll, then a twitch
    let dk = 0, kick = 0;
    if (a.dead) {
      const d = a.deadT;
      dk = smooth01((d - 0.1) / 0.55);
      const jolt = d < 0.14 ? Math.sin((d / 0.14) * Math.PI) : 0;
      y += 0.03 * jolt - 0.3 * dk; pitch += 0.08 * dk - 0.1 * jolt; roll = c.side * 0.2 * dk;
      kick = d > 0.95 && d < 1.35 ? Math.sin(((d - 0.95) / 0.4) * Math.PI) : 0;
    }
    setBone(c.body, pitch, 0, roll, 0, y, z);
    // the head: toward the target, held steady against the body's rock; dead, it drops to the floor
    trackAim(a, c, st, dt, c.head, 1.0, 0.5, 0.45);
    const hp = c.pitch - pitch * 0.7 - 0.6 * c.crouch - 0.4 * sprK + 0.35 * shot + 0.25 * c.hit * Math.sin(c.hit * 12);
    if (a.dead) {
      const twitch = a.deadT > 1.1 && a.deadT < 1.3 ? Math.sin(((a.deadT - 1.1) / 0.2) * Math.PI * 3) * 0.12 : 0;
      setBone(c.neck, 0.55 * dk, c.yaw * (1 - dk), 0.2 * c.side * dk + twitch);
      setBone(c.head, 0.35 * dk + 0.12 * (a.deadT < 0.14 ? -1 : 0), 0, 0);
    } else {
      setBone(c.neck, hp * 0.45, c.yaw * 0.4, -roll * 0.5);
      setBone(c.head, hp * 0.55, c.yaw * 0.6, 0);
    }
    // the antenna: a spring pushed by the body's lurches; stiff and up while it readies the flare
    if (c.ant) {
      const S = c.antS, ax = -pitch * 0.8 - c.v.z * 0.02 + (a.dead ? 0.6 : 0), az = c.w * 0.03 + roll * 0.6;
      S.vx += ((ax - S.x) * 90 - S.vx * 7) * dt; S.vz += ((az - S.z) * 90 - S.vz * 7) * dt;
      S.vx += (Math.random() - 0.5) * sp * 4 * dt * moving;   // the gait shakes it
      S.x += S.vx * dt; S.z += S.vz * dt;
      const stiff = 1 - c.crouch * 0.8;
      setBone(c.ant[0], S.x * 0.5 * stiff + Math.sin(c.t * 1.3) * 0.02, 0, S.z * 0.5 * stiff);
      setBone(c.ant[1], S.x * 0.8 * stiff, 0, S.z * 0.8 * stiff);
    }
    if (c.tail) setBone(c.tail, 0.1 * Math.sin(c.t * 3) * (1 - dk), 0.15 * Math.sin(c.ph * P2) * moving, 0);
    // the legs
    a.root.updateMatrixWorld(true);
    const lift = 0.055 + 0.018 * Math.min(4, sp);
    for (const l of c.legs) {
      const T = footAt(c, l, lift, 0.48, crV);
      // settle to the home stance when it stops (the stance offsets shrink with the motion)
      T.x = l.home.x + (T.x - l.home.x) * moving; T.z = l.home.z + (T.z - l.home.z) * moving; T.y = l.home.y + (T.y - l.home.y) * moving;
      if (l.front) T.y += 0.09 * sprK;                                                   // the spring lifts the front paws
      if (a.dead) {
        const out = 1 + 0.45 * dk;
        T.x = l.home.x * out; T.z = l.home.z * (1 + 0.12 * dk); T.y = l.home.y;
        if (l.id === (c.side > 0 ? 'BR' : 'BL')) { T.z -= 0.1 * kick; T.y += 0.05 * kick; }
      }
      legIK(a, c, l, T);
    }
  }

  /**
   * The Overseer: a three-legged shuffle, one leg at a time with two always down, the body dipping as each foot lands
   * and swaying onto the planted pair. Four arms: idle, the claws flex and the torch works (its flame flickers); in a
   * fight the arms come forward, the torch arm (it shoots) levels at the target, a windup raises a claw high (a charge
   * pulls every arm back and drops the body), a shot thrusts the claws and kicks the torch back. Each boss part that
   * falls staggers it; dead, it reels back, then falls forward onto its knees and arms, and the flame goes out.
   */
  function tripodPose(a, c, dt, st) {
    const sp = Math.hypot(c.v.x, c.v.z), moving = smooth01((sp - 0.05) / 0.4), P2 = Math.PI * 2;
    stepLegs(c, dt, [0, 1 / 3, 2 / 3], 0.68, moving > 0.01 ? Math.min(1.5, 0.55 + sp * 0.32) : 0.6);
    if (c.parts === null) c.parts = st.parts || 0;   // a fight that starts with a part already down does not stagger
    if ((st.parts || 0) > c.parts) { c.stag = 1; c.parts = st.parts; }
    c.stag = Math.max(0, c.stag - dt / 1.4);
    const stg = c.stag > 0 ? Math.sin((1 - c.stag) * Math.PI) * c.stag ** 0.3 : 0;
    if (st.windup && !a.dead) { c.windKind = st.windup; c.wind = Math.min(1, c.wind + dt / 0.35); } else c.wind = Math.max(0, c.wind - dt / 0.25);
    const charge = c.windKind === 'charge' ? c.wind : 0, raise = c.windKind === 'charge' ? 0 : c.wind;
    const fight = smooth01(c.fight = Math.max(0, Math.min(1, (c.fight || 0) + ((st.armed || st.windup) && !a.dead ? dt / 0.6 : -dt / 1.2))));
    const shot = a.shootT < 0.35 ? Math.sin((a.shootT / 0.35) * Math.PI) * (1 - a.shootT / 0.35) : 0;
    // the body: a dip as each foot lands, weight onto the planted legs
    let y = 0, sx = 0, pitch = 0.04 * fight, roll = 0, yaw = 0;
    for (const l of c.legs) {
      if (l.u < 0.16) y -= 0.07 * Math.sin((l.u / 0.16) * Math.PI) * moving;
      if (l.u >= c.duty) { sx -= l.home.x * 0.07 * moving; roll += Math.sign(l.home.x) * 0.035 * moving; }
    }
    y += Math.sin(c.t * 0.9) * 0.012 - 0.12 * charge;
    pitch += 0.1 * charge + 0.05 * Math.min(1, sp / 2);
    pitch -= 0.1 * stg; roll += c.side * 0.12 * stg * Math.sin(c.t * 9); y -= 0.12 * stg;
    pitch -= 0.05 * shot; roll += 0.05 * c.hitDir * c.hit;
    let dk = 0, back = 0;
    if (a.dead) {
      const d = a.deadT;
      back = d < 0.55 ? Math.sin((d / 0.55) * Math.PI) : 0;          // it reels
      dk = smooth01((d - 0.4) / 1.1);                                   // then goes down, forward
      const bounce = d > 1.5 && d < 2.1 ? Math.sin(((d - 1.5) / 0.6) * Math.PI) * 0.06 * (1 - (d - 1.5) / 0.6) : 0;
      y += -0.62 * dk + bounce; pitch = -0.18 * back + 0.38 * dk; roll = c.side * 0.08 * dk;
    }
    setBone(c.body, pitch, 0, roll, sx, y, 0);
    // the torso turns toward its target and leans forward to fall
    trackAim(a, c, st, dt, c.head, 0.9, 0.35, 0.5);
    const tYaw = c.yaw * 0.45 * (1 - dk);
    setBone(c.torso, (a.dead ? 0.55 * dk - 0.12 * back : 0.03 * Math.sin(c.t * 0.7) + 0.06 * charge), tYaw, (a.dead ? 0 : -roll * 0.4) + 0.05 * Math.sin(c.t * 0.45));
    setBone(c.head, a.dead ? 0.5 * dk : c.pitch * 0.8, a.dead ? 0.3 * c.side * dk : c.yaw * 0.55, 0);
    a.root.updateMatrixWorld(true);
    // the legs
    for (const l of c.legs) {
      const T = footAt(c, l, 0.2, 0.9, crV);
      T.x = l.home.x + (T.x - l.home.x) * moving; T.z = l.home.z + (T.z - l.home.z) * moving; T.y = l.home.y + (T.y - l.home.y) * moving;
      if (a.dead) T.copy(l.home);
      legIK(a, c, l, T);
    }
    // the arms: idle work, a guard, the shot, a raised claw, a charge, a stagger, the fall
    const fwd = new THREE.Vector3();
    for (const arm of c.arms) {
      arm.ph += dt;
      const w = arm.wr, T = arm.tgt.copy(w), side = Math.sign(w.x) || 1, upper = arm.id[0] === 'U', torch = arm.id === 'LL', blade = arm.id === 'LR';
      // idle: each arm on its own slow loop; the torch arm works close in, jittering as it welds
      T.x += Math.sin(arm.ph * 0.6) * 0.08 * side; T.y += Math.sin(arm.ph * 0.8 + 1) * 0.1; T.z += Math.sin(arm.ph * 0.5 + 2) * 0.12;
      if (torch) { T.x += 0.25; T.z += 0.25; T.y += 0.2; T.x += (Math.random() - 0.5) * 0.02 * (1 - fight); }
      // the fight: claws up and forward to grab, blade and torch levelled at the target
      fwd.set(upper ? w.x * 0.75 : w.x * 0.7, upper ? 2.45 : torch ? 1.85 : 1.55, upper ? 1.15 : torch ? 1.3 : 1.05);
      if (torch) fwd.x = -0.75;
      if (blade) fwd.set(w.x * 0.95, 1.65, 0.85);
      T.lerp(fwd, fight * 0.85);
      // a windup raises one claw high over the head (the right one), a charge pulls all of them back
      if (arm.id === 'UR') T.lerp(crW.set(w.x * 0.65, 3.25, 0.45), raise);
      if (torch) T.z -= 0.25 * raise;
      T.lerp(crW.set(w.x * 1.05, w.y + (upper ? 0.25 : 0.1), w.z - 0.55), charge);
      // the shot: claws thrust, the torch kicks back
      if (torch) { T.z -= 0.35 * shot; T.y += 0.12 * shot; } else T.z += 0.4 * shot;
      // staggered: thrown out and up
      T.x += side * 0.35 * stg; T.y += (upper ? 0.35 : 0.2) * stg * (0.6 + 0.4 * Math.sin(arm.ph * 13));
      // dead: flung up as it reels, then dropped to the floor out in front and to the sides
      if (a.dead) {
        T.y += 0.4 * back * (upper ? 1 : 0.5); T.x += side * 0.2 * back;
        T.lerp(crW.set(w.x * (upper ? 0.85 : 1.05), 0.12 + (upper ? 0.05 : 0), (upper ? 1.35 : 0.95) + (blade ? 0.1 : 0)), dk);
      }
      armIK(a, arm, T, crP.set(side, upper ? 1.2 : -0.2, -0.6).normalize().clone());
      // the hand: pointed toward the target as the arm comes forward, the claws working
      // set in the body's frame, not the forearm's (reach leaves the forearm's twist to chance)
      const hx = -0.45 * fight * (upper ? 1 : 0.6) + 0.15 * Math.sin(arm.ph * 1.7) * (1 - fight) - (torch ? 0.75 * fight + 0.3 * raise : blade ? 0.45 * fight : 0) + (a.dead ? 0.5 * dk : 0) - 0.3 * shot * (torch ? -1 : 1);
      a.inner.getWorldQuaternion(crQ); arm.lo.getWorldQuaternion(crQ2);
      arm.hand.quaternion.copy(crQ2.invert().multiply(crQ)).multiply(crQ2.setFromEuler(crE.set(hx, -0.15 * side * fight, 0.12 * Math.sin(arm.ph * 1.1) * side + 0.3 * side * stg, 'YXZ')));
    }
    if (c.flame) {
      const on = !a.dead || a.deadT < 1.2 && Math.random() < 0.5;
      c.flame.visible = on;
      c.flame.scale.setScalar((0.7 + Math.random() * 0.6) * (1 + shot * 2.5 + raise * 0.8));
    }
  }
  /** Bend each knee so the shin ends on its foot (look.legIK), the knee pointing the way the figure faces. */
  const legT = new THREE.Vector3(), legPole = new THREE.Vector3();
  function plantLegs(a) {
    a.root.updateMatrixWorld(true);
    a.root.getWorldQuaternion(armR);
    legPole.set(0, 0, 1).applyQuaternion(armR);
    for (const l of a.legs) reach(l.up, l.lo, l.end, l.ft.getWorldPosition(legT), legPole);
  }

  /** Turn a bone about the body's forward axis (positive: toward +x, the figure's left). */
  const armQ = new THREE.Quaternion(), armP = new THREE.Quaternion(), armR = new THREE.Quaternion(), fwd = new THREE.Vector3(), armT = new THREE.Quaternion();
  function armIn(a, name, ang) { turnBone(a, name, 0, 0, 1, ang); }
  /** Turn a bone about an axis given in the figure's own space (x: its left, y: up, z: forward). */
  function turnBone(a, name, x, y, z, ang) {
    const bn = boneOf(a, name);
    if (!bn || !bn.parent) return;
    bn.parent.updateWorldMatrix(true, false);
    bn.parent.getWorldQuaternion(armP);
    a.root.getWorldQuaternion(armR);
    fwd.set(x, y, z).applyQuaternion(armR);
    armQ.setFromAxisAngle(fwd, ang);
    // local' = parent^-1 * turn * parent * local
    bn.quaternion.premultiply(armT.copy(armP).invert().multiply(armQ).multiply(armP));
  }

  /** Creatures have no walk, strike or death clips: bob, lean, lunge and collapse instead. */
  function creature(a, dt) {
    if (a.baseY === undefined) { a.baseY = a.inner.position.y; a.baseS = a.inner.scale.x; a.ct = Math.random() * 6; }
    a.ct += dt * (1 + a.speed * 0.6);
    const hover = a.look.hover || 0, s = a.scale;
    let y = a.baseY + hover * s, k = 1, lean = 0;
    if (hover) y += Math.sin(a.ct * 2.2) * 0.08 * s;
    else if (a.speed > 0.4) y += Math.abs(Math.sin(a.ct * 7)) * 0.06 * s;   // a scuttle
    // walking, striking and dying are clips now (tools/creature-clips.mjs); this adds hover and a little lean
    lean = Math.min(0.2, a.speed * 0.04);
    if (a.dead) {
      const d = Math.min(1, a.deadT / 1.1);
      y = a.baseY - d * 0.12 * s; lean = 0;
    }
    // scale and lean about the feet, not about the model's own origin (which sits well off the ground)
    const lift = y - a.baseY;
    a.inner.scale.setScalar(a.baseS * k);
    a.inner.rotation.x = lean;
    a.inner.position.y = a.baseY * k * Math.cos(lean) + lift;
    a.inner.position.z = a.baseY * k * Math.sin(lean);
  }

  function place(a, x, z, facing) {
    a.root.position.set(x, 0, z);
    a.root.rotation.y = Math.PI / 2 - facing;
  }
  function dispose(a) {
    assets.disposeMaterial(a.material);
    if (a.root.parent) a.root.parent.remove(a.root);
  }
  /** A clip's length in seconds for one of a figure's parts (idle, walk, run, roll, death...), or 0 (the pixel baker). */
  const clipDur = (a, part) => clipOf(a, part)?.clip.dur ?? 0;
  return { make, update, place, setGun, dispose, muzzle, clipDur };
}
