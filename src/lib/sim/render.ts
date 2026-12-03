import { poseAt, rectCorners, type Pose, type Rect, type SimResult, type VehicleShapes } from "./engine";
import type { VehicleConfig } from "./types";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface DrawOptions {
  swept: boolean;
  margin: boolean;
  /** Lateral safety margin in metres, drawn as a band around the swept path. */
  marginWidth: number;
  path: boolean;
  vehicle: boolean;
}

export const COLORS = {
  swept: "#f59e0b",
  margin: "#fde047",
  pathForward: "#22d3ee",
  pathReverse: "#e879f9",
  limit: "#ef4444",
  load: "rgba(249, 115, 22, 0.5)",
  loadEdge: "#9a3412",
  module: "#374151",
  moduleLimit: "#b91c1c",
  axle: "#d1d5db",
  tractor: "#1d4ed8",
  cab: "#1e3a8a",
  drawbar: "#111827",
};

/** How strongly the swept path and the margin band cover the map (0 to 1). */
export const OPACITY = { swept: 0.4, margin: 0.3 };

/**
 * How the clearance margin is drawn: a "band" as wide as the margin, or a "line" along its
 * outer edge, `lineWidth` canvas pixels thick.
 */
export const MARGIN_STYLE: { style: "band" | "line"; lineWidth: number } = { style: "band", lineWidth: 2 };

/** Pixels per metre of the context's current transform. */
function scaleOf(ctx: Ctx2D): number {
  const m = ctx.getTransform();
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
}

function addRect(ctx: Ctx2D, c: number[]) {
  ctx.moveTo(c[0], c[1]);
  ctx.lineTo(c[2], c[3]);
  ctx.lineTo(c[4], c[5]);
  ctx.lineTo(c[6], c[7]);
  ctx.closePath();
}

/**
 * Draw the simulation up to `index`. The context transform must already map metres
 * (x east, y north) to canvas pixels. `scratch` is a canvas of the same pixel size.
 */
export function drawSimulation(
  ctx: Ctx2D,
  scratch: AnyCanvas,
  sim: SimResult,
  config: VehicleConfig,
  shapes: VehicleShapes,
  index: number,
  opts: DrawOptions,
) {
  if (sim.n < 2) return;
  const px = scaleOf(ctx);
  const base = ctx.getTransform();
  const pose = poseAt(sim, config, index);

  if (opts.swept || opts.margin) {
    const sctx = scratch.getContext("2d") as Ctx2D;
    const last = Math.floor(index);
    const stride = Math.max(5, Math.ceil(sim.n / 4000));
    const corners: number[] = [];
    const trace = () => {
      sctx.beginPath();
      const one = (r: Rect, ox: number, oy: number, a: number) => addRect(sctx, rectCorners(r, ox, oy, a, corners));
      const at = (p: Pose) => {
        for (const part of shapes.sweep) {
          if (part.body === "trailer") one(part.rect, p.x, p.y, p.th);
          else one(part.rect, p.tx, p.ty, p.psi);
        }
      };
      for (let i = 0; i <= last; i += stride) at(poseAt(sim, config, i));
      at(pose);
    };
    /**
     * Fill the swept outline, grown outwards by `grow` metres. With `cut` set, the outline grown
     * by `cut` metres is removed again, which leaves a ring outside the swept path.
     */
    const layer = (color: string, alpha: number, grow: number, cut: number | null = null) => {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, scratch.width, scratch.height);
      sctx.setTransform(base);
      trace();
      sctx.fillStyle = color;
      sctx.fill("nonzero");
      if (grow > 0) {
        sctx.strokeStyle = color;
        sctx.lineJoin = "round";
        sctx.lineWidth = grow * 2;
        sctx.stroke();
      }
      if (cut !== null) {
        sctx.globalCompositeOperation = "destination-out";
        sctx.fillStyle = "#000";
        sctx.fill("nonzero");
        if (cut > 0) {
          sctx.strokeStyle = "#000";
          sctx.lineWidth = cut * 2;
          sctx.stroke();
        }
        sctx.globalCompositeOperation = "source-over";
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = alpha;
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();
    };
    // The margin is drawn outside the swept path only, so its colour never mixes with the swept colour.
    if (opts.margin && opts.marginWidth > 0) {
      const inner = MARGIN_STYLE.style === "line" ? Math.max(0, opts.marginWidth - MARGIN_STYLE.lineWidth / px) : 0;
      layer(COLORS.margin, OPACITY.margin, opts.marginWidth, inner);
    }
    if (opts.swept) layer(COLORS.swept, OPACITY.swept, 0);
  }

  if (opts.path) drawPath(ctx, sim, px);
  if (opts.vehicle) drawVehicle(ctx, config, shapes, pose);
}

