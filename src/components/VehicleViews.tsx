"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { minGuideRadius, poseAt, turningCircle, vehicleShapes, type Pose } from "@/lib/sim/engine";
import { COLORS, drawSimulation, drawVehicle } from "@/lib/sim/render";
import { geometry, overallLength, type VehicleConfig } from "@/lib/sim/types";
import { useCanvas, type CanvasFrame } from "./useCanvas";

/** The largest size of the whole combination with its load, in metres. */
export function maxDimensions(config: VehicleConfig): { length: number; width: number; height: number } {
  const shapes = vehicleShapes(config);
  return {
    length: overallLength(config),
    width: Math.max(config.load.width, config.tractor.width, ...shapes.chassis.map((r) => r.half * 2), ...shapes.axleGroups.map((a) => a.rect.half * 2)),
    height: config.overallHeight,
  };
}

/* ------------------------------------------------------------ dimensions */

/** One dimension line: what it measures and where it runs, in metres along its own axis. */
interface Dim {
  label: string;
  from: number;
  to: number;
  metres: number;
}

const span = (label: string, a: number, b: number): Dim => ({ label, from: Math.min(a, b), to: Math.max(a, b), metres: Math.abs(b - a) });
const dimText = (d: Dim) => `${d.label ? d.label + " " : ""}${d.metres.toFixed(2)} m`;

/** Positions along the vehicle, measured back from the nose of the prime mover. */
function alongVehicle(config: VehicleConfig) {
  const g = geometry(config);
  const noseX = g.hingeOffset + g.pullLength;
  return {
    noseX,
    /** A trailer position (forward of the front pivot). */
    trailer: (xb: number) => noseX - xb,
    /** A prime mover position (forward of the hinge). */
    tractor: (xt: number) => noseX - g.hingeOffset - xt,
  };
}

/** The length dimensions, as rows from the vehicle outwards. They are the same in the top and the side view. */
function lengthRows(config: VehicleConfig, detailed: boolean): Dim[][] {
  const shapes = vehicleShapes(config);
  const at = alongVehicle(config);
  const load = [span("Load", at.trailer(shapes.load.x1), at.trailer(shapes.load.x0))];
  const overall = [span("Maximum length", 0, overallLength(config))];
  // The small views have room for the main sizes only; the full page shows every part.
  if (!detailed) return [load, overall];
  const tr = shapes.tractor;
  const body = shapes.chassis[0];
  const groups = shapes.axleGroups;
  const parts: Dim[] = [span("Prime mover", at.tractor(tr.x1), at.tractor(tr.x0))];
  if (config.kind === "semi") return [parts, [span("Trailer", at.trailer(body.x1), at.trailer(body.x0))], load, overall];
  if (shapes.drawbar && config.drawbarLength > 0) parts.push(span("Drawbar", at.tractor(shapes.drawbar.x1), at.tractor(shapes.drawbar.x0)));
  parts.push(span("Front module", at.trailer(groups[0].rect.x1), at.trailer(groups[0].rect.x0)));
  if (config.spacerLength > 0) parts.push(span("Spacer", at.trailer(body.x1), at.trailer(body.x0)));
  parts.push(span("Rear module", at.trailer(groups[1].rect.x1), at.trailer(groups[1].rect.x0)));
  return [parts, load, overall];
}

/** Where a view is painted: the nose of the vehicle at `left`, `scale` pixels per metre, inside a band of the canvas. */
interface Placement {
  left: number;
  scale: number;
  /** Top edge and height of the band, in pixels. */
  top: number;
  height: number;
  /** Width of the whole canvas, to keep labels inside it. */
  width: number;
  dpr: number;
}

/** A view of the vehicle: the room its dimension lines need, how tall it is, and how to paint it. */
interface ViewPlan {
  pad: { left: number; right: number; top: number; bottom: number };
  /** Size of the drawing across the vehicle's length, in metres: its width (top view) or height (side view). */
  extent: number;
  paint: (ctx: CanvasRenderingContext2D, at: Placement) => void;
}

const TICK = 5;

