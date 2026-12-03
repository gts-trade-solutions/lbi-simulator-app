import type { Waypoint } from "./types";

/** Distance between consecutive samples of a path, in metres. */
export const STEP = 0.05;

export interface LegPath {
  /** Dense samples, including a straight extension before `start` and after `end`. */
  xs: Float64Array;
  ys: Float64Array;
  /** Index of the first and last sample of the real (drawn) leg. */
  start: number;
  end: number;
  reverse: boolean;
}

type Pt = [number, number];

/** Centripetal Catmull-Rom spline through the points. Passes through every point without loops. */
function smooth(points: Pt[]): Pt[] {
  if (points.length < 3) return points.slice();
  const out: Pt[] = [points[0]];
  const knot = (a: Pt, b: Pt) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const p0: Pt = i > 0 ? points[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
    const p3: Pt = i + 2 < points.length ? points[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const t0 = 0;
    const t1 = t0 + knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const n = Math.max(8, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.2));
    for (let k = 1; k <= n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const mix = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
        const w = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
      };
      const a1 = mix(p0, p1, t0, t1);
      const a2 = mix(p1, p2, t1, t2);
      const a3 = mix(p2, p3, t2, t3);
      const b1 = mix(a1, a2, t0, t2);
      const b2 = mix(a2, a3, t1, t3);
      out.push(mix(b1, b2, t1, t2));
    }
  }
  return out;
}

/** Resample a polyline so that samples are STEP apart along its length. */
function resample(points: Pt[]): Pt[] {
  const out: Pt[] = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg === 0) continue;
    let d = STEP - carry;
    while (d <= seg) {
      const w = d / seg;
      out.push([a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w]);
      d += STEP;
    }
    carry = seg - (d - STEP);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > 1e-6) out.push(last);
  return out;
}

/** Wrap a dense polyline as a leg, adding straight run-in and run-out extensions. */
export function makeLeg(points: Pt[], reverse: boolean, extension: number): LegPath {
  const n = points.length;
  const ext = Math.ceil(extension / STEP);
  const xs = new Float64Array(n + 2 * ext);
  const ys = new Float64Array(n + 2 * ext);
  const unit = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const t0 = unit(points[0], points[Math.min(n - 1, 4)]);
  const t1 = unit(points[Math.max(0, n - 5)], points[n - 1]);
  for (let k = 0; k < ext; k++) {
    const d = (ext - k) * STEP;
    xs[k] = points[0][0] - t0[0] * d;
    ys[k] = points[0][1] - t0[1] * d;
    const e = (k + 1) * STEP;
    xs[ext + n + k] = points[n - 1][0] + t1[0] * e;
    ys[ext + n + k] = points[n - 1][1] + t1[1] * e;
  }
  for (let i = 0; i < n; i++) {
    xs[ext + i] = points[i][0];
    ys[ext + i] = points[i][1];
  }
  return { xs, ys, start: ext, end: ext + n - 1, reverse };
}

/**
 * Split the waypoints into legs at direction-change points, smooth each leg and sample it.
 * Legs alternate between forward and reverse.
 */
export function buildLegs(waypoints: Waypoint[], startReversed: boolean, extension: number): LegPath[] {
  const groups: Pt[][] = [];
  let current: Pt[] = [];
  waypoints.forEach((w, i) => {
    const p: Pt = [w.x, w.y];
    const prev = current[current.length - 1];
    if (!prev || Math.hypot(prev[0] - p[0], prev[1] - p[1]) > 0.01) current.push(p);
    const isLast = i === waypoints.length - 1;
    if (w.cusp && i > 0 && !isLast) {
      if (current.length >= 2) groups.push(current);
      current = [p];
    }
  });
  if (current.length >= 2) groups.push(current);

  let reverse = startReversed;
  const legs: LegPath[] = [];
  for (const g of groups) {
    const dense = resample(smooth(g));
    if (dense.length >= 2) {
      legs.push(makeLeg(dense, reverse, extension));
      reverse = !reverse;
    }
  }
  return legs;
}
