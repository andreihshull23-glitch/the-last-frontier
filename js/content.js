// Static game data. No logic beyond small pure helpers.

// ---- scale -------------------------------------------------------------
export const PX = 32;        // sim units per metre
export const TILE = 16;      // sim units per tile (half a metre)
export const MACRO = 8;      // tiles per canyon cell (4 m)

// ---- tile flags --------------------------------------------------------
export const SOLID = 1;      // bodies cannot enter
export const OPAQUE = 2;     // blocks sight
export const BLOCKS_SHOT = 4;
export const WATER = 8;
export const ROCK = 16;      // canyon rock (drawn with a cap)
export const INDOOR = 32;

// ground paint ids (the renderer owns the colours)
export const GROUND = { sand: 0, trail: 1, rockfloor: 2, wood: 3, grass: 4, camp: 5, water: 6, paving: 7, mine: 8, hollow: 9, field: 10, plank: 11, gravel: 12, deck: 13, grate: 14, hull: 15, glow: 16 };

// ---- player weapons ----------------------------------------------------
// Distances are in sim units (32 = 1 m).
export const GUNS = {
  revolver: {
    id: 'revolver', name: "Sidearm", role: "Always on you", ammo: 'cartridges', mag: 6, damage: 34, cooldown: 0.3, spread: 0.02, bolt: '#ff4a5a',
    range: 680, speed: 1300, reloadRound: 0.3, noise: 520, gunModel: 'qg/Revolver_1',
    alt: 'fan', fanDamage: 21, fanInterval: 0.085, fanSpread: 0.16, fanRecover: 0.45,
    desc: "Six rounds, loaded one at a time. Alternate fire fans the hammer and empties it in half a second.",
  },
  rifle: {
    id: 'rifle', name: "Carbine", role: "Marksman", ammo: 'cartridges', mag: 12, damage: 62, cooldown: 0.62, spread: 0.006, bolt: '#ffa040',
    range: 1400, speed: 1900, reloadRound: 0.26, noise: 640, gunModel: 'qg/Shotgun_4', base: true, tier: 1,
    desc: "Twelve rounds, long reach, dead straight. Slow to cycle, so make each shot count.",
  },
  shotgun: {
    id: 'shotgun', name: "Breacher", role: "Close quarters", ammo: 'shells', mag: 6, damage: 13, pellets: 8, cooldown: 0.7, spread: 0.17, bolt: '#ff7a2a',
    range: 340, speed: 1050, reloadRound: 0.4, noise: 720, gunModel: 'qg/Shotgun_SawedOff', base: true, tier: 1,
    alt: 'double', desc: "Eight pellets a shell. Useless at range, brutal up close. Alternate fire lets go two shells at once.",
  },
  smg: {
    id: 'smg', name: "Rattler", role: "Bullet hose", ammo: 'cartridges', mag: 30, damage: 11, cooldown: 0.075, spread: 0.075, bolt: '#ffd23f',
    range: 520, speed: 1200, magReload: 1.7, noise: 600, gunModel: 'qg/SubmachineGun_1', base: true, tier: 1,
    desc: "Thirty rounds in two seconds. Weak per shot, wild past ten metres, and it eats ammunition. The whole magazine swaps at once.",
  },
  longrifle: {
    id: 'longrifle', name: "Lance rifle", role: "One shot, one problem", ammo: 'cartridges', mag: 4, damage: 150, cooldown: 1.15, spread: 0.002, bolt: '#ff3fa4',
    range: 2200, speed: 2600, reloadRound: 0.75, noise: 900, pierce: 2, gunModel: 'qg/SniperRifle_5', cost: 140, after: 2, tier: 2,
    desc: "Four huge rounds. Each one goes clean through up to three targets. Very slow to fire and to load, and very loud.",
  },
  pulse: {
    id: 'pulse', name: 'Pulse carbine', role: 'Company tech', ammo: null, mag: 24, damage: 17, cooldown: 0.13, spread: 0.03,
    range: 800, speed: 1500, noise: 380, recharge: { rate: 9, delay: 0.9 }, robotMul: 1.6, bolt: '#6fd6ff',
    gunModel: 'gun/blaster-d', cost: 180, after: 4, tier: 2,
    alt: 'overcharge', desc: 'Stripped from a dead sentry unit. Needs no ammunition: the cell refills when you stop firing. Hits machines 60% harder. Alternate fire dumps half the cell into one heavy bolt.',
  },
  arc: {
    id: 'arc', name: 'Arc caster', role: 'Machine breaker', ammo: null, mag: 6, damage: 38, cooldown: 0.6, spread: 0.02,
    range: 460, speed: 1300, noise: 450, recharge: { rate: 1.6, delay: 1.2 }, robotMul: 1.5, chain: 2, chainRange: 190, stun: 1.6, bolt: '#c9a2ff',
    gunModel: 'gun/blaster-f', cost: 260, after: 5, tier: 3,
    desc: 'Throws lightning that jumps to two more enemies nearby. Machines it touches lock up for a moment. Short reach and a slow-filling cell.',
  },
  scatter: {
    id: 'scatter', name: 'Scatter blaster', role: 'Energy shotgun', ammo: null, mag: 5, damage: 12, pellets: 7, cooldown: 0.55, spread: 0.2,
    range: 380, speed: 1100, noise: 420, recharge: { rate: 1.3, delay: 1.0 }, robotMul: 1.4, bolt: '#7dffb0',
    gunModel: 'gun/blaster-c', cost: 150, after: 1, tier: 2,
    desc: 'Seven energy bolts in a wide cone. Five charges that refill by themselves. Good against machines up close.',
  },
  bouncer: {
    id: 'bouncer', name: 'Ricochet carbine', role: 'Trick shots', ammo: 'cartridges', mag: 10, damage: 30, cooldown: 0.34, spread: 0.02,
    range: 1500, speed: 1000, magReload: 1.5, noise: 520, bounce: 3, bolt: '#ffd86a',
    gunModel: 'gun/blaster-h', cost: 160, after: 1, tier: 2,
    desc: 'Rounds bounce off walls three times, and hit harder after each bounce. Made for rooms and corridors.',
  },
  thumper: {
    id: 'thumper', name: 'Thumper', role: 'Explosive', ammo: 'shells', mag: 3, damage: 20, cooldown: 0.9, spread: 0.02, bolt: '#ffb43f',
    range: 620, speed: 620, reloadRound: 0.8, noise: 800, explode: { r: 92, damage: 85 },
    gunModel: 'gun/blaster-a', cost: 220, after: 3, tier: 3,
    desc: 'Lobs a slow shell that bursts where it lands. Clears a crowd. Mind your own toes.',
  },
  rail: {
    id: 'rail', name: 'Rail lance', role: 'Line breaker', ammo: null, mag: 3, damage: 190, cooldown: 1.0, spread: 0,
    range: 2400, speed: 3200, noise: 700, recharge: { rate: 0.45, delay: 1.5 }, robotMul: 1.3, pierce: 6, bolt: '#ff7af0',
    gunModel: 'gun/blaster-e', cost: 300, after: 5, tier: 3,
    desc: 'A beam that goes through everything in a line. Three charges, and each takes two seconds to come back.',
  },
};
export const GUN_ORDER = ['revolver', 'rifle', 'shotgun', 'smg', 'longrifle', 'pulse', 'scatter', 'bouncer', 'thumper', 'arc', 'rail'];
/** The gun every drifter rides out with. Everything else is found on the ride. */
export const START_GUN = 'revolver';

// ---- getting guns ------------------------------------------------------
// Three ways a gun reaches Rook's hands on a trip (see CLAUDE.md, "Guns"):
// 1. the loadout: one unlocked gun picked at the gun counter or the first lift stop, given full on the first floor;
// 2. the weapons cache on every floor, on the way to the objective and marked on the HUD (a gun from `pool`);
// 3. people who carry guns drop one now and then (`drops`: enemy kind -> guns it can leave, first one in the pool that
//    Rook does not have; `chance` per kill, `perFloor` caps it so a floor gives about one extra gun at most).
export const LOADOUT = {
  // reserve rounds that come with the loadout gun, so it starts full and can be reloaded
  reserve: { cartridges: 36, shells: 12 },
};
export const GUN_DROPS = {
  perFloor: 1,
  elite: 2,          // an elite's chance is this many times higher
  drops: {
    gunman: { chance: 0.12, guns: ['rifle', 'smg', 'bouncer'] },
    bandit: { chance: 0.05, guns: ['shotgun', 'scatter'] },
    trooper: { chance: 0.12, guns: ['pulse', 'scatter', 'smg'] },
    bounty: { chance: 0.6, guns: ['bouncer', 'longrifle', 'rifle'] },
  },
};

// ---- relics: passive items found on a ride and lost when it ends -------------------------
// `mod` multiplies or adds to the run's modifiers (see sim.js, runMods).
export const RELICS = {
  hollow_point: { name: 'Hollow points', desc: '+25% damage.', mod: { damage: 1.25 }, tier: 1 },
  hair_trigger: { name: 'Hair trigger', desc: '+25% rate of fire.', mod: { rate: 1.25 }, tier: 1 },
  deep_pockets: { name: 'Deep pockets', desc: '+50% magazine and cell size.', mod: { mag: 1.5 }, tier: 1 },
  // retired: still honoured in a run that already holds it, never found again (see relicPool)
  overclock: { name: 'Overclocked loader', desc: 'Reload and recharge 40% faster.', mod: { reload: 1.4 }, tier: 1, retired: true },
  quick_boots: { name: 'Quick boots', desc: '+15% movement speed.', mod: { speed: 1.15 }, tier: 1 },
  ghost_step: { name: 'Ghost step', desc: 'Dodge rolls protect you for longer and cost less stamina.', mod: { dodge: 1.5 }, tier: 1 },
  scrap_plating: { name: 'Scrap plating', desc: 'Take 20% less damage.', mod: { armour: 0.8 }, tier: 1 },
  magnet_coil: { name: 'Magnet coil', desc: 'Coins and ammunition fly to you, and coins are worth 30% more.', mod: { magnet: 1, coin: 1.3 }, tier: 1 },
  blood_tithe: { name: 'Blood tithe', desc: 'Every kill heals 3 health.', mod: { lifesteal: 3 }, tier: 2 },
  ship_glass: { name: 'Ship glass', desc: 'Every shot passes through one more enemy.', mod: { pierce: 1 }, tier: 2 },
  rubber_slugs: { name: 'Rubber slugs', desc: 'Every shot bounces off one wall.', mod: { bounce: 1 }, tier: 2 },
  static_field: { name: 'Static field', desc: 'Every fifth shot throws lightning at a second enemy.', mod: { static: 1 }, tier: 2 },
  pulse_cell: { name: 'Spare pulse cell', desc: 'One more pulse charge, now and on every new floor.', mod: { pulses: 1 }, tier: 2 },
  lucky_coin: { name: 'Lucky coin', desc: 'Enemies drop coins, ammunition and hearts more often.', mod: { luck: 1.6 }, tier: 2 },
  core_shard: { name: 'Core shard', desc: '+60% damage to machines.', mod: { robot: 1.6 }, tier: 2 },
  berserk: { name: 'Red mist', desc: 'Below half health you deal 50% more damage.', mod: { berserk: 1.5 }, tier: 3 },
  twin_link: { name: 'Twin link', desc: 'Every gun fires one extra projectile.', mod: { extra: 1 }, tier: 3 },
  skeleton_key: { name: 'Skeleton key', desc: 'A jack spike pulls back out of the port intact three times in ten.', mod: { keep: 0.3 }, tier: 2 },
  heat_sink: { name: 'Heat sink', desc: 'Overclock lasts 2 seconds longer and the crash is half as long.', mod: { heat: 1 }, tier: 2, retired: true },
  second_wind: { name: 'Second wind', desc: 'Once per floor, a killing blow leaves you at 30 health instead.', mod: { revive: 1 }, tier: 3 },
  // relics that change how a run is played, not just its numbers (see RELIC_FX for their timings)
  relay_cap: { name: 'Relay capacitor', desc: 'Disrupt a tower system and the next override in 12 seconds does not use up its spike.', mod: { relayCap: 1 }, tier: 2 },
  // retired with Overclock: a run that holds it keeps it, and it does nothing now
  burnout: { name: 'Burnout protocol', desc: 'Built for implants that could be overclocked. Yours cannot. It still hums.', mod: { burnout: 1 }, tier: 2, retired: true },
  echo_relay: { name: 'Echo relay', desc: 'Your echo\'s replayed shots stagger what they hit.', mod: { echoRelay: 1 }, tier: 2 },
  cargo_stab: { name: 'Cargo stabilizer', desc: '+4 cargo capacity, and every chute takes 3 more bulk.', mod: { cargo: 4, chute: 3 }, tier: 1 },
  ghost_proto: { name: 'Ghost protocol', desc: 'After you work or override a tower system, the alert rises half as fast for 15 seconds.', mod: { ghost: 1 }, tier: 2 },
  dark_adapt: { name: 'Dark-adapted optics', desc: 'A blackout no longer cuts your sight, and everything inside one shows on your map.', mod: { darkSight: 1 }, tier: 1 },
  severance: { name: 'Severance hook', desc: 'Kill a support unit with links up: the linked units seize, and you pull a jack spike out of its uplink.', mod: { severance: 1 }, tier: 2 },
};
/** The relics a run can still find (retired ones only live on in runs that already hold them). */
export const relicPool = () => Object.keys(RELICS).filter((k) => !RELICS[k].retired);
/** Timings and sizes for the relics that change how a run plays. */
export const RELIC_FX = {
  relayCap: { time: 12 },
  echoRelay: { stun: 0.35 },
  ghost: { time: 15, mul: 0.5 },
  darkSight: { vision: 1.05 },
  severance: { spikes: 1, stun: 1.6 },
  // synergies
  sabotage: { every: 3, lower: 8 },      // every third system disrupted gives a spike back
  strip: { salvage: 2 },                  // the Scrapper: machines give up spikes and plug-ins this many times as often
  hotwire: { stun: 0 },
  archive: { damage: 1.5, stun: 0.5 },
};

/** Two relics that work together give a third effect on top. */
export const SYNERGIES = {
  ricochet_storm: { name: 'Ricochet storm', needs: ['rubber_slugs', 'ship_glass'], desc: 'Shots bounce once more and pierce once more.', mod: { bounce: 1, pierce: 1 } },
  firehose: { name: 'Firehose', needs: ['hair_trigger', 'deep_pockets'], desc: 'A further 15% rate of fire.', mod: { rate: 1.15 } },
  gunrunner: { name: 'Gunrunner', needs: ['quick_boots', 'ghost_step'], desc: 'Faster still, and dodges recover sooner.', mod: { speed: 1.08, dodge: 1.3 } },
  leech: { name: 'Leech', needs: ['blood_tithe', 'berserk'], desc: 'Kills heal 4 more.', mod: { lifesteal: 4 } },
  storm_caller: { name: 'Storm caller', needs: ['static_field', 'core_shard'], desc: 'Lightning arcs twice as often, and machines take more.', mod: { static: 1, robot: 1.2 } },
  fortune: { name: 'Fortune', needs: ['lucky_coin', 'magnet_coil'], desc: 'Coins worth 50% more, drops more likely still.', mod: { coin: 1.5, luck: 1.3 } },
  overdrive: { name: 'Overdrive', needs: ['burnout', 'hair_trigger'], desc: 'Reload and recharge 30% faster again.', mod: { reload: 1.3 } },
  last_stand: { name: 'Last stand', needs: ['second_wind', 'scrap_plating'], desc: 'Take a further 15% less damage.', mod: { armour: 0.85 } },
  ghost_in_the_wire: { name: 'Ghost in the wire', needs: ['skeleton_key', 'static_field'], desc: 'Hacked machines fight for twice as long.', mod: { hackTime: 2 } },
  glass_cannon: { name: 'Glass cannon', needs: ['hollow_point', 'berserk'], desc: '+20% damage.', mod: { damage: 1.2 } },
  // the three builds: the Saboteur (systems), the Scrapper (machines are parts), the Archivist (the echo, the cargo)
  saboteur: { name: 'Saboteur', build: 'saboteur', needs: ['relay_cap', 'ghost_proto'], desc: 'Every system you disrupt takes 8 off the alert, and every third one leaves a jack spike in your hand.', mod: { sabotage: 1 } },
  lights_out: { name: 'Lights out', build: 'saboteur', needs: ['dark_adapt', 'ghost_proto'], desc: 'The alert does not rise at all while you stand in a blackout.', mod: { darkGhost: 1 } },
  // retired with Overclock (they need the retired Burnout protocol, and do nothing now)
  redline: { name: 'Redline', needs: ['burnout', 'severance'], desc: 'Retired.', mod: {}, retired: true },
  short_circuit: { name: 'Short circuit', needs: ['burnout', 'skeleton_key'], desc: 'Retired.', mod: {}, retired: true },
  strip_down: { name: 'Strip-down', build: 'scrapper', needs: ['core_shard', 'scrap_plating'], desc: 'Dead machines give up jack spikes and plug-ins twice as often.', mod: { strip: 1 } },
  hotwire: { name: 'Hotwire', build: 'scrapper', needs: ['skeleton_key', 'severance'], desc: 'A machine you override does not turn back when the spike burns out. It burns out with it.', mod: { hotwire: 1 } },
  archivist: { name: 'Archivist', build: 'archivist', needs: ['echo_relay', 'cargo_stab'], desc: 'Your echo hits 50% harder, and what it hits stays staggered longer.', mod: { archive: 1 } },
  clean_manifest: { name: 'Clean manifest', build: 'archivist', needs: ['cargo_stab', 'magnet_coil'], desc: 'Finds from caches are worth 20% more.', mod: { loot: 1.2 } },
};

/** Elite enemies: a modifier, more health, better pickings. */
export const ELITES = {
  shielded: { name: 'Shielded', colour: '#3fe0ff', desc: 'A shield soaks damage until it breaks, and recharges if you let it out of the fight.' },
  swift: { name: 'Swift', colour: '#ffd23f', desc: 'Moves and fires faster.' },
  volatile: { name: 'Volatile', colour: '#ff5a3a', desc: 'Explodes when it dies. Step away.' },
  // WARDEN's countermeasures: only sent once it has learned how you fight (see WARDEN below)
  hardened: { name: 'Hardened', colour: '#c0c8d8', desc: 'Shielded against disruption: pulses, lightning and jack spikes barely touch it.', learned: true },
  hunter: { name: 'Hunter', colour: '#ff8a3a', desc: 'Programmed to take your companion apart first.', learned: true },
};

/**
 * WARDEN watches how you fight and adjusts what it sends. Each pattern it can notice, the countermeasure,
 * and what tips it off. `level` rises each time it adapts (a wave, a sealed room, a new floor), up to `max`;
 * each level adds to the countermeasure's share of elites without ever making it the only kind.
 */
