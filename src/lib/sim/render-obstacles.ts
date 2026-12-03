import { dimensionText, type Dimension } from "./dimensions";
import { obstacleNames, type Hazard, type Obstacle } from "./obstacle-types";
import { outlineOf, type ObstacleResult } from "./obstacles";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const OBSTACLE_COLORS = {
  hit: "#ef4444",
  margin: "#fde047",
  clear: "#34d399",
  unknown: "#c084fc",
  remove: "#cbd5e1",
  unchecked: "#ffffff",
  hazard: "#f97316",
  dimension: "#ffffff",
};

export function obstacleColor(
  o: Obstacle,
  r: ObstacleResult | undefined,
): string {
  if (o.remove) return OBSTACLE_COLORS.remove;
  return r ? OBSTACLE_COLORS[r.status] : OBSTACLE_COLORS.unchecked;
}

export interface ObstacleDrawOptions {
  /** Canvas pixels per CSS pixel, so lines and text keep their size on screen and in video. */
  ui: number;
  selectedId: string | null;
  labels: boolean;
  /** Draw only the shapes or only the labels, so labels can go above the swept path. Both by default. */
  part?: "shapes" | "labels";
}

/**
 * Draw the obstacles of one layer. The context transform must map metres (x east, y north)
 * to canvas pixels. Ground obstacles are drawn below the vehicle and overhead ones above it.
 */
export function drawObstacles(
  ctx: Ctx2D,
  obstacles: Obstacle[],
  results: Map<string, ObstacleResult>,
  layer: "ground" | "overhead",
  opts: ObstacleDrawOptions,
) {
  const m = ctx.getTransform();
  const sx = (x: number, y: number) => m.a * x + m.c * y + m.e;
  const sy = (x: number, y: number) => m.b * x + m.d * y + m.f;
  const pxPerMetre = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
  const u = opts.ui;
  const labels: { x: number; y: number; text: string; color: string }[] = [];
  const names = obstacleNames(obstacles);

  ctx.save();
  // Work in canvas pixels so that line widths and dashes do not scale with the map.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const o of obstacles) {
    if (o.overhead !== (layer === "overhead")) continue;
    const r = results.get(o.id);
    const color = obstacleColor(o, r);
    const selected = o.id === opts.selectedId;
    const s = outlineOf(o);
    let lx: number;
    let ly: number;
    let closed: boolean;

    ctx.beginPath();
    if (s.kind === "circle") {
      const cx = sx(s.cx, s.cy);
      const cy = sy(s.cx, s.cy);
      // Thin poles stay visible when the map is zoomed out.
      const radius = Math.max(s.r * pxPerMetre, 4 * u);
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      lx = cx;
      ly = cy - radius;
      closed = true;
    } else {
      const n = s.pts.length / 2;
      let top = Infinity;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const x = sx(s.pts[2 * i], s.pts[2 * i + 1]);
        const y = sy(s.pts[2 * i], s.pts[2 * i + 1]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        sum += x;
        top = Math.min(top, y);
      }
      if (n === 1)
        ctx.arc(
          sx(s.pts[0], s.pts[1]),
          sy(s.pts[0], s.pts[1]),
          3 * u,
          0,
          Math.PI * 2,
        );
      if (s.closed) ctx.closePath();
      lx = sum / n;
      ly = top;
      closed = s.closed;
    }

    if (closed && opts.part !== "labels") {
      if (o.pit) {
        // A pit is shown as a dark hole with the status colour on its edge.
        ctx.globalAlpha = o.remove ? 0.3 : 0.6;
        ctx.fillStyle = "#0f172a";
        ctx.fill();
      }
      ctx.globalAlpha = o.remove ? 0.18 : o.overhead || o.pit ? 0.2 : 0.35;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    const dash = o.remove ? [3 * u, 5 * u] : o.overhead ? [9 * u, 6 * u] : [];
    if (opts.part !== "labels") {
      ctx.setLineDash([]);
      ctx.strokeStyle = selected ? "#ffffff" : "rgba(15, 23, 42, 0.8)";
      ctx.lineWidth = (selected ? 7 : 4.5) * u;
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5 * u;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (opts.labels && opts.part !== "shapes") {
      let text = names.get(o.id) ?? "";
      if (o.remove) text += o.pit ? " (to fill)" : " (to remove)";
      else if (r?.status === "hit")
        text += o.overhead ? " · TOO LOW" : o.pit ? " · WHEELS OVER" : " · HIT";
      else if (r?.status === "unknown") text += " · height?";
      if (o.overhead && o.clearance !== null) text += ` · ${o.clearance} m`;
      if (o.pit && o.depth !== null) text += ` · ${o.depth} m deep`;
      labels.push({ x: lx, y: ly - 6 * u, text, color });
    }
  }

  ctx.font = `600 ${11 * u}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const l of labels) {
    const w = ctx.measureText(l.text).width + 12 * u;
    const h = 17 * u;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(l.x - w / 2, l.y - h, w, h, 4 * u);
    ctx.fill();
    ctx.fillStyle = l.color;
    ctx.fillRect(l.x - w / 2, l.y - 2 * u, w, 2 * u);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(l.text, l.x, l.y - h / 2 - u);
  }
  ctx.restore();
}

/**
 * Draw the dimensions: a line with end ticks and its value. A figure measured on site is drawn
 * solid; a distance taken from the map is dashed. Same transform rule as drawObstacles.
 */
export function drawDimensions(ctx: Ctx2D, dimensions: Dimension[], opts: ObstacleDrawOptions & { color: string }) {
  const m = ctx.getTransform();
  const u = opts.ui;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${11 * u}px ui-sans-serif, system-ui, sans-serif`;
  for (const d of dimensions) {
    const pts = d.points.map((q) => [m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f]);
    const selected = d.id === opts.selectedId;
    const trace = () => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (pts.length === 1) ctx.arc(pts[0][0], pts[0][1], 3 * u, 0, Math.PI * 2);
      // A tick across each end, at right angles to the line there.
      if (pts.length >= 2) {
        for (const [end, next] of [
          [pts[0], pts[1]],
          [pts[pts.length - 1], pts[pts.length - 2]],
        ]) {
          const len = Math.hypot(next[0] - end[0], next[1] - end[1]) || 1;
          const nx = (-(next[1] - end[1]) / len) * 7 * u;
          const ny = ((next[0] - end[0]) / len) * 7 * u;
          ctx.moveTo(end[0] - nx, end[1] - ny);
          ctx.lineTo(end[0] + nx, end[1] + ny);
        }
      }
    };
    trace();
    ctx.setLineDash([]);
    ctx.strokeStyle = selected ? "#facc15" : "rgba(15, 23, 42, 0.85)";
    ctx.lineWidth = (selected ? 6.5 : 4.5) * u;
    ctx.stroke();
    trace();
    ctx.setLineDash(d.measured === null ? [7 * u, 4 * u] : []);
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 2 * u;
    ctx.stroke();
    ctx.setLineDash([]);

    if (pts.length < 2) continue;
    // The label sits at the middle of the line's length.
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let run = total / 2;
    let lx = pts[0][0];
    let ly = pts[0][1];
    // Unit normal of the line at the label, pointing up or right on screen.
    let nx = 0;
    let ny = -1;
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (run <= seg || i === pts.length - 1) {
        const t = seg ? Math.min(1, run / seg) : 0;
        lx = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
        ly = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
        if (seg) {
          nx = -(pts[i][1] - pts[i - 1][1]) / seg;
          ny = (pts[i][0] - pts[i - 1][0]) / seg;
          if (ny > 0 || (ny === 0 && nx < 0)) {
            nx = -nx;
            ny = -ny;
          }
        }
        break;
      }
      run -= seg;
    }
    const text = dimensionText(d);
    const w = ctx.measureText(text).width + 12 * u;
    const h = 17 * u;
    // A label longer than its line would hide it, so it is set beside the line instead.
    if (total < w + 16 * u) {
      const gap = Math.abs(nx) * (w / 2) + Math.abs(ny) * (h / 2) + 9 * u;
      lx += nx * gap;
      ly += ny * gap;
    }
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.beginPath();
    ctx.roundRect(lx - w / 2, ly - h / 2, w, h, 4 * u);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, lx, ly + u * 0.5);
  }
  ctx.restore();
}

