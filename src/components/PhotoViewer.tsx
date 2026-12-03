"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Maximize, X, ZoomIn, ZoomOut } from "lucide-react";
import { photoUrl } from "@/lib/photo";

interface Request {
  ids: string[];
  index: number;
  /** What the photos belong to, shown above them: "Pole 1", "Narrow road". */
  title: string;
}

let show: ((request: Request) => void) | null = null;

/** Open photos over the whole page, starting at `index`. */
export function openPhotos(ids: string[], index: number, title: string) {
  if (show) show({ ids, index, title });
  else window.open(photoUrl(ids[index]), "_blank", "noopener");
}

/** Zoom is relative to the photo fitted to the page: 1 is fitted, 8 is eight times that. */
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const STEP = 1.5;

interface View {
  zoom: number;
  /** How far the photo is moved from the centre of the page, in pixels. */
  x: number;
  y: number;
}

const FITTED: View = { zoom: 1, x: 0, y: 0 };

const iconButton =
  "flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25 disabled:opacity-30 disabled:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white";

/** Renders the full-page photo viewer for `openPhotos`. Mounted once, in the root layout. */
export function PhotoHost() {
  const [request, setRequest] = useState<Request | null>(null);
  const [index, setIndex] = useState(0);
  const [view, setView] = useState<View>(FITTED);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  /** Pointer position at the last move of a drag, and whether the pointer has moved enough to count as one. */
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    show = (next) => {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      setRequest(next);
      setIndex(next.index);
      setView(FITTED);
    };
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (request) closeRef.current?.focus();
  }, [request]);

  /** Keep the photo from being moved off the page: it can only move by the part that does not fit. */
  const limit = useCallback((next: View): View => {
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage || !image) return next;
    const maxX = Math.max(0, (image.offsetWidth * next.zoom - stage.clientWidth) / 2);
    const maxY = Math.max(0, (image.offsetHeight * next.zoom - stage.clientHeight) / 2);
    return { zoom: next.zoom, x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  }, []);

  /**
   * Change the zoom, keeping the spot at (px, py) under the pointer where it is.
   * (px, py) is measured from the centre of the page; the default is the centre itself.
   */
  const zoomTo = useCallback(
    (zoom: number, px = 0, py = 0) => {
      setView((v) => {
        const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
        if (z === MIN_ZOOM) return FITTED;
        const k = z / v.zoom;
        return limit({ zoom: z, x: px - k * (px - v.x), y: py - k * (py - v.y) });
      });
    },
    [limit],
  );

  // The mouse wheel zooms towards the pointer. It must not scroll the page behind, which needs a
  // listener that is allowed to cancel the scroll.
  const open = request !== null;
  useEffect(() => {
    const stage = stageRef.current;
    if (!open || !stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = stage.getBoundingClientRect();
      const px = e.clientX - box.left - box.width / 2;
      const py = e.clientY - box.top - box.height / 2;
      setView((v) => {
        const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
        if (z === MIN_ZOOM) return FITTED;
        const k = z / v.zoom;
        return limit({ zoom: z, x: px - k * (px - v.x), y: py - k * (py - v.y) });
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [open, limit]);

  const count = request?.ids.length ?? 0;
  const close = useCallback(() => {
    setRequest(null);
    returnFocusRef.current?.focus?.();
  }, []);
  /** Move to the next (+1) or previous (-1) photo, going round at the ends. */
  const step = useCallback(
    (by: number) => {
      if (count < 2) return;
      setIndex((i) => (i + by + count) % count);
      setView(FITTED);
    },
    [count],
  );
  const zoomBy = useCallback((factor: number) => setView((v) => (v.zoom * factor <= MIN_ZOOM ? FITTED : limit({ zoom: Math.min(MAX_ZOOM, v.zoom * factor), x: v.x * Math.min(factor, MAX_ZOOM / v.zoom), y: v.y * Math.min(factor, MAX_ZOOM / v.zoom) }))), [limit]);

  // Keys work wherever the focus is, also after a click on the photo, and never reach the page behind.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") return;
      e.stopPropagation();
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "+" || e.key === "=") zoomBy(STEP);
      else if (e.key === "-") zoomBy(1 / STEP);
      else if (e.key === "0") setView(FITTED);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close, step, zoomBy]);

  if (!request) return null;
  const { ids, title } = request;
  const go = (to: number) => {
    setIndex((to + count) % count);
    setView(FITTED);
  };
  const zoomedIn = view.zoom > MIN_ZOOM;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-slate-950"
      role="dialog"
      aria-modal="true"
      aria-label={`Photos of ${title}`}
    >
      <header className="flex shrink-0 items-center gap-2 px-4 py-3 text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="text-xs text-slate-300" aria-live="polite">
            Photo {index + 1} of {count}
          </p>
        </div>
        <button type="button" className={iconButton} disabled={view.zoom <= MIN_ZOOM} onClick={() => zoomBy(1 / STEP)} title="Zoom out (-)" aria-label="Zoom out">
          <ZoomOut size={18} />
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-slate-200" aria-live="polite" aria-label={`Zoom ${Math.round(view.zoom * 100)} percent`}>
          {Math.round(view.zoom * 100)}%
        </span>
        <button type="button" className={iconButton} disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomBy(STEP)} title="Zoom in (+)" aria-label="Zoom in">
          <ZoomIn size={18} />
        </button>
        <button type="button" className={iconButton} disabled={!zoomedIn} onClick={() => setView(FITTED)} title="Fit to the page (0)" aria-label="Fit to the page">
          <Maximize size={18} />
        </button>
        <a className={`${iconButton} ml-2`} href={photoUrl(ids[index])} target="_blank" rel="noreferrer" title="Open in a new tab" aria-label="Open in a new tab">
          <ExternalLink size={18} />
        </a>
        <button ref={closeRef} type="button" className={iconButton} onClick={close} title="Close (Esc)" aria-label="Close">
          <X size={20} />
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={stageRef}
          className={`absolute inset-0 flex touch-none select-none items-center justify-center overflow-hidden p-4 ${
            zoomedIn ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""
          }`}
          onPointerDown={(e) => {
            dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
            if (zoomedIn) {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
            }
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            d.moved = true;
            d.x = e.clientX;
            d.y = e.clientY;
            if (zoomedIn) setView((v) => limit({ zoom: v.zoom, x: v.x + dx, y: v.y + dy }));
          }}
          onPointerUp={(e) => {
            const d = dragRef.current;
            dragRef.current = null;
            setDragging(false);
            if (!d || d.moved) return;
            // A plain click: on the photo it zooms in at that spot, or back out; beside the photo it closes.
            if (e.target !== imageRef.current) return close();
            const box = e.currentTarget.getBoundingClientRect();
            if (zoomedIn) setView(FITTED);
            else zoomTo(2.5, e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setDragging(false);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the app's own API */}
          <img
            ref={imageRef}
            key={ids[index]}
            src={photoUrl(ids[index])}
            alt={`Photo ${index + 1} of ${count}: ${title}`}
            draggable={false}
            className={`max-h-full max-w-full rounded object-contain ${zoomedIn ? "" : "cursor-zoom-in"} ${dragging ? "" : "transition-transform duration-150"}`}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          />
        </div>
        {count > 1 ? (
          <>
            <button type="button" className={`${iconButton} absolute left-3 top-1/2 -translate-y-1/2 bg-slate-900/70`} onClick={() => go(index - 1)} title="Previous photo (left arrow)" aria-label="Previous photo">
              <ChevronLeft size={22} />
            </button>
            <button type="button" className={`${iconButton} absolute right-3 top-1/2 -translate-y-1/2 bg-slate-900/70`} onClick={() => go(index + 1)} title="Next photo (right arrow)" aria-label="Next photo">
              <ChevronRight size={22} />
            </button>
          </>
        ) : null}
        <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-slate-400">
          {zoomedIn ? "Drag to move · scroll to zoom · click to fit" : "Click or scroll to zoom in"}
        </p>
      </div>

      {count > 1 ? (
        <div className="flex shrink-0 justify-center gap-2 overflow-x-auto px-4 py-3">
          {ids.map((id, i) => (
            <button
              key={id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Photo ${i + 1}`}
              aria-current={i === index}
              className={`h-14 w-14 shrink-0 overflow-hidden rounded border-2 focus-visible:outline-2 focus-visible:outline-white ${i === index ? "border-white" : "border-transparent opacity-60 hover:opacity-100"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the app's own API */}
              <img src={photoUrl(id)} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
