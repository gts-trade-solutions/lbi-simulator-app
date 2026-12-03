"use client";

import { ArrayBufferTarget, Muxer } from "mp4-muxer";

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  /** Length of the finished video in seconds. */
  duration: number;
  /** Draw the frame for video time `t` (seconds) onto the context. */
  drawFrame: (ctx: CanvasRenderingContext2D, t: number) => void;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Returns why video export cannot run here, or null if it can. */
export function videoExportProblem(): string | null {
  if (typeof window === "undefined") return "Video export runs in the browser.";
  const hasEncoder = "VideoEncoder" in window && "VideoFrame" in window;
  if (hasEncoder) return null;
  // Browsers only offer video encoding on secure pages.
  if (!globalThis.isSecureContext) {
    return "Video export only works when the app is opened over HTTPS (or on localhost). Open the app through its https:// address.";
  }
  return "This browser cannot encode video. Use Chrome or Edge on a desktop computer.";
}

async function pickCodec(width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig> {
  // High, Main, then Baseline profile at level 5.1, which covers up to 4K.
  for (const codec of ["avc1.640033", "avc1.4d0033", "avc1.420033"]) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps };
    const support = await VideoEncoder.isConfigSupported(config);
    if (support.supported) return config;
  }
  throw new Error("This browser cannot encode H.264 video at this size. Try Chrome or Edge on a desktop computer.");
}

/**
 * Render every frame and encode it to an MP4 (H.264). Frames are produced one by one rather
 * than recorded in real time, so the frame rate is exact however slow the computer is.
 */
export async function exportVideo(opts: ExportOptions): Promise<Blob> {
  const problem = videoExportProblem();
  if (problem) throw new Error(problem);
  const { width, height, fps } = opts;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const bitrate = Math.round(Math.min(40e6, Math.max(4e6, width * height * fps * 0.12)));
  const config = await pickCodec(width, height, fps, bitrate);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width, height, frameRate: fps },
    fastStart: "in-memory",
  });
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      failure = err;
    },
  });
  encoder.configure(config);

  const total = Math.max(1, Math.round(opts.duration * fps));
  try {
    for (let f = 0; f <= total; f++) {
      if (opts.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (failure) throw failure;
      opts.drawFrame(ctx, f / fps);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((f * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      encoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();
      // Let the encoder catch up, and keep the page responsive.
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (f % 10 === 0) {
        opts.onProgress(f / total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  opts.onProgress(1);
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
