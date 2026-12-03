import { z } from "zod";
import { sceneDataSchema, vehicleConfigSchema } from "@/lib/sim/types";

export const vehicleInput = z.object({
  name: z.string().trim().min(1).max(120),
  config: vehicleConfigSchema,
  dimensionFileId: z.string().nullable().optional(),
  turningFileId: z.string().nullable().optional(),
});

export const projectInput = z.object({
  name: z.string().trim().min(1).max(160),
  client: z.string().trim().max(160).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});

export const sceneCreateInput = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1).max(160),
  vehicleId: z.string().nullable().optional(),
  data: sceneDataSchema.optional(),
});

export const sceneUpdateInput = z.object({
  name: z.string().trim().min(1).max(160),
  vehicleId: z.string().nullable(),
  data: sceneDataSchema,
});