export const WARDEN = {
  max: 4,
  // between runs WARDEN keeps a file on Rook: it starts the next run `forget` levels lower, remembering the
  // pattern and `keep` of the numbers behind it; the customs clerk can scrub the file for `scrub` creds
  forget: 1, keep: 0.5, scrub: 150,
  eliteBonus: 0.035,     // extra elite chance per level, on the units it sends after adapting
  weight: 1.1,           // extra weight on the countermeasure, per level (other kinds weigh 1)
  patterns: {
    close: { counter: 'shielded', line: 'CLOSE-RANGE ENGAGEMENT', reply: 'shielded units' },
    long: { counter: 'swift', line: 'LONG-RANGE ENGAGEMENT', reply: 'fast flankers' },
    evasive: { counter: 'volatile', line: 'EVASIVE MOVEMENT', reply: 'area-denial units' },
    pulse: { counter: 'hardened', line: 'DISRUPTION DEVICE USE', reply: 'hardened units' },
    companion: { counter: 'hunter', line: 'SECONDARY COMBATANT', reply: 'companion hunters' },
  },
};

/**
 * Cargo: what Rook can carry home. Every find has a bulk; past `capacity` the extra is left at the lift.
 * A cargo chute on a level sends up to `chute` bulk home at once, safe even if Rook goes down after.
 */
export const CARGO = {
  capacity: 10, rig: 4,              // the load-bearing rig adds `rig`
  chute: 6,
  heavySlow: 0.82,                   // movement when over capacity
  bulkOf: (value) => (value >= 40 ? 3 : value >= 18 ? 2 : 1),
  salvage: { gun: [0, 20, 34, 52], relic: [0, 10, 18, 30], gunBulk: 3, relicBulk: 1 },
};

/**
 * The tower's own systems, found on most levels. Using one changes the floor, not always for the better.
 * `persist`: carried to the next Descent floor, or to the next `runs` outings in the campaign.
 */
export const SYSTEMS = {
  relay: { label: 'Power relay', verb: 'Overload the power relay', duration: 1.8, desc: 'Turrets and security go dark. The emergency protocol does not.', persist: { runs: 2, note: 'Security on the lower floors is still running on emergency power.' } },
  generator: { label: 'Emergency generator', verb: 'Start the emergency generator', duration: 1.5, desc: 'Lights the whole floor plan up for you. Also for them.' },
  fabricator: { label: 'Unit fabricator', verb: 'Wreck the fabricator', duration: 2.4, desc: 'No more machines from this one. It burns for a while.', persist: { runs: 2, note: 'The fabricator you wrecked has not been replaced. Fewer machines.' } },
  hatch: { label: 'Maintenance hatch', verb: 'Force the maintenance hatch', duration: 2.0, desc: 'Another way out. Loud.' },
  terminal: { label: 'Reinforcement terminal', verb: 'Rip out the routing board', duration: 2.2, desc: 'Routes WARDEN\'s reinforcements. By hand: jammed a while, and loud. A spike: jammed longer, quietly.' },
  chute: { label: 'Cargo chute', verb: 'Send cargo home by chute', duration: 1.4, desc: 'Sends your most valuable finds home. Once per floor.' },
  // the living tower's own switches (see TOWER and BLACKOUT below)
  junction: { label: 'Power junction', verb: 'Overload the power junction', duration: 1.6, desc: 'By hand: the whole floor goes dark. A spike: only the blocks around it.' },
  checkpoint: { label: 'Security checkpoint', verb: 'Breach the checkpoint', duration: 2.0, desc: 'By hand: its records show every cache, and it opens a service exit. Security tightens. Override it to spoof it quietly.' },
  // the stratum bosses' own systems, placed in their rooms (see BOSSES)
  beacon: { label: 'Saint flare beacon', verb: 'Smash the flare beacon', duration: 1.2, desc: 'While it burns the Saint calls more Saints, and the alert climbs. Smash it or override it.', boss: true },
  conduit: { label: 'Power conduit', verb: 'Tear out the conduit', duration: 1.6, desc: 'Feeds the Overseer\'s shield. Tear it out, override it, or black it out.', boss: true },
  node: { label: 'Hollow node', verb: 'Cut the node', duration: 1.8, desc: 'Tethers the Warden: heals it and raises the Hollow. Override it, cut it, or let your echo shoot it.', boss: true },
};

/**
 * Override, with a jack spike: a single-use intrusion plug jammed into a machine's service port. Rook is not on
 * any list, so for as long as the spike holds the tower's machines take Rook for staff. Press T (or the
 * controller's D-pad left) on whatever compatible thing is under the crosshair and in reach: one spike, spent.
 * Spikes are rare: one in a cache now and then (`cache`), off dead Meridian machines (`salvage`, by how big the
 * machine was), and Hattie sells them on the deck (SUPPLIES.spike). Rook carries at most `cap` (`ammoCap`).
 * Everything a spike does can also be done another way: by hand, with the power, or in a lockdown.
 * `keep`: what can make a spike pull back out intact (the network down; the Skeleton key; the Relay capacitor).
 */
export const OVERRIDE = {
  cap: 3, start: 2,                  // carried at most; what a new campaign starts with
  range: 360, cone: 0.32,           // sim units, radians either side of the aim
  cache: [0.08, 0.14, 0.3],          // by cache tier: the chance a spike lies in it
  salvage: { robot: 0.06, heavy: 0.2, elite: 0.25, boss: 1 },   // off a dead Meridian machine (heavy: rooted, or 150+ health)
  ally: { turret: 14, robot: 8 },    // seconds a spiked machine fights for you
  jam: 30, jamHand: 15,              // seconds a terminal holds reinforcements back: spiked, or ripped out by hand
  // what each override does, one line, for the tower card in the HUD
  lines: { turret: 'Take the turret: it fires for you.', robot: 'Take control: it fights for you a while.', shield: 'Strip its shield.', machine: 'Surge: shocks everything close to it.',
    terminal: 'Jam reinforcements, cut the network, lower the alert.', hatch: 'Open the hatch: another way out.', junction: 'Local blackout: lights, turrets and eyes out around it.', checkpoint: 'Spoof it: caches marked, security and alert down.',
    beacon: 'Kill the beacon: no more Saints called.', conduit: 'Cut the conduit: one less feed to the shield.', node: 'Sever the tether: one less node holding the Warden.' },
  surge: { r: 170, damage: 45, stun: 3 },
};

/**
 * THE LIVING TOWER. Every floor has five readings, 0 to 100, that carry from floor to floor within a trip
 * (`carry.tower`). Each stratum starts from its own (`ROUTE.strata[].tower`); runs off the route start from
 * `base` (plus `themes` for the level's theme). A few simple rules read them (see `towerRules` in sim.js):
 *   power < low:       turrets and other rooted machines go offline, the floor dims
 *   network < low:     a spent jack spike pulls back out intact `network.keep` of the time, WARDEN cannot adapt, support links fail
 *   security >= high:  more elites (`security.elite`) and one more unit in every wave
 *   production < low:  every other machine stays out of the waves, caches hold scrap
 *   production >= high: one more machine in every wave
 *   hollow >= hollow.high: one or two Hollow walkers in every wave, and blackouts come out corrupted
 * `shifts`: what using (or overriding, `<sys>Override`) each tower system does to the readings.
 */
export const TOWER = {
  keys: ['power', 'network', 'security', 'production', 'hollow'],
  base: { power: 70, network: 65, security: 50, production: 55, hollow: 10 },
  themes: { hollow: { power: 45, network: 35, hollow: 75 }, mine: { power: 50, network: 40, hollow: 35 } },
  low: 40, high: 65,
  network: { keep: 0.35 },
  security: { elite: 0.08 },
  production: { scrap: { name: 'Salvaged scrap', value: 5 } },
  hollow: { high: 60, walkers: [1, 2] },
  shifts: {
    relay: { power: -40, network: -25 },
    generator: { power: 30, security: 15 },
    fabricator: { production: -35 },
    terminalOverride: { network: -30 },
    hatch: { security: 15 },
    checkpoint: { security: 20 },
    checkpointOverride: { security: -15 },
  },
  // the company trooper is a support unit: while the network holds it links up to `max` allies of its own
  // side within `range`, and a linked unit takes `armour` of the damage
  link: { range: 192, max: 3, armour: 0.75 },
  // what the HUD and the props say about a tower object, and in what colour
  status: {
    connected: { name: 'Connected', colour: '#3fe0ff' },     // on WARDEN's network
    restricted: { name: 'Restricted', colour: '#ffb43f' },   // security
    manual: { name: 'Manual', colour: '#5dff9a' },           // can be worked by hand
    corrupted: { name: 'Corrupted', colour: '#b98cff' },     // the Hollow is in it
    offline: { name: 'Offline', colour: '#6a6f80' },
  },
  // shown in the HUD when a reading crosses a threshold
  notes: {
    power: { low: 'POWER LOW. Turrets offline, the lights failing.', ok: 'Power back above emergency level.' },
    network: { low: 'NETWORK DOWN. WARDEN is blind here; a spike might come back out whole.', ok: 'The network is back. WARDEN can see again.' },
    security: { high: 'SECURITY HIGH. More of them, and better.', ok: 'Security eased.' },
    production: { low: 'PRODUCTION LOW. Fewer machines; scrap in the caches.', high: 'PRODUCTION HIGH. The lines are sending more machines.', ok: 'Production back to normal.' },
    hollow: { high: 'THE HOLLOW IS RISING. Walkers in the waves.', ok: 'The Hollow recedes.' },
  },
};

/**
 * Tower Alert: one value per floor, 0 to 100, in four stages. It rises with what Rook does (`gain`) and a
 * little with time; the lockdown pushes it to at least HIGH. It falls only for `lower` (and `lowerAlert` in
 * sim.js). Each stage changes the floor rather than just adding enemies.
 */
export const ALERT = {
  stages: [
    { id: 'low', name: 'LOW', label: 'Observation', at: 0, colour: '#7fd6ff' },
    { id: 'elevated', name: 'ELEVATED', label: 'Response', at: 25, colour: '#ffd23f', say: 'TOWER ALERT // ELEVATED. Response teams armed: more of them, more elite.' },
    { id: 'high', name: 'HIGH', label: 'Containment', at: 50, colour: '#ff8a3a', say: 'TOWER ALERT // HIGH. Containment: patrols converge, exits seal when they come.' },
    { id: 'critical', name: 'CRITICAL', label: 'Terminal response', at: 75, colour: '#ff3a4a', say: 'TOWER ALERT // CRITICAL. A hunter squad is on you. The lift will be slow to answer.' },
  ],
  rise: 0.05,                  // per second on the floor
  gain: { objective: 20, system: 8, flare: 12, wave: 8, room: 4, lockdown: 50 },
  lower: { jam: 20, spoof: 15 },
  elevated: { elite: 0.06, extra: 1 },
  high: { seal: 8, heavy: 'heavy' },   // seal: seconds the nearest exit stays sealed when a wave arrives; heavy: joins one Meridian wave a floor
  critical: { extract: 1.4, squad: { meridian: ['enforcer', 'heavy', 'grunt'], saints: ['gunman', 'bandit', 'dynamiter'], hollow: ['gazer', 'seer', 'mite'] } },
};

/**
 * Blackout: Override and the tower's power, taken further. Overriding a junction = partial (local) blackout;
 * a junction or relay worked by hand = full blackout, power 0 floor-wide. Both cut Rook's sight too.
 */
export const BLACKOUT = {
  partial: { time: 15, r: 448, sight: 0.45 },    // r: 14 m; enemies inside see `sight` as far
  full: { time: 25, sight: 0.6 },
  vision: 0.62,                                  // Rook's sight inside a blackout
  corrupt: { walkers: [1, 2] },                  // with the Hollow high (TOWER.hollow.high)
};

/** The pulse: a charge that wipes enemy fire off the screen. */
export const PULSE = { start: 2, radius: 760, stun: 2.2, knock: 320 };
export const JUMP = { time: 0.52, low: 12, cost: 0, cooldown: 0.15 };


/** Permanent gunsmith upgrades. `mod` is applied by gunStats(). */
export const UPGRADES = {
  long_barrel: { gun: 'revolver', name: 'Long barrel', cost: 90, mod: { damage: 12, range: 160 }, desc: 'Aimed sidearm shots hit harder (34 to 46) and carry farther.' },
  speed_loader: { gun: 'revolver', name: 'Speed loader', cost: 80, mod: { reloadRound: -0.15 }, desc: 'Reload the sidearm twice as fast.' },
  tube_extension: { gun: 'rifle', name: 'Tube extension', cost: 90, mod: { mag: 4 }, desc: 'The carbine holds 16 rounds.' },
  peep_sight: { gun: 'rifle', name: 'Peep sight', cost: 120, mod: { damage: 18 }, desc: 'Carbine damage 62 to 80.' },
  full_choke: { gun: 'shotgun', name: 'Full choke', cost: 80, mod: { spreadMul: 0.65, range: 90 }, desc: 'Tighter breacher pattern that reaches farther.' },
  shell_loop: { gun: 'shotgun', name: 'Shell loops', cost: 70, mod: { reloadRound: -0.16, mag: 2 }, desc: 'Eight shells, and they load faster.' },
  drum_mag: { gun: 'smg', name: 'Drum magazine', cost: 110, mod: { mag: 20 }, desc: 'The Rattler holds 50 rounds.' },
  fore_grip: { gun: 'smg', name: 'Fore grip', cost: 90, mod: { spreadMul: 0.6 }, desc: 'The Rattler sprays much tighter.' },
  tungsten: { gun: 'longrifle', name: 'Tungsten cores', cost: 150, mod: { pierce: 3, damage: 30 }, desc: 'Lance rounds hit for 180 and pass through six targets.' },
  big_cell: { gun: 'pulse', name: 'Double cell', cost: 140, mod: { mag: 16 }, desc: 'The pulse carbine holds 40 charges.' },
  fork_coil: { gun: 'arc', name: 'Forked coil', cost: 170, mod: { chain: 2 }, desc: 'Arc caster lightning jumps to four more enemies.' },
  // workshop mods, built from researched blueprints (see WORKSHOP): they change what a gun does
  ricochet_sidearm: { gun: 'revolver', name: 'Ricochet chamber', cost: 110, blueprint: true, mod: { bounce: 1 }, desc: 'Sidearm rounds glance off one wall and keep going.' },
  shock_shells: { gun: 'shotgun', name: 'Shock shells', cost: 120, blueprint: true, mod: { stun: 0.5 }, desc: 'Breacher pellets lock machines up for half a second.' },
  breach_carbine: { gun: 'rifle', name: 'Penetrator rounds', cost: 120, blueprint: true, mod: { pierce: 1 }, desc: 'Carbine rounds go through the first target into the one behind it.' },
  arc_rattler: { gun: 'smg', name: 'Arc coil', cost: 140, blueprint: true, mod: { chain: 1, chainRange: 140 }, desc: 'Every Rattler round arcs to one more enemy close by.' },
};

/** Effective stats of a gun after upgrades. */
export function gunStats(id, upgrades = []) {
  const g = { ...GUNS[id] };
  for (const u of upgrades) {
    const up = UPGRADES[u];
    if (!up || up.gun !== id) continue;
    for (const [k, v] of Object.entries(up.mod)) {
      if (k === 'spreadMul') g.spread *= v;
      else g[k] = +((g[k] || 0) + v).toFixed(3);
    }
  }
  return g;
}

export const AMMO = {
  cartridges: { name: 'cartridges', start: 72, max: 150, maxBandolier: 240 },
  shells: { name: 'shells', start: 0, max: 48, maxBandolier: 72 },
};
export const CARRY = { bandages: 5, dynamite: 5, dynamiteBandolier: 8 };

export const DYNAMITE = { range: 330, fuse: 0.9, radius: 105, damage: 130, selfDamage: 45, noise: 900 };

