/** The car alone on a grey floor (http://localhost:5191/lab.html): for working on the model without building the stage. */
import './game/choice';
import { boxGeometry, Engine, Material, Mesh } from 'idev-engine';
import { CarModel } from './render/carModel';
import { World } from './render/world';
import { CELLS as C, type V3 } from './core/math';
import { SPEC } from './sim/specs';
const canvas = document.getElementById('view') as HTMLCanvasElement, engine = await Engine.create(canvas, { particles: false });
new World(engine, null as never).light(); engine.renderer.volumetricFog.density = 0;
const floor = new Mesh(boxGeometry(60, 0.1, 60), new Material({ color: 0x6b655c, roughness: 0.9 })); floor.position = [0, -0.05, 0]; engine.scene.add(floor);
const t0 = performance.now(), car = new CarModel(engine), ms = performance.now() - t0; car.root.position = [0, 0.44 * C, 0]; engine.scene.add(car.root);
[[1, SPEC.axleF], [-1, SPEC.axleF], [1, -SPEC.axleR], [-1, -SPEC.axleR]].forEach(([x, z], i) => { (car as any).hubs[i].hub.position = [x * SPEC.track / 2 * C, (0.325 - 0.44) * C, z * C]; });
const cam = (eye: V3, at: V3 = [0, 0.6, 0], fov = 0.6) => { engine.camera.override = { eye: eye.map((v) => v * C) as V3, target: at.map((v) => v * C) as V3, fov, near: 0.1 }; };
cam([4.2, 1.5, 4.6]); engine.renderer.shadowFocus = { center: [0, 0, 0], radius: 12 }; engine.start();
car.cabin.view(false, true); engine.onFrame((dt) => { (window as any).__tick?.(dt); });
(window as any).__game = { engine, car, cam, ms };
