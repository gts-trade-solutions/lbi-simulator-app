import { z } from "zod";

/** A point on the scene's local grid, in metres (x east, y north). */
const point = z.object({ x: z.number().finite(), y: z.number().finite() });

export const OBSTACLE_CATEGORIES = [
  "Building or wall",
  "Pole",
  "Tree",
  "Sign board",
  "Kerb or median",
  "Street furniture",
  "Pit or trench",
  "Overhead cable",
  "Overhead structure",
  "Other",
] as const;

/**
 * The three kinds of obstacle, which decide how it is checked, and the types offered for each.
 * "ground": the vehicle must go round it. "overhead": the vehicle passes under it.
 * "pit": only the wheels must stay off it.
 */
export type ObstacleKind = "ground" | "overhead" | "pit";

export const KIND_CATEGORIES: Record<ObstacleKind, readonly string[]> = {
  ground: ["Building or wall", "Pole", "Tree", "Sign board", "Kerb or median", "Street furniture", "Other"],
  overhead: ["Overhead cable", "Overhead structure", "Tree branch", "Other"],
  pit: ["Pit or trench", "Open drain", "Other"],
};

export const kindOf = (o: { overhead: boolean; pit: boolean }): ObstacleKind => (o.pit ? "pit" : o.overhead ? "overhead" : "ground");

/** The fields to change when an obstacle becomes another kind. Its type is kept if that kind has it. */
export function withKind(o: Obstacle, kind: ObstacleKind): Partial<Obstacle> {
  return {
    overhead: kind === "overhead",
    pit: kind === "pit",
    category: KIND_CATEGORIES[kind].includes(o.category) ? o.category : KIND_CATEGORIES[kind][0],
  };
}

export const HAZARD_CATEGORIES = [
  "Narrow road",
  "Sharp bend",
  "Steep gradient",
  "Weak bridge or culvert",
  "Poor road surface",
  "Overhead line",
  "Roadside structure",
  "Traffic or parking",
  "Other",
] as const;

/**
 * Something the vehicle must not touch, or must pass under.
 *
 * - "circle": `points[0]` is the centre; `diameter` applies (poles, trees).
 * - "box": `points[0]` is the centre; `length`, `width` and `rotation` apply.
 * - "polygon": `points` are the corners of the footprint.
 * - "line": `points` are joined in order and not closed (cables, fences, kerb lines).
 */
export const obstacleSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(120),
  category: z.string().max(40),
  shape: z.enum(["circle", "box", "polygon", "line"]),
  points: z.array(point).min(1).max(200),
  diameter: z.number().positive().max(200).default(0.4),
  length: z.number().positive().max(500).default(4),
  width: z.number().positive().max(500).default(2),
  /** Box only: degrees, anticlockwise from east. */
  rotation: z.number().finite().default(0),
  /** The vehicle passes under it instead of around it. */
  overhead: z.boolean().default(false),
  /** Overhead only: free height above the road, in metres. Null until it has been measured. */
  clearance: z.number().min(0).max(100).nullable().default(null),
  /**
   * A pit, trench or open drain: only the wheels matter, the load may overhang it.
   * It is dealt with by filling instead of removing.
   */
  pit: z.boolean().default(false),
  /** Pit only: depth in metres. Null until it has been measured. */
  depth: z.number().min(0).max(50).nullable().default(null),
  /** Marked to be removed (or, for a pit, filled) before the move. It no longer counts as a conflict. */
  remove: z.boolean().default(false),
  note: z.string().max(2000).default(""),
  /** Ids of uploaded photos. */
  photos: z.array(z.string().max(40)).max(12).default([]),
});

export type Obstacle = z.infer<typeof obstacleSchema>;

/** A photo pin for something worth reporting that has no footprint to check. */
export const hazardSchema = z.object({
  id: z.string().min(1).max(40),
  x: z.number().finite(),
  y: z.number().finite(),
  category: z.string().max(40),
  note: z.string().max(2000).default(""),
  photos: z.array(z.string().max(40)).max(12).default([]),
});

export type Hazard = z.infer<typeof hazardSchema>;

/** Short word used to number obstacles that have no name of their own: "Pole 1", "Pit 2". */
const KIND_WORDS: Record<string, string> = {
  "Building or wall": "Building",
  "Kerb or median": "Kerb",
  "Pit or trench": "Pit",
  "Open drain": "Drain",
  "Tree branch": "Branch",
  "Overhead cable": "Cable",
  "Overhead structure": "Structure",
  Other: "Obstacle",
};

/**
 * The name typed by the user, or "" when there is none. Names the app itself gave to obstacles
 * in earlier versions ("Pole 2", "Obstacle 3") count as none, so those are numbered afresh.
 */
export function ownName(o: Obstacle): string {
  const name = o.name.trim();
  return /^(Pole|Pit|Cable|Obstacle) \d+$/.test(name) ? "" : name;
}

/**
 * The name to show for each obstacle, by id. An obstacle without a name of its own is numbered
 * within its kind, in list order: the first pole is "Pole 1" whatever else is in the list, and
 * the numbers follow when the list is reordered or an obstacle is deleted.
 */
export function obstacleNames(obstacles: Obstacle[]): Map<string, string> {
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const o of obstacles) {
    const own = ownName(o);
    if (own) {
      names.set(o.id, own);
      continue;
    }
    const word = KIND_WORDS[o.category] ?? (o.category === "Other" || !o.category ? (o.pit ? "Pit" : "Obstacle") : o.category);
    const n = (counts.get(word) ?? 0) + 1;
    counts.set(word, n);
    names.set(o.id, `${word} ${n}`);
  }
  return names;
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function newObstacle(shape: Obstacle["shape"], x: number, y: number, pit = false): Obstacle {
  const overhead = shape === "line" && !pit;
  return {
    id: newId(),
    // No name of its own: it is shown as "Pole 1", "Pit 2" and so on (see obstacleNames).
    name: "",
    category: pit ? "Pit or trench" : shape === "circle" ? "Pole" : shape === "line" ? "Overhead cable" : "Building or wall",
    shape,
    points: [{ x, y }],
    diameter: 0.4,
    length: 4,
    width: 2,
    rotation: 0,
    overhead,
    clearance: null,
    pit,
    depth: null,
    remove: false,
    note: "",
    photos: [],
  };
}