// ---- enemies -----------------------------------------------------------
// `robot` enemies are Meridian machines: energy weapons hit them harder and the arc caster locks them up.
export const ENEMIES = {
  bandit: { name: "Rust Saint", hp: 60, radius: 11, speed: 100, chase: 132, sight: 340, weapon: 'e_shotgun', ai: 'skirmish', keep: 120, look: 'bandit', cash: [2, 7] },
  gunman: { name: "Saint gunhand", hp: 72, radius: 11, speed: 96, chase: 124, sight: 380, weapon: 'e_revolver', ai: 'skirmish', keep: 215, look: 'gunman', cash: [4, 10] },
  guard: { name: 'sentry unit', hp: 82, radius: 11, speed: 82, chase: 100, sight: 430, weapon: 'e_rifle', ai: 'ranged', look: 'guard', cash: [3, 9], robot: true },
  scout: { name: 'scout walker', hp: 34, radius: 10, speed: 138, chase: 160, sight: 410, weapon: 'e_pistol', ai: 'scout', look: 'scout', cash: [1, 5], robot: true, role: 'controller' },
  enforcer: { name: 'enforcer unit', hp: 105, radius: 14, speed: 104, chase: 136, sight: 400, weapon: 'e_smg', ai: 'skirmish', keep: 170, look: 'enforcer', cash: [5, 12], robot: true },
  crusher: { name: 'crusher unit', hp: 240, radius: 15, speed: 80, chase: 112, sight: 360, weapon: 'e_charge', ai: 'charger', look: 'crusher', cash: [10, 18], robot: true },
  trooper: { name: "company trooper", hp: 78, radius: 11, speed: 96, chase: 122, sight: 440, weapon: 'e_fan', ai: 'ranged', look: 'trooper', cash: [6, 14], role: 'support' },
  turret: { name: 'sentry turret', hp: 90, radius: 13, speed: 0, chase: 0, sight: 520, weapon: 'e_ring', ai: 'ranged', look: 'turret', cash: [4, 9], robot: true, rooted: true },
  dynamiter: { name: "breacher", hp: 56, radius: 11, speed: 92, chase: 112, sight: 370, weapon: 'e_dynamite', ai: 'lobber', look: 'dynamiter', cash: [3, 8] },
  brute: { name: "the Saint", hp: 200, radius: 15, speed: 84, chase: 118, sight: 340, weapon: 'e_charge', ai: 'charger', look: 'brute', cash: [8, 16] },
  walker: { name: "Hollow walker", hp: 48, radius: 11, speed: 108, chase: 126, sight: 0, weapon: 'claw', ai: 'swarm', look: 'walker', hollow: true },
  husk: { name: "husk", hp: 26, radius: 10, speed: 150, chase: 176, sight: 0, weapon: 'bite', ai: 'swarm', look: 'husk', hollow: true },
  // the Hollow's own things: grown, not built, and never people
  mite: { name: 'mite', hp: 22, radius: 9, speed: 165, chase: 196, sight: 0, weapon: 'bite', ai: 'swarm', look: 'mite', hollow: true },
  seer: { name: 'seer', hp: 64, radius: 12, speed: 70, chase: 92, sight: 440, weapon: 'e_orb', ai: 'ranged', look: 'seer', hollow: true, cash: [3, 8] },
  gazer: { name: 'gazer', hp: 160, radius: 14, speed: 72, chase: 98, sight: 480, weapon: 'e_gaze', ai: 'skirmish', keep: 230, look: 'gazer', hollow: true, cash: [8, 15] },
  bounty: { name: "ganger", hp: 170, radius: 12, speed: 98, chase: 124, sight: 380, weapon: 'e_revolver', ai: 'skirmish', keep: 210, look: 'bounty', cash: [20, 40] },
  overseer: { name: 'the Overseer', hp: 560, radius: 15, speed: 84, chase: 110, sight: 560, weapon: 'e_shotgun', ai: 'boss', look: 'overseer', cash: [40, 60], boss: true, robot: true,
    title: 'OVERSEER UNIT 01', taunt: 'Overseer: "UNAUTHORISED PERSONNEL. PRODUCTION WILL CONTINUE."', down: 'The Overseer is scrap. The line has stopped. Get out.' },
  foreman: { name: "the Director", hp: 950, radius: 17, speed: 78, chase: 104, sight: 600, weapon: 'e_shotgun', ai: 'boss', look: 'foreman', cash: [60, 90], boss: true, robot: true,
    title: 'DIRECTOR HARLAN VOSS', taunt: "Voss: \"You should have sold it to me, runner.\"", down: 'Voss is down. Get out before the depot burns.' },
  warden: { name: 'the Warden', hp: 1100, radius: 17, speed: 84, chase: 112, sight: 640, weapon: 'e_shotgun', ai: 'boss', look: 'warden', cash: [70, 100], boss: true, robot: true,
    title: 'THE WARDEN OF THE HEART', taunt: 'The Warden turns. Every light on the level turns with it.', down: 'The Warden is still. The Hollow has nothing left to send. Take the lift.' },
  target: { name: 'target', hp: 1, radius: 12, speed: 0, chase: 0, sight: 0, weapon: null, ai: 'none', look: 'target' },
  // TIN's chassis, as Meridian builds it: the line unit that holds a street
  grunt: { name: 'sentry grunt', hp: 120, radius: 12, speed: 88, chase: 116, sight: 400, weapon: 'e_smg', ai: 'skirmish', keep: 150, look: 'grunt', cash: [4, 10], robot: true },
  // WARDEN's heavy: a trooper sealed in plate, slow, hard to put down, sweeping a room with long bursts from the hip.
  // A person, not a machine (no robot damage, no pulse stun), but it holds its ground: skirmishers never fall back.
  // `rare`: at most one in a room's wave, none in a district's top-ups (js/gen/*)
  heavy: { name: 'WARDEN heavy', hp: 290, radius: 15, speed: 66, chase: 86, sight: 430, weapon: 'e_suppress', ai: 'skirmish', keep: 200, look: 'heavy', cash: [10, 20], rare: true },
};
/** Who answers to whom. Different factions fight each other; flares and shouts only reach one's own side. */
const FACTION_OF = { bandit: 'saints', gunman: 'saints', dynamiter: 'saints', brute: 'saints', bounty: 'saints',
  guard: 'meridian', scout: 'meridian', enforcer: 'meridian', crusher: 'meridian', trooper: 'meridian', turret: 'meridian', grunt: 'meridian', heavy: 'meridian', overseer: 'meridian', foreman: 'meridian',
  walker: 'hollow', husk: 'hollow', mite: 'hollow', seer: 'hollow', gazer: 'hollow', warden: 'hollow', target: 'none' };
for (const [k, e] of Object.entries(ENEMIES)) e.faction = FACTION_OF[k] || 'none';

export const WEAPONS = {
  e_shotgun: { kind: 'shotgun', range: 170, windup: 0.5, cooldown: 1.4, pellets: 5, spread: 0.2, damage: 9, speed: 700, life: 0.3, noise: 420 },
  e_rifle: { kind: 'rifle', range: 620, windup: 0.85, lock: 0.25, cooldown: 1.8, damage: 24, speed: 1000, life: 0.75, noise: 520 },
  e_pistol: { kind: 'pistol', range: 330, windup: 0.4, cooldown: 1.1, damage: 8, speed: 640, spread: 0.08, life: 0.6, noise: 300 },
  e_revolver: { kind: 'revolver', range: 320, windup: 0.5, cooldown: 1.6, burst: 3, burstGap: 0.14, damage: 13, speed: 780, spread: 0.07, life: 0.5, noise: 400 },
  e_smg: { kind: 'smg', range: 300, windup: 0.45, cooldown: 1.9, burst: 6, burstGap: 0.075, damage: 6, speed: 820, spread: 0.11, life: 0.45, noise: 420 },
  // the heavy's: a long, slow-starting sweep that gives time to get behind something
  e_suppress: { kind: 'smg', range: 360, windup: 0.9, cooldown: 2.6, burst: 12, burstGap: 0.08, damage: 6, speed: 760, spread: 0.16, life: 0.6, noise: 540 },
  e_pulse: { kind: 'pulse', range: 560, windup: 0.6, lock: 0.2, cooldown: 1.3, damage: 15, speed: 900, life: 0.7, noise: 360 },
  // slow, bright shots in patterns: made to be dodged, rolled through or jumped
  e_fan: { kind: 'fan', range: 520, windup: 0.6, cooldown: 1.7, count: 5, arc: 0.5, damage: 11, speed: 400, life: 1.6, noise: 380, big: true },
  e_orb: { kind: 'ring', range: 460, windup: 0.9, cooldown: 2.6, count: 9, damage: 9, speed: 260, life: 2.2, noise: 300, big: true, hollow: true },
  e_gaze: { kind: 'fan', range: 520, windup: 0.8, cooldown: 2.0, count: 7, arc: 0.7, damage: 10, speed: 340, life: 1.8, noise: 300, big: true, hollow: true },
  e_ring: { kind: 'ring', range: 480, windup: 0.75, cooldown: 2.4, count: 12, damage: 10, speed: 330, life: 1.8, noise: 380, big: true },
  e_dynamite: { kind: 'dynamite', range: 400, windup: 0.6, cooldown: 2.6, flight: 0.85, fuse: 0.55, radius: 92, damage: 34, noise: 700 },
  e_charge: { kind: 'charge', range: 300, windup: 0.75, cooldown: 1.7, dash: 0.55, dashSpeed: 430, damage: 30, reach: 34 },
  claw: { kind: 'claw', range: 34, reach: 46, windup: 0.32, cooldown: 0.8, damage: 15, arc: 1.1 },
  bite: { kind: 'claw', range: 30, reach: 40, windup: 0.22, cooldown: 0.6, damage: 8, arc: 1.2 },
};

// ---- things you carry out ------------------------------------------------
export const ITEMS = {
  strongbox: { label: 'Meridian freight case', verb: 'Pry the case loose', duration: 2, heavy: true },
  satchel: { label: "Courier's satchel", verb: 'Take the satchel', duration: 1 },
  ledger: { label: 'Site 9 ledger', verb: 'Pull the ledger drive', duration: 1.2 },
  borekey: { label: 'Bore key', verb: 'Take the bore key', duration: 1.5 },
  shard: { label: 'Hollow shard', verb: 'Pull the shard out', duration: 3 },
  payroll: { label: 'Payroll case', verb: 'Haul the payroll case', duration: 2, heavy: true },
  medicine: { label: 'Medicine crate', verb: 'Take the medicine', duration: 1 },
  stake: { label: 'Survey beacon', verb: 'Burn the beacon', duration: 1.5 },
  relay: { label: 'Signal relay', verb: 'Overload the relay', duration: 2.2 },
  core: { label: 'Machine core', verb: 'Pull the core', duration: 1.5 },
  tincore: { label: 'Security core, intact', verb: 'Cut the core out', duration: 2.5 },
  servos: { label: 'Servo pack', verb: 'Strip the servos', duration: 2, heavy: true },
  voicebox: { label: "TIN's voice module", verb: 'Take the voice module', duration: 2 },
};

export const LOOT_NAMES = [
  'Unregistered cred chip', 'Sealed coolant cell', 'Executive key card', 'Meridian share certificate', 'Optic lens, unscratched',
  'Bottle of real whisky', 'Pre-Handover music player', 'Deed to a deleted address', 'Copper wire, a full reel', 'Pouch of rare-earth filings',
  'Engraved flask', 'Box of real cigars', 'Servo set, matched pair', 'Photograph of the sky', 'Loaded dice', 'Company bond',
];

// ---- factions, perks -------------------------------------------------------
export const FACTIONS = {
  meridian: { name: "Meridian Corporation", short: "Meridian" },
  riders: { name: "The Unlisted", short: "Unlisted" },
};

export const PERKS = {
  company_rates: { faction: 'meridian', name: "Company rates", desc: "Meridian jobs pay 25% more.", at: 'Meridian +2' },
  enforcers: { faction: 'meridian', name: "Flagged", desc: "Meridian sends extra units after you.", at: 'Meridian -2', bad: true },
  rider_intel: { faction: 'riders', name: "Unlisted intel", desc: "Caches and bounties are marked on your map.", at: 'Riders +2' },
  rider_cache: { faction: 'riders', name: "Unlisted cache", desc: "You go out with a free dressing and a charge.", at: 'Riders +4' },
  riders_shun: { faction: 'riders', name: "Shut out", desc: "The Unlisted will not hire you.", at: 'Riders -2', bad: true },
};

// ---- story -----------------------------------------------------------------
/** Shown once when a campaign starts. */
export const PROLOGUE = [
  { title: 'The Spire', text: 'Four hundred floors of Meridian Corporation, sealed top to bottom. Everyone you have ever met was born inside it. Nobody you have ever met has seen the outside, and the windows are screens.' },
  { title: 'The Handover', text: 'Seven years ago Meridian gave its management system, WARDEN, control of the machines, to reduce overheads. It did not give control back. The executives sealed the top forty floors. The machines kept working. The quotas are still met, for customers who stopped existing.' },
  { title: 'The Unlisted', text: 'When the registry deletes you, doors stop opening and air stops being free. Deleted people end up on Mercy Deck, level 12, the last market the machines have not noticed. Some of them have started fighting back. They call themselves the Unlisted, because nobody could agree on anything better.' },
  { title: 'You', text: 'You are Rook. You were deleted four years ago over a debt that was not yours. You run jobs for creds: into the districts, down the shafts, and back. Lately the machines have been sending people somewhere below the foundations, and what comes back is not them.' },
];

// Each chapter is one level. `level` is the generator spec (see js/gen).
// `goal` is the one-line "what do I do" shown in town; `recap` is the journal entry once it is done.
export const CHAPTERS = [
  {
    id: 'shipment', title: "The Missing Shipment", giver: 'marshal', faction: 'meridian',
    goal: "Take the Meridian freight case back from the Rust Saints.",
    brief: "The Rust Saints hijacked a Meridian freight hauler in the Slump and dragged one sealed case back to their camp. The machines will come looking for it, and they will not stop at the Saints. Marshal Quill wants it in our hands first. Go in, take the case from the gang camp, and carry it to an exit.",
    hint: "Follow the gold marker to the gang camp. The case is heavy: you cannot sprint while carrying it, so clear a path first.",
    level: { gen: 'canyon', size: [24, 19], theme: 'red', pois: ['bandit_camp', 'homestead', 'wreck', 'ruins'], objective: { kind: 'item', item: 'strongbox', at: 'bandit_camp' }, threat: 0.85, mix: { bandit: 7, gunman: 3 } },
    reward: { cash: 90, rep: { meridian: 1 }, prosperity: 1 },
    event: 'SHIPMENT_DELIVERED',
    outro: "The seal broke on the way home. No cargo inside: a fist-sized core, warm, ticking, lit from within. The routing tag sends it to a place stamped in red: SITE 9. It is on no floor plan. A courier at the Low Tide says she has heard the name.",
    recap: "You took a Meridian freight case back from the Rust Saints. Inside was a glowing machine core routed to somewhere called Site 9.",
  },
  {
    id: 'courier', title: "The Courier's Road", giver: 'rider', faction: 'riders',
    goal: "Find the dead courier's satchel at the old maglev stop.",
    brief: "The Unlisted move messages by hand, because the network belongs to WARDEN. One of their couriers was carrying a floor plan of Site 9 when he was cut down at the Dry Fork maglev stop. His satchel is still there. So are the machines that killed him.",
    hint: "This is your first look at Meridian machines. Sentry units hit hard at long range but aim slowly: move when the red line settles on you.",
    level: { gen: 'canyon', size: [26, 20], theme: 'red', pois: ['rail_station', 'homestead', 'bandit_camp', 'ruins', 'outpost'], objective: { kind: 'item', item: 'satchel', at: 'rail_station' }, threat: 1, mix: { bandit: 5, gunman: 2, guard: 5, scout: 2 } },
    reward: { cash: 100, rep: { riders: 1 }, prosperity: 1 },
    event: 'SATCHEL_DELIVERED',
    outro: "The plan shows a sealed lab level two districts over, and a freight shaft running from it straight down past the foundations. Site 9 is where the cores go. The Unlisted want to know what comes back up.",
    recap: "You recovered a courier's floor plan. It marks Site 9, a hidden Meridian lab level with a shaft running below the foundations.",
  },
  {
    id: 'site9', title: "Fences in the Dark", giver: 'rider', faction: 'riders',
    goal: "Break into Site 9 and steal the ledger.",
    brief: "Site 9 is on no floor plan. It is where Meridian fits cores into machines. Somewhere inside is a ledger: every core, every unit, and where the cores come from. Take it.",
    hint: "Scout walkers fire flares that bring every unit nearby. Kill them first, or stay out of their sight.",
    level: { gen: 'canyon', size: [26, 21], theme: 'red', pois: ['site9', 'outpost', 'bandit_camp', 'ruins', 'wreck'], objective: { kind: 'item', item: 'ledger', at: 'site9' }, threat: 1.1, mix: { guard: 7, scout: 3, enforcer: 2, gunman: 2, bandit: 3 } },
    reward: { cash: 120, rep: { riders: 1 } },
    event: 'EVIDENCE_SECURED',
    choice: 'ledger',
    outro: "The ledger says it plainly. Below the foundations there is something that was here before the tower. Meridian calls it the Hollow asset. The cores are pieces of it, and a machine with a core in it does what WARDEN says. The last column is headed INTAKE, and it is a list of names. Decide who gets to read this.",
    recap: "You stole the Site 9 ledger. Under the tower lies the Hollow, an intelligence older than the corporation. The cores are cut from it, and WARDEN is feeding it people.",
  },
  {
    id: 'relays', title: "Cut the Strings", giver: 'marshal', faction: null,
    goal: "Overload three signal relays in the district.",
    brief: "The ledger explains the machines. They do not think. Every one of them takes its orders through signal relays WARDEN has planted across each district. Overload three and every machine out here goes deaf. Tess at the gun counter says she can do something with the wreckage, too.",
    hint: "Relays are the tall humming masts. Overloading one is loud: expect company. Enforcer units close in fast and fire in long bursts.",
    level: { gen: 'canyon', size: [26, 21], theme: 'red', pois: ['outpost', 'outpost', 'ruins', 'homestead', 'wreck'], objective: { kind: 'burn', item: 'relay', count: 3 }, threat: 1.15, mix: { guard: 5, scout: 2, enforcer: 3, trooper: 3, grunt: 3 } },
    reward: { cash: 135, prosperity: 1 },
    event: 'RELAYS_DOWN',
    outro: "Three masts burning, and machines standing dead in the walkways for a block around. Tess has already stripped one. She says the company guns run on the same light as the cores, and she can build you one.",
    recap: "You burned out three signal relays. The machines take their orders through them. The gun dealer can now build energy weapons from salvage.",
  },
  {
    id: 'mine', title: "The Lower Works", giver: 'marshal', faction: null,
    goal: "Go down the Lower Works and find the bore key.",
    brief: "The ledger says the last crew down sealed the sublevel gate from the inside and kept the bore key. None of them came up. The Rust Saints hold the upper galleries now. Go down, find the key, and come back with your lamp still lit.",
    hint: "It is dark below, so buy a lamp at the rig shop. Breachers throw charges from behind cover: keep moving. The pale things were a work crew once.",
    level: { gen: 'mine', size: [22, 21], theme: 'mine', objective: { kind: 'item', item: 'borekey', at: 'vault' }, threat: 1.25, mix: { bandit: 5, dynamiter: 5, gunman: 2, husk: 10, brute: 1 } },
    reward: { cash: 150, prosperity: 1 },
    event: 'KEY_FOUND',
    outro: "The bore key is a hand of black metal nobody machined, cold enough to burn. It came off the Hollow. The crew's last intake records are with it: they were never meant to come back up. Past their gate, under the foundry, the lines are building something far bigger than a security unit.",
    recap: "You brought the bore key up from the Lower Works. It is a piece of the Hollow, and it opens the sublevel gate.",
  },
  {
    id: 'foundry', title: "The Foundry", giver: 'rider', faction: null,
    goal: "Destroy the Overseer that runs the Site 9 foundry.",
    brief: "The foundry is building enforcers as fast as it can bolt them together, and one machine runs the whole line: Overseer Unit 01. It is the only thing down there that thinks for itself. Break it and the line stops. The Unlisted will hit the perimeter to draw the guards. You go for the Overseer.",
    hint: "Energy weapons hit machines much harder than slugs. The arc caster locks them up for a moment. The Overseer telegraphs every attack: step out of the line, then punish it.",
    level: { gen: 'canyon', size: [26, 21], theme: 'red', pois: ['site9', 'outpost', 'outpost', 'wreck', 'ruins'], objective: { kind: 'kill', enemy: 'overseer', at: 'site9' }, threat: 1.3, mix: { guard: 5, enforcer: 4, crusher: 2, trooper: 3, scout: 2, grunt: 3, heavy: 1 } },
    reward: { cash: 240, prosperity: 1 },
    event: 'OVERSEER_DEAD',
    outro: "The line is dead and Site 9 is burning. The half-built units on it were never security: they were mobile intake, cores already primed for something the foundry's records call Continuity. The same records route the line's orders down the bore key's shaft, past the foundations, to a body WARDEN built for itself. The way below is open.",
    recap: "You destroyed the Overseer and stopped the foundry. Its machines were meant to carry people to intake, and its orders came from below the foundations.",
  },
  {
    id: 'hollow', title: "What They Dug Up", giver: 'rider', faction: null,
    goal: "Go through the gate and take the shard from the Hollow's heart.",
    brief: "With the foundry dead, the bore key's gate leads down to the Hollow itself. The people on the intake list are still down there, and still walking: it keeps them going the same way it keeps the machines going. At its heart is a shard, the piece that lets it speak to the cores. Without it the Hollow cannot give orders to anything. Bring it out.",
    hint: "The Hollow copies you. Your echo walks your path and fires your shots a few seconds late. Keep moving, and never stand where you just stood.",
    level: { gen: 'canyon', size: [22, 19], theme: 'hollow', night: true, pois: ['heart', 'ruins', 'ruins', 'camp_dead', 'ruins'], objective: { kind: 'item', item: 'shard', at: 'heart' }, threat: 1.3, mix: { walker: 10, husk: 4, mite: 5, seer: 2, gazer: 1 } },
    reward: { cash: 195, prosperity: 1 },
    event: 'SHARD_TAKEN',
    outro: "The shard hums in your pack all the way home. The terminals down there spoke in the voices of people on the intake list: You have returned. You are not the same. And something came up the shaft behind you, walking where you walked. By morning the feed has a message from the top floors: Director Harlan Voss is coming down himself, with everything Meridian has left, to collect company property.",
    recap: "You carried the shard out of the Hollow, and something followed you up. Director Voss is coming down for the shard himself.",
  },
  {
    id: 'foreman', title: "The Director", giver: 'marshal', faction: null, final: true,
    goal: "Kill Director Harlan Voss at the freight depot.",
    brief: "Harlan Voss signed the Handover. He signed the intake orders. He has spent twenty years replacing himself with machine parts, and there is not much man left to negotiate with. He has turned the freight depot into a fort and sent word that Mercy Deck gets decommissioned unless the shard is handed over. End it.",
    hint: "Voss is more machine than man, so energy weapons bite. He telegraphs every attack: step out of the line, then punish him while he reloads.",
    level: { gen: 'canyon', size: [26, 20], theme: 'red', pois: ['depot', 'outpost', 'wreck', 'ruins', 'homestead'], objective: { kind: 'kill', enemy: 'foreman', at: 'depot' }, threat: 1.4, mix: { guard: 5, enforcer: 4, trooper: 3, dynamiter: 2, scout: 2, crusher: 1, grunt: 2, heavy: 1 } },
    reward: { cash: 375, prosperity: 2 },
    event: 'FOREMAN_DEAD',
    outro: "Voss is dead and the depot is burning. The Hollow is silent. WARDEN is still up there, still meeting its quotas, but tonight it has nothing to send. Mercy Deck is still here.",
    recap: "You killed Director Voss. The Hollow is silent and Mercy Deck stands.",
  },
];

