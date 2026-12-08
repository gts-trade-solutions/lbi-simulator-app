"use client";

import { useCallback, useEffect, useState } from "react";
import { Play, RotateCcw, Square } from "lucide-react";
import { Button, Notice } from "@/components/ui";
import { useCanvas, type CanvasFrame } from "@/components/useCanvas";
import { stability, trailerWidth, type Stability } from "@/lib/sim/stability";
import type { VehicleConfig } from "@/lib/sim/types";

const GREEN = "#15803d";
const AMBER = "#b45309";
const RED = "#b91c1c";
const FONT = "12px ui-sans-serif, system-ui, sans-serif";
const rad = (deg: number) => (deg * Math.PI) / 180;

type Phase = "safe" | "past" | "tipped";
const phaseOf = (angle: number, s: Stability): Phase => (angle >= s.tipAngle - 1e-6 ? "tipped" : angle <= s.safeAngle + 1e-6 ? "safe" : "past");
const PHASE_COLOR: Record<Phase, string> = { safe: GREEN, past: AMBER, tipped: RED };

/** The largest tilt the drawing and the slider go to: a little past the tipping angle. */
const maxTilt = (s: Stability) => Math.min(85, Math.ceil(Math.max(s.tipAngle, s.safeAngle) + 5));

/** Rear view of the loaded trailer standing on a cross slope of `angle` degrees. */
function paint({ ctx, width, height, dpr }: CanvasFrame, config: VehicleConfig, s: Stability, angle: number) {
  const w = s.wheelWidth;
  const centre = w / 2;
  const loadW = config.load.width;
  const loadH = config.load.height;
  const deckW = Math.max(trailerWidth(config), w * 0.6);
  const overhang = Math.max(0, (Math.max(loadW, deckW) - w) / 2);
  const roadLeft = -(overhang + 0.5);
  const roadRight = w + overhang + 0.5;
  const top = s.deck + loadH;
  const limit = maxTilt(s);

  // One scale for every tilt, so the picture does not jump while it moves.
  const points: [number, number][] = [
    [roadLeft, 0],
    [roadRight, 0],
    [centre - loadW / 2, s.deck],
    [centre + loadW / 2, s.deck],
    [centre - loadW / 2, top],
    [centre + loadW / 2, top],
    [centre, s.cgHeight],
  ];
  let xMin = 0;
  let xMax = 0;
  let yMin = 0;
  let yMax = 0;
  for (const a of [0, limit / 2, limit]) {
    const cos = Math.cos(rad(a));
    const sin = Math.sin(rad(a));
    for (const [u, v] of points) {
      xMin = Math.min(xMin, u * cos - v * sin);
      xMax = Math.max(xMax, u * cos - v * sin);
      yMin = Math.min(yMin, u * sin + v * cos);
      yMax = Math.max(yMax, u * sin + v * cos);
    }
  }
  const pad = { left: 12, right: 70, top: 14, bottom: 30 };
  const scale = Math.max(1, Math.min((width - pad.left - pad.right) / (xMax - xMin), (height - pad.top - pad.bottom) / (yMax - yMin)));
  const px = pad.left + (width - pad.left - pad.right - (xMax - xMin) * scale) / 2 - xMin * scale;
  const py = height - pad.bottom + yMin * scale;
  const theta = rad(angle);
  const phase = phaseOf(angle, s);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = FONT;
  ctx.lineJoin = "round";

  // Level line through the tipping point.
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(px + roadLeft * scale, py);
  ctx.lineTo(px + roadRight * scale + 14, py);
  ctx.stroke();
  ctx.setLineDash([]);

  // Scale of angles beside the road, with the safe angle and the tipping angle marked on it.
  const gauge = roadRight * scale + 8;
  ctx.beginPath();
  ctx.arc(px, py, gauge, 0, -rad(limit), true);
  ctx.stroke();
  const mark = (deg: number, color: string, label: string) => {
    if (deg > limit) return;
    const cos = Math.cos(rad(deg));
    const sin = Math.sin(rad(deg));
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + (gauge - 6) * cos, py - (gauge - 6) * sin);
    ctx.lineTo(px + (gauge + 6) * cos, py - (gauge + 6) * sin);
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, px + (gauge + 10) * cos, py - (gauge + 10) * sin);
  };
  mark(s.safeAngle, GREEN, `Safe ${s.safeAngle.toFixed(1)}°`);
  mark(s.tipAngle, RED, `Tips ${s.tipAngle.toFixed(1)}°`);

  // The road and the vehicle, drawn in metres in a frame tilted with the road.
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-theta);
  ctx.scale(scale, -scale);
  const line = (pixels: number) => (ctx.lineWidth = pixels / scale);
  ctx.strokeStyle = "#475569";
  line(2.5);
  ctx.beginPath();
  ctx.moveTo(roadLeft, 0);
  ctx.lineTo(roadRight, 0);
  ctx.stroke();

  const semi = config.kind === "semi";
  const wheelH = Math.min(config.wheelDiameter ?? (semi ? 1 : 0.8), s.deck * 0.85);
  ctx.fillStyle = "#64748b";
  ctx.fillRect(centre - deckW / 2, wheelH * 0.8, deckW, s.deck - wheelH * 0.8);
  const sets = Math.min(8, semi ? config.semi.wheelsAcross : config.rearModule.wheelsAcross);
  const tyre = w / (sets + (sets - 1) * 0.6);
  ctx.fillStyle = "#1f2937";
  for (let i = 0; i < sets; i++) ctx.fillRect(i * tyre * 1.6, 0, tyre, wheelH);

  const loadColor = phase === "tipped" ? RED : AMBER;
  ctx.fillStyle = phase === "tipped" ? "rgba(185,28,28,0.14)" : "rgba(180,83,9,0.14)";
  ctx.strokeStyle = loadColor;
  ctx.fillRect(centre - loadW / 2, s.deck, loadW, loadH);
  line(1.5);
  ctx.strokeRect(centre - loadW / 2, s.deck, loadW, loadH);
  line(0.75);
  ctx.beginPath();
  ctx.moveTo(centre - loadW / 2, s.deck);
  ctx.lineTo(centre + loadW / 2, top);
  ctx.moveTo(centre + loadW / 2, s.deck);
  ctx.lineTo(centre - loadW / 2, top);
  ctx.stroke();
  ctx.restore();

  // The weight acts straight down from the centre of gravity. It tips when that line passes the outer wheel.
  const cgX = px + scale * (centre * Math.cos(theta) - s.cgHeight * Math.sin(theta));
  const cgY = py - scale * (centre * Math.sin(theta) + s.cgHeight * Math.cos(theta));
  const groundY = py - (cgX - px) * Math.tan(theta);
  const color = PHASE_COLOR[phase];
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  const tip = Math.min(height - 4, Math.max(groundY, py) + 20);
  ctx.beginPath();
  ctx.moveTo(cgX, cgY);
  ctx.lineTo(cgX, tip - 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cgX, tip);
  ctx.lineTo(cgX - 5, tip - 9);
  ctx.lineTo(cgX + 5, tip - 9);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cgX, cgY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // The outer wheel edge it would tip over.
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(px, py, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // The tilt now.
  if (angle > 0.05) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, py, Math.min(gauge - 12, 46), 0, -theta, true);
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.font = `600 ${FONT}`;
  ctx.fillText(`Tilt ${angle.toFixed(1)}°`, px + roadRight * scale + 14, py + 8);
}

