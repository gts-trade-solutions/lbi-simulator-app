import { poseAt, rectCorners, type SimResult, type VehicleShapes } from "./engine";
import type { Obstacle } from "./obstacle-types";
import type { VehicleConfig } from "./types";

/** Clearances larger than this are reported as "more than". */
export const CHECK_RANGE = 5;

/** Plan outline of an obstacle: a circle, or points joined in order (closed or open). */
export type Outline =
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "poly"; pts: number[]; closed: boolean };

export function outlineOf(o: Obstacle): Outline {
  const c = o.points[0];
  if (o.shape === "circle") return { kind: "circle", cx: c.x, cy: c.y, r: o.diameter / 2 };
  if (o.shape === "box") {
    const a = (o.rotation * Math.PI) / 180;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const hl = o.length / 2;
    const hw = o.width / 2;
    const pts: number[] = [];
    for (const [u, v] of [
      [hl, hw],
      [hl, -hw],
      [-hl, -hw],
      [-hl, hw],
    ]) {
      pts.push(c.x + u * cs - v * sn, c.y + u * sn + v * cs);
    }
    return { kind: "poly", pts, closed: true };
  }
  const pts = o.points.flatMap((p) => [p.x, p.y]);
  return { kind: "poly", pts, closed: o.shape === "polygon" && o.points.length >= 3 };
}

/** Centre and radius of a circle that contains the outline. */
function bounds(s: Outline): [number, number, number] {
  if (s.kind === "circle") return [s.cx, s.cy, s.r];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < s.pts.length; i += 2) {
    x0 = Math.min(x0, s.pts[i]);
    x1 = Math.max(x1, s.pts[i]);
    y0 = Math.min(y0, s.pts[i + 1]);
    y1 = Math.max(y1, s.pts[i + 1]);
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2];
}

function pointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segmentSegment(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    pointSegment(ax, ay, cx, cy, dx, dy),
    pointSegment(bx, by, cx, cy, dx, dy),
    pointSegment(cx, cy, ax, ay, bx, by),
    pointSegment(dx, dy, ax, ay, bx, by),
  );
}

/** Whether a point is inside a closed outline given as flat x, y pairs. */
export function insidePolygon(px: number, py: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const yi = pts[i + 1];
    const yj = pts[j + 1];
    if (yi > py !== yj > py && px < ((pts[j] - pts[i]) * (py - yi)) / (yj - yi) + pts[i]) inside = !inside;
  }
  return inside;
}

/** Distance from a point to an outline: 0 inside a closed one. */
export function pointDistance(s: Outline, px: number, py: number): number {
  if (s.kind === "circle") return Math.max(0, Math.hypot(px - s.cx, py - s.cy) - s.r);
  const n = s.pts.length / 2;
  if (n === 1) return Math.hypot(px - s.pts[0], py - s.pts[1]);
  if (s.closed && insidePolygon(px, py, s.pts)) return 0;
  let best = Infinity;
  const last = s.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    best = Math.min(best, pointSegment(px, py, s.pts[2 * i], s.pts[2 * i + 1], s.pts[2 * j], s.pts[2 * j + 1]));
  }
  return best;
}

const RECT: Extract<Outline, { kind: "poly" }> = { kind: "poly", pts: [], closed: true };

/** Gap between a rectangle (four corners as flat x, y pairs) and an outline: 0 when they touch or overlap. */
export function rectDistance(rect: number[], s: Outline): number {
  RECT.pts = rect;
  if (s.kind === "circle") return Math.max(0, pointDistance(RECT, s.cx, s.cy) - s.r);
  const n = s.pts.length / 2;
  if (n === 1) return pointDistance(RECT, s.pts[0], s.pts[1]);
  // One shape wholly inside the other has no crossing edges.
  if (insidePolygon(s.pts[0], s.pts[1], rect)) return 0;
  if (s.closed && insidePolygon(rect[0], rect[1], s.pts)) return 0;
  let best = Infinity;
  const last = s.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4;
      const d = segmentSegment(rect[2 * k], rect[2 * k + 1], rect[2 * m], rect[2 * m + 1], s.pts[2 * i], s.pts[2 * i + 1], s.pts[2 * j], s.pts[2 * j + 1]);
      if (d === 0) return 0;
      if (d < best) best = d;
    }
  }
  return best;
}

export interface ObstacleResult {
  id: string;
  /**
   * "hit": the swept path touches it (or the vehicle is too tall to pass under).
   * "margin": it is missed, but by less than the safety margin.
   * "clear": no conflict.
   * "unknown": the vehicle passes under it and no clearance height is recorded.
   */
  status: "hit" | "margin" | "clear" | "unknown";
  /** Smallest gap in plan, in metres. 0 on contact, and CHECK_RANGE when the gap is larger than that. */
  distance: number;
  /** Simulation sample of the first contact, or of the closest approach. */
  index: number;
  /** Overhead obstacles: whether any part of the vehicle passes under it. */
  under: boolean;
  /** Overhead obstacles passed under: clearance height minus vehicle height. Null when not measured. */
  spare: number | null;
}

/**
 * Check every obstacle against the vehicle along the whole simulated movement.
 * The vehicle outline is the load, the trailer body and the prime mover, the same parts that
 * make up the swept path. Every part is treated as being as tall as the vehicle's overall height.
 */