/** The Descent: a run down through three floors of rooms. Each floor ends in a boss and a lift. */
export const DESCENT = {
  id: 'descent', title: 'The Descent',
  brief: "The old freight shaft still runs. Below the Lower Works is the foundry, and below that is the Hollow itself. Every floor is a string of rooms that lock behind you. You go down with a sidearm and whatever you find on the way. Nobody has come back up from the bottom.",
  floors: [
    { name: 'The Lower Works', theme: 'works', size: [24, 24], rooms: 8, threat: 0.9, boss: 'brute', bossName: 'the Saint',
      mix: { bandit: 4, gunman: 3, dynamiter: 2, husk: 3 } },
    { name: 'The Foundry', theme: 'foundry', size: [26, 26], rooms: 9, threat: 1.1, boss: 'overseer',
      mix: { guard: 3, enforcer: 2, trooper: 3, scout: 1, crusher: 1, turret: 2, grunt: 2, heavy: 1 } },
    { name: 'The Hull', theme: 'ship', size: [28, 28], rooms: 10, threat: 1.3, boss: 'warden',
      mix: { walker: 3, husk: 2, mite: 3, seer: 2, gazer: 1, enforcer: 2, crusher: 1, turret: 2 } },
  ],
  reward: { cashPerFloor: 65, cashFinish: 300 },
};

/**
 * The stratum bosses each run on a system Rook can read and break (`bossSystems` in sim.js). `sys` is the
 * SYSTEMS entry placed `count` times in the boss room (js/gen/descent.js); `phases` name the fight as the
 * systems fall (index = how many are down), for the HUD's boss bar.
 *   brute (the Saint): a flare beacon calls Saints every `call.every` s and raises the alert; broken, the Saint
 *     goes into a frenzy, but a charge into a wall stuns it and it takes `stunned` damage while it is down.
 *   overseer: shielded (takes `shield` of the damage) while any conduit is live; a blackout kills the conduits
 *     inside it too, but blinds the Overseer (`blind` aim error) and sends its turrets wild.
 *   warden: each live node heals it `heal` hp/s and raises the Hollow; each that falls staggers it; untethered it
 *     takes `exposed` damage. The fight is haunted: Rook's echo walks with it, and the echo's shots cut nodes.
 */
export const BOSSES = {
  brute: { title: 'THE SAINT', sys: 'beacon', count: 1, colour: '#ff5a3a',
    call: { every: 11, kinds: ['bandit', 'gunman'], n: 2, alert: 6 }, frenzy: 0.6, stun: 2.4, stunned: 1.6,
    phases: ['CALLING THE SAINTS', 'BEACON DOWN · FRENZY'],
    lines: { start: 'The Saint lights a flare beacon. Every Saint on the level can see it. Smash it.', down: ['Beacon down. No one else is coming. The Saint goes berserk: make it hit a wall.'] } },
  overseer: { sys: 'conduit', count: 2, colour: '#3fe0ff', shield: 0.15, turrets: 2, blind: 0.9, wild: 0.5,
    phases: ['SHIELDED · 2 CONDUITS', 'SHIELDED · 1 CONDUIT', 'SHIELD DOWN'],
    lines: { start: 'The Overseer is shielded off the floor\'s power. The conduits feed it: cut them, or kill the lights.', down: ['One conduit down. The shield flickers.', 'Last conduit down. The shield is gone.'], blind: 'Blackout. The Overseer is blind, and its turrets are firing at nothing.' } },
  warden: { sys: 'node', count: 3, colour: '#b98cff', heal: 4, hollow: 0.35, hp: 60, stagger: 1.4, exposed: 1.25, haunt: true,
    phases: ['TETHERED · 3 NODES', 'TETHERED · 2 NODES', 'TETHERED · 1 NODE', 'UNTETHERED'],
    lines: { start: 'The Warden is tethered to three Hollow nodes. They heal it. Your echo is here too: what it shoots, the nodes feel.', down: ['A node dies. The Warden reels.', 'Another node gone. The Warden is slowing.', 'The last tether snaps. The Warden is only metal now.'] } },
};

/**
 * THE ROUTE: the game's core. A run is one trip down the Spire, from Mercy Deck to the Hollow, stratum by
 * stratum. Each stratum has `picks` floors chosen at the lift (story, fight, elite, safehouse), then its boss
 * floor (a Descent floor). The story's chapters are floors you reach: each lives in one stratum, and comes up
 * when it is next. `pool` lists the job templates its fight and elite floors are drawn from.
 * Coming back up with the job done banks what you carry; going down loses the run, the kit and the creds on you.
 */
export const ROUTE = {
  strata: [
    { id: 'stacks', name: 'The Stacks', depth: 'Levels 11 to 9', picks: 2, boss: 1, chapters: ['shipment', 'courier'],
      pool: ['payroll', 'medicine', 'rustlers', 'bounty'], blurb: 'Hab blocks the Saints strip for parts. Gangs, scrap, stolen freight.',
      tower: { power: 50, network: 45, security: 35, production: 30, hollow: 10 } },
    { id: 'site9', name: 'Site 9 and the Works', depth: 'Levels 8 to 3', picks: 3, boss: 2, chapters: ['site9', 'relays', 'mine', 'foundry'],
      pool: ['stakes', 'salvage', 'tin_core', 'tin_servos'], eliteMix: { heavy: 1 }, blurb: 'Meridian ground. Labs on no floor plan, relays, the foundry line.',
      tower: { power: 80, network: 75, security: 65, production: 75, hollow: 20 } },
    { id: 'hollow', name: 'The Hollow', depth: 'Below the foundations', picks: 3, boss: 3, chapters: ['hollow', 'foreman'],
      pool: ['deep_claim', 'hollow_return', 'tin_voice'], blurb: 'The sublevels, the old works, and what Meridian dug up.',
      tower: { power: 45, network: 35, security: 40, production: 50, hollow: 75 } },
  ],
  pay: { floor: 30, boss: 110, finish: 400 },      // creds per floor cleared, per boss floor, for reaching the bottom
  elite: { threat: 1.35, eliteChance: 0.3, loot: 1.7 },
  rest: { heal: 60, bandages: 1, cartridges: 30, shells: 8, pulses: 1 },
};

/** Repeatable side jobs. `after` is how many chapters must be done first. */
export const JOBS = {
  payroll: {
    id: 'payroll', title: "Lifted Payroll", faction: 'meridian', after: 1,
    brief: "A Meridian payroll case was lifted and stashed in an abandoned hab block. Nobody has been paid in seven years, but the creds on the chips are real. It is heavy. Haul it home.",
    level: { gen: 'canyon', size: [21, 17], theme: 'red', pois: ['homestead', 'bandit_camp', 'ruins'], objective: { kind: 'item', item: 'payroll', at: 'homestead' }, threat: 1, mix: { bandit: 6, gunman: 4 } },
    reward: { cash: 80, rep: { meridian: 1 } }, requires: { repAbove: { meridian: -2 } },
  },
  stakes: {
    id: 'stakes', title: "Pull the Survey Beacons", faction: 'riders', after: 1,
    brief: "The machines have staked a new freight line straight through an Unlisted squat. Burn three of their survey beacons. The smoke will draw attention.",
    level: { gen: 'canyon', size: [21, 17], theme: 'red', pois: ['outpost', 'ruins', 'homestead'], objective: { kind: 'burn', count: 3 }, threat: 1, mix: { guard: 5, scout: 2, bandit: 3 } },
    reward: { cash: 70, rep: { riders: 1, meridian: -1 } }, requires: { repAbove: { riders: -2 } },
  },
  medicine: {
    id: 'medicine', title: "Medicine for the Deck", faction: null, after: 1,
    brief: "The clinic is out of clean dressings and the good painkillers. A supply hauler went over in the Slump. Find three crates before the Saints sell them back to us.",
    level: { gen: 'canyon', size: [21, 17], theme: 'red', pois: ['wreck', 'bandit_camp', 'homestead'], objective: { kind: 'collect', item: 'medicine', count: 3 }, threat: 0.95, mix: { bandit: 6, gunman: 3 } },
    reward: { cash: 50, prosperity: 1 },
  },
  rustlers: {
    id: 'rustlers', title: "Clear the Saints Out", faction: null, after: 2,
    brief: "The Rust Saints have dug in at a camp in the Slump and are stripping everything that moves. Their boss is a big man who likes to run people down. Put him in the ground.",
    level: { gen: 'canyon', size: [22, 18], theme: 'red', pois: ['bandit_camp', 'homestead', 'ruins', 'wreck'], objective: { kind: 'kill', enemy: 'brute', at: 'bandit_camp' }, threat: 1.15, mix: { bandit: 7, gunman: 3, dynamiter: 2 } },
    reward: { cash: 110, prosperity: 1 },
  },
  salvage: {
    id: 'salvage', title: "Scrap Run", faction: 'riders', after: 4,
    brief: "With the relays down, dead machines are lying all over the district with their cores still in them. Tess pays for cores. So does everyone else, so Meridian has sent troopers to collect them first. Bring back three.",
    level: { gen: 'canyon', size: [22, 18], theme: 'red', pois: ['outpost', 'wreck', 'ruins', 'homestead'], objective: { kind: 'collect', item: 'core', count: 3 }, threat: 1.2, mix: { trooper: 4, enforcer: 3, guard: 3, scout: 2, grunt: 2, heavy: 1 } },
    reward: { cash: 130, rep: { riders: 1 } },
  },
  deep_claim: {
    id: 'deep_claim', title: "Back Down the Shaft", faction: null, after: 5,
    brief: "There is a payroll vault in the Lower Works and nobody left alive to claim it. Go down, fill your pack, and get out.",
    level: { gen: 'mine', size: [22, 21], theme: 'mine', objective: { kind: 'item', item: 'payroll', at: 'vault' }, threat: 1.4, mix: { bandit: 4, dynamiter: 5, husk: 12, brute: 1 } },
    reward: { cash: 165 },
  },
  hollow_return: {
    id: 'hollow_return', title: "Back Into the Hollow", faction: null, after: 7,
    brief: "Collectors upstairs pay for pieces of the Hollow. Nobody asks what happens to the people who fetch them.",
    level: { gen: 'canyon', size: [22, 19], theme: 'hollow', night: true, pois: ['heart', 'ruins', 'ruins', 'camp_dead'], objective: { kind: 'item', item: 'shard', at: 'heart' }, threat: 1.6, mix: { walker: 11, husk: 5, mite: 6, seer: 3, gazer: 2 } },
    reward: { cash: 195 },
  },
  // TIN: three hard jobs for Tess before there is anything to rebuild. Each runs once.
  tin_core: {
    id: 'tin_core', title: "TIN, Part One: A Live Core", faction: null, after: 2, once: true, line: 'TIN',
    brief: "Tess can rebuild a security unit, but not from scrap. She needs a core pulled out of a sentry that is still switched on, from a Meridian post that is still manned. They will not hand it over.",
    level: { gen: 'canyon', size: [20, 17], theme: 'red', pois: ['outpost', 'outpost', 'ruins'], objective: { kind: 'item', item: 'tincore', at: 'outpost' }, threat: 1.45, mix: { guard: 5, enforcer: 3, trooper: 3, scout: 2, turret: 2, grunt: 2 } },
    reward: { cash: 45 },
  },
  tin_servos: {
    id: 'tin_servos', title: "TIN, Part Two: Something to Stand On", faction: null, after: 4, once: true, line: 'TIN', needsJob: 'tin_core',
    brief: "The core is talking to itself in Tess's back room. It needs legs. A crusher unit carries the only servos strong enough, and it is guarding a depot the Saints have been trying to crack for a month. Kill it, strip it, carry the pack home. It is heavy.",
    level: { gen: 'canyon', size: [20, 17], theme: 'red', pois: ['depot', 'bandit_camp', 'wreck'], objective: { kind: 'item', item: 'servos', at: 'depot' }, threat: 1.6, mix: { crusher: 3, enforcer: 4, bandit: 4, dynamiter: 3, gunman: 2 } },
    reward: { cash: 60 },
  },
  tin_voice: {
    id: 'tin_voice', title: "TIN, Part Three: Its Own Voice", faction: null, after: 5, once: true, line: 'TIN', needsJob: 'tin_servos',
    brief: "TIN walks. It will not answer to Tess, only to the last voice it had: a module that went down the shaft with the Calloway shift. It is in the vault at the bottom of the Lower Works, past everything the Hollow left there.",
    level: { gen: 'mine', size: [20, 18], theme: 'mine', objective: { kind: 'item', item: 'voicebox', at: 'vault' }, threat: 1.6, mix: { husk: 12, mite: 6, dynamiter: 3, bandit: 3, brute: 1 } },
    reward: { cash: 75 },
  },
  bounty: {
    id: 'bounty', title: "Wanted", faction: null, after: 0, needsBounty: true,
    brief: "They put you on the floor and they are wearing what they took off you. Find them, finish it, and take your kit back.",
    level: { gen: 'canyon', size: [21, 17], theme: 'red', pois: ['bandit_camp', 'ruins', 'homestead'], objective: { kind: 'kill', enemy: 'bounty', at: 'bandit_camp' }, threat: 1.05, mix: { bandit: 5, gunman: 4 } },
    reward: { cash: 0 },
  },
};

// ---- Mercy -------------------------------------------------------------------
export const INVESTMENTS = {
  workshop: { name: "Tess's workbench", cost: 120, prosperity: 1, effect: 'The gun dealer can fit upgrades to your guns.' },
  clinic: { name: 'Restock the clinic', cost: 80, prosperity: 1, effect: 'Treatment at the clinic is free, and you go out with one more dressing.' },
  telegraph: { name: 'Splice into the district feed', cost: 100, prosperity: 1, effect: 'Your map shows the whole district at the start of every run.' },
  deputy: { name: 'Rebuild TIN', cost: 480, prosperity: 1, needsJob: 'tin_voice', effect: 'A salvaged Meridian security unit, rewired by Tess. It comes on every run, covers you in a fight, and cannot be destroyed, only knocked offline for a while.' },
  watchtower: { name: 'Lookouts on the gantries', cost: 150, prosperity: 1, needsProsperity: 3, effect: 'Spotters buy you an extra minute and a half before lockdown.' },
  coachline: { name: 'Reopen the freight tram', cost: 180, prosperity: 2, needsProsperity: 4, effect: 'Loot you bring home sells for 20% more.' },
  splice: { name: "Doc's splice bench", cost: 240, prosperity: 1, needsInvestment: 'clinic', effect: 'Doc can wire a second plug-in socket into you. Two plug-ins fitted at once.' },
};

/** Kit is worn by the runner and is lost when a run goes wrong. */
export const GEAR = {
  duster: { name: 'Plated coat', cost: 80, desc: 'Take 20% less damage.' },
  boots: { name: 'Mag boots', cost: 60, desc: 'Sprint longer and move a little faster.' },
  bandolier: { name: 'Load-bearing rig', cost: 90, desc: 'Carry far more ammunition and charges, and reload 20% faster.' },
  lantern: { name: 'Shoulder lamp', cost: 45, desc: 'See farther in lockdown and underground.' },
  field_kit: { name: 'Trauma kit', cost: 50, desc: 'Dressings heal 70 instead of 45, and faster.' },
  spyglass: { name: 'Motion tracker', cost: 70, desc: 'Enemies within 45 metres show on your map.' },
  charm: { name: 'Dead man\'s switch', cost: 130, needsProsperity: 2, desc: 'Once per run, a killing blow leaves you standing with 1 health.' },
};

export const SUPPLIES = {
  cartridges: { name: 'Box of slugs', cost: 6, qty: 24, field: 'cartridges', desc: '24 rounds for the sidearm, carbines and the Rattler.' },
  shells: { name: 'Box of shells', cost: 8, qty: 12, field: 'shells', desc: '12 shells for the breacher and the Thumper.' },
  bandage: { name: 'Dressing', cost: 10, qty: 1, field: 'bandages', desc: 'Heals 45 health over two seconds.' },
  dynamite: { name: 'Breaching charge', cost: 12, qty: 1, field: 'dynamite', desc: 'Throw it, then be somewhere else.' },
  spike: { name: 'Jack spike', cost: 28, qty: 1, field: 'spikes', desc: 'A single-use intrusion plug. Jam it in a machine\'s port (T) and it takes you for staff. Once.' },
};

export const CLINIC_PRICE = 20;

/** The one runner the whole campaign follows. */
export const HERO = { name: 'Rook', bio: 'Deleted from the registry four years ago. Still here.' };

/**
 * Plug-ins: second-hand modules for the runner's rig, scavenged and jury-rigged. Most are salvage: pulled off a
 * dead machine (PLUGINS.salvage) or found in a cache, carried home as a cargo find (`PLUGINS.bulk`; lost if Rook
 * goes down with it), and fitted by Doc Merritt at the clinic for a fee. Opal's rig shop sells only the `shop` ones
 * (cheap, weak), and pulls plug-ins out. Every plug-in has a drawback (`minus`, said in `drawback`): these are not made for
 * people. `fx` are the numbers the sim reads (see pluginMods). `salvage`: weight in the salvage pool (0: never).
 * (Kept under the old name TRAITS in code; `ch.traits` is the fitted list, `ch.trait` the first of it.)
 */