/** Drawing tools for dimension lines, in canvas pixels. */
function dimensionTools(ctx: CanvasRenderingContext2D, at: Placement, detailed: boolean) {
  ctx.setTransform(at.dpr, 0, 0, at.dpr, 0, 0);
  ctx.setLineDash([]);
  ctx.strokeStyle = "#64748b";
  ctx.fillStyle = "#334155";
  ctx.lineWidth = 1;
  ctx.font = `${detailed ? 13 : 12}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  /** A horizontal line at height y. Its label goes below it, or above when `above` is set. */
  const horizontal = (d: Dim, y: number, above: boolean, lower: boolean) => {
    const x0 = at.left + d.from * at.scale;
    const x1 = at.left + d.to * at.scale;
    ctx.beginPath();
    ctx.moveTo(x0, y - TICK);
    ctx.lineTo(x0, y + TICK);
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.moveTo(x1, y - TICK);
    ctx.lineTo(x1, y + TICK);
    ctx.stroke();
    const label = dimText(d);
    // A label wider than its own line is dropped a step so that neighbours do not collide.
    const offset = (above ? -1 : 1) * (lower ? 25 : 12);
    const w = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(at.width - w / 2 - 2, Math.max(w / 2 + 2, (x0 + x1) / 2)), y + offset);
  };
  return {
    row: (dims: Dim[], y: number, above: boolean) => {
      let crowded = false;
      dims.forEach((d) => {
        // Stagger a label that does not fit over its own line, alternating with its neighbour.
        const tight = ctx.measureText(dimText(d)).width + 8 > (d.to - d.from) * at.scale;
        crowded = tight && !crowded;
        horizontal(d, y, above, crowded);
      });
    },
    /** A vertical line at x between two heights in pixels, with its label turned to read along it. */
    vertical: (d: Dim, x: number, y0: number, y1: number, labelSide: 1 | -1) => {
      ctx.beginPath();
      ctx.moveTo(x - TICK, y0);
      ctx.lineTo(x + TICK, y0);
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.moveTo(x - TICK, y1);
      ctx.lineTo(x + TICK, y1);
      ctx.stroke();
      ctx.save();
      ctx.translate(x + labelSide * 12, (y0 + y1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(dimText(d), 0, 0);
      ctx.restore();
    },
  };
}

/* --------------------------------------------------------------- top view */

function topPlan(config: VehicleConfig, detailed: boolean): ViewPlan {
  const shapes = vehicleShapes(config);
  const g = geometry(config);
  const at = alongVehicle(config);
  const max = maxDimensions(config);
  const semi = config.kind === "semi";
  const width = (label: string, w: number): Dim => ({ label, from: -w / 2, to: w / 2, metres: w });

  const rowsBelow = lengthRows(config, detailed);
  const rowsAbove = [[span(semi ? "Kingpin to rear axles" : "Between steering centres", at.trailer(0), at.trailer(-g.spacing))]];
  const colsRight: Dim[] = [];
  const colsLeft: Dim[] = [];
  if (detailed) {
    if (semi) colsRight.push(width("Trailer", config.semi.trailerWidth));
    else {
      colsRight.push(width("Rear module", config.rearModule.width));
      if (config.frontModule.width !== config.rearModule.width) colsLeft.push(width("Front module", config.frontModule.width));
    }
    colsRight.push(width("Load", config.load.width));
    if (max.width > config.load.width) colsRight.push(width("Maximum width", max.width));
    colsLeft.unshift(width("Prime mover", config.tractor.width));
  } else {
    colsRight.push(width("Load", config.load.width));
    if (max.width > config.load.width) colsRight.push(width("Max.", max.width));
    colsLeft.push(width("", config.tractor.width));
  }

  const rowGap = detailed ? 40 : 34;
  const colGap = detailed ? 30 : 32;
  const pad = { left: 16 + colsLeft.length * colGap, right: 16 + colsRight.length * colGap, top: 12 + rowsAbove.length * rowGap, bottom: 12 + rowsBelow.length * rowGap };
  return {
    pad,
    extent: max.width,
    paint: (ctx, p) => {
      const cy = p.top + pad.top + (p.height - pad.top - pad.bottom) / 2;
      const half = (max.width * p.scale) / 2;
      const pose: Pose = { x: 0, y: 0, th: Math.PI, psi: Math.PI, tx: -g.hingeOffset, ty: 0, dF: 0, dR: 0, flags: 0, reverse: false, dist: 0 };
      // The nose of the prime mover sits at `left`.
      ctx.setTransform(p.scale * p.dpr, 0, 0, -p.scale * p.dpr, (p.left + at.noseX * p.scale) * p.dpr, cy * p.dpr);
      drawVehicle(ctx, config, shapes, pose);

      const tools = dimensionTools(ctx, p, detailed);
      rowsBelow.forEach((dims, i) => tools.row(dims, cy + half + 14 + i * rowGap, false));
      rowsAbove.forEach((dims, i) => tools.row(dims, cy - half - 14 - i * rowGap, true));
      const end = p.left + max.length * p.scale;
      colsRight.forEach((d, i) => tools.vertical(d, end + 14 + i * colGap, cy + d.from * p.scale, cy + d.to * p.scale, 1));
      colsLeft.forEach((d, i) => tools.vertical(d, p.left - 14 - i * colGap, cy + d.from * p.scale, cy + d.to * p.scale, -1));
    },
  };
}

/* -------------------------------------------------------------- side view */

/** Sizes used when the vehicle does not say: a typical cab, and typical wheels. */
const STANDARD = { cabHeight: 3, tractorWheel: 1, moduleWheel: 0.8, semiWheel: 1, deck: 1.2 };

/**
 * The heights of the side view. The deck height follows from the overall height and the load
 * height; what the vehicle does not record is filled in with standard sizes and flagged.
 */
export function sideHeights(config: VehicleConfig) {
  const implied = config.overallHeight - config.load.height;
  // Heights that do not add up (a load taller than the overall height) cannot give a deck height.
  const deckKnown = implied >= 0.3;
  const deck = deckKnown ? implied : STANDARD.deck;
  const wheelKnown = config.wheelDiameter !== null;
  const wheel = Math.min(config.wheelDiameter ?? (config.kind === "semi" ? STANDARD.semiWheel : STANDARD.moduleWheel), deck * 0.95);
  const cabKnown = config.tractor.height !== null;
  const cab = config.tractor.height ?? STANDARD.cabHeight;
  const top = deckKnown ? config.overallHeight : deck + config.load.height;
  return { deck, deckKnown, wheel, wheelKnown, cab, cabKnown, top, tallest: Math.max(top, cab) };
}

function sidePlan(config: VehicleConfig, detailed: boolean): ViewPlan {
  const shapes = vehicleShapes(config);
  const at = alongVehicle(config);
  const h = sideHeights(config);
  const semi = config.kind === "semi";
  const length = overallLength(config);

  const rowsBelow = lengthRows(config, detailed);
  // Heights are measured up from the ground.
  const colsRight: Dim[] = [span("Deck", 0, h.deck), span("Load", h.deck, h.top), span(detailed ? "Maximum height" : "Max.", 0, h.top)];
  const colsLeft: Dim[] = h.cabKnown ? [span(detailed ? "Prime mover" : "", 0, h.cab)] : [];

  const rowGap = detailed ? 40 : 34;
  const colGap = detailed ? 30 : 32;
  const pad = { left: 16 + colsLeft.length * colGap, right: 16 + colsRight.length * colGap, top: 12, bottom: 12 + rowsBelow.length * rowGap };
  return {
    pad,
    extent: h.tallest,
    paint: (ctx, p) => {
      // The drawing stands on the ground line, centred in the room left by the dimension lines.
      const ground = p.top + pad.top + (p.height - pad.top - pad.bottom + h.tallest * p.scale) / 2;
      const X = (m: number) => p.left + m * p.scale;
      const Y = (m: number) => ground - m * p.scale;
      ctx.setTransform(p.dpr, 0, 0, p.dpr, 0, 0);
      const box = (x0: number, x1: number, y0: number, y1: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.fillRect(X(x0), Y(y1), (x1 - x0) * p.scale, (y1 - y0) * p.scale);
      };
      const wheels = (x0: number, x1: number, count: number, diameter: number) => {
        const pitch = (x1 - x0) / count;
        const r = Math.min(diameter / 2, pitch * 0.47);
        for (let k = 0; k < count; k++) {
          const cx = X(x0 + pitch * (k + 0.5));
          ctx.fillStyle = "#1f2937";
          ctx.beginPath();
          ctx.arc(cx, Y(r), r * p.scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#9ca3af";
          ctx.beginPath();
          ctx.arc(cx, Y(r), r * p.scale * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(0) - 10, ground + 0.5);
      ctx.lineTo(X(length) + 10, ground + 0.5);
      ctx.stroke();

      // Prime mover: a cab at the nose, a frame behind it, one steering axle and the driven axles.
      const nose = at.tractor(shapes.tractor.x1);
      const rear = at.tractor(shapes.tractor.x0);
      const cabLength = Math.min(2.4, (rear - nose) * 0.35);
      const frameTop = Math.min(1.15, h.cab * 0.45);
      box(nose + cabLength, rear, 0.55, frameTop, COLORS.tractor);
      box(nose, nose + cabLength, 0.55, h.cab, COLORS.cab);
      box(nose + cabLength * 0.12, nose + cabLength * 0.55, h.cab * 0.55, h.cab * 0.9, "#bfdbfe");
      const tw = STANDARD.tractorWheel;
      wheels(nose + cabLength * 0.55 - tw / 2, nose + cabLength * 0.55 + tw / 2, 1, tw);
      const driven = rear - nose > 5.5 ? 2 : 1;
      wheels(rear - 0.35 - driven * (tw + 0.25), rear - 0.35, driven, tw);

      // Trailer.
      const frameUnder = Math.min(h.wheel * 0.55, h.deck - 0.1);
      if (semi) {
        const deck = shapes.chassis[0];
        box(at.trailer(deck.x1), at.trailer(deck.x0), Math.max(frameUnder, h.deck - 0.4), h.deck, COLORS.module);
      } else {
        if (shapes.drawbar && config.drawbarLength > 0) {
          const y = Math.min(0.9, h.deck * 0.6);
          box(at.tractor(shapes.drawbar.x1), at.tractor(shapes.drawbar.x0), y - 0.08, y + 0.08, COLORS.drawbar);
        }
        const spacer = shapes.chassis[0];
        if (config.spacerLength > 0) box(at.trailer(spacer.x1), at.trailer(spacer.x0), Math.max(frameUnder, h.deck - 0.45), h.deck, COLORS.drawbar);
        for (const group of shapes.axleGroups) box(at.trailer(group.rect.x1), at.trailer(group.rect.x0), frameUnder, h.deck, COLORS.module);
      }
      for (const group of shapes.axleGroups) wheels(at.trailer(group.rect.x1), at.trailer(group.rect.x0), group.count, h.wheel);

      // Load, on the deck.
      const l0 = at.trailer(shapes.load.x1);
      const l1 = at.trailer(shapes.load.x0);
      box(l0, l1, h.deck, h.top, COLORS.load);
      ctx.strokeStyle = COLORS.loadEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(X(l0), Y(h.top), (l1 - l0) * p.scale, (h.top - h.deck) * p.scale);

      const tools = dimensionTools(ctx, p, detailed);
      rowsBelow.forEach((dims, i) => tools.row(dims, ground + 14 + i * rowGap, false));
      const end = X(length);
      colsRight.forEach((d, i) => tools.vertical(d, end + 14 + i * colGap, Y(d.from), Y(d.to), 1));
      colsLeft.forEach((d, i) => tools.vertical(d, p.left - 14 - i * colGap, Y(d.from), Y(d.to), -1));
    },
  };
}

/* ------------------------------------------------------------- components */

/** Fit one view into a canvas and paint it. */
function paintAlone(plan: ViewPlan, length: number, { ctx, width, height, dpr }: CanvasFrame) {
  const { pad } = plan;
  const scale = Math.max(0.1, Math.min((width - pad.left - pad.right) / length, (height - pad.top - pad.bottom) / plan.extent));
  const left = pad.left + (width - pad.left - pad.right - length * scale) / 2;
  plan.paint(ctx, { left, scale, top: 0, height, width, dpr });
}

interface ViewProps {
  config: VehicleConfig;
  className?: string;
  /** Dimension every part, for a large drawing. The small views show the main sizes only. */
  detailed?: boolean;
}

/** Top view of the vehicle, drawn to scale and facing left like the GA drawings, with its lengths and widths. */
export function VehiclePreview({ config, className = "h-64 w-full", detailed = false }: ViewProps) {
  const draw = useCallback((frame: CanvasFrame) => paintAlone(topPlan(config, detailed), overallLength(config), frame), [config, detailed]);
  const ref = useCanvas(draw);
  return <canvas ref={ref} className={className} aria-label="Top view of the vehicle, to scale, with dimensions" />;
}

/**
 * Side view of the vehicle, to scale and facing left, with its lengths and heights.
 * The lengths, the deck height and the load height are the vehicle's own. The prime mover's cab
 * and the wheels are drawn at standard sizes unless the vehicle gives them.
 */
export function VehicleSideView({ config, className = "h-56 w-full", detailed = false }: ViewProps) {
  const draw = useCallback((frame: CanvasFrame) => paintAlone(sidePlan(config, detailed), overallLength(config), frame), [config, detailed]);
  const ref = useCanvas(draw);
  return <canvas ref={ref} className={className} aria-label="Side view of the vehicle, to scale, with dimensions" />;
}

/** Says which parts of the side view are the vehicle's own sizes and which are a standard outline. */
export function sideViewNote(config: VehicleConfig): string {
  const h = sideHeights(config);
  const assumed = [
    h.deckKnown ? null : "the deck height (the load height and overall height entered do not add up)",
    h.cabKnown ? null : "the prime mover's height",
    h.wheelKnown ? null : "the trailer wheels",
  ].filter(Boolean);
  const base = "Lengths, deck height and load height are to scale. The prime mover's shape and its wheels are a standard outline.";
  return assumed.length ? `${base} Not entered, so drawn at a typical size: ${assumed.join(", ")}.` : base;
}

/** Top view above side view on one drawing, at the same scale and with their noses in line. */
function VehicleDrawings({ config }: { config: VehicleConfig }) {
  const draw = useCallback(
    ({ ctx, width, height, dpr }: CanvasFrame) => {
      const top = topPlan(config, true);
      const side = sidePlan(config, true);
      const length = overallLength(config);
      const heading = 22;
      const gap = 18;
      const padLeft = Math.max(top.pad.left, side.pad.left);
      const padRight = Math.max(top.pad.right, side.pad.right);
      const fixed = top.pad.top + top.pad.bottom + side.pad.top + side.pad.bottom + 2 * heading + gap;
      const scale = Math.max(0.1, Math.min((width - padLeft - padRight) / length, (height - fixed) / (top.extent + side.extent)));
      const left = padLeft + (width - padLeft - padRight - length * scale) / 2;
      const topHeight = top.pad.top + top.extent * scale + top.pad.bottom;
      const sideHeight = side.pad.top + side.extent * scale + side.pad.bottom;
      let y = Math.max(0, (height - topHeight - sideHeight - 2 * heading - gap) / 2);

      const title = (text: string) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#475569";
        ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text.toUpperCase(), 8, y + heading / 2);
        y += heading;
      };
      title("Top view");
      top.paint(ctx, { left, scale, top: y, height: topHeight, width, dpr });
      y += topHeight + gap;
      title("Side view");
      side.paint(ctx, { left, scale, top: y, height: sideHeight, width, dpr });
    },
    [config],
  );
  const ref = useCanvas(draw);
  return <canvas ref={ref} className="h-full w-full" aria-label="Top view and side view of the vehicle, to scale, with every dimension" />;
}

/** Both views over the whole page, with the maximum dimensions. Closes with Esc or the Close button. */
export function VehicleFullView({ config, name, onClose }: { config: VehicleConfig; name: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const max = maxDimensions(config);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const stat = (label: string, value: string) => (
    <div className="rounded-md bg-slate-50 px-3 py-1.5">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-base font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Vehicle top and side view, full page">
      <header className="flex flex-wrap items-center gap-4 border-b border-slate-200 px-5 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-slate-900">{name || "Vehicle"}</h2>
          <p className="text-xs text-slate-500">Top and side view, to the same scale, with every dimension. Maximum dimensions include the load.</p>
        </div>
        <dl className="ml-auto flex flex-wrap gap-2">
          {stat("Maximum length", `${max.length.toFixed(2)} m`)}
          {stat("Maximum width", `${max.width.toFixed(2)} m`)}
          {stat("Maximum height", `${max.height.toFixed(2)} m`)}
          {config.load.weight !== null ? stat("Load weight", `${config.load.weight} t`) : null}
        </dl>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <X size={16} /> Close
        </button>
      </header>
      <div className="min-h-0 flex-1 p-4">
        <VehicleDrawings config={config} />
      </div>
      <p className="border-t border-slate-200 px-5 py-2 text-xs text-slate-500">Side view: {sideViewNote(config)}</p>
    </div>
  );
}

const fmt = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(digits));

/** Drives the vehicle round a constant-radius turn and compares the result with the entered radii. */
export function TurningTest({ config }: { config: VehicleConfig }) {
  const min = minGuideRadius(config);
  const [radius, setRadius] = useState(() => {
    const { innerRadius, outerRadius } = config.turning;
    if (config.kind === "semi" && innerRadius) {
      // The kingpin radius at which a trailer that does not steer has this inner radius.
      const rear = innerRadius + Math.max(config.load.width, config.semi.trailerWidth) / 2;
      return Math.max(Math.ceil(min * 2) / 2, Math.round(Math.hypot(rear, geometry(config).spacing) * 2) / 2);
    }
    return Math.round(Math.max(min + 2, outerRadius ?? 24));
  });
  const result = useMemo(() => turningCircle(config, radius), [config, radius]);
  const scratch = useRef<HTMLCanvasElement | null>(null);

  const draw = useCallback(
    ({ ctx, width, height, dpr, canvas }: CanvasFrame) => {
      const shapes = vehicleShapes(config);
      const extent = Math.max(result.outerRadius, config.turning.outerRadius ?? 0, radius) * 1.08;
      const scale = Math.min(width, height) / (2 * extent);
      const [cx, cy] = result.centre;
      ctx.setTransform(scale * dpr, 0, 0, -scale * dpr, (width / 2 - cx * scale) * dpr, (height / 2 + cy * scale) * dpr);
      scratch.current ??= document.createElement("canvas");
      scratch.current.width = canvas.width;
      scratch.current.height = canvas.height;

      const ring = (r: number, color: string, dash: number[], w = 1.5) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = w / scale;
        ctx.setLineDash(dash.map((d) => d / scale));
        ctx.stroke();
        ctx.setLineDash([]);
      };
      // Only the steady part of the turn, so the straight run-in does not clutter the picture.
      const sim = result.sim;
      drawSimulation(ctx, scratch.current, sim, config, shapes, sim.n - 1, {
        swept: true,
        margin: false,
        marginWidth: 0,
        path: false,
        vehicle: false,
      });
      ring(radius, COLORS.pathForward, [6, 5]);
      ring(result.innerRadius, "#15803d", []);
      ring(result.outerRadius, "#15803d", []);
      if (config.turning.innerRadius) ring(config.turning.innerRadius, "#dc2626", [3, 4]);
      if (config.turning.outerRadius) ring(config.turning.outerRadius, "#dc2626", [3, 4]);
      drawVehicle(ctx, config, shapes, poseAt(sim, config, sim.n - 1));
    },
    [config, radius, result],
  );
  const ref = useCanvas(draw);

  const sliderMin = Math.max(4, Math.floor(min * 0.6));
  const row = "border-t border-slate-100";
  return (
    <div>
      <label className="block">
        <span className="flex items-baseline justify-between text-xs font-medium text-slate-600">
          <span>Radius followed by the front pivot</span>
          <span className="tabular-nums text-slate-900">{radius} m</span>
        </span>
        <input
          type="range"
          min={sliderMin}
          max={80}
          step={0.5}
          value={radius}
          onChange={(e) => setRadius(Number(e.target.value))}
          className="mt-1 w-full"
        />
      </label>
      <canvas ref={ref} className="mt-2 aspect-square w-full rounded-md bg-slate-50" aria-label="Turning circle test" />
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1 font-medium">Radius</th>
            <th className="py-1 text-right font-medium">Simulated</th>
            <th className="py-1 text-right font-medium">From diagram</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className={row}>
            <td className="py-1.5">Inner swept</td>
            <td className="py-1.5 text-right">{fmt(result.innerRadius)} m</td>
            <td className="py-1.5 text-right">{fmt(config.turning.innerRadius)} m</td>
          </tr>
          <tr className={row}>
            <td className="py-1.5">Outer swept</td>
            <td className="py-1.5 text-right">{fmt(result.outerRadius)} m</td>
            <td className="py-1.5 text-right">{fmt(config.turning.outerRadius)} m</td>
          </tr>
          <tr className={row}>
            <td className="py-1.5">Steering angle, front / rear</td>
            <td className="py-1.5 text-right" colSpan={2}>
              {fmt(Math.abs(result.frontSteerDeg))}° / {fmt(Math.abs(result.rearSteerDeg))}°
            </td>
          </tr>
        </tbody>
      </table>
      <p className={`mt-2 text-xs ${result.limited ? "font-medium text-red-700" : "text-slate-500"}`}>
        {result.limited
          ? `This turn is tighter than the vehicle can make at its ${config.steering.maxAngleDeg}° limit. Tightest radius: ${min.toFixed(1)} m.`
          : `Tightest radius the front pivot can follow: ${min.toFixed(1)} m.`}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        Green rings: simulated swept limits. Red dashed rings: radii entered from the turning diagram. Blue dashed ring:
        path of the front pivot (front bolster or kingpin).
      </p>
    </div>
  );
}
