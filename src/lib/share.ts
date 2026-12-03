import { z } from "zod";
import type { GoogleTiles } from "@/lib/basemaps";
import type { AppSettings } from "@/lib/settings";
import type { SceneData } from "@/lib/sim/types";

/** What someone opening a view-only link may see and do. */
export const shareOptionsSchema = z.object({
  /** Notes written on obstacles and hazard pins. */
  notes: z.boolean().default(true),
  /** The removal and filling list. */
  removal: z.boolean().default(true),
  /** Hazard pins. */
  hazards: z.boolean().default(true),
  /** The cautions in the Checks section: turns that are too tight and obstacles in conflict. */
  cautions: z.boolean().default(true),
  /** The numbered points along the path. */
  points: z.boolean().default(true),
  /** Dimensions drawn on the map. */
  dimensions: z.boolean().default(true),
  /** Which map views the viewer can switch between: both, or only satellite or only the normal map. */
  maps: z.enum(["both", "satellite", "streets"]).default("both"),
  /** The "Export video" button. */
  allowExport: z.boolean().default(false),
  /** The link stops working this many days after it was created or last updated. Null: no expiry. */
  expiresInDays: z.number().int().min(1).max(365).nullable().default(null),
});

export type ShareOptions = z.infer<typeof shareOptionsSchema>;

export const defaultShareOptions: ShareOptions = shareOptionsSchema.parse({});

export const pinSchema = z.string().regex(/^\d{4,8}$/, "The PIN must be 4 to 8 digits");

export const shareUpdateInput = z.object({
  options: shareOptionsSchema,
  /** A new PIN, null to remove the PIN, or left out to keep it as it is. */
  pin: pinSchema.nullable().optional(),
  /** Replace the link with a new one, so the old address stops working. */
  newLink: z.boolean().default(false),
});

/** A share link as shown to the signed-in user. */
export interface ShareInfo {
  token: string;
  options: ShareOptions;
  hasPin: boolean;
  expiresAt: string | null;
}

/** Everything the view-only page needs, already filtered by the link's options. */
export interface SharedScene {
  name: string;
  project: string;
  data: SceneData;
  vehicle: { name: string; config: unknown } | null;
  options: ShareOptions;
  settings: AppSettings;
  google: GoogleTiles | null;
}
