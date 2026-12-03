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

interface Dim {
  label: string;
  /** Ends of the measured length, in drawing pixels along the dimension line. */
  from: number;
  to: number;
  metres: number;
}

/**
 * Top view of the vehicle, drawn to scale and facing left like the GA drawings.
 * The small view shows the main sizes of the load and the whole combination. With `detailed` every part is dimensioned:
 * lengths in rows below the vehicle, widths in columns beside it.
 */
export function VehiclePreview({
  config,
  className = "h-64 w-full",
  detailed = false,
}: {
  config: VehicleConfig;
  className?: string;
  detailed?: boolean;
}) {
  const draw = useCallback(
    ({ ctx, width, height, dpr }: CanvasFrame) => {
      const shapes = vehicleShapes(config);
      const g = geometry(config);
      const max = maxDimensions(config);
      const semi = config.kind === "semi";
      const tr = shapes.tractor;
      const body = shapes.chassis[0];
      const groups = shapes.axleGroups;

      // What to dimension. Lengths are given along the vehicle, measured back from the nose.
      // A trailer position xb (forward of the front pivot) lies noseX - xb behind the nose.
      const noseX = g.hingeOffset + g.pullLength;
      const onTrailer = (xb: number) => noseX - xb;
      const onTractor = (xt: number) => noseX - g.hingeOffset - xt;
      const span = (label: string, x0: number, x1: number): Dim => ({ label, from: Math.min(x0, x1), to: Math.max(x0, x1), metres: Math.abs(x1 - x0) });
      const across = (label: string, w: number): Dim => ({ label, from: -w / 2, to: w / 2, metres: w });

      const rowsBelow: Dim[][] = [];
      const rowsAbove: Dim[][] = [];
      const colsRight: Dim[] = [];
      const colsLeft: Dim[] = [];
      if (detailed) {
        const parts: Dim[] = [span("Prime mover", onTractor(tr.x1), onTractor(tr.x0))];
        if (semi) {
          rowsBelow.push(parts, [span("Trailer", onTrailer(body.x1), onTrailer(body.x0))]);
          colsRight.push(across("Trailer", config.semi.trailerWidth));
        } else {
          if (shapes.drawbar && config.drawbarLength > 0) parts.push(span("Drawbar", onTractor(shapes.drawbar.x1), onTractor(shapes.drawbar.x0)));
          parts.push(span("Front module", onTrailer(groups[0].rect.x1), onTrailer(groups[0].rect.x0)));
          if (config.spacerLength > 0) parts.push(span("Spacer", onTrailer(body.x1), onTrailer(body.x0)));
          parts.push(span("Rear module", onTrailer(groups[1].rect.x1), onTrailer(groups[1].rect.x0)));
          rowsBelow.push(parts);
          colsRight.push(across("Rear module", config.rearModule.width));
          if (config.frontModule.width !== config.rearModule.width) colsLeft.push(across("Front module", config.frontModule.width));
        }
        rowsBelow.push([span("Load", onTrailer(shapes.load.x1), onTrailer(shapes.load.x0))]);
        rowsBelow.push([span("Maximum length", 0, max.length)]);
        rowsAbove.push([span(semi ? "Kingpin to rear axles" : "Between steering centres", onTrailer(0), onTrailer(-g.spacing))]);
        colsRight.push(across("Load", config.load.width));
        if (max.width > config.load.width) colsRight.push(across("Maximum width", max.width));
        colsLeft.unshift(across("Prime mover", config.tractor.width));
      } else {
        // The small view has room for the main sizes only; the full page shows every part.
        rowsBelow.push([span("Load", onTrailer(shapes.load.x1), onTrailer(shapes.load.x0))]);
        rowsBelow.push([span("Maximum length", 0, max.length)]);
        rowsAbove.push([span(semi ? "Kingpin to rear axles" : "Between steering centres", onTrailer(0), onTrailer(-g.spacing))]);
        colsRight.push(across("Load", config.load.width));
        if (max.width > config.load.width) colsRight.push(across("Max.", max.width));
        colsLeft.push(across("", config.tractor.width));
      }

      // Fit the vehicle into what is left after the dimension lines.
      const rowGap = detailed ? 40 : 34;
      const colGap = detailed ? 30 : 32;
      const pad = { left: 16 + colsLeft.length * colGap, right: 16 + colsRight.length * colGap, top: 12 + rowsAbove.length * rowGap, bottom: 12 + rowsBelow.length * rowGap };
      const scale = Math.max(0.1, Math.min((width - pad.left - pad.right) / max.length, (height - pad.top - pad.bottom) / max.width));
      const left = pad.left + (width - pad.left - pad.right - max.length * scale) / 2;
      const cy = pad.top + (height - pad.top - pad.bottom) / 2;
      const half = (max.width * scale) / 2;

      const pose: Pose = { x: 0, y: 0, th: Math.PI, psi: Math.PI, tx: -g.hingeOffset, ty: 0, dF: 0, dR: 0, flags: 0, reverse: false, dist: 0 };
      // The nose of the prime mover sits at `left`.
      ctx.setTransform(scale * dpr, 0, 0, -scale * dpr, (left + noseX * scale) * dpr, cy * dpr);
      drawVehicle(ctx, config, shapes, pose);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = "#64748b";
      ctx.fillStyle = "#334155";
      ctx.lineWidth = 1;
      ctx.font = `${detailed ? 13 : 12}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const text = (d: Dim) => `${d.label ? d.label + " " : ""}${d.metres.toFixed(2)} m`;
      const tick = 5;

      /** A horizontal dimension line at height y. Its label goes below it, or above when `above` is set. */
      const horizontal = (d: Dim, y: number, above: boolean, lower: boolean) => {
        const x0 = left + d.from * scale;
        const x1 = left + d.to * scale;
        ctx.beginPath();
        ctx.moveTo(x0, y - tick);
        ctx.lineTo(x0, y + tick);
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.moveTo(x1, y - tick);
        ctx.lineTo(x1, y + tick);
        ctx.stroke();
        const label = text(d);
        // A label wider than its own line is dropped a step so that neighbours do not collide.
        const offset = (above ? -1 : 1) * (lower ? 25 : 12);
        const w = ctx.measureText(label).width;
        const x = Math.min(width - w / 2 - 2, Math.max(w / 2 + 2, (x0 + x1) / 2));
        ctx.fillText(label, x, y + offset);
      };
      /** A vertical dimension line at x, with its label turned to read along it. */
      const vertical = (d: Dim, x: number, labelSide: 1 | -1) => {
        const y0 = cy + d.from * scale;
        const y1 = cy + d.to * scale;
        ctx.beginPath();
        ctx.moveTo(x - tick, y0);
        ctx.lineTo(x + tick, y0);
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.moveTo(x - tick, y1);
        ctx.lineTo(x + tick, y1);
        ctx.stroke();
        ctx.save();
        ctx.translate(x + labelSide * 12, cy);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(text(d), 0, 0);
        ctx.restore();
      };
      const row = (dims: Dim[], y: number, above: boolean) => {
        let crowded = false;
        dims.forEach((d) => {
          // Stagger a label that does not fit over its own line, alternating with its neighbour.
          const tight = ctx.measureText(text(d)).width + 8 > (d.to - d.from) * scale;
          crowded = tight && !crowded;
          horizontal(d, y, above, crowded);
        });
      };

      rowsBelow.forEach((dims, i) => row(dims, cy + half + 14 + i * rowGap, false));
      rowsAbove.forEach((dims, i) => row(dims, cy - half - 14 - i * rowGap, true));
      colsRight.forEach((d, i) => vertical(d, left + max.length * scale + 14 + i * colGap, 1));
      colsLeft.forEach((d, i) => vertical(d, left - 14 - i * colGap, -1));
    },
    [config, detailed],
  );
  const ref = useCanvas(draw);
  return <canvas ref={ref} className={className} aria-label="Top view of the vehicle, to scale, with dimensions" />;
}

/** The top view over the whole page, with the maximum dimensions. Closes with Esc or the Close button. */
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
    <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Vehicle top view, full page">
      <header className="flex flex-wrap items-center gap-4 border-b border-slate-200 px-5 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-slate-900">{name || "Vehicle"}</h2>
          <p className="text-xs text-slate-500">Top view, to scale, with every length and width. Maximum dimensions include the load.</p>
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
        <VehiclePreview config={config} className="h-full w-full" detailed />
      </div>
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
