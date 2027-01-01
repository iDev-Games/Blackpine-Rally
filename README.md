# Blackpine Rally

A rally simulation on the iDev Engine (WebGPU): six cars, six places, 24 stages. Everything is generated in code: cars, landscapes, roads, textures and sound.

**Play it: https://idev.games/game/blackpine-rally** (needs a browser with WebGPU)

    npm install
    npm run dev        # http://localhost:5191
    npm run build      # static site in dist/ (serve it over http)

- Cars: `src/sim/specs.ts` (numbers), `src/render/design.ts` with one file per car such as `goshawk.ts` or `merlin.ts` (shape, livery, cabin). Places and their courses: `src/stage/places.ts`; what grows and stands there: `world.ts` (forest), `coast.ts` (Porto Vesper), `snow.ts` (Kaldmyr: trees, marker poles, spectators), `alps.ts` (Passo Grigio: larches, rock faces along the cuttings, road lines, drifting cloud), `savanna.ts` (Marabou Plains: acacias, termite mounds, rock slabs in the road that the tyres feel, table hills, parked estates). A place with `tar` gets asphalt: more grip, tyres that peak early and let go sharply (`Surface.peak`), spray instead of dust. `modern.ts` is the body kit shared by the modern hatches. `split: 0` in a car's numbers makes it rear-wheel drive: the steering and pedal help then damp the tail both ways and ease the power earlier. `allow` in a place keeps its roads off some of the land. A place with `snow` above 0 gets ploughed banks, studded-tyre grip and white dirt; `grip` and `lamps` scale the autopilot's pace and the car's lights. Dunmire (the wet forest) uses `forest()` in `world.ts` with its own numbers, `mire.ts` (timber stacks), `rain.ts` (falling drops and splashes) and `wetglass.ts` (drops and wipers on the windscreen); `soak` and `rain` in a place switch the mud and the weather on. Parts shared by the modern hatches (`osprey.ts`, `shrike.ts`) are in `modern.ts`.
- One car and one place are loaded at a time. `src/game/choice.ts` picks them from the menu's last choice or from the address, and must stay the first import of `main.ts`.
- The menu's maps are made in advance: run `npx tsx tests/maps.ts` after changing a course.
- `src/sim` car physics at 1 kHz, autopilot, input shaping. SI units, no rendering, runs in Node.
- `src/stage` the road, land and pace notes as pure functions of one seed.
- `src/render` world, car model, `cabin.ts` (interior, live display and pinned pace notes, moving levers, wipers; the crew show only from outside), livery, `uncovered.ts` (a motion test added to the engine's anti-aliasing, until the engine has it; `?plaintaa` turns it off).
- Damage: `src/sim/damage.ts` decides what breaks (crush depth per part of the outline, radiator, engine, alignment, tyres, aero) and `hitPosts` in `car.ts` is the crumple zone; `src/render/crumple.ts` shows it (the engine's `SoftBody` skins every fixed mesh, plus a per-vertex correction near a hit); `src/render/loose.ts` is the parts that come off. Setting: Damage, Realistic or Looks only.
- Water: `src/render/puddles.ts` lays true mirror pictures (the engine's `RenderView.reflect`) over the puddles. Off on Low, 512 px on Medium, 768 px on High.
- View distance: `solid`, `grassR` and `farR` in `src/render/world.ts` set how far real trees, fine grass and coarse grass reach.
- Clear cabin: `fx.clip` keeps dust, mud and stones out of the car, and `world.part` hides plants where it stands.
- Look around: drag the mouse or use the right stick; the wheel zooms (`look` in `src/game/cameras.ts`).
- Steering on keys and pad: `Hands` in `src/sim/driver.ts` holds the car's line when the stick is released; `src/game/stick.ts` learns where a worn stick rests. R also changes bent wheels (15 s each). `feel` in the same class eases the pedals to the grip there is and catches slides (Settings, Pedal feel). `npx tsx tests/corner.ts` drives the stage as a clumsy player and counts spins.
- `src/game` menu, HUD, cameras, effects, sound (`dsp.js` is the engine and gravel synthesiser).

Checks: `npx tsx tests/sim.ts pad`, `npx tsx tests/sim.ts stage`, `npx tsx tests/sound.ts` (also writes `shots/car.wav`).
A test runs with another car or course like this: `CAR=goshawk PLACE=vesper COURSE=2 npx tsx tests/sim.ts stage`. `tests/corner.ts` is a clumsy player on a pad, `tests/map.ts` checks every course, `tests/maps.ts check` the menu's maps.
Opening titles: in `index.html`, so they play while the game loads; any key, click or pad button skips them, and `?auto` leaves them out.
Pages: `/?auto` lets the autopilot drive, `/?car=goshawk&place=vesper&course=2`, `/?quality=low|medium|high`, `/lab.html` shows the car alone (dev server only).

Licence: [MIT](LICENSE).
