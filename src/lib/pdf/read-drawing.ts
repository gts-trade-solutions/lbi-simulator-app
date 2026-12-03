"use client";

import type { OcrLine } from "./interpret";

export interface DrawingRead {
  /** PNG data URL of the page, for showing beside the form. */
  preview: string;
  lines: OcrLine[];
}

type Progress = (message: string) => void;

/** Rasterise page 1 of a PDF (or an image file) at `scale` pixels per page point. */
async function rasterise(file: File, scale: number): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  if (file.type === "application/pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/workers/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    await doc.loadingTask.destroy();
    return { canvas, scale };
  }
  const bitmap = await createImageBitmap(file);
  // Treat an image as a page about 842 points wide so positions are comparable with PDFs.
  const unit = bitmap.width / 842;
  const s = Math.min(scale, (4000 / bitmap.width) * unit);
  canvas.width = Math.round((bitmap.width / unit) * s);
  canvas.height = Math.round((bitmap.height / unit) * s);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { canvas, scale: s };
}

/**
 * Render the drawing as one image for the Claude reader: large enough to read small labels,
 * small enough to send. Also used as the preview beside the form.
 */
export async function renderForAi(file: File): Promise<{ preview: string; mediaType: "image/png" | "image/jpeg"; data: string }> {
  const LONG_EDGE = 2400;
  let canvas: HTMLCanvasElement;
  if (file.type === "application/pdf") {
    const page = (await rasterise(file, 1)).canvas;
    const scale = Math.min(4, LONG_EDGE / Math.max(page.width, page.height));
    canvas = (await rasterise(file, scale)).canvas;
  } else {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
  }
  // PNG keeps thin CAD strokes sharp; photos of drawings are far smaller as JPEG.
  let preview = canvas.toDataURL("image/png");
  let mediaType: "image/png" | "image/jpeg" = "image/png";
  if (preview.length > 3_500_000) {
    preview = canvas.toDataURL("image/jpeg", 0.9);
    mediaType = "image/jpeg";
  }
  return { preview, mediaType, data: preview.slice(preview.indexOf(",") + 1) };
}

/** Which ink to keep: dimension text is usually drawn in one annotation colour. */
type Ink = "red" | "blue" | "dark";

const INKS: Record<Ink, (r: number, g: number, b: number) => boolean> = {
  red: (r, g, b) => r > 140 && g < 120 && b < 120,
  // Blue through teal.
  blue: (r, g, b) => b > 110 && b - r > 50,
  dark: (r, g, b) => r + g + b < 380,
};

/**
 * Build a clean black-on-white image of the dimension text.
 * CAD exports often draw text as thin strokes, which OCR reads poorly, so we keep only one ink
 * colour, remove long straight runs (dimension lines), and thicken what is left.
 * Returns null when the drawing has almost none of that ink.
 */
function textMask(source: HTMLCanvasElement, ink: Ink, runMax: number, dilate: number): HTMLCanvasElement | null {
  const W = source.width;
  const H = source.height;
  const img = source.getContext("2d")!.getImageData(0, 0, W, H);
  const d = img.data;
  let mask = new Uint8Array(W * H);
  let count = 0;
  const keep = INKS[ink];
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (keep(d[i], d[i + 1], d[i + 2])) {
      mask[p] = 1;
      count++;
    }
  }
  if (count < W * H * 0.0002) return null;

  const kill = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; ) {
      if (!mask[y * W + x]) {
        x++;
        continue;
      }
      let e = x;
      while (e < W && mask[y * W + e]) e++;
      if (e - x > runMax) kill.fill(1, y * W + x, y * W + e);
      x = e;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; ) {
      if (!mask[y * W + x]) {
        y++;
        continue;
      }
      let e = y;
      while (e < H && mask[e * W + x]) e++;
      if (e - y > runMax) for (let k = y; k < e; k++) kill[k * W + x] = 1;
      y = e;
    }
  }
  for (let p = 0; p < mask.length; p++) if (kill[p]) mask[p] = 0;

  for (let pass = 0; pass < dilate; pass++) {
    const next = new Uint8Array(mask);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = y * W + x;
        if (mask[p]) next[p - 1] = next[p + 1] = next[p - W] = next[p + W] = 1;
      }
    }
    mask = next;
  }

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    d[i] = d[i + 1] = d[i + 2] = mask[p] ? 0 : 255;
    d[i + 3] = 255;
  }
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  out.getContext("2d")!.putImageData(img, 0, 0);
  return out;
}

