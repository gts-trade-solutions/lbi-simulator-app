import { z } from "zod";
import { COLORS, MARGIN_STYLE, OPACITY } from "@/lib/sim/render";
import { OBSTACLE_COLORS } from "@/lib/sim/render-obstacles";
import { defaultSceneData, type SceneData } from "@/lib/sim/types";

const colour = (fallback: string) => z.string().regex(/^#[0-9a-fA-F]{6}$/).default(fallback);
const shown = z.boolean().default(true);

/**
 * App-wide defaults, edited on the Settings page.
 * "scene" and "video" are starting values: each scene and each export can still change them.
 * "colors" and "opacity" apply to every scene, old and new.
 */
export const appSettingsSchema = z.object({
  scene: z
    .object({
      speedKmh: z.number().positive().max(60).default(defaultSceneData.speedKmh),
      lateralMargin: z.number().min(0).max(10).default(defaultSceneData.margins.lateral),
      overheadMargin: z.number().min(0).max(10).default(defaultSceneData.margins.overhead),
      basemap: z.string().max(40).default(defaultSceneData.basemap),
      show: z.object({ vehicle: shown, swept: shown, margin: shown, path: shown, points: shown, obstacles: shown, labels: shown, dimensions: shown }).prefault({}),
    })
    .prefault({}),
  /** Scene editor: save by itself this many seconds after the last change. */
  autosave: z
    .object({
      enabled: z.boolean().default(true),
      delaySeconds: z.number().min(1).max(120).default(3),
    })
    .prefault({}),
  video: z
    .object({
      fps: z.union([z.literal(30), z.literal(60)]).default(30),
      speed: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8)]).default(2),
    })
    .prefault({}),
  colors: z
    .object({
      swept: colour("#f59e0b"),
      margin: colour("#fde047"),
      pathForward: colour("#22d3ee"),
      pathReverse: colour("#e879f9"),
      limit: colour("#ef4444"),
      obstacleHit: colour("#ef4444"),
      obstacleMargin: colour("#fde047"),
      obstacleClear: colour("#34d399"),
      obstacleUnknown: colour("#c084fc"),
      obstacleRemove: colour("#cbd5e1"),
      hazard: colour("#f97316"),
      dimension: colour("#ffffff"),
    })
    .prefault({}),
  /** "band": filled as wide as the margin. "line": only its outer edge, `lineWidth` pixels thick. */
  margin: z
    .object({
      style: z.enum(["band", "line"]).default("band"),
      lineWidth: z.number().min(1).max(12).default(2),
    })
    .prefault({}),
  opacity: z
    .object({
      swept: z.number().min(0.05).max(1).default(0.4),
      margin: z.number().min(0.05).max(1).default(0.3),
    })
    .prefault({}),
});

export type AppSettings = z.infer<typeof appSettingsSchema>;

export const defaultSettings: AppSettings = appSettingsSchema.parse({});

/** Read stored settings, filling anything missing or invalid with the built-in value. */
export function readSettings(raw: unknown): AppSettings {
  const parsed = appSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : defaultSettings;
}

/** Starting data for a new scene. */
export function sceneFromSettings(s: AppSettings): SceneData {
  return {
    ...defaultSceneData,
    basemap: s.scene.basemap,
    speedKmh: s.scene.speedKmh,
    margins: { lateral: s.scene.lateralMargin, overhead: s.scene.overheadMargin },
    display: { ...s.scene.show },
  };
}

/** Make the drawing code use these colours. Call before painting. */
export function applyAppearance(s: AppSettings) {
  COLORS.swept = s.colors.swept;
  COLORS.margin = s.colors.margin;
  COLORS.pathForward = s.colors.pathForward;
  COLORS.pathReverse = s.colors.pathReverse;
  COLORS.limit = s.colors.limit;
  OBSTACLE_COLORS.hit = s.colors.obstacleHit;
  OBSTACLE_COLORS.margin = s.colors.obstacleMargin;
  OBSTACLE_COLORS.clear = s.colors.obstacleClear;
  OBSTACLE_COLORS.unknown = s.colors.obstacleUnknown;
  OBSTACLE_COLORS.remove = s.colors.obstacleRemove;
  OBSTACLE_COLORS.hazard = s.colors.hazard;
  OBSTACLE_COLORS.dimension = s.colors.dimension;
  OPACITY.swept = s.opacity.swept;
  OPACITY.margin = s.opacity.margin;
  MARGIN_STYLE.style = s.margin.style;
  MARGIN_STYLE.lineWidth = s.margin.lineWidth;
}
