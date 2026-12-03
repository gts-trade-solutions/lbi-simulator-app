import { z } from "zod";

/** Suggested names for a dimension. Any text can be typed instead. */
export const DIMENSION_LABELS = ["Road width", "Carriageway width", "Shoulder width", "Gate opening", "Bridge width", "Gap", "Length"] as const;

/**
 * A measurement drawn on the map: a straight line between two points, or a line through several
 * points (for a length along a curve). Points are on the location's local grid, in metres.
 */
export const dimensionSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().max(80).default("Road width"),
  points: z.array(z.object({ x: z.number().finite(), y: z.number().finite() })).min(1).max(100),
  /**
   * The figure measured on site, in metres. It replaces the distance worked out from the map,
   * which is only as accurate as the imagery. Null: use the map distance.
   */
  measured: z.number().positive().max(100000).nullable().default(null),
  /** Text shown with the dimension on the map. */
  note: z.string().max(1000).default(""),
});

export type Dimension = z.infer<typeof dimensionSchema>;

/** Distance along the drawn line, in metres. */
export function mapLength(d: Dimension): number {
  let total = 0;
  for (let i = 1; i < d.points.length; i++) total += Math.hypot(d.points[i].x - d.points[i - 1].x, d.points[i].y - d.points[i - 1].y);
  return total;
}

/** The value to show: the site figure when there is one, otherwise the map distance. */
export const dimensionValue = (d: Dimension) => d.measured ?? mapLength(d);

/**
 * The text shown with a dimension. A site figure is given as it is; a map distance is marked
 * "about", because it depends on the imagery and on where the points were clicked.
 */
export function dimensionText(d: Dimension): string {
  const value = `${dimensionValue(d).toFixed(2)} m`;
  return `${d.label ? d.label + " " : ""}${d.measured === null ? "≈ " : ""}${value}`;
}