function rotateClockwise(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = source.height;
  out.height = source.width;
  const ctx = out.getContext("2d")!;
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(source, 0, 0);
  return out;
}

interface TessLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Read the dimension labels from a drawing. Runs several OCR passes, because each
 * setting catches labels the others miss, and returns every line found.
 */
export async function readDrawing(file: File, onProgress: Progress): Promise<DrawingRead> {
  onProgress("Rendering the drawing…");
  // "plain" passes read the picture as it is, which suits ordinary printed text.
  const passes: { ink: Ink | "plain"; scale: number; runMax: number; dilate: number; rotate: boolean }[] = [
    { ink: "red", scale: 3, runMax: 60, dilate: 1, rotate: false },
    { ink: "red", scale: 4, runMax: 80, dilate: 2, rotate: false },
    { ink: "red", scale: 3, runMax: 60, dilate: 1, rotate: true },
    // Untouched strokes: catches labels that sit on a dimension line and are damaged by its removal.
    { ink: "red", scale: 4, runMax: Infinity, dilate: 0, rotate: false },
    { ink: "blue", scale: 3, runMax: 60, dilate: 0, rotate: false },
    { ink: "blue", scale: 3, runMax: 60, dilate: 0, rotate: true },
    { ink: "blue", scale: 3, runMax: Infinity, dilate: 0, rotate: false },
    { ink: "plain", scale: 2, runMax: Infinity, dilate: 0, rotate: false },
    { ink: "plain", scale: 2, runMax: Infinity, dilate: 0, rotate: true },
    // Smaller renderings: large lettering reads best when it is not blown up further.
    { ink: "blue", scale: 1.5, runMax: Infinity, dilate: 0, rotate: false },
    { ink: "blue", scale: 1.5, runMax: Infinity, dilate: 0, rotate: true },
    { ink: "plain", scale: 1, runMax: Infinity, dilate: 0, rotate: false },
  ];
  const rendered = new Map<number, { canvas: HTMLCanvasElement; scale: number }>();
  for (const p of passes) if (!rendered.has(p.scale)) rendered.set(p.scale, await rasterise(file, p.scale));
  const preview = (await rasterise(file, 1.6)).canvas.toDataURL("image/png");

  onProgress("Loading the text reader…");
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng");
  const lines: OcrLine[] = [];
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    // A drawing with no coloured annotation at all: read its dark ink with the stroke clean-up.
    const base = rendered.get(3)!.canvas;
    const coloured = textMask(base, "red", Infinity, 0) !== null || textMask(base, "blue", Infinity, 0) !== null;
    for (let i = 0; i < passes.length; i++) {
      onProgress(`Reading labels (pass ${i + 1} of ${passes.length})…`);
      const pass = passes[i];
      const { canvas, scale } = rendered.get(pass.scale)!;
      const ink: Ink | "plain" = pass.ink === "red" && !coloured ? "dark" : pass.ink;
      const mask = ink === "plain" ? canvas : textMask(canvas, ink, pass.runMax, pass.dilate);
      if (!mask) continue;
      const input = pass.rotate ? rotateClockwise(mask) : mask;
      const result = await worker.recognize(input, {}, { blocks: true });
      const blocks = (result.data.blocks ?? []) as { paragraphs: { lines: TessLine[] }[] }[];
      for (const block of blocks) {
        for (const para of block.paragraphs) {
          for (const line of para.lines) {
            const text = line.text.trim();
            if (!text) continue;
            const cx = (line.bbox.x0 + line.bbox.x1) / 2;
            const cy = (line.bbox.y0 + line.bbox.y1) / 2;
            // Undo the rotation: rotated (u, v) came from original (v, height - u).
            const x = pass.rotate ? cy : cx;
            const y = pass.rotate ? mask.height - cx : cy;
            lines.push({ text, x: x / scale, y: y / scale, conf: line.confidence });
          }
        }
      }
    }
  } finally {
    await worker.terminate();
  }
  return { preview, lines };
}