function drawPath(ctx: Ctx2D, sim: SimResult, px: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const stroke = (from: number, to: number, color: string, width: number, dash: number[]) => {
    ctx.beginPath();
    ctx.moveTo(sim.x[from], sim.y[from]);
    for (let i = from + 4; i < to; i += 4) ctx.lineTo(sim.x[i], sim.y[i]);
    ctx.lineTo(sim.x[to], sim.y[to]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width / px;
    ctx.setLineDash(dash.map((d) => d / px));
    ctx.stroke();
  };
  // One run per leg.
  const legRun = (from: number, to: number) => {
    const reverse = sim.reverse[Math.min(sim.n - 1, from + 1)] === 1;
    stroke(from, to, "rgba(0,0,0,0.55)", 5, []);
    stroke(from, to, reverse ? COLORS.pathReverse : COLORS.pathForward, 2.5, reverse ? [8, 6] : []);
  };
  let from = 0;
  let current = sim.leg[1];
  for (let i = 2; i < sim.n; i++) {
    if (sim.leg[i] !== current) {
      legRun(from, i - 1);
      from = i - 1;
      current = sim.leg[i];
    }
  }
  legRun(from, sim.n - 1);
  // Stretches where a steering limit is exceeded.
  let run = -1;
  for (let i = 0; i <= sim.n; i++) {
    const on = i < sim.n && sim.flags[i] !== 0;
    if (on && run < 0) run = i;
    if (!on && run >= 0) {
      stroke(run, i - 1, COLORS.limit, 6, []);
      run = -1;
    }
  }
  ctx.restore();
}

/** Draw the vehicle at one pose. The context transform must map metres to pixels. */
export function drawVehicle(ctx: Ctx2D, config: VehicleConfig, shapes: VehicleShapes, pose: Pose) {
  const px = scaleOf(ctx);
  const hair = 1 / px;
  const fillRect = (r: Rect) => ctx.fillRect(r.x0, -r.half, r.x1 - r.x0, r.half * 2);

  const axles = (r: Rect, count: number, across: number, steer: number) => {
    const pitch = (r.x1 - r.x0) / count;
    ctx.strokeStyle = COLORS.axle;
    // Many sets side by side are drawn thinner, so they stay apart instead of merging into a block.
    const spacing = across > 2 ? (2 * r.half * 0.8) / (across - 1) : Infinity;
    ctx.lineWidth = Math.max(Math.min(0.28, spacing * 0.6), 2 * hair);
    ctx.lineCap = "butt";
    for (let k = 0; k < count; k++) {
      const cx = r.x0 + pitch * (k + 0.5);
      for (let j = 0; j < across; j++) {
        // Wheel sets spread evenly across the axle line, each turned by the steering angle.
        // Two sets sit at the bogie centres; more than two reach out towards the edges.
        const spread = across <= 1 ? 0 : across === 2 ? 0.55 : 0.8;
        const cy = across <= 1 ? 0 : r.half * spread * (-1 + (2 * j) / (across - 1));
        const len = Math.min(pitch * 0.7, 1.1) / 2;
        ctx.beginPath();
        ctx.moveTo(cx - len * Math.cos(steer), cy - len * Math.sin(steer));
        ctx.lineTo(cx + len * Math.cos(steer), cy + len * Math.sin(steer));
        ctx.stroke();
      }
    }
  };

  // Trailer: axle modules, spacer, then the load on top.
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.th);
  for (const rect of shapes.chassis) {
    ctx.fillStyle = rect.half > 0.5 ? (pose.flags ? COLORS.moduleLimit : COLORS.module) : COLORS.drawbar;
    fillRect(rect);
  }
  for (const group of shapes.axleGroups) {
    if (group.solid) {
      const limited = pose.flags & (group.steer === "front" ? 1 : 2);
      ctx.fillStyle = limited ? COLORS.moduleLimit : COLORS.module;
      fillRect(group.rect);
    }
    // A passive rear group does not steer: its wheels stay in line with the trailer.
    const steer = group.steer === "front" ? pose.dF : config.steering.mode === "steered" ? pose.dR : 0;
    axles(group.rect, group.count, group.across, steer);
  }
  ctx.fillStyle = COLORS.load;
  fillRect(shapes.load);
  ctx.strokeStyle = COLORS.loadEdge;
  ctx.lineWidth = Math.max(0.1, 1.5 * hair);
  ctx.strokeRect(shapes.load.x0, -shapes.load.half, shapes.load.x1 - shapes.load.x0, shapes.load.half * 2);
  // Steering centres (bolsters).
  ctx.fillStyle = "#ffffff";
  for (const x of shapes.pivots) {
    ctx.beginPath();
    ctx.arc(x, 0, Math.max(0.3, 3 * hair), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Prime mover and drawbar, hinged at the trailer front.
  ctx.save();
  ctx.translate(pose.tx, pose.ty);
  ctx.rotate(pose.psi);
  if (shapes.drawbar) {
    ctx.fillStyle = COLORS.drawbar;
    fillRect(shapes.drawbar);
  }
  ctx.fillStyle = COLORS.tractor;
  fillRect(shapes.tractor);
  const t = shapes.tractor;
  const cab = Math.min(2.4, (t.x1 - t.x0) * 0.35);
  ctx.fillStyle = COLORS.cab;
  ctx.fillRect(t.x1 - cab, -t.half, cab, t.half * 2);
  ctx.fillStyle = "#bfdbfe";
  ctx.fillRect(t.x1 - cab * 0.42, -t.half * 0.8, cab * 0.22, t.half * 1.6);
  ctx.restore();
}