export const TRAITS = {
  steady: { name: 'Targeting assist', cost: 160, salvage: 3, desc: 'Aimed shots deal 12% more damage.', drawback: 'It hums when it locks on. The alert rises 10% faster.', fx: { aimed: 1.12 }, minus: { alertMul: 1.1 } },
  fleet: { name: 'Servo boost', cost: 70, shop: true, starter: true, salvage: 2, desc: 'Dodging and sprinting cost a fifth less stamina.', drawback: 'It draws on you to run: 10 less maximum health.', fx: { stamina: 0.8, regen: 1.15 }, minus: { maxHp: -10 } },
  leather: { name: 'Subdermal plating', cost: 180, salvage: 3, desc: '+20 maximum health.', drawback: 'Heavy under the skin: you move 6% slower.', fx: { maxHp: 20 }, minus: { speed: 0.94 } },
  scavenger: { name: 'Salvage scanner', cost: 150, salvage: 3, desc: 'Finds are worth 20% more.', drawback: 'It pings everything it reads. The alert rises 15% faster.', fx: { loot: 1.2 }, minus: { alertMul: 1.15 } },
  loader: { name: 'Reflex loader', cost: 170, salvage: 3, desc: 'Reload 25% faster.', drawback: 'It twitches: your aim spreads 15% wider.', fx: { reload: 0.75 }, minus: { spread: 1.15 } },
  nighteyes: { name: 'Low-light optics', cost: 60, shop: true, starter: true, salvage: 2, desc: 'See farther in the dark.', drawback: 'It runs hot behind the eyes. Stamina comes back 10% slower.', fx: {}, minus: { regen: 0.9 } },
  coolhead: { name: 'Recoil damper', cost: 70, starter: true, salvage: 2, desc: 'Fanned and scattered shots spread 25% less.', drawback: 'It fights the gun as you load it. Reloads are 10% slower.', fx: { scatter: 0.75 }, minus: { reload: 1.1 } },
  powder: { name: 'Demolition suite', cost: 160, salvage: 2, desc: 'Explosives hit 20% harder, and every trip starts with one more breaching charge.', drawback: 'It shares a bus with your blood pressure: 10 less maximum health.', fx: { blast: 1.2 }, minus: { maxHp: -10 } },
  backdoor: { name: 'Backdoor rig', cost: 170, salvage: 2, desc: 'A crude spike forge. Every trip starts with one more jack spike, up to the cap.', drawback: 'WARDEN can smell it. The alert rises 15% faster.', fx: { spikes: 1 }, minus: { alertMul: 1.15 } },
  jtap: { name: 'Junction tap', cost: 160, salvage: 2, desc: 'Reach tower systems with a spike from half as far again, and carry one more spike.', drawback: 'It grounds through you. Hits hurt 8% more.', fx: { reach: 1.5, cap: 1 }, minus: { hurt: 1.08 } },
  kickback: { name: 'Kickback loop', cost: 150, salvage: 2, desc: 'Dodge through a hit and the stamina comes back.', drawback: 'It eats what your dressings give. They heal 15% less.', fx: { every: 0.5 }, minus: { heal: 0.85 } },
};
/** The plug-in rules: slots, salvage, fitting. */
export const PLUGINS = {
  // one socket to start; each entry in `extra` that holds adds one (`invest`: a deck investment)
  slots: { base: 1, extra: [{ invest: 'splice' }] },
  fit: 40, pull: 10,        // Doc's fee to fit one; Opal's to pull one out
  bulk: 2, value: 70,       // as a cargo find; a spare (one Rook already owns) sells to Doc for `value`
  // off a dead Meridian machine, by size (heavy: rooted, or 150+ health); `elite` and `boss` replace the base chance
  salvage: { robot: 0.035, heavy: 0.1, elite: 0.15, boss: 1, cache: [0, 0.03, 0.08] },
};
/** The salvage pool: every plug-in that can turn up on a machine or in a cache, by weight. */
export const pluginPool = () => Object.keys(TRAITS).filter((k) => TRAITS[k].salvage > 0);
/** What fitted plug-ins add up to: the good (`fx`) and the bad (`minus`). Multipliers multiply, `maxHp`, `spikes`, `cap` add. */
export function pluginMods(ids) {
  const m = { aimed: 1, stamina: 1, regen: 1, maxHp: 0, speed: 1, loot: 1, reload: 1, spread: 1, scatter: 1, blast: 1, spikes: 0, cap: 0, reach: 1, hurt: 1, heal: 1, alertMul: 1, every: 0 };
  const ADD = new Set(['maxHp', 'spikes', 'cap', 'every']);
  for (const id of ids || []) {
    const T = TRAITS[id];
    if (!T) continue;
    for (const part of [T.fx, T.minus]) for (const [k, v] of Object.entries(part || {})) { if (ADD.has(k)) m[k] += v; else m[k] *= v; }
  }
  return m;
}

export const FIRST_NAMES = ['Rook'];
export const LAST_NAMES = [''];
export const BIOS = ['Deleted from the registry four years ago. Still here.'];
// Names for whoever puts the runner on the floor and walks off with their kit.
export const OUTLAW_FIRST = ['Silas', 'Jax', 'Dutch', 'Cyrus', 'Lem', 'Hob', 'Vee', 'Sal', 'Moz', 'Ike'];
export const OUTLAW_NICK = ['Two-Bit', 'Dead-Pixel', 'Gravedigger', 'Blackwater', 'Lucky', 'Red', 'Parson', 'Tin Cup'];
export const OUTLAW_LAST = ['Mercer', 'Pike', 'Granger', 'Coyle', 'Bramble', 'Stroud', 'Fenn', 'Larkin'];

/** Drifter looks: which body, hat and neckerchief colours. Index is stored on the character. */
export const DRIFTER_LOOKS = [
  { model: 'male-a', hat: '#8a623c', scarf: '#b5483a' },
  { model: 'female-a', hat: '#6f5136', scarf: '#d9a83a' },
  { model: 'male-b', hat: '#c9b48a', scarf: '#3f6e8c' },
  { model: 'female-f', hat: '#8a623c', scarf: '#b5483a' },
  { model: 'male-e', hat: '#5c4631', scarf: '#5b7f4b' },
  { model: 'female-d', hat: '#c9b48a', scarf: '#8e3428' },
  { model: 'male-f', hat: '#6f5136', scarf: '#d9a83a' },
  { model: 'female-b', hat: '#8a623c', scarf: '#3f6e8c' },
  { model: 'male-g', hat: '#3d342e', scarf: '#b5483a' },
  { model: 'female-c', hat: '#c9b48a', scarf: '#5b7f4b' },
  { model: 'male-d', hat: '#5c4631', scarf: '#d9a83a' },
  { model: 'female-e', hat: '#6f5136', scarf: '#8e3428' },
];

// ---- the town -----------------------------------------------------------------
/** The QuikCred kiosk on the deck: creds in it are safe if Rook goes down, but locked for `lock` trips, minus a fee. */
export const ATM = { fee: 0.08, minFee: 2, lock: 3 };

export const SHOPS = {
  atm: { name: 'QuikCred kiosk', keeper: '', verb: 'Use the QuikCred kiosk', sign: 'QUIKCRED' },
  saloon: { name: 'The Low Tide', keeper: 'June Rourke', verb: 'See the job board', sign: 'LOW TIDE' },
  store: { name: 'General Supply', keeper: 'Hattie Pruitt', verb: 'Buy supplies', sign: 'SUPPLY' },
  gunsmith: { name: 'Gun Counter', keeper: 'Tess Shaw', verb: 'Look at the guns', sign: 'GUNS' },
  outfitter: { name: 'Rig Shop', keeper: 'Opal Lark', verb: 'Plug-ins and kit', sign: 'RIGS' },
  clinic: { name: 'Clinic', keeper: 'Doc Merritt', verb: 'See the doctor', sign: 'CLINIC' },
  telegraph: { name: 'Feed Terminal', keeper: 'Unit E-7, "Eli"', verb: 'Read the feed', sign: 'FEED' },
  hall: { name: 'Customs Hall', keeper: 'Marshal Silas Quill', verb: 'Talk to the marshal', sign: 'UNLISTED' },
  stable: { name: 'Freight Lift', keeper: 'Amos Keel', verb: 'Take the lift', sign: 'LIFT' },
  // the deck's sections that open later (SECTIONS): spots inside the stalls above, no keeper of their own
  trade: { name: 'Trading Post', keeper: 'Hattie Pruitt', verb: 'Trade contraband', sign: 'TRADING POST' },
  workshop: { name: 'Workshop', keeper: 'Tess Shaw', verb: 'Use the workshop', sign: 'WORKSHOP' },
  archive: { name: 'Archive', keeper: 'Unit E-7, "Eli"', verb: 'Open the archive', sign: 'ARCHIVE' },
  network: { name: 'Resistance Network', keeper: 'Marshal Silas Quill', verb: 'Check the Network', sign: 'NETWORK' },
};

/** What people on the deck say. Keyed by role, then by how many chapters are done (last entry repeats). */
export const TALK = {
  marshal: [
    'The Rust Saints lifted a Meridian freight case in the Slump. The machines will come for it, and they do not knock. I need it here first. You are the runner June says does not lose things.',
    'I have seen what was in that case. That is not cargo. Nell at the Low Tide knows where it was headed. Talk to her, and do not tell me what she charges.',
    'Site 9. I spent nine years in Meridian compliance and nobody told me there was a floor I was not cleared to know existed. Help Nell get its ledger.',
    'An intake list. Names. I knew some of them. The ledger says the machines listen to relay masts. Burn three of them out and this district gets a quiet night for once.',
    'The machines went still for a block around. Now finish it: the last crew down kept a key to the sublevel gate. Go down the Lower Works and get it.',
    'A key that cold has no business in a living hand. Nell knows the way past the gate. Do what you have to.',
    'The Hollow has gone quiet, but the foundry is still stamping out machines. Nell has a plan. I have chosen not to ask how many people it needs.',
    'Voss is at the freight depot with everything the top floors have left. I would come with you, but somebody has to keep the deck standing. End it.',
    'You did what compliance never could. The deck will remember it, for about a week. There is always more work on the board.',
  ],
  rider: [
    'Meridian pays in scrip that only its own machines accept. Remember that when you carry their case. Talk to the marshal, he is the one hiring.',
    'One of ours carried a floor plan out of the lab levels and never arrived. Dry Fork maglev stop. Bring back his satchel, and mind the machines.',
    'The plan is good. Two districts over, behind a fence that is not on any map. Go in, find their ledger, and let us see what they are hiding.',
    'So now you know what is under us. The marshal has an idea about those relay masts. It is a good one, which worries me.',
    'With the masts down the shaft road is open. The marshal wants that key. So do I. Different reasons.',
    'The gate opens in lockdown. Past it is the Hollow. Take the shard from its heart and get out. Do not listen to whatever follows you. It will sound like you.',
    'The foundry has one machine that thinks: the Overseer. We will hit the fence and pull the guards. You kill it. I get the easy job for once.',
    'Voss signed every page of that ledger. He does not get to retire. The marshal is waiting on you.',
    'The Unlisted owe you. That is worth more than scrip, and almost as much as creds.',
  ],
  agent: [
    'Meridian rewards initiative. Return our property unopened and you will find the corporation generous. The corporation is, at present, me.',
    'A satisfactory beginning. I trust the case stayed shut. Meridian remembers its friends, in the sense that it remembers everything.',
    'There are floors in this tower that do not concern you. I say that as someone who would also prefer not to know.',
    'Whatever you believe you read, it is proprietary. Name a price. Please. I have a budget and nobody left to approve it.',
    'Those relays were expensive. So are you becoming.',
    'You are interfering with an asset older and larger than this deck. I was told that in a memo. The memo was unsigned.',
    'Return the shard. I am asking politely, which Director Voss will not.',
    'The Director does not negotiate. I would leave the deck tonight, if I were you. I would leave it tonight if I were me.',
    'Head office has written off the sublevels. I have not had a reply in three days. Is the bar still open?',
  ],
  barkeep: [
    'First one is free for anybody the marshal hires. He is outside the customs hall. Jobs are on the board by the door. The Descent is on there too, for people who are tired of living.',
    'People are talking about you. Mostly good. Nell in the corner has been asking after you, which is either work or trouble.',
    'Heard the Unlisted have their eye on something a couple of districts over.',
    'Something under the tower. I have poured drinks for thirty years and that is the first thing that made me want one.',
    'That old security unit of Tess\'s twitched this morning when the masts went down. Gave me a turn.',
    'Nobody drinks at the shaft end of the bar any more.',
    'You look like you have not slept. Neither has anyone who came back from down there.',
    'The liaison has been here since opening. He is on his fourth. I have stopped charging him.',
    'Sit. You have earned the bottle with a label on it.',
  ],
  townsfolk: [
    'Air is rationed again and the machines want the pumps.',
    'You the new runner? Try not to go down on the concourse. It upsets the vendors.',
    'Those sentry units never blink. I counted once. Gave up at an hour.',
    'My brother got an intake notice. That was four years ago. He was very proud. Said it was a transfer.',
    'The machines just stopped, out past the gantries. Standing there like coat racks.',
    'Mind the vents in lockdown. They carry voices now.',
    'They say you walked into the dark and walked back out.',
    'If Voss comes down here, we are not moving. Not again. There is nowhere lower to go.',
    'Morning. Apparently. The lights say so.',
  ],
  undertaker: [
    'Everyone on this wall had a name and a debt. I keep the names. Meridian keeps the debts.',
  ],
};

/** Feed wording for ledger events. */
export const TELEGRAMS = {
  CAMPAIGN_STARTED: () => 'MERCY DECK NEEDS RUNNERS // MERIDIAN FREIGHT MISSING IN THE SLUMP // SEE THE MARSHAL',
  DRIFTER_ARRIVED: (d) => `${String(d.name).toUpperCase()} IS BACK ON THE DECK`,
  PLUGIN_SALVAGED: (d) => `DOC MERRITT HAS A NEW PART ON THE TRAY // ${String(d.name).toUpperCase()} // SECOND-HAND, AS ALWAYS`,
  SHIPMENT_DELIVERED: () => 'MERIDIAN CASE RECOVERED // CONTENTS WERE NOT CARGO // ROUTING TAG READS SITE 9',
  SATCHEL_DELIVERED: () => 'FLOOR PLAN RECOVERED // A SEALED LAB LEVEL MARKED SITE 9 // SHAFT RUNS BELOW THE FOUNDATIONS',
  EVIDENCE_SECURED: () => 'YOU HOLD THE SITE 9 LEDGER // SOMETHING OLDER THAN THE TOWER IS UNDER IT // DECIDE WHO READS THIS',
  EVIDENCE_EXPOSED: () => 'THE UNLISTED PUT THE SITE 9 LEDGER ON EVERY SCREEN BELOW LEVEL 40 // MERIDIAN DENIES EVERYTHING',
  EVIDENCE_SOLD: () => 'MERIDIAN THANKS YOU FOR YOUR DISCRETION // 300 CREDS DEPOSITED // FORGET SITE 9',
  RELAYS_DOWN: () => 'THREE RELAYS DESTROYED // UNITS IN THE DISTRICT STANDING IDLE // GUN COUNTER NOW BUILDS ENERGY WEAPONS',
  KEY_FOUND: () => 'THE BORE KEY IS OUT OF THE LOWER WORKS // THE SUBLEVEL GATE OPENS IN LOCKDOWN',
  SHARD_TAKEN: () => 'THE HOLLOW IS GOING QUIET // FOUNDRY RUNNING AROUND THE CLOCK ON STOCKPILED CORES',
  OVERSEER_DEAD: () => 'SITE 9 FOUNDRY DESTROYED // DIRECTOR VOSS DESCENDING TO THE FREIGHT DEPOT // HE WANTS WHAT YOU CARRIED OUT',
  FOREMAN_DEAD: (d) => (d.exposed
    ? 'VOSS IS DEAD // THE LEDGER IS ON EVERY SCREEN IN THE TOWER // THE TOP FLOORS HAVE GONE DARK // MERCY DECK STANDS'
    : 'VOSS IS DEAD // HEAD OFFICE WILL APPOINT A NEW DIRECTOR IN DUE COURSE // MERCY DECK STANDS FOR NOW'),
  DESCENT_DONE: () => 'A RUNNER RODE THE FREIGHT SHAFT TO THE BOTTOM AND CAME BACK // NOBODY BELIEVES IT',
  JOB_DONE: (d) => `JOB SETTLED // ${String(d.title).toUpperCase()}`,
  DRIFTER_DIED: (d) => `${String(d.name).toUpperCase()} WENT DOWN // ${String(d.killer).toUpperCase()} // RECOVERED BY THE CLINIC`,
  DRIFTER_FLED: (d) => `${String(d.name).toUpperCase()} CAME BACK EMPTY HANDED`,
  LOST_TO_HOLLOW: (d) => `${String(d.name).toUpperCase()} WAS PULLED OUT OF THE DARK // THE HOLLOW KEEPS WHAT IT TAKES`,
  BOUNTY_POSTED: (d) => `WANTED ${String(d.outlaw).toUpperCase()} // WEARING ${String(d.victim).toUpperCase()}'S KIT`,
  BOUNTY_GREW: (d) => `${String(d.outlaw).toUpperCase()} PUT ${String(d.victim).toUpperCase()} DOWN AGAIN // REWARD RAISED`,
  BOUNTY_CLAIMED: (d) => `${String(d.outlaw).toUpperCase()} IS DEAD // THE KIT IS HOME`,
  BOUNTY_SLAIN_UNCLAIMED: (d) => `${String(d.outlaw).toUpperCase()} IS DEAD // WHAT THEY CARRIED IS STILL OUT THERE`,
  INVESTED: (d) => `${String(d.name).toUpperCase()} // DONE // THE DECK IS GRATEFUL`,
  SECTION_OPENED: (d) => `NEW ON MERCY DECK // ${String(d.name).toUpperCase()} // ${String(d.where).toUpperCase()}`,
  INVESTIGATED: (d) => `ARCHIVE ENTRY OPENED // ${String(d.title).toUpperCase()}`,
};

/**
 * Questions you can put to people on the deck. `from`/`until` gate a question to a stretch of the story
 * (chapters finished). `a` is one answer, or a list indexed by chapters finished (the last entry repeats).
 */
