import { z } from "zod";
import type { VehicleConfig } from "@/lib/sim/types";
import type { Assignment } from "./interpret";

/**
 * What Claude returns for each kind of drawing. Every value is in metres unless the name says
 * otherwise, and is null when the drawing does not show it.
 */
const metres = z.number().nullable();

export const ESTIMABLE = ["tractorLength", "tractorWidth", "trailerLength", "trailerWidth", "drawbarLength"] as const;

export const dimensionsReadSchema = z.object({
  vehicleType: z.enum(["modular", "semi", "unknown"]),
  overallLength: metres,
  overallHeight: metres,
  loadLength: metres,
  loadWidth: metres,
  loadHeight: metres,
  tractorLength: metres,
  tractorWidth: metres,
  tractorHeight: metres,
  wheelDiameter: metres,
  trailerLength: metres,
  trailerWidth: metres,
  frontModuleLength: metres,
  spacerLength: metres,
  rearModuleLength: metres,
  drawbarLength: metres,
  frontAxleLines: z.number().nullable(),
  rearAxleLines: z.number().nullable(),
  wheelSetsAcross: z.number().nullable(),
  /** Fields measured from the drawing's proportions instead of read from a label. */
  estimated: z.array(z.enum(ESTIMABLE)),
  notes: z.string(),
});

export const turningReadSchema = z.object({
  outerRadius: metres,
  innerRadius: metres,
  maxSteeringAngleDeg: z.number().nullable(),
  wheelSetsAcross: z.number().nullable(),
  notes: z.string(),
});

/** Fields of a stability drawing that may be measured from its proportions. */
export const STABILITY_ESTIMABLE = ["cgHeight", "wheelWidth"] as const;

export const stabilityReadSchema = z.object({
  loadWidth: metres,
  loadHeight: metres,
  overallHeight: metres,
  safeTiltAngleDeg: z.number().nullable(),
  cgHeight: metres,
  wheelWidth: metres,
  estimated: z.array(z.enum(STABILITY_ESTIMABLE)),
  notes: z.string(),
});

export type StabilityRead = z.infer<typeof stabilityReadSchema>;
export type DimensionsRead = z.infer<typeof dimensionsReadSchema>;
export type TurningRead = z.infer<typeof turningReadSchema>;

export type AiRead =
  | { kind: "dimensions"; result: DimensionsRead; model: string }
  | { kind: "turning"; result: TurningRead; model: string }
  | { kind: "stability"; result: StabilityRead; model: string };

const LENGTH_FIELDS = [
  "overallLength",
  "overallHeight",
  "loadLength",
  "loadWidth",
  "loadHeight",
  "tractorLength",
  "tractorWidth",
  "tractorHeight",
  "wheelDiameter",
  "trailerLength",
  "trailerWidth",
  "frontModuleLength",
  "spacerLength",
  "rearModuleLength",
  "drawbarLength",
] as const;

/** A usable length: a real number in a believable range for a vehicle drawing. */
const usable = (v: number | null, min: number, max: number): v is number => v !== null && Number.isFinite(v) && v >= min && v <= max;

/**
 * Turn Claude's reading of a dimensions drawing into the field record used by `layoutPatch`,
 * plus the list shown to the user.
 */
export function dimensionsFields(r: DimensionsRead): { out: Record<string, number>; assigned: Assignment[]; kind?: "modular" | "semi" } {
  const out: Record<string, number> = {};
  const assigned: Assignment[] = [];
  const estimated = new Set<string>(r.estimated);
  for (const field of LENGTH_FIELDS) {
    const v = r[field];
    const min = field === "spacerLength" || field === "drawbarLength" ? 0 : 0.3;
    if (!usable(v, min, 500)) continue;
    // An estimated trailer length would fight the labelled overall length, so it is left out:
    // the trailer is sized from the overall length instead.
    if (field === "trailerLength" && estimated.has(field)) continue;
    assigned.push({ field, value: v, estimated: estimated.has(field) });
    out[field] = v;
  }
  for (const field of ["frontAxleLines", "rearAxleLines"] as const) {
    const v = r[field];
    if (!usable(v, 1, 40)) continue;
    out[field] = Math.round(v);
    assigned.push({ field, value: Math.round(v) });
  }
  if (usable(r.wheelSetsAcross, 1, 16)) {
    out.wheelSetsAcross = Math.round(r.wheelSetsAcross);
    assigned.push({ field: "wheelSetsAcross", value: out.wheelSetsAcross });
  }
  return { out, assigned, kind: r.vehicleType === "unknown" ? undefined : r.vehicleType };
}

/** Turn Claude's reading of a stability drawing into a change to the vehicle, plus the list shown to the user. */
export function stabilityFields(r: StabilityRead): { assigned: Assignment[]; patch: (c: VehicleConfig) => VehicleConfig } {
  const estimated = new Set<string>(r.estimated);
  const assigned: Assignment[] = [];
  const take = (field: string, v: number | null, min: number, max: number) => {
    if (!usable(v, min, max)) return null;
    assigned.push({ field, value: v, estimated: estimated.has(field) });
    return v;
  };
  const loadWidth = take("loadWidth", r.loadWidth, 0.3, 50);
  const loadHeight = take("loadHeight", r.loadHeight, 0.3, 20);
  const overallHeight = take("overallHeight", r.overallHeight, 0.3, 20);
  const angle = take("safeTiltAngleDeg", r.safeTiltAngleDeg, 0, 45);
  const cgHeight = take("cgHeight", r.cgHeight, 0.3, 20);
  const wheelWidth = take("wheelWidth", r.wheelWidth, 0.3, 20);
  return {
    assigned,
    patch: (c) => {
      const next = structuredClone(c);
      if (loadWidth !== null) next.load.width = loadWidth;
      if (loadHeight !== null) next.load.height = loadHeight;
      if (overallHeight !== null) next.overallHeight = overallHeight;
      if (angle !== null) next.stability.safeAngleDeg = angle;
      if (cgHeight !== null) next.stability.cgHeight = cgHeight;
      if (wheelWidth !== null) next.stability.wheelWidth = wheelWidth;
      return next;
    },
  };
}

export function turningFields(r: TurningRead): {
  inner: number | null;
  outer: number | null;
  angle: number | null;
  across: number | null;
  assigned: Assignment[];
} {
  let outer = usable(r.outerRadius, 1, 300) ? r.outerRadius : null;
  let inner = usable(r.innerRadius, 0.5, 300) ? r.innerRadius : null;
  if (inner !== null && outer !== null && inner > outer) [inner, outer] = [outer, inner];
  const angle = usable(r.maxSteeringAngleDeg, 5, 89) ? r.maxSteeringAngleDeg : null;
  const assigned: Assignment[] = [];
  if (outer !== null) assigned.push({ field: "outerRadius", value: outer });
  if (inner !== null) assigned.push({ field: "innerRadius", value: inner });
  if (angle !== null) assigned.push({ field: "maxSteeringAngleDeg", value: angle });
  const across = usable(r.wheelSetsAcross, 1, 16) ? Math.round(r.wheelSetsAcross) : null;
  if (across !== null) assigned.push({ field: "wheelSetsAcross", value: across });
  return { inner, outer, angle, across, assigned };
}
