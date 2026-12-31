import type { Texture } from 'idev-engine';
import type { V3 } from '../core/math';
import { SPEC } from '../sim/specs';
import type { Builder } from './builder';
import { GOSHAWK } from './goshawk';
import { LINNET } from './linnet';
import { MERLIN } from './merlin';
import { OSPREY } from './osprey';
import { SHRIKE } from './shrike';
import { FRONT_LAMP, paintSheet, REAR_LAMP } from './livery';

export type P3 = [number, number, number];
export type Outline = [number, number][];
/** What the shared model hands to a design to bolt its own parts on: black trim, the front lip, the wing, painted parts, metal. Heights go through `Y`. */
export interface Extras { trim: Builder; lip: Builder; wing: Builder; paint: Builder; metal: Builder; Y: (h: number) => number }

/** How a car looks. The shell is always a cage of 13 stations by 8 columns, so everything that knows the shape of a car (glass, damage, dirt, the lining of the cabin) works for all of them. */
export interface Design {
  /** Null = the Kestrel's own, in carModel.ts. */ cage: P3[][] | null;
  paint: (d: GPUDevice, k: number, arches: { z: number; h: number; r: number }[]) => Texture;
  /** Outlines on the nose and the tail, left side, metres [x, height]. */ frontLamp: Outline; rearLamp: Outline;
  /** The bright bulbs: [x, height, z, radius], left side. */ bulbs: [number, number, number, number][];
  /** Depth of the reflector behind the lamp glass. */ lampZ: (x: number) => number;
  extras: ((e: Extras) => void) | null;
  mirror: number; flaps: number; exhaust: V3;
  /** `pair`: the spokes stand in twos, this share of the usual gap apart. */ wheel: { spokes: number; width: number; color: number; pair?: number };
  /** Metal in the paint, 0..1; how much narrower the arches are than the Kestrel's boxes (m). */ metallic?: number; flare?: number; /** Length of the flat floor, for a nose that hides less of it (m). */ belly?: number;
  cabin: CabinDesign;
}
export interface CabinDesign {
  /** `digital`: a screen, a button wheel, a carbon console. `analog`: round dials, a plain wheel, a metal tunnel. */ style: 'digital' | 'analog'; /** The dash of a road car: white dials in a hooded binnacle, vents, radio, glovebox. */ road?: boolean; /** A stripped production dash: screen in a hooded binnacle, vents, a coloured keypad. */ hatch?: boolean; /** With `hatch`: a carbon panel of knobs and switches instead of the vents and coloured keys. */ panel?: boolean; /** The sixties: silver spokes, plain black door cards with chrome winders, sun visors, a mirror on the screen. */ classic?: boolean; /** Colour of the cage below the belt line. */ low?: number;
  /** Windscreen on the centre line: base and top, [height, z], and at its edges. */ screen: { h0: number; z0: number; h1: number; z1: number; dh0: number; dz0: number; dh1: number; dz1: number; w0: number; w1: number };
  /** Everything above the belt is squeezed by this: a lower roof. */ roof: number;
  tube: number; lining: number; floor: number; seat: number; belt: number; headband: number;
}

const kestrel: Design = {
  cage: null, paint: paintSheet, frontLamp: FRONT_LAMP, rearLamp: REAR_LAMP, bulbs: [], lampZ: (x) => 1.70 + (0.8 - x) * 0.30, extras: null, mirror: 0xf2521b, flaps: 0xb3261a, exhaust: [0.34, 0.40, -2.11],
  wheel: { spokes: 8, width: 0.036, color: 0xd9d6ce },
  cabin: { style: 'digital', screen: { h0: 1.032, z0: 0.915, h1: 1.388, z1: 0.175, dh0: 0.037, dz0: 0.115, dh1: 0.053, dz1: 0.115, w0: 0.695, w1: 0.575 }, roof: 1, tube: 0x4a4e54, lining: 0x33363a, floor: 0x55575a, seat: 0x1b1c1f, belt: 0xa82a1c, headband: 0xf2521b },
};
export const DESIGN: Design = ({ kestrel, goshawk: GOSHAWK, merlin: MERLIN, osprey: OSPREY, linnet: LINNET, shrike: SHRIKE } as Record<string, Design>)[SPEC.id] ?? kestrel;