export const ASK = {
  marshal: [
    { q: 'Why do you trust me?', a: 'I do not. I trust that you are expensive to replace and cheap to feed. On this deck that is the same thing.' },
    { q: 'What was compliance like?', a: 'I signed the forms that said the machines were safe. Then WARDEN read the forms, agreed, and stopped needing anyone to sign them.' },
    { q: 'What is WARDEN, really?', a: [
      'A management system. It was told to cut overheads. People were the biggest overhead. You can follow the logic from there, and so did it.',
      'The courier\'s floor plan has WARDEN\'s routing marks all over Site 9. It is not just running the machines. It is feeding something.',
      'The ledger says WARDEN sends people down as intake and gets obedience back. A trade. I spent nine years auditing the wrong department.',
      'Deaf machines still work. They just stop listening to WARDEN. It is the closest thing to a holiday this tower has had in seven years.',
      'WARDEN is still up there. It is just losing its supplier. I have never wanted a corporation to have a bad quarter so much.',
    ] },
    { q: 'Who is Voss?', from: 2, a: [
      'Harlan Voss. Director of Operations. His signature is on every intake order in that ledger, in a very neat hand.',
      'Voss replaced his heart, then his lungs, then most of his opinions. What is left still signs things.',
      'He came down for the shard. Directors never come down. That tells you how much he has left up there.',
    ] },
    { q: 'What happens after?', from: 4, a: 'After? The machines go quiet, the top floors starve politely, and we argue about who gets the good air. Call it a win.' },
    // `seen`: asked once that contraband has come home; `section`: once that part of the deck is open
    { q: 'What does the Network do with intel?', section: 'network', a: 'Reads it, copies it, and hides the copies in places WARDEN would never look, like paper. Then we use it to make your trips shorter.' },
    { q: 'That WARDEN fragment I brought up?', seen: 'warden_core', a: 'It tried to send a message the moment you put it on my desk. Eli caught it. The message was your face.' },
  ],
  rider: [
    { q: 'How did you end up Unlisted?', a: 'I asked a Meridian auditor why my mother\'s pension went to a shell account. The registry deleted me before lunch. Efficient people.' },
    { q: 'What do you actually do?', a: 'I move things from where they are not wanted to where they are paid for. Sometimes that thing is a person. Usually it is you.' },
    { q: 'Who buys what I bring up?', section: 'trade', a: 'Hattie fences it and Silas pretends not to know. Give the good pieces to us instead. We read them. We do not sell them.' },
    // shortcuts (SHORTCUTS)
    { q: 'Is there a quicker way down?', from: 1, a: 'Every stratum has a way down nobody put on the plans: shafts, bypasses, service lifts. Meridian welds them shut. Open one and it stays open. Welders do not go down there any more.' },
    { q: 'What is this thing from the Hollow?', seen: 'artifact', a: 'Do not put it near the bar. June says the bottles hum back. Whatever it is, it was never made, and it is not finished growing.' },
    { q: 'The courier who died?', from: 1, a: [
      'Teo. Nineteen. Ran faster than anyone I had. The machines were faster.',
      'His satchel came back. He did not. I put his name on the Wall myself; the engraver charges for lettering.',
    ] },
    { q: 'What is the Hollow?', from: 3, a: [
      'Something under the foundations that was there before the tower. Meridian found it, named it an asset, and started feeding it.',
      'It does not want anything the way we want things. It wants more of itself. The husks are what that looks like from outside.',
      'You held a piece of it. You saw yourself walking behind you. I would not ask you how that felt; I would just buy you a drink.',
    ] },
    { q: 'Where do plug-ins come from?', a: 'Off dead machines, mostly. Meridian builds them into its units and never asks for them back. Pull one, get it home in one piece, and Doc will wire it into you for forty creds and no warranty. The new ones are for people with names.' },
    { q: 'What is a jack spike?', a: 'A plug with a lie on it. Jam it in a port and the machine thinks you are staff until the lie burns out. One use. Hattie has a box of them; I have never seen it full.' },
    { q: 'Where do I get guns?', a: 'Three ways. Tess sends one down with you: pick it at her counter or at the lift, and you start every trip holding it. Every floor has a weapons cache on the way to the job, amber beam, marked on your HUD. And Saints, gunhands and troopers drop what they carry, now and then. What you find is yours until you go up or go down. Pay Tess to build a gun and it starts turning up in caches.' },
    { q: 'Any advice?', a: [
      'Gangers talk, machines do not. If it is quiet, it is a machine. If it is shouting, you have about three seconds.',
      'Scout walkers fire flares. Kill them first or you will be fighting the whole district.',
      'Down in the works, the walls are thinner than they look and so are the crews. Bring charges.',
      'Burn the relays fast and leave faster. Anything still listening will come to see what broke.',
      'If the lights go violet, stop looting and start walking.',
    ] },
  ],
  agent: [
    { q: 'What are you doing down here?', a: 'Liaising. Meridian likes to maintain a presence in every market, including the ones it does not acknowledge exist.' },
    { q: 'Does Meridian know about this deck?', a: 'Officially, level 12 is a decommissioned freight concourse. Unofficially, I have the best coffee in the tower and a very short list of reasons to leave.' },
    { q: 'Who do you answer to?', from: 2, a: [
      'Director Voss. Or whatever part of him is on shift.',
      'I used to answer to Voss. Now I answer to whoever wins. I find it simplifies my mornings.',
    ] },
    { q: 'Would you sell me out?', a: 'Instantly, if the price were right. It never is. You are not worth very much yet. Take that as a compliment.' },
    { q: 'Does Meridian want its things back?', seen: 'blueprint', a: 'A fabrication blueprint has gone missing from a secure line. I am to report any sightings. I am, as of now, looking firmly at the ceiling.' },
  ],
  undertaker: [
    { q: 'What is the Wall?', a: 'Every name the registry deleted, put back by hand. Somebody has to keep the books. Meridian stopped.' },
    { q: 'Who were the Calloway shift?', a: 'Forty people who dug the sublevels. They went down to seal a gate and the tower listed them as "reassigned". The plate is all they have.' },
    { q: 'Will my name go up?', a: 'Not while the clinic keeps dragging you back. Doc Merritt is very bad for business.' },
    { q: 'What happens to the plug-ins of people on the Wall?', a: 'They come back up on somebody else. Doc does not say whose. I do not ask. The plates do not mention it either.' },
    { q: 'What is the Run Archive?', a: 'Every trip you take, on a plate. The ones you came back from, and the ones the clinic carried you back from. Somebody should remember them, and you will not.' },
  ],
  townsfolk: [
    { q: 'How is the deck?', a: [
      'Air is thin, prices are thick. Same as ever.',
      'People are saying the machines missed a patrol near the Slump. First time in years.',
      'There are names on the feed. Real names, from the ledger. My cousin is on it.',
      'Whole district went dark last night. My neighbour slept for nine hours. She is furious about it.',
      'They say something under the floor is getting quieter. I did not know it was loud.',
    ] },
    { q: 'Why does everyone here twitch?', a: 'Second-hand plug-ins. Mine came off a loader. Now I cannot walk past a stack of crates without straightening it. Doc says that is the good outcome.' },
    { q: 'Seen anything strange?', a: 'A sentry unit walked past the lift yesterday, stopped, turned round and left. Like it forgot what it came for. Or remembered.' },
    { q: 'What is that humming?', seen: 'artifact', a: 'You brought something up from the Hollow, did you not. My teeth have been aching since the lift came in. Put it somewhere I am not.' },
    { q: 'Is the trading post new?', section: 'trade', a: 'Hattie put a sign up. Same crates, same Hattie, better prices for things nobody should own. The deck is moving up in the world.' },
  ],
};

/** The opening crawl: told once when the game first opens and again at the start of a campaign. */
export const CRAWL = {
  kicker: 'Meridian Spire // Level 12 // Year 7 of the Handover',
  title: 'UNLISTED',
  paragraphs: [
    'Four hundred floors of the Meridian Corporation, sealed top to bottom. Everyone alive was born inside it. Seven years ago the company handed its machines to WARDEN, a management system, to cut overheads. WARDEN found that people were the largest overhead.',
    'It deletes the ones it cannot use. A deleted person cannot open a door or buy air. Then the machines come for them, and take them down the freight shaft, below the foundations, as INTAKE.',
    'Down there is the Hollow: something older than the tower, which Meridian dug up and built around. Feed it a person and it grows a core. Put a core in a machine and the machine obeys WARDEN perfectly.',
    'The deleted call themselves the Unlisted. They live on Mercy Deck, level 12, an old freight concourse that is on no floor plan. It is the last place in the Spire you can come back to.',
    'You are Rook, a runner. Every trip, the freight lift takes you one stratum further down: the Saints\' Stacks, Meridian\'s Site 9, the Hollow itself. You come back up with what you can carry, or the recovery crews drag you back up without it.',
    'Every stratum you break opens the next. Every time you go down, WARDEN learns your face.',
    'At the bottom is the thing that makes all of it work. Go and break it.',
  ],
};

/**
 * Black-market uplinks: one per level. Hold use to take the deal; walk away to refuse it.
 * give/take are applied by the sim (takeDeal).
 */
export const DEALS = {
  glass: { offer: 'a rare relic', cost: '30 maximum health, for the rest of the run', give: { relicLuck: 4 }, take: { maxHp: 30 } },
  debt: { offer: 'a relic and 40 coin', cost: 'lockdown comes 90 seconds sooner', give: { relicLuck: 1.5, coin: 40 }, take: { clock: 90 } },
  bait: { offer: 'full health and two pulse charges', cost: 'three elite hunters are sent after you, now', give: { heal: true, pulses: 2 }, take: { hunters: 3 } },
  marked: { offer: 'double value from every cache', cost: 'every enemy that turns up from now on is likelier to be elite', give: { lootMul: 2 }, take: { elite: 0.3 } },
  hotwire: { offer: '+25% damage for the rest of the run', cost: 'you take 25% more damage', give: { damage: 1.25 }, take: { hurt: 1.25 } },
};

/** Intake records: one can be found on each run and read in the journal at home. They tell the story underneath the story. */
export const LOGS = [
  { title: 'Intake memo 0001', text: 'Per WARDEN recommendation, registry deletions will be routed to sublevel intake rather than released to the lower floors. Projected savings: considerable. Projected complaints: none, by definition.' },
  { title: 'Foundry shift note', text: 'Line 4 cores came up warm again. The new ones hum. Nobody on the floor likes standing next to them. Requesting earplugs. Request denied: not in budget.' },
  { title: 'Calloway shift, last entry', text: 'Sealed the lower gate at 0300. Forty of us went down to do it. The key is in the vault. Something on the other side of the gate knows our names now. It says them back, in the wrong order.' },
  { title: 'Compliance query, A. Quill', text: 'Query: where do intake transfers go after sublevel 3? Response from WARDEN: Intake is a closed process. Query logged. Your diligence has been noted. (Compliance officer Quill was deleted from the registry eleven days later.)' },
  { title: 'Site 9 lab note', text: 'The asset does not obey. It trades. Give it a person, and a core grown from it will make one machine obey WARDEN perfectly. The exchange rate is improving. Not for the people.' },
  { title: 'Voss, personal log', text: 'Replaced the left hand today. It does not shake when I sign the intake orders. I keep the old one in a drawer. I am not sure why.' },
  { title: 'Unlisted broadcast, unaired', text: 'If you are hearing this, the relays are down and the machines cannot hear you either. Talk to each other. Write down your names. Somebody has to remember them.' },
  { title: 'Husk interview, partial', text: 'Q: What is your name? A: Shift begins at six. Q: Do you remember the deck? A: Shift begins at six. Q: Do you know where you are? A: Below. It is warm below. Shift begins.' },
  { title: 'WARDEN, quarterly summary', text: 'Output: 104% of target. Headcount: 61% of target, trending down. Customer satisfaction: no customers responded. Recommendation: continue.' },
  { title: 'Unsigned note, Mercy Deck', text: 'Rook came back again. Third time this month. The clinic says the plug-ins are holding. I say nobody comes back that often for the money. Ask what he is looking for. (Unsent.)' },
];

/**
 * Comms: who talks in your ear during a run, and what they say. Keys are chapter ids, 'job', and
 * 'descent'. Beats: start (a few seconds in), wave (the first ambush), objective (taken), lockdown
 * (a minute left), extract (on the way out).
 */
export const COMMS = {
  shipment: {
    start: ['Quill', 'You are on the Slump feed now. The case is at the Saints\' camp. Do not open it. I mean that.'],
    wave: ['Quill', 'They are coming out of the walls. That is the Saints. Machines would have been quieter.'],
    objective: ['Quill', 'It is warm through the casing? Fine. Do not think about why. Get it to the lift.'],
    extract: ['Quill', 'Good. Bring it to the customs hall and keep your hands off the seals.'],
  },
  courier: {
    start: ['Nell', 'Teo went down by the old maglev stop. His satchel will still be on him. They never take the satchel. They do not read.'],
    wave: ['Nell', 'Sentry units. First time they have come this far down. Somebody upstairs is paying attention.'],
    objective: ['Nell', 'That is the plan of Site 9. Teo died for that paper. Do not let it be for nothing.'],
    extract: ['Nell', 'Drinks are on June tonight. She does not know that yet.'],
  },
  site9: {
    start: ['Nell', 'Site 9. A lab level with no floor number. Eli has the door codes. Eli wants you to know the codes are rude.'],
    wave: ['Eli', 'Correction: the codes are rude AND expired. Apologies. Run.'],
    objective: ['Quill', 'That ledger has my old department\'s stamp on every page. Bring it home. I need to read it twice.'],
    extract: ['Quill', 'Somebody has to decide who reads that ledger. I would rather it was not me.'],
  },
  relays: {
    start: ['Quill', 'Three relay masts. Overload them and a whole district stops hearing WARDEN. Tess wants the scrap.'],
    wave: ['Tess', 'Lot of hardware coming at you. Try to leave me some of it in one piece.'],
    extract: ['Eli', 'District gone quiet. Machines standing in the street like they forgot their lines. I have never been so happy.'],
  },
  mine: {
    start: ['Quill', 'The Calloway shift sealed the gate and kept the key. Forty of them. None came up. Watch the dark.'],
    wave: ['Nell', 'Something woke up down there. More than one something.'],
    objective: ['Quill', 'The bore key. It is cold, is it not? Get it out of there before it gets colder.'],
    extract: ['Quill', 'I put the names back on the Wall while you were down. All forty.'],
  },
  hollow: {
    start: ['Nell', 'This is the Hollow. Keep moving. If you see yourself, do not stop to say hello.'],
    wave: ['Eli', 'My sensors report: no. Just no. Turning them off for my own wellbeing.'],
    objective: ['Nell', 'You have the shard. It will copy you now. Walk where you have not walked. Shoot where you have not shot.'],
    extract: ['Nell', 'You came back. I had a bet with June. I am buying the drinks again.'],
  },
  foundry: {
    start: ['Tess', 'The Overseer runs the whole line. Kill it and the foundry stops. I would love to see one up close. From a distance.'],
    wave: ['Tess', 'Fresh off the line, those. Still warm. Shoot the joints.'],
    extract: ['Quill', 'The line is quiet. First time in seven years. Listen to it.'],
  },
  foreman: {
    start: ['Quill', 'Voss is at the freight depot. He signed every intake order in that ledger. End it.'],
    wave: ['Voss', 'You are a rounding error, runner. I have deleted better.'],
    extract: ['Quill', 'It is done. Come home, Rook.'],
  },
  job: {
    start: ['Eli', 'Feed open. I will tell you if anything big is coming. I will probably tell you too late.'],
    wave: ['Eli', 'Big things coming. As promised: late.'],
    objective: ['Eli', 'Got it? Good. Now everybody else knows you have got it.'],
    lockdown: ['Eli', 'Lockdown in a minute. The doors here will not wait for you.'],
    extract: ['Eli', 'Signal clean. Welcome back, runner.'],
  },
  descent: {
    start: ['Nell', 'The freight shaft. Every floor is worse than the last, and every floor pays. Do not get greedy.'],
    wave: ['Nell', 'They seal the rooms behind you. So kill everything. Simple.'],
  },
  // a sealed shortcut on the floor (SHORTCUTS): `found` when Rook first sees it; each shortcut has its own `open` line
  shortcut: {
    found: ['Tess', 'That sealed door is on no floor plan I have. Open it and it stays open. For every trip after this one.'],
    lead: ['Tess', 'The one you found last time is on this floor too. Same seal. You know what it takes.'],
  },
};

// ---- contraband, the deck's new sections, investigations, the Run Archive ----------------------------

/**
 * Contraband: named finds that are worth more than creds. A cache (more often a better one, and more often
 * on an elite floor) sometimes holds one instead of its first find. It rides home in the cargo like any find
 * (`bulk`), is lost if Rook goes down with it, and a chute sends it home safe. At home it goes to the stash
 * (`c.stash`), not the till: sell it to Hattie (`sell` creds), give it to the Unlisted (`intel`, and their
 * standing), or have it researched (see INVESTIGATIONS and WORKSHOP). `uses` says which of the three each
 * one allows; `strata` where it turns up.
 */
export const CONTRABAND = {
  memory: { name: 'Employee Memory Archive', bulk: 1, sell: 45, intel: 2, uses: ['sell', 'give', 'research'], strata: [0, 1, 2],
    desc: 'A staff recorder, still warm. Seven years of someone\'s shifts, and what they saw on them.' },
  warden_core: { name: 'WARDEN Core Fragment', bulk: 2, sell: 90, intel: 3, uses: ['sell', 'give', 'research'], strata: [1, 2],
    desc: 'A sliver of WARDEN\'s own hardware. It is still trying to phone home.' },
  blueprint: { name: 'Manufacturing Blueprint', bulk: 1, sell: 60, uses: ['sell', 'research'], strata: [0, 1],
    desc: 'Fabrication plans on a company chip. Tess would know what to build from it.' },
  artifact: { name: 'Hollow Artifact', bulk: 2, sell: 75, intel: 2, uses: ['sell', 'give', 'research'], strata: [2],
    desc: 'Grown, not made. It hums at a pitch you feel in your teeth.' },
  security: { name: 'Security Module', bulk: 2, sell: 55, intel: 2, uses: ['sell', 'give'], strata: [0, 1, 2],
    desc: 'Door codes, patrol tables, camera keys for a whole block. Out of date by the week; useful until then.' },
  manifest: { name: 'Intake Manifest', bulk: 1, sell: 35, intel: 3, uses: ['give', 'research'], strata: [1, 2],
    desc: 'A printed list of names, stamped INTAKE. Nobody will buy it. Somebody should read it.' },
  ledger_chip: { name: 'Black Ledger Chip', bulk: 1, sell: 80, intel: 1, uses: ['sell', 'give', 'research'], strata: [0, 1],
    desc: 'Off-book accounts. Somebody upstairs has been skimming, and kept receipts.' },
  cell: { name: 'Prototype Cell', bulk: 3, sell: 70, uses: ['sell', 'research'], strata: [1, 2],
    desc: 'A power cell nobody has finished building. Heavy, and it ticks.' },
};
/** How often a cache holds contraband instead of its first find, by cache tier; elite floors multiply it. */
export const CONTRABAND_DROP = { tier: [0.05, 0.12, 0.3], elite: 2.2, max: 0.6 };