/** Seconds and degrees of the animation: level, up to the safe angle, a pause, on to the tipping angle. */
function timeline(s: Stability): [number, number][] {
  const speed = 5; // degrees a second
  const keys: [number, number][] = [[0, 0]];
  const add = (seconds: number, angle: number) => keys.push([keys[keys.length - 1][0] + seconds, angle]);
  add(0.5, 0);
  if (s.ok && s.safeAngle > 0) {
    add(Math.max(0.6, s.safeAngle / speed), s.safeAngle);
    add(1.2, s.safeAngle);
  }
  add(Math.max(0.6, (s.tipAngle - keys[keys.length - 1][1]) / speed), s.tipAngle);
  add(1.5, s.tipAngle);
  return keys;
}

function angleAt(keys: [number, number][], t: number): number {
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a0] = keys[i - 1];
      const [t1, a1] = keys[i];
      return t1 === t0 ? a1 : a0 + ((a1 - a0) * (t - t0)) / (t1 - t0);
    }
  }
  return keys[keys.length - 1][1];
}

const PHASE_TEXT: Record<Phase, string> = {
  safe: "within the safe angle",
  past: "past the safe angle, not tipping yet",
  tipped: "the weight is outside the wheels: it tips over",
};

/**
 * The sideways stability check: a rear view that tilts from level to the safe angle and on to the
 * angle at which the vehicle tips, with both angles marked.
 */
