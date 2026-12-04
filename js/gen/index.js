// One entry point for every kind of level. Deterministic in (spec, seed).
import { generateTown } from './town.js';
import { generateCanyon } from './canyon.js';
import { generateMine } from './mine.js';
import { generateDescent } from './descent.js';
import { dressLevel } from './dress.js';

function build(spec) {
  switch (spec.gen) {
    case 'town': return generateTown(spec);
    case 'canyon': return generateCanyon(spec);
    case 'mine': return generateMine(spec);
    case 'descent': return generateDescent(spec);
    default: throw new Error('Unknown level generator: ' + spec.gen);
  }
}

export function generateLevel(spec) {
  const L = build(spec);
  if (L.seed == null) L.seed = (spec.seed ?? 20251) | 0;
  // solid set dressing along the walls: scanned clutter and wrecks (dress.js), chosen from the seed
  return dressLevel(L, L.seed);
}
