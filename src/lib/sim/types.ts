import { z } from "zod";
import { dimensionSchema } from "./dimensions";
import { hazardSchema, obstacleSchema } from "./obstacle-types";

const positive = z.number().finite().positive();

/**
 * All lengths are in metres.
 * Positions along the trailer are measured rearwards from the trailer front
 * (the front edge of the front axle module).
 */
/**
 * Wheel sets side by side on one axle line (a pair of twin tyres is one set).
 * Vehicles saved before this field existed are read as 2.
 */
const wheelsAcross = z.number().int().min(1).max(16).default(2);

const semiSchema = z.object({
  trailerLength: positive,
  trailerWidth: positive,
  /** Kingpin, distance behind the trailer front. */
  kingpin: z.number().finite().min(0),
  /** Centre of the rear axle group, distance behind the trailer front. */
  rearAxleCentre: positive,
  rearAxles: z.number().int().min(1).max(12),
  wheelsAcross,
  /** How far the kingpin sits ahead of the rear end of the prime mover. */
  tractorKingpinFromRear: z.number().finite().min(0),
});

const defaultSemi: z.infer<typeof semiSchema> = {
  trailerLength: 17,
  trailerWidth: 3,
  kingpin: 1,
  rearAxleCentre: 13,
  rearAxles: 2,
  wheelsAcross: 2,
  tractorKingpinFromRear: 1.5,
};

export const vehicleConfigSchema = z.object({
  /**
   * "modular": prime mover, drawbar and a trailer of two steerable axle modules.
   * "semi": prime mover carrying the front of a semi-trailer on a kingpin (low-bed and similar).
   */
  kind: z.enum(["modular", "semi"]).default("modular"),
  /** Used when kind is "semi". */
  semi: semiSchema.default(defaultSemi),
  tractor: z.object({
    length: positive,
    width: positive,
    /** Ground to the top of the cab. Only used to draw the side view. Null: a typical cab is drawn. */
    height: z.number().finite().positive().max(10).nullable().default(null),
  }),
  /** Diameter of the trailer's wheels. Only used to draw the side view. Null: typical wheels are drawn. */
  wheelDiameter: z.number().finite().positive().max(3).nullable().default(null),
  drawbarLength: z.number().finite().min(0),
  frontModule: z.object({ length: positive, width: positive, axles: z.number().int().min(1).max(40), wheelsAcross }),
  spacerLength: z.number().finite().min(0),
  rearModule: z.object({ length: positive, width: positive, axles: z.number().int().min(1).max(40), wheelsAcross }),
  /** Front bolster / steering centre, distance behind the trailer front. */
  frontPivot: z.number().finite().min(0),
  /** Rear bolster / steering centre, distance behind the trailer front. */
  rearPivot: positive,
  load: z.object({
    length: positive,
    width: positive,
    height: z.number().finite().min(0),
    /** How far the load front sits ahead (+) or behind (-) of the trailer front. */
    frontOffset: z.number().finite(),
    /** Weight of the load in tonnes. For the record only: it does not change the movement. Null when not entered. */
    weight: z.number().finite().min(0).max(10000).nullable().default(null),
  }),
  overallHeight: z.number().finite().min(0),
  /** Sideways (lateral) stability, seen from behind. Vehicles saved before this existed get the defaults. */
  stability: z
    .object({
      /** The sideways tilt the team allows, in degrees. */
      safeAngleDeg: z.number().finite().min(0).max(45).default(7),
      /** Ground to the centre of gravity. Null: the middle of the load is used. */
      cgHeight: z.number().finite().positive().max(20).nullable().default(null),
      /** Across the outer edges of the trailer's wheels. Null: the trailer's width is used. */
      wheelWidth: z.number().finite().positive().max(20).nullable().default(null),
    })
    .prefault({}),
  steering: z.object({
    mode: z.enum(["steered", "passive"]),
    maxAngleDeg: z.number().finite().min(5).max(89),
  }),
  /** Radii as entered from the turning diagram. Reference values only. */
  turning: z.object({
    innerRadius: z.number().finite().positive().nullable(),
    outerRadius: z.number().finite().positive().nullable(),
  }),
});

export type VehicleConfig = z.infer<typeof vehicleConfigSchema>;