export function StabilityCheck({ config }: { config: VehicleConfig }) {
  const s = stability(config);
  /** Null: the drawing rests at the safe angle. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const limit = maxTilt(s);
  const angle = Math.min(limit, chosen ?? s.safeAngle);
  const phase = phaseOf(angle, s);

  const { safeAngle, tipAngle, ok } = s;
  useEffect(() => {
    if (!playing) return;
    const keys = timeline({ safeAngle, tipAngle, ok } as Stability);
    const total = keys[keys.length - 1][0];
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = (now - start) / 1000;
      setChosen(angleAt(keys, t));
      if (t >= total) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, safeAngle, tipAngle, ok]);

  const draw = useCallback((frame: CanvasFrame) => paint(frame, config, stability(config), angle), [config, angle]);
  const ref = useCanvas(draw);

  const stat = "rounded-md bg-slate-50 px-2 py-2";
  return (
    <div>
      <canvas
        ref={ref}
        className="h-72 w-full"
        aria-label={`Rear view of the loaded trailer tilted ${angle.toFixed(1)} degrees. Safe angle ${s.safeAngle.toFixed(1)} degrees, tips at ${s.tipAngle.toFixed(1)} degrees.`}
      />
      <p className="mt-1 text-center text-xs font-medium" style={{ color: PHASE_COLOR[phase] }} aria-live="polite">
        Tilt {angle.toFixed(1)}°: {PHASE_TEXT[phase]}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" onClick={() => setPlaying((p) => !p)}>
          {playing ? <Square size={13} /> : <Play size={13} />} {playing ? "Stop" : "Play"}
        </Button>
        <input
          type="range"
          min={0}
          max={limit}
          step={0.1}
          value={angle}
          onChange={(e) => {
            setPlaying(false);
            setChosen(Number(e.target.value));
          }}
          className="min-w-0 flex-1"
          aria-label="Tilt angle in degrees"
        />
        <Button
          size="sm"
          onClick={() => {
            setPlaying(false);
            setChosen(null);
          }}
          title="Back to the safe angle"
        >
          <RotateCcw size={13} /> Safe angle
        </Button>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className={stat}>
          <dt className="text-slate-500">Safe angle</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums" style={{ color: GREEN }}>
            {s.safeAngle.toFixed(1)}°
          </dd>
        </div>
        <div className={stat}>
          <dt className="text-slate-500">Tips over at</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums" style={{ color: RED }}>
            {s.tipAngle.toFixed(1)}°
          </dd>
        </div>
        <div className={stat}>
          <dt className="text-slate-500">Room to spare</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{s.ok ? `${(s.tipAngle - s.safeAngle).toFixed(1)}°` : "none"}</dd>
        </div>
      </dl>
      {s.ok ? null : (
        <div className="mt-3">
          <Notice>The safe angle is not below the tipping angle: the vehicle would tip before reaching it. Check the values.</Notice>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Centre of gravity {s.cgHeight.toFixed(2)} m above the ground{s.cgAssumed ? " (not entered: the middle of the load)" : ""}, wheels{" "}
        {s.wheelWidth.toFixed(2)} m across{s.wheelAssumed ? " (not entered: the trailer's width)" : ""}.
      </p>
      <p className="mt-1 text-xs text-slate-500">
        The tipping angle is where the weight, acting straight down from the centre of gravity, passes the outer wheel. It treats the vehicle
        as rigid and standing still: suspension and tyre give, wind and movement all lower the real limit.
      </p>
    </div>
  );
}
