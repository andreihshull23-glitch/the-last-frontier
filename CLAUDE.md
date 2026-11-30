# UNLISTED

(The repository and some internal names, such as the save format `last-frontier-save` and storage keys, keep the old working title "The Last Frontier". Do not change those: existing saves depend on them.)

A cyberpunk extraction roguelike that runs in the browser, seen from behind the runner's shoulder. Vanilla ES modules with no build step. The only dependency is three.js r128, loaded from cdnjs as a classic script before the modules. It is published as a claude.ai Artifact: `index.html`, `js/**` and `assets/*.json`.

The core is the route (`ROUTE` in `content.js`): the Spire is three strata deep, and each trip on the freight lift goes down one. At every lift stop Rook picks a door (the chapter that is due, a fight, an elite floor, a safehouse), the last floor is the stratum's boss, then it is back up to Mercy Deck. Beating a boss opens the next stratum (`c.depth`). Chapters finished on the way count even if Rook goes down. Going down loses the trip's finds, the kit worn and the creds carried (not what is in the QuikCred kiosk, `c.vault`). Rules: `beginRoute`, `routeOptions`, `routeFloor`, `advanceRoute`, `restRoute`, settled as kind `route` in `resolveExpedition`; `main.js` shows the doors (`ui` screen `route`) when a floor's lift is reached. The old single missions (`availableMissions`, `beginExpedition`) remain for tests and `LF_DEBUG.ride`. The setting and story are in `docs/STORY.md`; `docs/DESIGN.md` predates the cyberpunk rewrite. Many identifiers keep their older Western names (`town`, `canyon`, `saloon`, `horse`, `ride`): the name says what the code does, the text on screen says what it is now.

## Run and test