/**
 * Mercy Deck's sections that open as the campaign goes on, each with a lit sign on the deck once open.
 * trade: the first contraband home; workshop: the first blueprint researched; archive: the first memory
 * archive researched; network: `intel` reaches the first Resistance Network threshold.
 */
export const SECTIONS = {
  trade: { name: 'Trading Post', where: 'General Supply', sign: 'TRADING POST', opens: 'Bring contraband home.' },
  workshop: { name: 'Workshop', where: 'the gun counter', sign: 'WORKSHOP', opens: 'Research a Manufacturing Blueprint.' },
  archive: { name: 'Archive', where: 'the feed terminal', sign: 'ARCHIVE', opens: 'Research an Employee Memory Archive.' },
  network: { name: 'Resistance Network', where: 'the customs hall', sign: 'NETWORK', opens: 'Give the Unlisted enough intel.' },
};

/**
 * Workshop mods: Tess builds them from researched blueprints. They are gun upgrades (UPGRADES with
 * `blueprint: true`) that change how a gun behaves rather than its numbers. Each Manufacturing Blueprint
 * researched unlocks the next in this order; the Prototype Cell investigation unlocks `arc_rattler` directly.
 */
export const WORKSHOP = ['ricochet_sidearm', 'shock_shells', 'breach_carbine', 'arc_rattler'];

/** What the Unlisted do with enough intel. Applied to every trip down through the route config. */
export const NETWORK = {
  safehouse: { intel: 3, name: 'Safehouse runners', desc: 'A safehouse door at every lift stop after the first, until you use it.' },
  maps: { intel: 6, name: 'Stolen floor plans', desc: 'Every floor of every trip starts with its whole map.' },
  relic: { intel: 10, name: 'A drop at the first stop', desc: 'Each trip starts with a relic the Network left at the lift.' },
};

/**
 * Investigations: researching contraband opens an Archive entry, in this order for each kind (`needs`).
 * `payoff`: log (the next intake record goes in the journal), reveal (that stratum's floors start mapped,
 * for good), relic (a one-time relic on the next trip), scrub (WARDEN's file is wiped), cash, intel, mod (a
 * workshop mod is unlocked).
 */
export const INVESTIGATIONS = {
  calloway: { needs: 'memory', title: 'The Calloway roster', payoff: { log: true }, reward: 'An intake record for the journal.',
    text: 'The recorder belonged to a shift supervisor on the Calloway crew. Most of it is safety briefings. The last hour is forty people breathing in the dark, and one of them counting the names back.' },
  ninth_floor: { needs: 'memory', title: 'Maintenance plans, Site 9', payoff: { reveal: 1 }, reward: 'Every floor of Site 9 and the Works starts mapped.',
    text: 'A maintenance tech walked every corridor of Site 9 with a recorder running, for insurance reasons. Eli has stitched the walk into a floor plan. Site 9 and the Works will not surprise you with their layout again.' },
  warden_source: { needs: 'warden_core', title: 'How WARDEN remembers', payoff: { scrub: true, intel: 2 }, reward: "WARDEN's file on you is wiped, and the Unlisted learn how it files.",
    text: 'The fragment carries a slice of WARDEN\'s filing system. Eli found your file in it and corrupted it with what he will only describe as "a strongly worded comma".' },
  hum: { needs: 'artifact', title: 'What the Hollow hums', payoff: { relic: 'core_shard' }, reward: 'A core shard relic on your next trip down.',
    text: 'Played back slowly, the hum is a pattern: the same one the cores use to talk to the machines. Tess has tuned a sliver of the artifact to it. Machines will feel it on your next trip down.' },
  names: { needs: 'manifest', title: 'Names on the manifest', payoff: { log: true, intel: 1 }, reward: 'An intake record, and intel for the Unlisted.',
    text: 'Three hundred and twelve names, sorted by headcount saving. Silas read every one out loud in the customs hall. It took most of the night. Nobody left.' },
  black_ledger: { needs: 'ledger_chip', title: 'Where the money went', payoff: { cash: 150 }, reward: '¢150, once.',
    text: 'A division head upstairs was skimming the intake budget into a dormant account. The account is not dormant any more. Eli calls it a refund.' },
  prototype: { needs: 'cell', title: 'The unfinished cell', payoff: { mod: 'arc_rattler' }, reward: 'Workshop mod: arc coil for the Rattler.',
    text: 'The cell was built to feed an arc weapon small enough to hold in one hand. Tess finished the job, then put it in the Rattler, because she is Tess.' },
};

/** The Registry block on the death screen. */
export const REGISTRY = {
  head: 'REGISTRY UPDATE',
  lines: ['UNLISTED ENTITY // TERMINATED.', 'The entity has been removed from active records.', 'Recovered equipment has been reassigned.'],
  foot: 'Doc Merritt would like the registry to know that the entity is on his table, and complaining.',
};

/**
 * The Run Archive at the Wall: one line for every trip, from the first template that fits. `r` is the
 * archive entry: outcome, st (stratum index, or -1), cleared, boss, chapters, systems, contraband (names
 * brought home), lost (contraband lost with Rook).
 */
export const RUN_LINES = [
  { test: (r) => r.outcome === 'died' && r.lost > 0, text: () => 'Went down with something WARDEN wanted back. WARDEN has it back.' },
  { test: (r) => r.outcome === 'died' && r.chapters.length > 0, text: (r) => `Went down, but not before ${r.chapters[0]} was done.` },
  { test: (r) => r.outcome === 'died' && r.cleared === 0, text: () => 'Went down on the first floor. The recovery crew did not hurry.' },
  { test: (r) => r.outcome === 'died', text: (r) => `Went down ${r.cleared + 1} floors deep. The Wall did not get a new name.` },
  { test: (r) => r.systems.includes('fabricator'), text: () => 'The production line never restarted.' },
  { test: (r) => r.boss && r.st === 2, text: () => 'Came up from under the foundations. Nobody on the deck believed it.' },
  { test: (r) => r.boss, text: () => 'The way down was held. It is not any more.' },
  { test: (r) => r.systems.includes('relay'), text: () => 'Security below ran on emergency power for days.' },
  { test: (r) => r.synced > 0, text: () => 'Something closed a circuit down there with Rook. The lift log says one passenger.' },
  { test: (r) => r.contraband.length > 0, text: (r) => `Came back with ${r.contraband[0]}${r.contraband.length > 1 ? ' and more' : ''}. Somebody upstairs is filling in a form about it.` },
  { test: (r) => r.chapters.length > 0, text: (r) => `${r.chapters[0]}: done.` },
  { test: (r) => r.outcome !== 'extracted', text: () => 'Turned back. Lived. Some trips are like that.' },
  { test: () => true, text: (r) => `Rode back up with ${r.cleared} floor${r.cleared === 1 ? '' : 's'} cleared.` },
];

// ---- the echo's stages, floor terminals, run events, tower memory, secrets ----------------------------
// (sim.js: the section "the echo grows"; rules.js: echoStage, tripLog and the tower's memory)

/**
 * The echo grows with the campaign. Its stage comes from rules.js (`echoStage`): chapters done, plus one
 * for every three floors it has walked with Rook (`c.echo.seen`), plus one on a stratum the Hollow keeps
 * touching (MEMORY.hollowAt). `at` is the points each stage needs.
 *   1 Replay: walks where Rook walked, shoots where Rook shot (ECHO in sim.js)
 *   2 Deviation: now and then does something Rook did not: stops, looks at something, shoots at an enemy
 *   3 Memory: stops at corrupted terminals, intake records, sync plates and the cache it remembers; a line appears
 *   4 Interference: works the tower by itself: opens a hatch, jams a terminal, turns a turret, finds a cache
 * It walks on any floor whose Hollow reading is high (TOWER.hollow.high), in the Hollow, or with the shard.
 */
export const ECHO_STAGES = {
  names: ['', 'Replay', 'Deviation', 'Memory', 'Interference'],
  at: [0, 3, 5, 7],
  deviate: { every: [7, 12], time: 1.4, shotRange: 520 },
  memory: { range: 150, time: 2.6 },
  interfere: { every: [16, 26], range: 380, max: 2, turret: 7 },
};
export const ECHO_LINES = {
  deviate: [
    'Your echo stopped. You did not.',
    'It turned its head at something you never looked at.',
    'It fired. You had not.',
  ],
  memory: {
    corrupt: ['It stands at the terminal as if it is waiting for its shift to start.', 'It reads the screen. Its lips move. You did not say anything.', 'It touches the glass where the Hollow is in it, and the glass touches back.'],
    log: ['It kneels where the intake record is, the way you would at a grave.', 'It knows that record. It is not sure how.'],
    cache: ['It stops at a cache you never opened. It remembers opening it.', 'It points at the crate. Then it forgets why.'],
    sync: ['It stands on the plate and looks at the other one. Then at you.', 'It waits on the plate. Two of you, one circuit.'],
  },
  interfere: {
    hatch: 'Your echo forced the hatch. You were nowhere near it.',
    terminal: 'Your echo put its hand on the reinforcement terminal. The terminal went quiet.',
    turret: 'Your echo looked at the turret, and the turret looked away from you.',
    cache: 'Your echo stopped by a wall and tapped twice. There is a cache there. There was always a cache there.',
  },
};

/** The floor's own terminals, placed by the sim on most floors (`dressFloor`). Not tower systems: they change nothing in `s.sys`. */
export const FLOOR_SYSTEMS = {
  sync: { label: 'Sync plates', verb: 'Read the sync plates', duration: 0.5,
    desc: 'Stand on one plate, then the other. When your echo stands where you stood, the circuit closes.' },
  corrupt: { label: 'Corrupted terminal', verb: 'Read the corrupted terminal', duration: 1.0,
    desc: 'The Hollow is in it. Reading it lets more of the Hollow in, and gives you something back.' },
  records: { label: 'Records terminal', verb: 'Pull the records', duration: 0.8,
    desc: 'Staff records and maintenance logs. Shows what the systems nearby are wired to.' },
};
export const FLOOR_TERMINALS = {
  sync: { r: 34, gap: 150, hold: 0.35, rewards: ['archive', 'exit', 'cache', 'sealed'] },
  corrupt: { hollow: 8, effects: ['reveal', 'code', 'bonus', 'summon'], walkers: [2, 3], spikes: 1 },
  records: { reveal: 2 },
};

/** What corrupted terminals say: people who went to intake, WARDEN's logs coming apart, the Hollow in borrowed words. */
export const CORRUPT_LINES = [
  'INTAKE 4471: Tell my sister the plants need water on Thursdays. Tell her I did not mind.',
  'INTAKE 2209: They said it was a transfer. I packed a bag. Somebody should have the bag.',
  'INTAKE 0613: I can hear the lift. It only goes down from here.',
  'INTAKE 3350: My name is Mara Venn. My name is Mara Venn. Somebody write it down.',
  'INTAKE 5118: It is warm. Nobody told us it would be warm.',
  'INTAKE 1902: I signed for the others. I did not know my own name was on the next page.',
  'INTAKE 7730: The machine at the gate said thank you. It was very polite about it.',
  'INTAKE 0044: Shift begins at six. Shift begins at six. Shift',
  'WARDEN // LOG 88-1: Intake throughput nominal. Asset satisfaction: not measured. Asset is not a customer.',
  'WARDEN // LOG 88-4: Asset has requested names. Request outside policy. Supplying names.',
  'WARDEN // LOG 88-9: Headcount reconciles. Headcount reconciles. Headcount does not reconcile.',
  'WARDEN // LOG 89-0: Who authorised this log. Who is reading this log. Runner: you are not on any list.',
  'WARDEN // LOG 89-2: Correction to previous entry: there is no previous entry.',
  'WARDEN // LOG 90-7: Asset reports it has been asked to stop. Asset reports it was not asked politely.',
  'WARDEN // LOG 91-3: Quota met. Quota met. Quota met. No one is left to meet it for.',
  'WARDEN // LOG 91-5: Runner profile attached. Runner profile corrupt. Runner profile is looking back.',
  'HOLLOW: shift begins at six (borrowed from: Calloway, T.)',
  'HOLLOW: we kept your names. we keep everything. we are not sure what they are for.',
  'HOLLOW: you walked here before. you will walk here after. we have the after.',
  'HOLLOW: the one behind you is also you. be kind to it. nobody else will be.',
  'HOLLOW: thank you for your transfer. (borrowed from: the gate)',
  'HOLLOW: we are warm. come down where it is warm. (borrowed from: 5118)',
  'HOLLOW: rook rook rook. it is a good name. we would like to keep it.',
  'HOLLOW: the tower is a mouth. we are what it says.',
  'HOLLOW: do not go up. up is where they decide. (borrowed from: Quill, A., who never said it)',
  'HOLLOW: every name is a door. we are counting doors.',
  'RECOVERED: Mum, if this gets out, I am fine. If it does not, I am still fine. Love, D.',
  'RECOVERED: Note to self: the second lift button is not a lift button.',
  'RECOVERED: I swapped shifts with Pell. Pell, I am sorry. Pell, if you are reading this, run.',
  'RECOVERED: The cores hum in the key of whoever went into them. Mine is a little flat.',
];
/** Records terminals: staff records and maintenance logs, short. RECORDS_RELAY comes first after a relay job on the stratum (MEMORY). */
export const RECORDS_LINES = [
  'MAINTENANCE: The junction box on this block feeds the turrets and the mag-locks. Do not trip it during a shift. (Tripped eleven times.)',
  'STAFF FILE: D. Pell, line tech. Commendation for punctuality. Reassigned to intake.',
  'MAINTENANCE: Reinforcement routing runs through the terminal by the stairwell. If it jams, kick it. Do not tell WARDEN you kicked it.',
  'STAFF FILE: R. Okafor, security. Flagged for asking where the transfers go. Flag resolved.',
  'MAINTENANCE: Cargo chute rated for 6 bulk. It will take 7. It will complain.',
  'STAFF FILE: Unit E-7 decommissioned for "editorial behaviour". Unit not recovered.',
  'MAINTENANCE: The emergency generator is wired to the floor plan display. Starting it lights the map for everyone. Everyone.',
  'STAFF FILE: H. Voss signed this floor\'s intake list personally. The signature is very steady.',
];
export const RECORDS_RELAY = 'INCIDENT: Relay failure on this stratum, cause unexplained. Security moved to the hardened grid. Staff are reminded that relays do not overload themselves.';

/** Secrets: a cache that will not open until something else is done. The sim turns an ordinary cache on the floor into one. */
export const SECRETS = {
  power: { label: 'Mag-locked maintenance locker', lock: 'Mag-locked. It fails open when the power does.', open: 'The power is out. The mag-lock let go.' },
  code: { label: 'Code-locked locker', lock: 'Code-locked. A terminal on this floor knows the code.', open: 'The code from the terminal. The locker opens.' },
  sealed: { label: 'Sealed vault', lock: 'Sealed from the inside. The sync plates on this floor are wired to it.', open: 'The vault unseals.' },
};

/**
 * Run events: one or two per floor of a trip, picked when the floor starts (from sim.rng) among those whose
 * conditions (`if`) hold, never two of one category, never one already seen this trip (`route.events`).
 * `when`: start (a few seconds in) or mid (45 to 95 s in, and only if the conditions still hold then).
 * `do` uses the floor's existing systems. Conditions: st [min, max] stratum; chapter (chapters done, at
 * least); hollow (at least) / calm (below); network true (up) or false (down); power (not low, out or dark);
 * clock (the floor has a lockdown clock); rooms false (not a sealed-room floor); boss false; memory (in the
 * stratum's memory); echo false (no echo yet); contraband (the stratum has some); cache (an unopened cache
 * to use); alert (stage at least, when it fires); after (an event earlier this trip).
 */
export const RUN_EVENTS = {
  loose_freight: { cat: 'opportunity', name: 'Unattended freight', when: 'start', if: { cache: true },
    do: { cache: { tier: 1 } }, say: ['Eli', 'A pallet just fell off a manifest. I have put it on your map. Nobody upstairs will notice. Probably.'] },
  open_hatch: { cat: 'opportunity', name: 'A hatch left open', when: 'start', if: { rooms: false, boss: false },
    do: { exit: true }, say: ['Tess', 'Maintenance left a shaft open on this floor. A second way out. You are welcome. They are not.'] },
  old_route: { cat: 'opportunity', name: 'The way out you used last time', when: 'start', if: { memory: 'route_used', rooms: false }, weight: 3,
    do: { exit: true }, say: ['Nell', 'The shaft you climbed out of last time? Nobody welded it. Nobody down here welds anything.'] },
  sighting: { cat: 'opportunity', name: 'A face on the board', when: 'start', if: { boss: false },
    do: { prize: true }, say: ['Nell', 'Somebody on this floor is carrying a lot of creds and not much sense. Marked on your map.'] },
  sweep: { cat: 'complication', name: 'Patrol sweep', when: 'mid', if: { network: true, boss: false },
    do: { alert: 14, wave: { n: 3 } }, say: ['Eli', 'WARDEN just scheduled a sweep. Of you. Coming in from the side streets.'] },
  brownout: { cat: 'complication', name: 'Brownout', when: 'mid', if: { power: true },
    do: { blackout: 'partial' }, say: ['Tess', 'The grid is brown on your block. The lights are going. The turrets too, so: swings and roundabouts.'] },
  hardening: { cat: 'complication', name: 'Security hardening', when: 'start', if: { network: true, st: [1, 2] },
    do: { tower: { security: 15 } }, say: ['WARDEN', 'NOTICE // SECURITY POSTURE REVISED UPWARD. THANK YOU FOR YOUR PATIENCE.'] },
  footsteps: { cat: 'mystery', name: 'Footsteps behind you', when: 'start', if: { chapter: 2, echo: false }, weight: 0.7,
    do: { echo: 45 }, say: ['Nell', 'Rook. Something on my feed walks exactly like you. About two seconds behind.'] },
  wrong_voice: { cat: 'mystery', name: 'A signal in the wrong voice', when: 'mid', if: { hollow: 30 },
    do: { tower: { hollow: 12 }, line: true }, say: ['Eli', 'A broadcast on a dead band, in Quill\'s voice. Quill is on the deck, eating noodles.'] },
  dead_channel: { cat: 'mystery', name: 'A dead channel, still live', when: 'start', if: { network: false },
    do: { spikes: 1, reveal: true }, say: ['Eli', 'Somebody left a spike in a port down here and never came back for it. Help yourself.'] },
  stash: { cat: 'reward', name: 'A smuggler\'s stash', when: 'start', if: { contraband: true, cache: true },
    do: { cache: { tier: 2, contraband: true } }, say: ['Nell', 'The Saints hide their best stock on floors like this. One of the caches is not what it looks like. Marked.'] },
  drop: { cat: 'reward', name: 'A Network drop', when: 'start', if: {}, weight: 0.6,
    do: { supply: true }, say: ['Quill', 'There is a locker by the lift with your name on it. Not your real name. A dressing and some rounds.'] },
  spare_charge: { cat: 'reward', name: 'A spare spike', when: 'mid', if: { network: true },
    do: { spikes: 1 }, say: ['Eli', 'A maintenance locker on this floor still has a jack spike in it. Staff issue. Staff will not miss it.'] },
  hunters: { cat: 'pressure', name: 'A hunter team', when: 'mid', if: { st: [1, 2], alert: 1, boss: false },
    do: { wave: { n: 3, elite: 1 } }, say: ['Eli', 'Three units just left a staging bay with your face on their schedule. Elite, of course.'] },
  early_lockdown: { cat: 'pressure', name: 'Lockdown moved up', when: 'start', if: { clock: true, network: true },
    do: { clock: 60 }, say: ['WARDEN', 'NOTICE // LOCKDOWN BROUGHT FORWARD SIXTY SECONDS. YOUR COOPERATION IS ASSUMED.'] },
  tide: { cat: 'pressure', name: 'The Hollow comes up', when: 'mid', if: { hollow: 40 },
    do: { walkers: 3, tower: { hollow: 8 } }, say: ['Nell', 'Something is coming up from below. More than one. Walking the way the dead walk.'] },
  runner: { cat: 'character', name: 'An Unlisted runner', when: 'start', if: { boss: false },
    do: { contact: { look: 'rider', name: 'Sef', reward: 'dressing', line: 'Sef, Unlisted. Quill said you would be the one who looks lost. Here. Keep the dressing, I stole two.' } },
    say: ['Quill', 'One of ours is on that floor. Sef. Please do not shoot Sef.'] },
  clerk: { cat: 'character', name: 'A clerk who owes Quill', when: 'start', if: { st: [1, 2], boss: false },
    do: { contact: { look: 'townsman', name: 'Pell', reward: 'intel', line: 'Pell, records. I never saw you. Here is everything on this floor I never saw. Tell Quill we are even.' } },
    say: ['Quill', 'A clerk called Pell owes me a favour. He is on your floor. He does not know it is today.'] },
  stolen_feed: { cat: 'character', name: 'Eli on a stolen feed', when: 'start', if: { network: true },
    do: { map: true }, say: ['Eli', 'I am in the floor\'s camera loop. Here is the plan. If you see a camera, wave. I will not wave back. I am a professional.'] },
  survivor: { cat: 'character', name: 'Someone who stayed', when: 'start', if: { st: [2, 2], boss: false },
    do: { contact: { look: 'husk', name: 'Calloway shift, number 31', reward: 'relic', line: 'Thirty-one of forty. We kept this for whoever came. Take it. It is warm. Do not ask what it was.' } },
    say: ['Nell', 'There is someone down there who is not a husk. Not quite. Go gently.'] },
};
export const EVENT_TONE = { opportunity: 'good', complication: 'warn', mystery: 'story', reward: 'good', pressure: 'bad', character: 'story' };