/** Values read from the sample GA drawing; used as the starting point for a new vehicle. */
export const defaultVehicleConfig: VehicleConfig = {
  kind: "modular",
  semi: defaultSemi,
  tractor: { length: 7, width: 2.5, height: null },
  wheelDiameter: null,
  drawbarLength: 4.35,
  frontModule: { length: 12, width: 3, axles: 8, wheelsAcross: 2 },
  spacerLength: 12,
  rearModule: { length: 13.9, width: 3, axles: 9, wheelsAcross: 2 },
  frontPivot: 6,
  rearPivot: 30.95,
  load: { length: 41.25, width: 4.2, height: 4.05, frontOffset: 0, weight: null },
  overallHeight: 5.25,
  stability: { safeAngleDeg: 7, cgHeight: null, wheelWidth: null },
  steering: { mode: "steered", maxAngleDeg: 55 },
  turning: { innerRadius: null, outerRadius: null },
};

export interface Geometry {
  /** Distance between the front pivot (front bolster or kingpin) and the rear axle group centre. */
  spacing: number;
  /** How far the trailer front sits ahead of the front pivot. */
  trailerFront: number;
  trailerLength: number;
  /** Where the prime mover is hinged to the trailer, ahead of the front pivot. */
  hingeOffset: number;
  /** Prime mover rear end, measured forward from the hinge (negative when it overlaps the trailer). */
  tractorRear: number;
  /** Hinge to the nose of the prime mover. */
  pullLength: number;
}

export function geometry(c: VehicleConfig): Geometry {
  if (c.kind === "semi") {
    const tractorRear = -c.semi.tractorKingpinFromRear;
    return {
      spacing: Math.max(0.5, c.semi.rearAxleCentre - c.semi.kingpin),
      trailerFront: c.semi.kingpin,
      trailerLength: c.semi.trailerLength,
      hingeOffset: 0,
      tractorRear,
      pullLength: Math.max(0.5, c.tractor.length + tractorRear),
    };
  }
  return {
    spacing: Math.max(0.5, c.rearPivot - c.frontPivot),
    trailerFront: c.frontPivot,
    trailerLength: c.frontModule.length + c.spacerLength + c.rearModule.length,
    hingeOffset: c.frontPivot,
    tractorRear: c.drawbarLength,
    pullLength: c.drawbarLength + c.tractor.length,
  };
}

/** Distance between the front pivot and the rear axle group centre. */
export function pivotSpacing(c: VehicleConfig): number {
  return geometry(c).spacing;
}

export function overallLength(c: VehicleConfig): number {
  const g = geometry(c);
  const rearMost = Math.max(g.trailerLength, c.load.length - c.load.frontOffset);
  return g.hingeOffset + g.pullLength - g.trailerFront + rearMost;
}

export interface Waypoint {
  x: number;
  y: number;
  /** The vehicle stops here and changes direction (forward <-> reverse). */
  cusp?: boolean;
  /** Text shown with the point on the map. */
  note?: string;
}

export const waypointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  cusp: z.boolean().optional(),
  note: z.string().max(1000).optional(),
});

export const sceneDataSchema = z.object({
  /** Geographic position of the local (0, 0) point. Null until the first path point is placed. */
  origin: z.object({ lng: z.number(), lat: z.number() }).nullable(),
  camera: z.object({ lng: z.number(), lat: z.number(), zoom: z.number(), bearing: z.number() }),
  basemap: z.string(),
  waypoints: z.array(waypointSchema),
  startReversed: z.boolean(),
  speedKmh: z.number().positive().max(60),
  margins: z.object({ lateral: z.number().min(0).max(10), overhead: z.number().min(0).max(10) }),
  display: z.object({
    swept: z.boolean(),
    margin: z.boolean(),
    path: z.boolean(),
    /** The numbered path points. */
    points: z.boolean().default(true),
    vehicle: z.boolean(),
    obstacles: z.boolean().default(true),
    labels: z.boolean().default(true),
    dimensions: z.boolean().default(true),
  }),
  /** Scenes saved before version 1.1 have no obstacles or hazards. */
  obstacles: z.array(obstacleSchema).max(300).default([]),
  hazards: z.array(hazardSchema).max(300).default([]),
  /** Measurements drawn on the map. */
  dimensions: z.array(dimensionSchema).max(300).default([]),
});

export type SceneData = z.infer<typeof sceneDataSchema>;

export const defaultSceneData: SceneData = {
  origin: null,
  camera: { lng: 78.9629, lat: 20.5937, zoom: 4.5, bearing: 0 },
  basemap: "satellite",
  waypoints: [],
  startReversed: false,
  speedKmh: 5,
  margins: { lateral: 0.5, overhead: 0.3 },
  display: { swept: true, margin: true, path: true, points: true, vehicle: true, obstacles: true, labels: true, dimensions: true },
  obstacles: [],
  hazards: [],
  dimensions: [],
};