- Unit tests: `npm test` (`tests/game.test.js`: generators, rules, sim determinism, the companion).
- Browser smoke test: `node tests/smoke.mjs <outDir> <path/to/three.min.js> [sections]`. Sections: `town`, `death`, `levels`, `phone`, `pad` (a simulated controller and `play.html`). It uses Playwright and writes screenshots. WebGL runs on SwiftShader, which is slow, so the test waits on sim time, never wall time.
- Viewers for art work: `tests/actorview.mjs` (character line-ups; `set=guns`, `set=plugins`, `set=hollow`), `tests/levelview.mjs`, `tests/viewer.mjs`.
- Screenshot scripts (`node tests/<name>.mjs <three.min.js> <outDir>`): `looks` (every place at high quality), `gore` (hits, kills, Rook hurt), `systems` (meters, Override, Overclock, the cargo screen), `tower` (the alert, a tower card, support links, blackouts), `lift` (the title's story pan and a full lift ride).
- In `?debug` the freight lift is instant so tests do not wait for it; `LF_DEBUG.cutscenes(true)` turns the ride back on.
- Collision audit: `node tests/collision-audit.mjs [--list]` compares drawn objects with blocking tiles on every level. Keep walk-through near or under 10%.
- Local play: serve the folder over HTTP and open `/?debug` (`window.LF_DEBUG`). ES modules do not load from `file://`.
- `index.html` has no `<html>`, `<head>` or `<body>` because the Artifact host wraps it.

## Art pipeline

All art is baked to vertex colours, with no textures, into quantised JSON packs under `assets/`. The source packs are not in the project.

- `tools/bake-assets.mjs <packsDir>`: Kenney kits, the Quaternius sci-fi megakit and the cyberpunk kit (`cyber-kit/{platforms,pickups,turrets}`) become the world packs and `js/data/models.js` (boxes and collision footprints). A sign's artwork is read from its emissive texture.
- `tools/bake-characters.mjs <men> <women> <robots> <cyber> [outDir] [aliens]`: Quaternius characters become `assets/people-{man,woman,robot,cyber,alien}.json` (`people-rook.json` comes from `tools/rook/`). The aliens (the Hollow's mites, seers and gazers) ship with an idle clip only; `creature()` in `actors.js` moves them by hand. Each family shares one skeleton and clip set, except that a file whose skeleton differs keeps its own (`rigs`, `clipsets`); every robot does.
- Rook's body is a pack of its own, `assets/people-rook.json` (model `Rook`, from a static Tripo GLB), rigged in `tools/rook/`: `joints.py` holds Rook's joints, `weights.py` (Blender) skins the mesh, `build.py` writes the pack on the human skeleton with `clipsFrom: 'man'` (the loader borrows people-man's clips). Then bake AO at 0.45. A new mesh needs its joints re-read from front and side renders.
- `tools/bake-guns.mjs <objDir>`: guns become `assets/qg.json`.
- Blender runs here as a Python module (`pip install bpy` into a Python 3.11 venv). After any fresh bake, run `tools/blender/bake-ao.py assets/<pack>.json [strength] [samples]` on each world pack (0.8) and each `people-*` pack (0.6): it bakes ambient occlusion into the vertex colours and marks the pack so it is not done twice. Glowing cyber models (signs, screens, pickups) are skipped.
- `tools/creature-clips.mjs` writes Walk, Attack and Death clips into `assets/people-alien.json`; run it after rebaking the characters.
- `tools/blender/skyline.py <city|hollow> <out.jpg> [width] [samples]` renders the panoramas in `assets/sky/`. `tools/detail-from-photos.py <folder>` makes `assets/tex/detail.png` from two Poly Haven scans (red: plated metal for walls, green: worn concrete for floors; blue: the procedural one from `tools/detail-texture.py`). The world shader projects it onto every surface.

## Who owns what

- `js/rules.js` is the only code that changes the campaign (cash, armory, investments, story chapter, the dead).
- `js/sim.js` runs one outing, town or ride. No DOM, `Math.random` or wall clock. State is plain JSON, so `snapshot()` and `restoreSim()` round-trip. It talks to the outside only through `sim.events`.
- `js/level.js` and `js/gen/*` build levels from a spec and a seed. `validateLevel` must return no problems.
- `js/content.js` holds data only.
- `js/gen/town.js` is Mercy Deck, the hub. `js/gen/canyon.js` builds open districts (`skinBlocks` in `level.js` turns the cell mask into city blocks; the Hollow keeps rock). `js/gen/descent.js` builds the room-by-room floors.
- Look: `js/gfx/post.js` does bloom, tone mapping and grading on the two better quality tiers; `world.js` bakes light from every level light into nearby surfaces when a level is built; characters get a rim light (`assets.setRim`); the sky is a Blender panorama in districts, on the deck and in the Hollow.
- `js/gfx/*` draws: `assets.js` (packs, tints, merging), `world.js` (static level; pieces with `glow: true` go to an unlit mesh, which is how neon is drawn), `actors.js` (characters, skeletons, clips, guns in hands), `renderer.js` (camera, effects, per-frame sync).
- `js/hud.js`, `js/ui.js`, `js/controls.js`, `js/audio.js`, `js/save.js` read the sim and never write it.
- `js/gfx/canopy.js`: the city overhead, built with the world and never solid: district blocks rise into 14 to 40 m towers with lit storeys and blade signs, skybridges and cables cross the streets, an upper city of slabs covers much of the sky; Mercy Deck's walls rise to a ceiling 11 m up. Flying traffic lanes are in `renderer.js` (`updateTraffic`). This is how the city feels closed-in without smaller levels.
- `js/gfx/gore.js`: blood, oil (machines) and ichor (the Hollow): splats on floors and walls where enemies die, marks stuck to body bones where they were hit (on Rook until a dressing), the screen-edge blood. Presentation only.
- `js/titlescroll.js`: the title screen's backdrop, a painted parallax pan along the story (2D canvas, no 3D).
- The freight lift ride (`rideLift` in `main.js`, `r.lift`/`liftCam` in `renderer.js`): the car sinks out of one level, the shaft screen shows while the next is built, the car lands. The sim does not step while it moves.
- `js/gamepad.js` reads a controller once per frame (`controls.padFrame`). Bindings are data in the `pad` setting. `main.js` drives menus from it (`padMenus`).
- `play.html` wraps `index.html` in a full page for ordinary browser tabs and GitHub Pages.
- `js/main.js` wires everything and runs the fixed 60 Hz step.

## Scale

32 sim units are 1 metre. A tile is 16 units. People are about 1.8 m tall.

## Invariants (tested)

- `resolveExpedition` settles an expedition exactly once.
- Going down loses the run, the kit worn and the creds carried. The kiosk's deposits, plug-ins, unlocked guns, investments, opened strata and story progress stay. There is one runner, Rook.
- The same seed and inputs give the same sim state, including after a snapshot and restore.
- Every generated level has a reachable objective, exits, spawns and items.

## Conventions

- Add content to `content.js` as data, then teach `rules.js` or `sim.js` the behaviour.
- Randomness in the sim comes from `sim.rng` only.
- A character look is an entry in `LOOKS` in `actors.js`: family, model, and optional tint, gun and scale. Nobody wears a hat.
- Long guns are shouldered with both hands (`shoulder()` in `actors.js`); `ONE_HAND` lists the models held in one hand (pistols, revolvers, small blasters).
- The fitted plug-in shows on Rook: add its parts to `PLUGIN_PARTS` in `actors.js` when adding a plug-in.
- People on the deck answer questions from `ASK` in `content.js`, gated by chapters finished.
- Mark Hollow enemies `hollow: true` in `ENEMIES`; code checks that flag, never a list of kinds.
- Every enemy has a `faction` (saints, meridian, hollow). Enemies not fighting Rook take on the nearest enemy of another faction in sight (`seekFoe`, `e.foe`); shouts and flares only reach their own side. Machines hold a fight longer and never retreat.
- New campaign fields must be copied (and checked) in `fromSavePayload`, or a reload drops them.
- Run variety lives in `content.js` as data: `SYNERGIES` (two relics give a third effect), `ELITES` (modifiers some enemies spawn with; chance from `eliteChance` in the run config), `DEALS` (the black-market uplink on each level), `LOGS` (intake records, one findable per run, kept in the journal), `COMMS` (lines spoken in your ear at a run's beats: start, wave, objective, lockdown, extract).
- District and underground levels hold part of their enemies back as `L.waves`: walking into a place, or taking the objective, brings a wave in (`updateWaves` in `sim.js`).
- Music is synthesized in `js/music.js` (pieces: deck, run, hollow, boss); `main.js` picks the piece and intensity (`musicFor`). `node tests/music.mjs <three.min.js>` renders each offline.
- The opening crawl is `CRAWL` in `content.js`; it plays on first launch and at the start of every campaign.
- Neon: set `glow` on a piece, add an `L.lights` entry of kind `neon` for its halo, and give `L.signs` entries `glow: true`.
- WARDEN adapts (`WARDEN` in `content.js`): `noteHit` and the dodge/pulse code feed `s.warden.stats`; `wardenAdapt` runs before a wave or a sealed room and leans `pickElite` toward a countermeasure. Elites marked `learned` only appear as a countermeasure. It keeps a file between runs: `rules.js` stores `c.warden` (one level lower, half the numbers) and passes it as `config.warden`; the customs clerk scrubs it (`scrubWarden`).
- Cargo (`CARGO`): finds carry `bulk`; `cargoManifest` makes the default choice at the lift; `main.js` shows the cargo screen when something is left, then settles. Chutes move finds to `s.secured`, which `rules.js` pays whatever the outcome.
- Tower systems (`SYSTEMS`) are `infra` interactables placed by every generator. `useSystem` and `useOverride` change `s.sys`; those with `persist` carry to the next Descent floor (`carry.consequences`) and, through `c.aftermath`, to the next runs (`config.consequences`).
- One meter, `p.hack`: Override (`OVERRIDE`, key T) spends it on what is in the sights; Overclock (`OVERCLOCK`, key Z) spends `OVERCLOCK.cost` of it on Rook's own implants (`p.oc` while running, then `p.crash`, which locks Override out). Charge comes from hits, kills and damage taken. Add new override targets in `overrideTarget` and `useOverride`.
- Contraband (`CONTRABAND`): route floors pass `config.contraband` (the stratum's pool, more on elite floors); a cache sometimes swaps its first find for a loot entry with `contraband: id` and the item's bulk, so cargo, chutes and the cargo screen handle it as a find. `resolveExpedition` never sells it: what came home (carried up or by chute) goes to `c.stash`; what Rook went down with is lost. `useContraband` sells it, gives it to the Unlisted (`c.intel`, Unlisted standing) or researches it (`researchOutcome`: the next `INVESTIGATIONS` entry for that kind, or for a blueprint the next `WORKSHOP` mod).
- Deck sections (`SECTIONS`: trade, workshop, archive, network) open in `c.sections` (`openSection` in `rules.js`) and are passed to the town like investments: `town.js` hangs a lit sign and a spot (a `shop` item whose panel has the same name) for each open one. Workshop mods are `UPGRADES` with `blueprint: true`, built once `c.mods` has them. The Resistance Network (`NETWORK`) helps every trip once `c.intel` reaches each threshold: `route.assist` (safehouse door, full map) and `route.relics` (with one-time `c.boons` from investigations) become `config.startRelics`.
- The Run Archive: every settlement appends to `c.runs` (last `RUNS_CAP`), with a line from the first `RUN_LINES` template that fits; the Wall (`grave`) opens the `runs` panel. A death on a trip marks the stratum in `c.scouted`, which the next trip down it shows as `route.scout`; the death screen opens with the `REGISTRY` block.
- ASK questions can also be gated on contraband brought home (`seen: id`, from `c.found`) or an open section (`section: id`).
- The living tower (`TOWER` in `content.js`, the last section of `sim.js`): `s.tower` holds five readings, 0 to 100 (power, network, security, production, hollow). A floor starts from `ROUTE.strata[].tower` (`config.tower`, set in `routeFloor`), else `TOWER.base` and `TOWER.themes`; within a trip they carry floor to floor as `carry.tower`. A few rules read them (power low: turrets offline; network low: Override 30% cheaper, WARDEN cannot adapt, no support links; security high, production and the Hollow change waves in `towerWave`). Systems move them with `shiftTower(sim, TOWER.shifts[...])`. Other code may read `s.tower` and call `shiftTower`.
- Tower Alert (`ALERT`): `s.alert` 0 to 100 in four stages (`alertStage`), raised with `raiseAlert(sim, n)` (scaled by the `alertMul` mod) and lowered with `lowerAlert(sim, n)`. Stage changes emit `alert_stage`. ELEVATED: more elites and a unit per wave; HIGH: patrols converge, a wave seals the nearest exit (`it.sealT`); CRITICAL: one hunter squad, slower extraction (`extractTime(s)`, use it instead of `PLAYER.extractTime`). The lockdown holds it at HIGH.
- Blackout (`BLACKOUT`): `s.blackout` is null or `{ kind: 'partial'|'full', t, x, y, r, corrupt }`; start it with `startBlackout`, it ends by itself (`endBlackout`). Overriding a junction is partial, a junction or relay worked by hand is full (`towerValue(s, 'power')` is 0, `powerOut(s)`); `inBlackout(s, x, y)` is what sight, turrets, links and the renderer read. Events `blackout` and `power_restored`.
- Enemy roles are data (`role` in `ENEMIES`): `support` (the trooper) links allies of its faction (`e.link`, damage times `TOWER.link.armour`); `controller` (the scout) raises the alert with its flare.
- Tower colours (`TOWER.status`): cyan connected, amber restricted, green manual, violet corrupted, grey offline. `infraStatus(sim, it)` picks one; the props, minimap and the HUD's tower card (`towerCard`) use it.
- Relics that change the play (`relay_cap`, `burnout`, `echo_relay`, `cargo_stab`, `ghost_proto`, `dark_adapt`, `severance`) set mod flags in `runMods`; their numbers are `RELIC_FX`, their timers `s.fx`, and `systemDisrupted` (called when a system is worked or overridden) starts them. `echoRelay` is the flag the echo reads. Synergies with a `build` (saboteur, overclocker, archivist) make the three builds. Retire a relic with `retired: true` instead of deleting it: runs that hold it keep it, `relicPool()` (every drop and shop) skips it; unknown relic ids in a saved run are dropped in `wrap`.
- The tower plug-ins: `jtap` (cheaper, longer-reach Override on systems, in `overrideCost`/`overrideTarget`) and `kickback` (`kickback()` on a dodged hit; shorter crash), numbers in `TRAIT_FX`.
- Stratum bosses run on a system (`BOSSES`, keyed by boss kind): `descent.js` puts `count` infra of `sys` (beacon, conduit, node; `SYSTEMS[].boss`) in the boss room, and turrets with `bossTurret` in the boss wave; `bossStart` (when the room seals) fills `s.bossSys` and sets `s.boss`, `updateBoss` runs it, `bossPartDown` is the one way a part falls (by hand, Override, or the echo's shots for nodes), `bossDamageMul` is what it does to damage. `bossState` gives the HUD the phase label (`BOSSES[].phases`, indexed by parts down). The Warden's fight is haunted (`bossSys.haunt`), so the echo walks in it.
- Sounds: WARDEN's are square waves (`detect`, `alertUp`/`alertDown`, `lockdown`, `disrupt`, `overrideOn`, `ocRise`/`ocWarn`/`ocCrash`, `powerDown`/`powerUp`), the Hollow's are detuned (`corrupt`, `echoMotif`, `sync` for the event of that name); `dispatch` in `main.js` routes events to them; `setAmbience({ corrupt })` adds the Hollow layer (`corruption(sim)`); the alert stage pushes music intensity in `musicFor`. `node tests/bosses.mjs <three.min.js> <outDir>` screenshots each boss and its system.
- After changing gameplay, rerun both test suites and look at the smoke screenshots. `node tests/deck.mjs <three.min.js> <outDir>` screenshots the sections, their panels and the death registry.
- The echo grows (`ECHO_STAGES`): `echoStage` in `rules.js` (chapters, `c.echo.seen` floors walked with it, Hollow memory) becomes `config.echo.stage`; `echoActs` in `sim.js` adds Deviation (2), Memory (3: stops at corrupted terminals, intake records, sync plates, a `remembered` cache) and Interference (4: a hatch, a terminal, a turret, a hidden cache). It walks wherever `s.tower.hollow` is high (`haunted`), not only in the Hollow.
- The floor's own terminals (`FLOOR_SYSTEMS`, not `SYSTEMS`; look one up with `sysDef`) are placed by `dressFloor` in `sim.js` after the generator: `records` (marks the nearest systems and a secret), `corrupt` (raises the Hollow, a line from `CORRUPT_LINES`, and one `effect`: reveal, code, bonus, summon), `sync` (two plates, `it.x/y` and `it.bx/by`: Rook on one while the echo replays Rook on the other; event `sync`). Secrets (`SECRETS`) are caches with `secret` (power, code, sealed; `secretLocked`). Their state lives in `s.lore`.
- Run events (`RUN_EVENTS`) are data: `if` conditions, `do` effects on existing systems. `planEvents` picks one or two per route floor (the first a `start` event), never one already in `route.events`; `updateRunEvents` re-checks the conditions when each fires. The trip's log (`tripLog` in `rules.js`: events, memory marks, floors with the echo, syncs, contacts' intel) rides in the route and the Run Archive entry.
- Tower Memory (`MEMORY`): `c.memory[stratumId]` is written at settlement from the trip's marks and passed as `config.memory`; `dressFloor` reacts (guarded fabricators and a hatch, hardened security, a raised alert, more corrupted terminals). `node tests/echo.mjs <three.min.js> <outDir>` screenshots the echo, the plates, a run event and the lift stop.