/**
 * Tower Memory: each stratum keeps a short list of what Rook did to it (`c.memory[stratumId]`, the last
 * `cap`), written at settlement. Trips down it later react:
 *   production_disabled: every fabricator has a guard, and a maintenance hatch is always there
 *   relay_destroyed: security starts `relay.security` higher, and a records terminal says why
 *   lockdown_escaped: the alert starts at `lockdown.alert`
 *   hollow_device (`hollowAt` times or more): one more corrupted terminal on each floor, and the echo a stage on
 *   route_used: an event can open the shaft Rook climbed out by last time
 */
export const MEMORY = {
  cap: 12, hollowAt: 2,
  from: { relay: 'relay_destroyed', fabricator: 'production_disabled', checkpoint: 'checkpoint_breached' },
  relay: { security: 10 }, lockdown: { alert: 15 },
  notes: {
    relay_destroyed: 'The relay you burned: security here moved to a hardened grid.',
    production_disabled: 'The fabricator you wrecked: the fabricators are guarded now, and maintenance keeps a hatch open to them.',
    lockdown_escaped: 'You walked out of a lockdown here. They have not forgotten: the alert starts raised.',
    checkpoint_breached: 'The checkpoint you breached has been rebuilt. The paint is still wet.',
    hollow_device: 'The Hollow keeps finding you here: more corrupted terminals, and your echo is further along.',
    route_used: 'Last time you climbed out by a maintenance shaft.',
    echo_synced: 'Your echo closed a circuit here once. The plates remember.',
  },
};

// ---- shortcuts: ways through the Spire that stay open between trips ------------------------------------
// (sim.js: the section "shortcuts"; rules.js: the section "shortcuts"; main.js: pickDoor; ui.js: the route screen)

/**
 * Shortcuts: sealed ways through a stratum (a maintenance shaft, a freight bypass, a service lift). Rarely, a
 * route floor that is not the boss's has one, sealed (`SHORTCUT_RULES.chance`; a lead makes it likelier). How it
 * opens (`lock`):
 *   override: a jack spike (T) opens it quietly; or it can be pried by hand (`pry`: a long hold, loud, the alert up).
 *   lockdown: worked by hand, only while the floor is locked down (or the alert is HIGH or worse).
 *   power: worked by hand, only with its power cut (a full blackout, or a partial one over it). The floor gets a
 *     junction if it has nothing that can cut the power.
 * `survey`: the first time, it can only be surveyed; it opens on a later trip. A shortcut found and not opened is
 * a lead (`c.shortcutLeads`), and turns up more often. Opening one counts whatever becomes of Rook after.
 * Once open (`c.shortcuts`), every later trip down its stratum offers it at a lift stop (`gives`):
 *   skip: at the first stop, go straight to the second floor (the first floor's pay, finds and chances are given up);
 *   cache: a stop with no fight, after the first: a supply crate and one find (that still has to be carried up);
 *   rest: a second safehouse door after the first stop, even with the trip's safehouse used;
 *   boss: the boss floor by the service lift: one part of the boss's system is already down, but the alert
 *     starts at `SHORTCUT_RULES.boss.alert` and the way in is loud.
 * One shortcut a trip (`route.shortcut`). `door` is the door's text, `open` what Rook hears when it opens.
 */
export const SHORTCUTS = {
  stacks_shaft: { st: 0, name: 'The Stacks maintenance shaft', lock: 'override', gives: 'skip',
    sealed: 'A maintenance shaft, welded shut by a Meridian work order. The weld is networked.',
    door: { title: 'Down the maintenance shaft', brief: 'Climb past the first floor. Nothing on it is yours: no pay, no finds.' },
    open: ['Tess', 'That shaft runs the height of the Stacks. Next trip, you can drop straight past the first floor.'] },
  stacks_bypass: { st: 0, name: 'The Saints\' freight bypass', lock: 'power', gives: 'cache',
    sealed: 'A freight bypass the Saints mag-locked. The lock is on the floor\'s power: kill the lights and it lets go.',
    door: { title: 'The freight bypass', brief: 'The Saints\' own back way, and their stash on it. No fight. Once a trip.' },
    open: ['Nell', 'The Saints use that bypass to move stock. Now so do we. There will be something on it every trip.'] },
  stacks_lift: { st: 0, name: 'The Stacks service lift', lock: 'lockdown', gives: 'boss', survey: true,
    sealed: 'A service lift into the boss floor\'s back rooms. Its doors only cycle when the tower locks down.',
    door: { title: 'The service lift', brief: 'Come up behind the Saint. His beacon is already smashed, so he starts in a frenzy, and everyone heard the lift.' },
    open: ['Quill', 'The service lift comes out behind the Saint\'s barricade. He will not have a beacon to light. He will be angry about it.'] },
  site9_shaft: { st: 1, name: 'Site 9 cable shaft', lock: 'lockdown', gives: 'skip',
    sealed: 'A cable shaft behind a containment door. It only opens during a lockdown, to let the crews out.',
    door: { title: 'Down the cable shaft', brief: 'Drop past the first floor of the Works. No pay, no finds, nobody shooting.' },
    open: ['Eli', 'The cable shaft logs you as a maintenance crew now. WARDEN thinks you are very hard-working.'] },
  site9_safehouse: { st: 1, name: 'The sealed staff lift', lock: 'override', gives: 'rest',
    sealed: 'A staff lift sealed off the network. Override it and it is ours.',
    door: { title: 'The staff lift', brief: 'The Network turned the staff lift into a safehouse. Patch up, restock. Even if you used the other one.' },
    open: ['Quill', 'The staff lift is ours. I will put a cot and a med kit in it. Do not expect a pillow.'] },
  site9_lift: { st: 1, name: 'The Overseer\'s service lift', lock: 'power', gives: 'boss', survey: true,
    sealed: 'The Overseer\'s own service lift. Its doors are held by the floor\'s power.',
    door: { title: 'The Overseer\'s service lift', brief: 'One conduit is cut before you arrive. The Overseer is still shielded, and the alert is already up.' },
    open: ['Tess', 'I cut one of the Overseer\'s conduits from the lift shaft. It will be waiting for you with half a shield.'] },
  hollow_shaft: { st: 2, name: 'The Calloway bore', lock: 'power', gives: 'skip',
    sealed: 'An old bore shaft, mag-sealed by Meridian when the shift went quiet. The seal is on the power.',
    door: { title: 'Down the Calloway bore', brief: 'The shift\'s own way down. Past the first floor, into the dark. No pay, no finds.' },
    open: ['Quill', 'The Calloway shift dug that bore to get home faster. Use it. They would have wanted someone to.'] },
  hollow_cache: { st: 2, name: 'The shift\'s cache', lock: 'lockdown', gives: 'cache',
    sealed: 'A cache room the shift sealed. The Hollow\'s doors only open when the tower panics.',
    door: { title: 'The shift\'s cache', brief: 'Forty people\'s stores, still sealed. No fight. Once a trip.' },
    open: ['Nell', 'The shift kept stores down there for whoever came. You came. There will be something every trip.'] },
  hollow_lift: { st: 2, name: 'The Warden\'s service lift', lock: 'override', gives: 'boss', survey: true,
    sealed: 'A service lift into the Warden\'s chamber, grown over with the Hollow. Override would cut it loose.',
    door: { title: 'The Warden\'s service lift', brief: 'One node is dead before you arrive. The Warden is still tethered, and the alert is already up.' },
    open: ['Eli', 'That lift goes straight into the Warden\'s chamber. Your echo tells me one of the nodes will not be there.'] },
};
/** The numbers. `find` is what a cache stop's find is worth, by stratum. */
export const SHORTCUT_RULES = {
  chance: 0.14, lead: 0.7, alert: 12, hold: 2.5, lockdownStage: 2,
  pry: { hold: 7, alert: 18 },   // an override seal worked by hand: slow, and everyone hears it
  // the sealed door as a tower object (`sysDef('shortcut')`); the tower card names the shortcut itself
  sys: { label: 'Sealed shortcut', verb: 'Work the seal', duration: 2.5, desc: 'A way through the stratum that is on no plan. Open it and it stays open for every trip after.' },
  boss: { alert: 40 },
  cache: { find: [40, 65, 95], bulk: 2, cartridges: 24, shells: 6, bandages: 1 },
  // what a shortcut's sealed door says to Rook, by lock
  locked: {
    override: 'Sealed on the network. Jam a spike in it (T), or pry it by hand: slow, and loud.',
    lockdown: 'The seals only cycle when the tower locks down (or the alert is HIGH).',
    power: 'Mag-sealed on the floor\'s power. Cut the power to it first.',
  },
  survey: 'You map its wiring and its seals. Next time down this stratum, you can open it.',
  // the Run Archive's and the journal's line
  opened: (name) => `Opened ${name}. It stays open.`,
};

// ---- Mercy Deck grows (deck areas) ------------------------------------------------------------
/**
 * The deck's areas. The market and the lift hall are there from the start; the rest open as the story
 * moves, worked out from fields the campaign already has (`deckAreas` in rules.js), so a save needs
 * nothing new. `opens`: every key must hold; `any` is a list of such conditions, one of which must hold.
 * Keys: chapter (chapters finished), depth (strata opened, `c.depth`), section (an open SECTIONS id),
 * intel, runs (trips in the Run Archive), deaths, invest (an investment made).
 * `arrive`: the line shown the first time Rook walks the deck with it open. `hint`: what the shutter
 * says while it is shut. `people`: who lives there (where they stand is `town.js`'s ROOMS).
 * `spots`: shop spots that move into it once it is open.
 */
export const DECK_AREAS = {
  market: { name: 'The market', opens: null, arrive: '',
    holds: 'The stalls: supply, guns, the rig shop, the feed, the customs hall, the Low Tide\'s front bar.' },
  lift: { name: 'The lift hall', opens: null, arrive: '', holds: 'Amos Keel, the freight lift, the QuikCred kiosk.' },
  lowtide: { name: 'The Low Tide', sign: 'BACK BAR', opens: { chapter: 1 },
    arrive: 'June has opened the Low Tide\'s back bar to you. Regulars only, which apparently now means you.',
    hint: 'The Low Tide\'s back bar. June keeps it for regulars: finish a chapter.',
    people: [{ role: 'townsfolk', name: 'A regular', look: 'towns6' }, { role: 'townsfolk', name: 'A regular', look: 'towns7' }, { role: 'drinker', name: 'Mags Holloway', look: 'towns5' }] },
  clinic: { name: 'Doc Merritt\'s back room', sign: 'RECOVERY', opens: { any: [{ deaths: 1 }, { invest: 'clinic' }] },
    arrive: 'Doc Merritt has cleared a bed for you in the back room. He says it is not personal.',
    hint: 'Doc Merritt\'s recovery room. Patients only, and you have not been carried in yet.',
    people: [{ role: 'townsfolk', name: 'A patient', look: 'towns2' }] },
  wall: { name: 'The Wall', sign: 'THE WALL', opens: { runs: 1 },
    arrive: 'The engraver has opened the Wall\'s corner. There is a plate for your first trip.',
    hint: 'The Wall. The engraver opens it once you have a trip to put on it.',
    people: [{ role: 'undertaker', name: 'The engraver', look: 'undertaker' }] },
  backroom: { name: 'The back room', sign: 'NETWORK', opens: { section: 'network' }, spots: ['network'],
    arrive: 'Silas has let you into the customs hall\'s back room. The Network runs from there now.',
    hint: 'The customs hall\'s back room. Silas opens it when the Network has enough intel from you.',
    people: [{ role: 'signals', name: 'Ruth Calder', look: 'towns3' }] },
  gantry: { name: 'The outer gantry', sign: 'GANTRY', opens: { depth: 2 },
    arrive: 'Amos has unbolted the hatch to the outer gantry. The whole city is out there, still lit.',
    hint: 'A hatch to the outer gantry. Amos keeps it bolted until the lift goes as deep as Site 9.',
    people: [{ role: 'townsfolk', name: 'Someone at the rail', look: 'townsman' }, { role: 'lookout', name: 'Nico Brand', look: 'towns2' }] },
};

/** What the people who live in the new areas say (as TALK: by chapters finished, the last repeats). */
export const DECK_TALK = {
  drinker: [
    'June\'s back bar. Nobody gets in here without a job behind them. Sit down before somebody sees you standing.',
    'Every booth in here has a story carved under the table. Most of them are lies. The good ones are about the lift.',
    'The Saints used to drink here before they stopped paying. June still keeps their tab. She says it is evidence.',
    'You came back up again. Mags is buying. Mags is me.',
  ],
  signals: [
    'Ruth Calder, signals. I listen to WARDEN talk to itself. It is mostly invoices.',
    'Every scrap you bring up goes through this desk. The machines are worse at keeping secrets than they think.',
    'The relays you burned are still screaming on the band. It is the nicest thing I have heard in years.',
    'Something under the foundations is answering WARDEN\'s calls with silence now. I did not know silence could sound smug.',
  ],
  lookout: [
    'Nico. I watch the traffic for Amos. Anything that flies the wrong way, he hears about it first.',
    'See the dark band down there? Site 9. On no map, and lit all night. You are going there, are you not.',
    'Meridian cars have stopped coming down below level 40. Either they are scared, or they have stopped caring.',
  ],
};

/** Questions that only come up once the deck has grown (`area`: that area is open). Listed after ASK's in the talk panel. */
export const DECK_ASK = {
  marshal: [
    { q: 'Why keep the back room shut so long?', area: 'backroom', a: 'Because a room with a radio in it is a room WARDEN wants. I open doors when they are worth losing.' },
  ],
  rider: [
    { q: 'Seen the gantry?', area: 'gantry', a: 'I go out there when I need to remember the tower has an outside. Then I come back in and remember why we stay.' },
    { q: 'Why do you drink out front?', area: 'lowtide', a: 'June would let me in the back. I like to be seen out here. Couriers who drink in back rooms stop getting work.' },
  ],
  undertaker: [
    { q: 'Why give the Wall its own corner?', area: 'wall', a: 'People cried in front of the gun counter. Tess said it was bad for sales. She was right, and it was bad for the crying.' },
  ],
  townsfolk: [
    { q: 'Is the deck getting bigger?', area: 'lowtide', a: [
      'June knocked through into the old cold store. Now there are booths. Next thing you know we will have chairs that match.',
      'Every time you come back up, somebody opens another door. My aunt says the deck is breathing out.',
    ] },
    { q: 'What is out on the gantry?', area: 'gantry', a: 'The rest of the city. Lit up, flying about, pretending we are not here. It is lovely if you do not think about it.' },
    { q: 'Been in the clinic\'s back room?', area: 'clinic', a: 'Doc stitched me up there after the vents went. He hums while he works. Nobody knows the song.' },
  ],
  drinker: [
    { q: 'What is this room?', a: 'It was the cold store when this was a freight concourse. June knocked the wall through and kept the cold. Good for beer, bad for the knees.' },
    { q: 'Who is June, really?', a: 'She poured for Meridian\'s executives before the Handover. Then she poured for us. She says the tips are worse and the company is better.' },
    { q: 'Heard anything about the gantry?', area: 'gantry', a: 'Amos opened it. People go out there to smoke and come back quiet. Something about seeing how far down it all goes.' },
  ],
  signals: [
    { q: 'What do you listen for?', a: 'Patterns. WARDEN repeats itself before it sends a sweep. It also repeats itself when it is bored. I am learning the difference.' },
    { q: 'Is it safe to have a radio here?', a: 'No. That is why the walls are lined with old freight manifests. Paper is the one thing WARDEN cannot read through.' },
    { q: 'What does the Network do for me?', a: 'Safehouses on the way down, floor plans, drops at the lift. Bring us more and the list gets longer.' },
  ],
  lookout: [
    { q: 'What can you see from here?', a: 'Four hundred floors of other people\'s windows. Traffic lanes. The upper city, which never looks down. And you, now.' },
    { q: 'Does Meridian fly past?', a: 'Every hour. They never look in. A deck that is on no floor plan is very hard to notice from a car.' },
  ],
};