/** Draw hazard pins as numbered warning triangles. Same transform rule as drawObstacles. */
export function drawHazards(
  ctx: Ctx2D,
  hazards: Hazard[],
  opts: ObstacleDrawOptions,
) {
  const m = ctx.getTransform();
  const u = opts.ui;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = "round";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  hazards.forEach((h, i) => {
    const x = m.a * h.x + m.c * h.y + m.e;
    const y = m.b * h.x + m.d * h.y + m.f;
    const size = 13 * u;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size, y + size * 0.75);
    ctx.lineTo(x - size, y + size * 0.75);
    ctx.closePath();
    ctx.strokeStyle =
      h.id === opts.selectedId ? "#ffffff" : "rgba(15, 23, 42, 0.85)";
    ctx.lineWidth = (h.id === opts.selectedId ? 6 : 3.5) * u;
    ctx.stroke();
    ctx.fillStyle = OBSTACLE_COLORS.hazard;
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${11 * u}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(String(i + 1), x, y + 2 * u);
    if (opts.labels) {
      const text = h.category;
      ctx.font = `600 ${11 * u}px ui-sans-serif, system-ui, sans-serif`;
      const w = ctx.measureText(text).width + 12 * u;
      const hh = 17 * u;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - size - 5 * u - hh, w, hh, 4 * u);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x, y - size - 5 * u - hh / 2);
    }
  });
  ctx.restore();
}
