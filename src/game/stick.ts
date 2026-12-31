import { clamp } from '../core/math';

/**
 * One axis of a gamepad stick. Few sticks come to rest at exactly zero, and worn ones rest well to one side, so this learns where the stick rests while the car is not being driven and measures from there.
 * Past the dead zone the value starts from nothing, so there is no jump. Keys (exactly -1, 0 or 1) come through unchanged.
 */
export class Stick {
  /** Where the stick rests. */
  centre = 0;
  private near = 0; private calm = 0;
  /** `raw` -1..1 without any dead zone, `dead` 0..1, `idle` = nobody is steering now, so a stick that lies still is at rest. */
  read(raw: number, dt: number, dead: number, idle: boolean): number {
    if (Math.abs(raw) === 1) { this.calm = 0; return raw; }
    if (Math.abs(raw - this.near) > 0.02) { this.near = raw; this.calm = 0; } else this.calm += dt;
    if (idle && this.calm > 0.4 && Math.abs(raw) < 0.25) this.centre = raw;
    const v = raw - this.centre, m = Math.abs(v) / (1 - Math.sign(v) * this.centre);
    return m <= dead ? 0 : Math.sign(v) * clamp((m - dead) / (0.97 - dead), 0, 1);                       // a worn stick does not quite reach its end either
  }
}
