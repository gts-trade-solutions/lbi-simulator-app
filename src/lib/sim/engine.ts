import { buildLegs, STEP, type LegPath } from "./path";
import { geometry, pivotSpacing, type VehicleConfig, type Waypoint } from "./types";

export const FLAG_FRONT_LIMIT = 1;
export const FLAG_REAR_LIMIT = 2;

/**
 * The pre-calculated movement: one entry per path sample.
 * (x, y) is the front steering centre, `th` the trailer heading, `psi` the prime mover heading.
 */
export interface SimResult {
  n: number;
  x: Float64Array;
  y: Float64Array;
  th: Float64Array;
  psi: Float64Array;
  /** Steering angle of the front and rear axle groups, radians. */
  dF: Float32Array;
  dR: Float32Array;
  /** Distance travelled so far, metres. */
  dist: Float32Array;
  leg: Uint8Array;
  reverse: Uint8Array;
  flags: Uint8Array;
  /** Indices where the vehicle stops and changes direction. */
  cusps: number[];
  length: number;
}

const wrap = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
/** Fold an angle onto (-90deg, 90deg]: a wheel rolls the same way along a line in either direction. */
const fold = (a: number) => {
  a = wrap(a);
  if (a > Math.PI / 2) a -= Math.PI;
  if (a <= -Math.PI / 2) a += Math.PI;
  return a;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Walk along the path from sample `i` in direction `dir` and return the first
 * point that is `d` away from (cx, cy).
 */
function chordPoint(leg: LegPath, i: number, dir: 1 | -1, cx: number, cy: number, d: number): [number, number] {
  const { xs, ys } = leg;
  let k = i;
  let prev = Math.hypot(xs[k] - cx, ys[k] - cy);
  for (;;) {
    const k2 = k + dir;
    if (k2 < 0 || k2 >= xs.length) return [xs[k], ys[k]];
    const next = Math.hypot(xs[k2] - cx, ys[k2] - cy);
    if (next >= d) {
      const w = next === prev ? 0 : clamp((d - prev) / (next - prev), 0, 1);
      return [xs[k] + (xs[k2] - xs[k]) * w, ys[k] + (ys[k2] - ys[k]) * w];
    }
    k = k2;
    prev = next;
  }
}

/** Length of straight run-in / run-out each leg needs so the look-ups never run off the end. */
export function requiredExtension(c: VehicleConfig): number {
  const g = geometry(c);
  return g.spacing + g.hingeOffset + g.pullLength + 5;
}

/**
 * Move the vehicle along the legs.
 *
 * Model: the trailer (axle modules, spacer and load) is one rigid body. Its front steering
 * centre follows the path exactly. In "steered" mode the rear axle group steers so the rear
 * steering centre tracks the same path, up to the maximum steering angle; beyond that it is
 * held at the limit and the rear cuts in. In "passive" mode the rear axles do not steer.
 * The prime mover and drawbar are treated as one body hinged at the trailer front, aimed
 * along the path ahead of the vehicle.
 */
export function simulateLegs(c: VehicleConfig, legs: LegPath[]): SimResult {
  const g = geometry(c);
  const L = g.spacing;
  const maxSteer = (c.steering.maxAngleDeg * Math.PI) / 180;
  const tol = (0.5 * Math.PI) / 180;
  const pullLength = g.pullLength;
  const maxArticulation = (75 * Math.PI) / 180;

  let total = 0;
  for (const leg of legs) total += leg.end - leg.start + 1;
  total -= Math.max(0, legs.length - 1);
  const n = Math.max(0, total);

  const res: SimResult = {
    n,
    x: new Float64Array(n),
    y: new Float64Array(n),
    th: new Float64Array(n),
    psi: new Float64Array(n),
    dF: new Float32Array(n),
    dR: new Float32Array(n),
    dist: new Float32Array(n),
    leg: new Uint8Array(n),
    reverse: new Uint8Array(n),
    flags: new Uint8Array(n),
    cusps: [],
    length: 0,
  };
  if (n === 0) return res;

  let th = 0;
  let psi = 0;
  let travelled = 0;
  let o = 0;

  legs.forEach((leg, li) => {
    const { xs, ys, start, end } = leg;
    const dir: 1 | -1 = leg.reverse ? -1 : 1;

    if (li === 0) {
      const tangent = Math.atan2(ys[start + 1] - ys[start], xs[start + 1] - xs[start]);
      th = leg.reverse ? wrap(tangent + Math.PI) : tangent;
      psi = th;
      res.x[0] = xs[start];
      res.y[0] = ys[start];
      res.th[0] = th;
      res.psi[0] = psi;
      res.reverse[0] = leg.reverse ? 1 : 0;
      o = 1;
    } else {
      res.cusps.push(o - 1);
    }

    for (let i = start + 1; i <= end; i++) {
      const dx = xs[i] - xs[i - 1];
      const dy = ys[i] - ys[i - 1];
      const ds = Math.hypot(dx, dy);
      const phi = Math.atan2(dy, dx) - th;
      const vfx = ds * Math.cos(phi);
      const vfy = ds * Math.sin(phi);
      let flags = 0;
      let dR = 0;

      if (c.steering.mode === "steered") {
        // Where the rear steering centre should be: on the path, one pivot spacing from the front.
        const [rx, ry] = chordPoint(leg, i, dir === 1 ? -1 : 1, xs[i], ys[i], L);
        const wanted = wrap(Math.atan2(ys[i] - ry, xs[i] - rx) - th);
        const vry = vfy - L * wanted;
        const ideal = vfx === 0 && vry === 0 ? 0 : Math.atan(vry / vfx);
        dR = clamp(ideal, -maxSteer, maxSteer);
        if (Math.abs(ideal) > maxSteer + tol) flags |= FLAG_REAR_LIMIT;
      }
      th = wrap(th + (vfy - vfx * Math.tan(dR)) / L);

      const dF = fold(Math.atan2(dy, dx) - th);
      if (Math.abs(dF) > maxSteer + tol) flags |= FLAG_FRONT_LIMIT;

      // Prime mover: aim from the trailer front at the path ahead of the vehicle.
      const tx = xs[i] + g.hingeOffset * Math.cos(th);
      const ty = ys[i] + g.hingeOffset * Math.sin(th);
      const [qx, qy] = chordPoint(leg, i, dir, tx, ty, Math.max(pullLength, g.hingeOffset + 0.5));
      const turn = wrap(Math.atan2(qy - ty, qx - tx) - psi);
      const maxTurn = Math.max(ds, 1e-6) * 0.3;
      psi = wrap(psi + clamp(turn, -maxTurn, maxTurn));
      psi = wrap(th + clamp(wrap(psi - th), -maxArticulation, maxArticulation));

      travelled += ds;
      res.x[o] = xs[i];
      res.y[o] = ys[i];
      res.th[o] = th;
      res.psi[o] = psi;
      res.dF[o] = dF;
      res.dR[o] = dR;
      res.dist[o] = travelled;
      res.leg[o] = li;
      res.reverse[o] = leg.reverse ? 1 : 0;
      res.flags[o] = flags;
      o++;
    }
  });

  // A short burst at the limit is the rear catching up with a small heading offset (for
  // example straight after a direction change), not a turn the vehicle cannot make.
  const minRun = Math.round(2 / STEP);
  for (let i = 0; i < n; ) {
    if (!res.flags[i]) {
      i++;
      continue;
    }
    let e = i;
    while (e < n && res.flags[e]) e++;
    if (e - i < minRun) res.flags.fill(0, i, e);
    i = e;
  }

  res.length = travelled;
  return res;
}

export function simulate(c: VehicleConfig, waypoints: Waypoint[], startReversed: boolean): SimResult {
  return simulateLegs(c, buildLegs(waypoints, startReversed, requiredExtension(c)));
}

/* ---------------------------------------------------------------- outlines */

export interface Rect {
  /** Extent along the body axis (x forward) and half width, in the body's own frame. */
  x0: number;
  x1: number;
  half: number;
}

export interface AxleGroup {
  rect: Rect;
  count: number;
  /** Wheel sets side by side on each axle line. */
  across: number;
  /** Which steering angle its wheels show. */
  steer: "front" | "rear";
  /** Draw the group as a solid chassis block (axle modules) or wheels only (under a deck). */
  solid: boolean;
}

export interface VehicleShapes {
  /** Trailer parts, relative to the front pivot (x forward). */
  load: Rect;
  chassis: Rect[];
  axleGroups: AxleGroup[];
  /** Positions of the front pivot and the rear axle group centre along the trailer axis. */
  pivots: number[];
  /** Prime mover parts, relative to the hinge. */
  tractor: Rect;
  drawbar: Rect | null;
  /** Everything that sweeps ground, and which body it moves with. */
  sweep: { rect: Rect; body: "trailer" | "tractor" }[];
}

/** Rectangles of each part of the vehicle. */
export function vehicleShapes(c: VehicleConfig): VehicleShapes {
  const g = geometry(c);
  const front = g.trailerFront;
  const loadFront = front + c.load.frontOffset;
  const load: Rect = { x0: loadFront - c.load.length, x1: loadFront, half: c.load.width / 2 };
  const tractor: Rect = { x0: g.tractorRear, x1: g.tractorRear + c.tractor.length, half: c.tractor.width / 2 };
  let chassis: Rect[];
  let axleGroups: AxleGroup[];
  let drawbar: Rect | null = null;

  if (c.kind === "semi") {
    const deck: Rect = { x0: front - c.semi.trailerLength, x1: front, half: c.semi.trailerWidth / 2 };
    const groupLength = Math.min(c.semi.rearAxles * 1.4, c.semi.trailerLength);
    chassis = [deck];
    axleGroups = [
      {
        rect: { x0: -g.spacing - groupLength / 2, x1: -g.spacing + groupLength / 2, half: c.semi.trailerWidth / 2 },
        count: c.semi.rearAxles,
        across: c.semi.wheelsAcross,
        steer: "rear",
        solid: false,
      },
    ];
  } else {
    const fmEnd = front - c.frontModule.length;
    const spEnd = fmEnd - c.spacerLength;
    const frontModule: Rect = { x0: fmEnd, x1: front, half: c.frontModule.width / 2 };
    const rearModule: Rect = { x0: spEnd - c.rearModule.length, x1: spEnd, half: c.rearModule.width / 2 };
    chassis = [{ x0: spEnd, x1: fmEnd, half: 0.3 }];
    axleGroups = [
      { rect: frontModule, count: c.frontModule.axles, across: c.frontModule.wheelsAcross, steer: "front", solid: true },
      { rect: rearModule, count: c.rearModule.axles, across: c.rearModule.wheelsAcross, steer: "rear", solid: true },
    ];
    drawbar = { x0: 0, x1: c.drawbarLength, half: 0.12 };
  }

  const sweep: VehicleShapes["sweep"] = [
    { rect: load, body: "trailer" },
    ...chassis.filter((r) => r.half > 0.5).map((rect) => ({ rect, body: "trailer" as const })),
    ...axleGroups.filter((a) => a.solid).map((a) => ({ rect: a.rect, body: "trailer" as const })),
    { rect: tractor, body: "tractor" },
  ];
  return { load, chassis, axleGroups, pivots: [0, -g.spacing], tractor, drawbar, sweep };
}

export interface Pose {
  x: number;
  y: number;
  th: number;
  psi: number;
  /** Trailer front: the hinge between the trailer and the prime mover. */
  tx: number;
  ty: number;
  dF: number;
  dR: number;
  flags: number;
  reverse: boolean;
  dist: number;
}

/** Pose at a fractional sample index, interpolated between the two neighbours. */
export function poseAt(sim: SimResult, c: VehicleConfig, index: number): Pose {
  const i = clamp(Math.floor(index), 0, sim.n - 1);
  const j = Math.min(sim.n - 1, i + 1);
  const w = clamp(index - i, 0, 1);
  const th = sim.th[i] + wrap(sim.th[j] - sim.th[i]) * w;
  const psi = sim.psi[i] + wrap(sim.psi[j] - sim.psi[i]) * w;
  const x = sim.x[i] + (sim.x[j] - sim.x[i]) * w;
  const y = sim.y[i] + (sim.y[j] - sim.y[i]) * w;
  return {
    x,
    y,
    th,
    psi,
    tx: x + geometry(c).hingeOffset * Math.cos(th),
    ty: y + geometry(c).hingeOffset * Math.sin(th),
    dF: sim.dF[j],
    dR: sim.dR[j],
    flags: sim.flags[j],
    reverse: sim.reverse[j] === 1,
    dist: sim.dist[i] + (sim.dist[j] - sim.dist[i]) * w,
  };
}

/** Corner points of a body-frame rectangle placed at (ox, oy) with heading `a`. */
export function rectCorners(r: Rect, ox: number, oy: number, a: number, out: number[] = []): number[] {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const pts = [r.x1, r.half, r.x1, -r.half, r.x0, -r.half, r.x0, r.half];
  for (let k = 0; k < 8; k += 2) {
    out[k] = ox + pts[k] * cs - pts[k + 1] * sn;
    out[k + 1] = oy + pts[k] * sn + pts[k + 1] * cs;
  }
  return out;
}

/* ---------------------------------------------------------------- timeline */

export interface Timeline {
  /** Time in seconds at which each sample is reached. */
  t: Float32Array;
  duration: number;
}

export function buildTimeline(sim: SimResult, speedKmh: number, cuspPause = 1.5): Timeline {
  const v = Math.max(0.05, speedKmh / 3.6);
  const t = new Float32Array(sim.n);
  let pause = 0;
  let c = 0;
  for (let i = 0; i < sim.n; i++) {
    t[i] = sim.dist[i] / v + pause;
    if (c < sim.cusps.length && sim.cusps[c] === i) {
      pause += cuspPause;
      c++;
    }
  }
  return { t, duration: sim.n ? t[sim.n - 1] : 0 };
}

/** Fractional sample index reached at time `time`. */
export function indexAtTime(tl: Timeline, time: number): number {
  const { t } = tl;
  const n = t.length;
  if (n === 0 || time <= 0) return 0;
  if (time >= t[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= time) lo = mid;
    else hi = mid;
  }
  const span = t[hi] - t[lo];
  return lo + (span > 0 ? (time - t[lo]) / span : 0);
}

/* ---------------------------------------------------------- turning circle */

export interface CircleResult {
  sim: SimResult;
  centre: [number, number];
  guideRadius: number;
  /** Smallest and largest distance from the turn centre reached by any part, in steady state. */
  innerRadius: number;
  outerRadius: number;
  /** Radius followed by the rear steering centre. */
  rearRadius: number;
  frontSteerDeg: number;
  rearSteerDeg: number;
  limited: boolean;
}

/** Drive a straight run-in followed by a constant-radius left turn and measure the swept radii. */
export function turningCircle(c: VehicleConfig, guideRadius: number): CircleResult {
  const pts: [number, number][] = [];
  const runIn = Math.max(20, pivotSpacing(c) + 10);
  for (let d = -runIn; d < 0; d += STEP) pts.push([d, 0]);
  const turns = 1.75;
  const arc = guideRadius * 2 * Math.PI * turns;
  for (let d = 0; d <= arc; d += STEP) {
    const a = d / guideRadius;
    pts.push([guideRadius * Math.sin(a), guideRadius * (1 - Math.cos(a))]);
  }
  const ext = requiredExtension(c);
  // Curve the run-out along the circle so the prime mover keeps turning at the end.
  const legSamples: [number, number][] = pts.slice();
  for (let d = arc + STEP; d <= arc + ext; d += STEP) {
    const a = d / guideRadius;
    legSamples.push([guideRadius * Math.sin(a), guideRadius * (1 - Math.cos(a))]);
  }
  const n = legSamples.length;
  const pre = Math.ceil(ext / STEP);
  const xs = new Float64Array(pre + n);
  const ys = new Float64Array(pre + n);
  for (let k = 0; k < pre; k++) {
    xs[k] = pts[0][0] - (pre - k) * STEP;
    ys[k] = 0;
  }
  for (let i = 0; i < n; i++) {
    xs[pre + i] = legSamples[i][0];
    ys[pre + i] = legSamples[i][1];
  }
  const leg: LegPath = { xs, ys, start: pre, end: pre + pts.length - 1, reverse: false };
  const sim = simulateLegs(c, [leg]);

  const centre: [number, number] = [0, guideRadius];
  const shapes = vehicleShapes(c);
  const from = Math.floor(sim.n - (guideRadius * 2 * Math.PI * 0.5) / STEP);
  let inner = Infinity;
  let outer = 0;
  let limited = false;
  const corners: number[] = [];
  const segDist = (ax: number, ay: number, bx: number, by: number) => {
    const vx = bx - ax;
    const vy = by - ay;
    const w = clamp(((centre[0] - ax) * vx + (centre[1] - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return Math.hypot(ax + vx * w - centre[0], ay + vy * w - centre[1]);
  };
  for (let i = Math.max(0, from); i < sim.n; i += 4) {
    const p = poseAt(sim, c, i);
    if (p.flags) limited = true;
    for (const part of shapes.sweep) {
      const onTrailer = part.body === "trailer";
      rectCorners(part.rect, onTrailer ? p.x : p.tx, onTrailer ? p.y : p.ty, onTrailer ? p.th : p.psi, corners);
      for (let k = 0; k < 8; k += 2) {
        const k2 = (k + 2) % 8;
        outer = Math.max(outer, Math.hypot(corners[k] - centre[0], corners[k + 1] - centre[1]));
        inner = Math.min(inner, segDist(corners[k], corners[k + 1], corners[k2], corners[k2 + 1]));
      }
    }
  }
  const last = poseAt(sim, c, sim.n - 1);
  const L = pivotSpacing(c);
  const rearRadius = Math.hypot(last.x - L * Math.cos(last.th) - centre[0], last.y - L * Math.sin(last.th) - centre[1]);
  return {
    sim,
    centre,
    guideRadius,
    innerRadius: inner,
    outerRadius: outer,
    rearRadius,
    frontSteerDeg: (last.dF * 180) / Math.PI,
    rearSteerDeg: (last.dR * 180) / Math.PI,
    limited,
  };
}

/** Tightest radius the front steering centre can follow with the rear still tracking it. */
export function minGuideRadius(c: VehicleConfig): number {
  const L = pivotSpacing(c);
  const max = (c.steering.maxAngleDeg * Math.PI) / 180;
  return c.steering.mode === "steered" ? L / (2 * Math.sin(max)) : L / Math.sin(max);
}

/**
 * Semi-trailer only: place the rear axle group so a steady turn matches the inner and outer
 * radii of the turning diagram. Uses the steady-state geometry of a trailer that does not steer:
 * the inner limit is the trailer side at the rear axles, the outer limit is the outer front
 * corner of the prime mover. Returns null when the radii are missing or cannot be matched.
 */
export function fitSemiToDiagram(c: VehicleConfig): VehicleConfig | null {
  const inner = c.turning.innerRadius;
  const outer = c.turning.outerRadius;
  if (c.kind !== "semi" || !inner || !outer || inner >= outer) return null;
  const g = geometry(c);
  const half = g.pullLength / 2;
  if (outer <= half) return null;
  // The prime mover spans a chord of the circle the kingpin follows.
  const chordMid = Math.sqrt(outer * outer - half * half) - c.tractor.width / 2;
  if (chordMid <= 0) return null;
  const kingpinRadius = Math.hypot(chordMid, half);
  const rearRadius = inner + Math.max(c.load.width, c.semi.trailerWidth) / 2;
  if (rearRadius >= kingpinRadius) return null;
  const spacing = Math.sqrt(kingpinRadius * kingpinRadius - rearRadius * rearRadius);
  const rearAxleCentre = Math.round((c.semi.kingpin + spacing) * 100) / 100;
  if (rearAxleCentre <= c.semi.kingpin || rearAxleCentre > c.semi.trailerLength) return null;
  return { ...c, semi: { ...c.semi, rearAxleCentre } };
}