export function checkObstacles(
  sim: SimResult,
  config: VehicleConfig,
  shapes: VehicleShapes,
  obstacles: Obstacle[],
  margins: { lateral: number; overhead: number },
): Map<string, ObstacleResult> {
  const results = new Map<string, ObstacleResult>();
  if (sim.n < 2 || !obstacles.length) return results;

  const items = obstacles.map((o) => {
    const outline = outlineOf(o);
    const [bx, by, br] = bounds(outline);
    return { o, outline, bx, by, br, best: CHECK_RANGE, index: 0, done: false };
  });
  // A pit only matters under the wheels: the axle groups and the prime mover. Everything else is
  // checked against the whole swept outline.
  const wheelRects = new Set([...shapes.axleGroups.map((g) => g.rect), shapes.tractor]);
  const outline = [
    ...shapes.sweep.map((p) => ({ ...p, sweep: true, wheel: wheelRects.has(p.rect) })),
    ...shapes.axleGroups
      .filter((g) => !shapes.sweep.some((p) => p.rect === g.rect))
      .map((g) => ({ rect: g.rect, body: "trailer" as const, sweep: false, wheel: true })),
  ];
  const parts = outline.map((p) => ({
    ...p,
    // Circle around the part, about its own middle.
    mid: (p.rect.x0 + p.rect.x1) / 2,
    reach: Math.hypot((p.rect.x1 - p.rect.x0) / 2, p.rect.half),
  }));
  const corners: number[] = [];
  // Every second sample: the vehicle moves 0.1 m between checks.
  const stride = 2;

  for (let i = 0; ; i += stride) {
    const at = Math.min(i, sim.n - 1);
    const pose = poseAt(sim, config, at);
    for (const part of parts) {
      const trailer = part.body === "trailer";
      const ox = trailer ? pose.x : pose.tx;
      const oy = trailer ? pose.y : pose.ty;
      const a = trailer ? pose.th : pose.psi;
      const mx = ox + part.mid * Math.cos(a);
      const my = oy + part.mid * Math.sin(a);
      let ready = false;
      for (const item of items) {
        if (item.done || !(item.o.pit ? part.wheel : part.sweep)) continue;
        if (Math.hypot(mx - item.bx, my - item.by) - part.reach - item.br >= item.best) continue;
        if (!ready) {
          rectCorners(part.rect, ox, oy, a, corners);
          ready = true;
        }
        const d = rectDistance(corners, item.outline);
        if (d < item.best) {
          item.best = d;
          item.index = at;
          if (d === 0) item.done = true;
        }
      }
    }
    if (at === sim.n - 1) break;
  }

  for (const { o, best, index } of items) {
    const touching = best === 0;
    let status: ObstacleResult["status"];
    let spare: number | null = null;
    if (o.overhead) {
      if (!touching) status = "clear";
      else if (o.clearance === null) status = "unknown";
      else {
        spare = o.clearance - config.overallHeight;
        status = spare < 0 ? "hit" : spare < margins.overhead ? "margin" : "clear";
      }
    } else {
      status = touching ? "hit" : best < margins.lateral ? "margin" : "clear";
    }
    results.set(o.id, { id: o.id, status, distance: best, index, under: o.overhead && touching, spare });
  }
  return results;
}

/** Plan area of a closed obstacle in square metres; 0 for a line. */
export function areaOf(o: Obstacle): number {
  if (o.shape === "circle") return (Math.PI * o.diameter * o.diameter) / 4;
  if (o.shape === "box") return o.length * o.width;
  if (o.shape === "line" || o.points.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < o.points.length; i++) {
    const p = o.points[i];
    const q = o.points[(i + 1) % o.points.length];
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice) / 2;
}

/** Rough volume of fill a pit needs, in cubic metres: plan area times depth. Null when it cannot be worked out. */
export function fillVolume(o: Obstacle): number | null {
  const area = areaOf(o);
  return o.pit && o.depth !== null && area > 0 ? area * o.depth : null;
}

/** Size of an obstacle in words, for lists and labels. */
export function describeSize(o: Obstacle): string {
  if (o.shape === "circle") return `Ø ${fmt(o.diameter)} m`;
  if (o.shape === "box") return `${fmt(o.length)} × ${fmt(o.width)} m`;
  const pts = o.points;
  if (o.shape === "line" || pts.length < 3) {
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return `${fmt(len)} m long`;
  }
  // Extent along and across the longest side.
  let ux = 1;
  let uy = 0;
  let longest = 0;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length];
    const l = Math.hypot(q.x - pts[i].x, q.y - pts[i].y);
    if (l > longest) {
      longest = l;
      ux = (q.x - pts[i].x) / l;
      uy = (q.y - pts[i].y) / l;
    }
  }
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (const p of pts) {
    const a = p.x * ux + p.y * uy;
    const b = -p.x * uy + p.y * ux;
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  return `about ${fmt(a1 - a0)} × ${fmt(b1 - b0)} m`;
}

const fmt = (v: number) => (v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, "");

/** One line saying what the check found, for lists and hover cards. */
export function describeResult(o: Obstacle, r: ObstacleResult | undefined, vehicleHeight: number): string {
  if (!r) return "Not checked: draw a path and select a vehicle";
  if (o.overhead) {
    if (!r.under) return "The vehicle does not pass under it";
    if (r.spare === null) return "The vehicle passes under it: enter the clearance height";
    if (r.spare < 0) return `Too low by ${fmt(-r.spare)} m (vehicle ${fmt(vehicleHeight)} m)`;
    return `Passes under with ${fmt(r.spare)} m to spare`;
  }
  if (o.pit) {
    if (r.status === "hit") return "The wheels pass over it";
    if (r.distance >= CHECK_RANGE) return `The wheels stay more than ${CHECK_RANGE} m away`;
    return `${r.status === "margin" ? "Wheels inside the safety margin" : "Wheels clear"}: ${fmt(r.distance)} m gap`;
  }
  if (r.status === "hit") return "The swept path touches it";
  if (r.distance >= CHECK_RANGE) return `Clear by more than ${CHECK_RANGE} m`;
  return `${r.status === "margin" ? "Inside the safety margin" : "Clear"}: ${fmt(r.distance)} m gap`;
}
