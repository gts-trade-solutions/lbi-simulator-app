"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { addProtocol, Map as MapLibreMap, Marker, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, CornerUpLeft, Film, MessageSquareText, MousePointerClick, Check, Redo2, Save, Search, Share2, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { BRAND_URL, BRAND_WORDMARK, BrandLogo } from "@/components/BrandLogo";
import { confirmDialog } from "@/components/confirm";
import { DimensionPanel } from "@/components/DimensionPanel";
import { ObstaclePanel, type Pick, type Tool } from "@/components/ObstaclePanel";
import { PlaybackBar } from "@/components/PlaybackBar";
import { ShareDialog } from "@/components/ShareDialog";
import { useDragMarkers, type MarkerSpec } from "@/components/useDragMarkers";
import { useHistoryState } from "@/components/useHistoryState";
import { Button, inputClass, Notice, NumberField } from "@/components/ui";
import { availableBasemaps, basemapStyle, type GoogleTiles } from "@/lib/basemaps";
import { api, errorMessage, type SceneRow, type VehicleRow } from "@/lib/client";
import { ESRI_PROTOCOL, esriProtocol } from "@/lib/esri-tiles";
import { parseLatLng, toLngLat, toLocal } from "@/lib/geo";
import { photoUrl } from "@/lib/photo";
import type { SharedScene } from "@/lib/share";
import { applyAppearance, defaultSettings, readSettings, type AppSettings } from "@/lib/settings";
import { Player } from "@/lib/player";
import {
  buildTimeline,
  FLAG_FRONT_LIMIT,
  indexAtTime,
  minGuideRadius,
  poseAt,
  simulate,
  vehicleShapes,
  type SimResult,
  type Timeline,
  type VehicleShapes,
} from "@/lib/sim/engine";
import { dimensionText } from "@/lib/sim/dimensions";
import { newId, newObstacle, obstacleNames } from "@/lib/sim/obstacle-types";
import { checkObstacles, describeResult, describeSize, outlineOf, pointDistance, type ObstacleResult } from "@/lib/sim/obstacles";
import { COLORS, drawSimulation } from "@/lib/sim/render";
import { drawDimensions, drawHazards, drawObstacles, OBSTACLE_COLORS } from "@/lib/sim/render-obstacles";
import { defaultSceneData, sceneDataSchema, vehicleConfigSchema, type SceneData, type VehicleConfig } from "@/lib/sim/types";
import { downloadBlob, exportVideo, videoExportProblem } from "@/lib/video-export";

setWorkerUrl("/workers/maplibre-gl-worker.mjs");
// Satellite tiles go through a loader that fills in areas where the deepest zoom levels are missing.
addProtocol(ESRI_PROTOCOL, esriProtocol);

const NO_RESULTS = new Map<string, ObstacleResult>();

/** What the bar on the map says while each tool is on. */
const TOOL_BAR: Record<Exclude<Tool, "none">, string> = {
  path: "Adding path points",
  circle: "Adding poles or trees",
  box: "Adding boxes",
  polygon: "Drawing an outline",
  line: "Drawing a cable or line",
  pit: "Drawing a pit or trench",
  hazard: "Adding hazard pins",
  dim2: "Measuring straight lines",
  dimN: "Measuring along a curve",
};

interface Hover {
  pick: NonNullable<Pick>;
  x: number;
  y: number;
}

interface Live {
  data: SceneData;
  config: VehicleConfig | null;
  shapes: VehicleShapes | null;
  sim: SimResult | null;
  timeline: Timeline | null;
  name: string;
  attribution: string;
  results: Map<string, ObstacleResult>;
  pick: Pick;
}

interface LimitRun {
  index: number;
  from: number;
  to: number;
  which: string;
}

function limitRuns(sim: SimResult | null): LimitRun[] {
  if (!sim) return [];
  const runs: LimitRun[] = [];
  let start = -1;
  let mask = 0;
  for (let i = 0; i <= sim.n; i++) {
    const f = i < sim.n ? sim.flags[i] : 0;
    if (f && start < 0) start = i;
    if (f) mask |= f;
    if (!f && start >= 0) {
      const front = mask & FLAG_FRONT_LIMIT;
      const rear = mask & ~FLAG_FRONT_LIMIT;
      runs.push({
        index: start,
        from: sim.dist[start],
        to: sim.dist[i - 1],
        which: front && rear ? "front and rear" : front ? "front" : "rear",
      });
      start = -1;
      mask = 0;
    }
  }
  return runs;
}

export function SceneEditor({
  sceneId,
  shared,
}: {
  sceneId: string;
  /** Set on the view-only page: the scene comes from a share link and nothing can be changed. */
  shared?: SharedScene;
}) {
  const viewing = Boolean(shared);
  const [scene, setScene] = useState<SceneRow | null>(null);
  const [name, setName] = useState("");
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  // The location's data keeps a history, so a stray point or a wrong move can be undone.
  const { value: data, set: setData, reset: resetData, undo: undoData, redo: redoData, canUndo, canRedo } = useHistoryState<SceneData>(defaultSceneData);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [google, setGoogle] = useState<GoogleTiles | null>(null);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autosave, setAutosave] = useState(false);
  /** The scene data whose save failed, so autosave does not retry it in a loop. */
  const [failedSave, setFailedSave] = useState<SceneData | null>(null);
  const savedRef = useRef({ name: "", vehicleId: null as string | null });
  const [tool, setTool] = useState<Tool>("none");
  const drawMode = tool === "path";
  const [tab, setTab] = useState<"route" | "obstacles" | "dimensions">("route");
  const [pick, setPick] = useState<Pick>(null);
  /** The outline or line that map clicks are still adding corners to. */
  const [drawingId, setDrawingId] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  /** The path point whose text box is open in the list. */
  const [noteOpen, setNoteOpen] = useState<number | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<{ name: string; lat: number; lng: number }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const [player] = useState(() => new Player());
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const basemapRef = useRef<string>("");
  const liveRef = useRef<Live>({
    data,
    config: null,
    shapes: null,
    sim: null,
    timeline: null,
    name: "",
    attribution: "",
    results: NO_RESULTS,
    pick: null,
  });
  const toolRef = useRef<Tool>("none");
  const drawingRef = useRef<string | null>(null);
  const hoverIdRef = useRef<string | null>(null);

  /* ------------------------------------------------------------- loading */

  useEffect(() => {
    let cancelled = false;
    // A shared scene arrives complete; otherwise the scene, vehicles, map sources and settings are fetched.
    const source: Promise<[SceneRow, VehicleRow[], { google: GoogleTiles | null }, unknown]> = shared
      ? Promise.resolve([
          { id: sceneId, projectId: "", vehicleId: shared.vehicle ? "shared" : null, name: shared.name, data: shared.data, project: { id: "", name: shared.project } },
          shared.vehicle
            ? [{ id: "shared", name: shared.vehicle.name, config: shared.vehicle.config, dimensionFileId: null, turningFileId: null, updatedAt: "" }]
            : [],
          { google: shared.google },
          shared.settings,
        ])
      : Promise.all([
          api<SceneRow>(`/api/scenes/${sceneId}`),
          api<VehicleRow[]>("/api/vehicles"),
          api<{ google: GoogleTiles | null }>("/api/map-config").catch(() => ({ google: null })),
          api<unknown>("/api/settings").catch(() => null),
        ]);
    source
      .then(([s, v, m, raw]) => {
        if (cancelled) return;
        const app = readSettings(raw);
        // The drawing code reads its colours from here on.
        applyAppearance(app);
        setSettings(app);
        setAutosave(!shared && app.autosave.enabled);
        const parsed = sceneDataSchema.safeParse(s.data);
        setScene(s);
        setName(s.name);
        setVehicleId(s.vehicleId);
        resetData(parsed.success ? parsed.data : defaultSceneData);
        setVehicles(v);
        setGoogle(m.google);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [sceneId, shared, resetData]);

  const change = useCallback((fn: (d: SceneData) => SceneData) => {
    setData(fn);
    setDirty(true);
  }, [setData]);

  /* ---------------------------------------------------------- simulation */

  const config = useMemo(() => {
    const row = vehicles.find((v) => v.id === vehicleId);
    const parsed = row ? vehicleConfigSchema.safeParse(row.config) : null;
    return parsed?.success ? parsed.data : null;
  }, [vehicles, vehicleId]);
  const shapes = useMemo(() => (config ? vehicleShapes(config) : null), [config]);
  const sim = useMemo(
    () => (config && data.waypoints.length >= 2 ? simulate(config, data.waypoints, data.startReversed) : null),
    [config, data.waypoints, data.startReversed],
  );
  const usableSim = sim && sim.n >= 2 ? sim : null;
  const timeline = useMemo(() => (usableSim ? buildTimeline(usableSim, data.speedKmh) : null), [usableSim, data.speedKmh]);
  const runs = useMemo(() => limitRuns(usableSim), [usableSim]);
  const results = useMemo(
    () => (usableSim && config && shapes && data.obstacles.length ? checkObstacles(usableSim, config, shapes, data.obstacles, data.margins) : NO_RESULTS),
    [usableSim, config, shapes, data.obstacles, data.margins],
  );
  const allowedMaps = shared?.options.maps ?? "both";
  const pointsAllowed = !shared || shared.options.points;
  const cautionsShown = !shared || shared.options.cautions;
  const basemaps = useMemo(
    // A view-only link can limit the viewer to satellite or to the normal map.
    () => availableBasemaps(google).filter((b) => allowedMaps === "both" || (b.id === "streets") === (allowedMaps === "streets")),
    [google, allowedMaps],
  );

  /* ------------------------------------------------------------- drawing */

  /** Draw the simulation at `time` onto a canvas that is `pixelScale` times the map's CSS size. */
  const renderOverlay = useCallback((ctx: CanvasRenderingContext2D, scratch: HTMLCanvasElement, pixelScale: number, time: number, forVideo = false) => {
    const map = mapRef.current;
    const live = liveRef.current;
    const origin = live.data.origin;
    if (!map || !origin) return;
    // Metres to screen is a rotation and uniform scale over a scene-sized area, so three
    // projected points define it exactly.
    const span = 100;
    const p0 = map.project([origin.lng, origin.lat]);
    const pe = map.project(toLngLat(origin, span, 0));
    const pn = map.project(toLngLat(origin, 0, span));
    const k = pixelScale / span;
    ctx.setTransform((pe.x - p0.x) * k, (pe.y - p0.y) * k, (pn.x - p0.x) * k, (pn.y - p0.y) * k, p0.x * pixelScale, p0.y * pixelScale);
    const showObstacles = live.data.display.obstacles;
    const style = { ui: pixelScale, selectedId: forVideo ? null : (live.pick?.id ?? null), labels: live.data.display.labels };
    // Ground obstacles lie under the vehicle; overhead ones and pins are drawn over it.
    if (showObstacles) drawObstacles(ctx, live.data.obstacles, live.results, "ground", { ...style, part: "shapes" });
    if (live.sim && live.timeline && live.config && live.shapes) {
      drawSimulation(ctx, scratch, live.sim, live.config, live.shapes, indexAtTime(live.timeline, time), {
        swept: live.data.display.swept,
        margin: live.data.display.margin,
        marginWidth: live.data.margins.lateral,
        path: live.data.display.path,
        vehicle: live.data.display.vehicle,
      });
    }
    if (showObstacles) {
      // Labels of ground obstacles go above the swept path so they stay readable.
      drawObstacles(ctx, live.data.obstacles, live.results, "ground", { ...style, part: "labels" });
      drawObstacles(ctx, live.data.obstacles, live.results, "overhead", style);
      drawHazards(ctx, live.data.hazards, style);
    }
    if (live.data.display.dimensions) drawDimensions(ctx, live.data.dimensions, { ...style, color: OBSTACLE_COLORS.dimension });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }, []);

  const paint = useCallback(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    scratchRef.current ??= document.createElement("canvas");
    const scratch = scratchRef.current;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (scratch.width !== w || scratch.height !== h) {
      scratch.width = w;
      scratch.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    renderOverlay(ctx, scratch, dpr, player.time);
  }, [player, renderOverlay]);

  // Keep the latest values where the map and animation callbacks can read them.
  useEffect(() => {
    const attribution = basemapStyle(data.basemap, google).basemap.attribution;
    liveRef.current = { data, config, shapes, sim: usableSim, timeline, name, attribution, results, pick };
    toolRef.current = tool;
    savedRef.current = { name, vehicleId };
    paint();
  });

  useEffect(() => {
    player.setDuration(timeline?.duration ?? 0);
  }, [player, timeline]);

  useEffect(() => player.subscribe(paint), [player, paint]);

  // Animation clock.
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      player.tick(Math.min(0.1, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [player]);

  /* ----------------------------------------------------------- obstacles */

  /** Close the outline or line being drawn. One with too few corners is discarded. */
  const finishDrawing = useCallback(() => {
    const id = drawingRef.current;
    if (!id) return;
    drawingRef.current = null;
    setDrawingId(null);
    setData((d) => {
      const m = d.dimensions.find((x) => x.id === id);
      if (m) {
        const points = m.points.filter((q, i) => i === 0 || Math.hypot(q.x - m.points[i - 1].x, q.y - m.points[i - 1].y) > 0.05);
        if (points.length < 2) return { ...d, dimensions: d.dimensions.filter((x) => x.id !== id) };
        return { ...d, dimensions: d.dimensions.map((x) => (x.id === id ? { ...x, points } : x)) };
      }
      const o = d.obstacles.find((x) => x.id === id);
      if (!o) return d;
      // A double-click adds the same corner twice.
      const points = o.points.filter((q, i) => i === 0 || Math.hypot(q.x - o.points[i - 1].x, q.y - o.points[i - 1].y) > 0.05);
      if (points.length < (o.shape === "polygon" ? 3 : 2)) return { ...d, obstacles: d.obstacles.filter((x) => x.id !== id) };
      return { ...d, obstacles: d.obstacles.map((x) => (x.id === id ? { ...x, points } : x)) };
    });
  }, [setData]);

  const chooseTool = useCallback(
    (next: Tool) => {
      finishDrawing();
      setTool(next);
      if (next === "none") return;
      setSelected(null);
      // Drawing on a hidden layer would look as if nothing happened: show it.
      const layer = next === "dim2" || next === "dimN" ? "dimensions" : next === "path" ? null : "obstacles";
      if (layer) setData((d) => (d.display[layer] ? d : { ...d, display: { ...d.display, [layer]: true } }));
    },
    [finishDrawing, setData],
  );

  /** Show or hide the card for the item under the cursor. Positions are in map pixels. */
  const showHover = useCallback((found: Pick, x: number, y: number) => {
    if ((found?.id ?? null) === hoverIdRef.current) return;
    hoverIdRef.current = found?.id ?? null;
    if (!found) return setHover(null);
    const box = mapRef.current?.getContainer();
    const width = box?.clientWidth ?? 800;
    const height = box?.clientHeight ?? 600;
    setHover({ pick: found, x: Math.max(8, Math.min(x + 16, width - 264)), y: Math.max(8, Math.min(y + 16, height - 300)) });
  }, []);

  const focus = useCallback((x: number, y: number) => {
    const origin = liveRef.current.data.origin;
    if (origin) mapRef.current?.panTo(toLngLat(origin, x, y));
  }, []);

  const showContact = useCallback(
    (index: number) => {
      const tl = liveRef.current.timeline;
      player.pause();
      player.seek(tl ? tl.t[Math.min(index, tl.t.length - 1)] : 0);
    },
    [player],
  );

  /* ----------------------------------------------------------------- map */

  const loaded = scene !== null;
  useEffect(() => {
    if (!loaded || !containerRef.current || mapRef.current) return;
    const initial = liveRef.current.data;
    const { style, basemap } = basemapStyle(initial.basemap, google);
    basemapRef.current = basemap.id;
    const map = new MapLibreMap({
      container: containerRef.current,
      style,
      center: [initial.camera.lng, initial.camera.lat],
      zoom: initial.camera.zoom,
      bearing: initial.camera.bearing,
      maxZoom: 22,
      maxPitch: 0,
      pitchWithRotate: false,
      attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    map.touchPitch.disable();
    // The drawing layer goes inside the map, above the tiles and below the path point markers.
    const overlay = document.createElement("canvas");
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    map.getCanvasContainer().appendChild(overlay);
    overlayRef.current = overlay;
    map.addControl(new NavigationControl({ visualizePitch: false }), "top-right");
    map.addControl(new ScaleControl({ unit: "metric", maxWidth: 140 }), "bottom-right");
    map.on("move", paint);
    map.on("resize", paint);
    /** The obstacle under a map position, allowing a few pixels of slack. */
    const obstacleAt = (lng: number, lat: number): Pick => {
      const live = liveRef.current.data;
      if (!live.origin) return null;
      const [x, y] = toLocal(live.origin, lng, lat);
      const metresPerPixel = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      let best: Pick = null;
      let nearest = 7 * metresPerPixel;
      // Dimension lines are thin, so they win over an obstacle they cross.
      for (const m of live.display.dimensions ? live.dimensions : []) {
        const d = pointDistance({ kind: "poly", pts: m.points.flatMap((q) => [q.x, q.y]), closed: false }, x, y);
        if (d <= nearest) {
          nearest = d;
          best = { kind: "dimension", id: m.id };
        }
      }
      if (best) return best;
      for (const o of live.display.obstacles ? live.obstacles : []) {
        const d = pointDistance(outlineOf(o), x, y);
        if (d <= nearest) {
          nearest = d;
          best = { kind: "obstacle", id: o.id };
        }
      }
      return best;
    };
    // Where and when the button went down, to tell a click from an attempt to move the map.
    let press: { x: number; y: number; at: number } | null = null;
    const pressed = (e: { point: { x: number; y: number } }) => {
      press = { x: e.point.x, y: e.point.y, at: performance.now() };
    };
    map.on("mousedown", pressed);
    map.on("touchstart", pressed);
    /** The shape still being drawn, if it has not been removed by an undo. */
    const beingDrawn = () => {
      const id = drawingRef.current;
      const live = liveRef.current.data;
      return id && (live.obstacles.some((o) => o.id === id) || live.dimensions.some((m) => m.id === id)) ? id : null;
    };
    // Right-click leaves the tool, like the Done button.
    map.on("contextmenu", (e) => {
      if (toolRef.current === "none") return;
      e.preventDefault();
      finishDrawing();
      setTool("none");
    });
    map.on("click", (e) => {
      const t = toolRef.current;
      const { lng, lat } = e.lngLat;
      // With a tool on, only a clean click adds something: a press that was held, or that moved,
      // was meant to move the map.
      if (t !== "none" && press && (performance.now() - press.at > 350 || Math.hypot(e.point.x - press.x, e.point.y - press.y) > 4)) return;
      if (t === "none") {
        const found = obstacleAt(lng, lat);
        setPick(found);
        // On a touch screen there is no pointing, so a tap shows the card too.
        const quiet = found?.kind === "dimension" && !liveRef.current.data.dimensions.find((m) => m.id === found.id)?.note;
        showHover(quiet ? null : found, e.point.x, e.point.y);
        if (found) setTab(found.kind === "dimension" ? "dimensions" : "obstacles");
        return;
      }
      const id = newId();
      {
        const live = liveRef.current.data;
        const shape = beingDrawn();
        const drawnPoints = shape ? (live.obstacles.find((o) => o.id === shape) ?? live.dimensions.find((m) => m.id === shape))?.points.length ?? 0 : 0;
        const full =
          drawnPoints >= 100
            ? "This shape has reached 100 points. Finish it and start another."
            : !shape && (t === "dim2" || t === "dimN") && live.dimensions.length >= 300
              ? "A location can hold 300 dimensions. Delete some before adding more."
              : !shape && t === "hazard" && live.hazards.length >= 300
                ? "A location can hold 300 hazard pins. Delete some before adding more."
                : !shape && t !== "path" && t !== "hazard" && t !== "dim2" && t !== "dimN" && live.obstacles.length >= 300
                  ? "A location can hold 300 obstacles. Delete some before adding more."
                  : null;
        if (full) return setError(full);
      }
      if (t === "dim2" || t === "dimN") {
        // A measurement: the first click starts it; later clicks add points. A straight one ends at its second point.
        const current = beingDrawn();
        setData((d) => {
          const origin = d.origin ?? { lng, lat };
          const [x, y] = toLocal(origin, lng, lat);
          if (current && d.dimensions.some((m) => m.id === current)) {
            return { ...d, dimensions: d.dimensions.map((m) => (m.id === current ? { ...m, points: [...m.points, { x, y }] } : m)) };
          }
          return { ...d, origin, dimensions: [...d.dimensions, { id, label: "Road width", points: [{ x, y }], measured: null, note: "" }] };
        });
        setDirty(true);
        if (!current) {
          drawingRef.current = id;
          setDrawingId(id);
          setPick({ kind: "dimension", id });
        } else if (t === "dim2") finishDrawing();
        return;
      }
      const outlined = t === "polygon" || t === "line" || t === "pit";
      const drawing = outlined ? beingDrawn() : null;
      setData((d) => {
        const origin = d.origin ?? { lng, lat };
        const [x, y] = toLocal(origin, lng, lat);
        if (t === "path") return { ...d, origin, waypoints: [...d.waypoints, { x, y }] };
        if (t === "hazard") return { ...d, origin, hazards: [...d.hazards, { id, x, y, category: "Other", note: "", photos: [] }] };
        if (drawing && d.obstacles.some((o) => o.id === drawing)) {
          return { ...d, obstacles: d.obstacles.map((o) => (o.id === drawing ? { ...o, points: [...o.points, { x, y }] } : o)) };
        }
        return { ...d, origin, obstacles: [...d.obstacles, { ...newObstacle(t === "pit" ? "polygon" : t, x, y, t === "pit"), id }] };
      });
      setDirty(true);
      if (t === "hazard") setPick({ kind: "hazard", id });
      else if (t !== "path" && !drawing) {
        setPick({ kind: "obstacle", id });
        if (outlined) {
          drawingRef.current = id;
          setDrawingId(id);
        }
      }
    });
    map.on("dblclick", () => finishDrawing());
    map.on("mousemove", (e) => {
      // Markers handle their own hovering.
      if (toolRef.current !== "none" || e.originalEvent.target !== map.getCanvas()) return;
      const found = obstacleAt(e.lngLat.lng, e.lngLat.lat);
      map.getCanvas().style.cursor = found ? "pointer" : "";
      // A dimension already carries its label on the map, so it gets a card only if it has text.
      const silent = found?.kind === "dimension" && !liveRef.current.data.dimensions.find((m) => m.id === found.id)?.note;
      showHover(silent ? null : found, e.point.x, e.point.y);
    });
    map.on("mouseout", () => showHover(null, 0, 0));
    mapRef.current = map;
    setMapReady(true);
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setMapReady(false);
    };
    // The map is created once; later basemap changes are applied by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, paint, finishDrawing, showHover, setData]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const { style, basemap } = basemapStyle(data.basemap, google);
    if (basemapRef.current === basemap.id) return;
    basemapRef.current = basemap.id;
    map.setStyle(style);
  }, [data.basemap, google, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = tool !== "none" ? "crosshair" : "";
    if (tool !== "none") map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
  }, [tool, mapReady]);

  // Draggable numbered markers, one per path point.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const markers = markersRef.current;
    const origin = data.origin;
    // The numbered points are editing handles; a view-only page shows the path line only.
    // Hidden points come back while the path tool is on, so new ones can be seen and adjusted.
    // On a view-only page they are shown if the link allows it, and cannot be moved.
    const points = origin && pointsAllowed ? data.waypoints : [];
    const showAll = data.display.points || tool === "path";
    // On a view-only page a point that carries text stays on the map even when the numbered points are
    // switched off: the text is there to be read.
    const visible = points.map((_, i) => i).filter((i) => showAll || (viewing && Boolean(points[i].note)));
    while (markers.length > visible.length) markers.pop()!.remove();
    visible.forEach((i, slot) => {
      const w = points[i];
      const lngLat = toLngLat(origin!, w.x, w.y);
      let marker = markers[slot];
      if (!marker) {
        const el = document.createElement("div");
        marker = new Marker({ element: el, draggable: !viewing }).setLngLat(lngLat).addTo(map);
        const self = marker;
        /** Which path point this marker stands for now. */
        const pointIndex = () => Number(self.getElement().dataset.index ?? -1);
        const card = () => {
          const index = pointIndex();
          const live = liveRef.current.data;
          const p = live.waypoints[index];
          if (!p || !live.origin || !(p.note || p.cusp)) return showHover(null, 0, 0);
          const at = map.project(toLngLat(live.origin, p.x, p.y));
          showHover({ kind: "point", id: String(index) }, at.x, at.y);
        };
        self.on("drag", () => {
          const index = pointIndex();
          const o = liveRef.current.data.origin;
          if (index < 0 || !o) return;
          const pos = self.getLngLat();
          const [x, y] = toLocal(o, pos.lng, pos.lat);
          setData((d) => ({ ...d, waypoints: d.waypoints.map((p, k) => (k === index ? { ...p, x, y } : p)) }));
          setDirty(true);
        });
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setSelected(pointIndex());
          card();
        });
        el.addEventListener("mouseenter", card);
        el.addEventListener("mouseleave", () => showHover(null, 0, 0));
        markers[slot] = marker;
      } else {
        const current = marker.getLngLat();
        if (Math.abs(current.lng - lngLat[0]) > 1e-9 || Math.abs(current.lat - lngLat[1]) > 1e-9) marker.setLngLat(lngLat);
      }
      const el = marker.getElement();
      const isCusp = Boolean(w.cusp) && i > 0 && i < points.length - 1;
      el.className = `waypoint-marker${isCusp ? " is-cusp" : ""}${selected === i ? " is-selected" : ""}${viewing ? " is-fixed" : ""}${w.note ? " has-note" : ""}`;
      el.dataset.index = String(i);
      // MapLibre adds its own classes to the element when it is created; keep them.
      el.classList.add("maplibregl-marker", "maplibregl-marker-anchor-center");
      el.textContent = String(i + 1);
      // A point with a card of its own needs no browser tooltip as well.
      el.title = w.note || isCusp ? "" : `Point ${i + 1}`;
    });
  }, [data.waypoints, data.origin, data.display.points, tool, selected, mapReady, viewing, pointsAllowed, setData, showHover]);

  // Handles on the corners (or centre) of the selected obstacle.
  const picked = pick?.kind === "obstacle" ? data.obstacles.find((o) => o.id === pick.id) : undefined;
  const pickedDimension = pick?.kind === "dimension" ? data.dimensions.find((m) => m.id === pick.id) : undefined;
  const handleSpecs = useMemo<MarkerSpec[]>(
    () =>
      picked && data.display.obstacles && !viewing
        ? picked.points.map((q) => ({
            x: q.x,
            y: q.y,
            className: "handle-marker",
            title: picked.shape === "circle" || picked.shape === "box" ? "Drag to move" : "Drag to move this corner",
          }))
        : pickedDimension && data.display.dimensions && !viewing
          ? pickedDimension.points.map((q) => ({ x: q.x, y: q.y, className: "handle-marker", title: "Drag to move this point" }))
          : [],
    [picked, pickedDimension, data.display.obstacles, data.display.dimensions, viewing],
  );
  useDragMarkers(mapRef, mapReady, data.origin, handleSpecs, {
    onDrag: (index, x, y) => {
      const id = liveRef.current.pick?.id;
      const move = <T extends { id: string; points: { x: number; y: number }[] }>(list: T[]) =>
        list.map((o) => (o.id === id ? { ...o, points: o.points.map((q, k) => (k === index ? { x, y } : q)) } : o));
      setData((d) => ({ ...d, obstacles: move(d.obstacles), dimensions: move(d.dimensions) }));
      setDirty(true);
    },
  });

  // Hazard pins are drawn on the canvas; these invisible markers make them clickable and draggable.
  const hazardSpecs = useMemo<MarkerSpec[]>(
    () => (data.display.obstacles ? data.hazards.map((h) => ({ x: h.x, y: h.y, className: "hazard-marker", title: "" })) : []),
    [data.hazards, data.display.obstacles],
  );
  useDragMarkers(mapRef, mapReady, data.origin, hazardSpecs, {
    onDrag: (index, x, y) => {
      setData((d) => ({ ...d, hazards: d.hazards.map((h, k) => (k === index ? { ...h, x, y } : h)) }));
      setDirty(true);
    },
    onClick: (index) => {
      const h = liveRef.current.data.hazards[index];
      if (!h) return;
      setPick({ kind: "hazard", id: h.id });
      setTab("obstacles");
    },
    onHover: (index) => {
      const live = liveRef.current.data;
      const h = index === null ? undefined : live.hazards[index];
      const map = mapRef.current;
      if (!h || !map || !live.origin) return showHover(null, 0, 0);
      const at = map.project(toLngLat(live.origin, h.x, h.y));
      showHover({ kind: "hazard", id: h.id }, at.x, at.y);
    },
  }, !viewing);

  /* -------------------------------------------------------------- saving */

  const save = useCallback(async () => {
    const map = mapRef.current;
    if (!scene || saving || viewing) return;
    if (!name.trim()) return setError("Give the location a name.");
    setSaving(true);
    setError(null);
    const centre = map?.getCenter();
    const snapshot = liveRef.current.data;
    const payload: SceneData = {
      ...snapshot,
      camera: centre && map ? { lng: centre.lng, lat: centre.lat, zoom: map.getZoom(), bearing: map.getBearing() } : liveRef.current.data.camera,
    };
    try {
      await api(`/api/scenes/${scene.id}`, { method: "PUT", json: { name: name.trim(), vehicleId, data: payload } });
      // Something may have been edited while the request was on its way: that still needs saving.
      const now = savedRef.current;
      if (liveRef.current.data === snapshot && now.name === name && now.vehicleId === vehicleId) setDirty(false);
    } catch (err) {
      setError(errorMessage(err));
      setFailedSave(snapshot);
    } finally {
      setSaving(false);
    }
  }, [scene, saving, name, vehicleId, viewing]);

  // Autosave: a few seconds after the last change. Waits while a shape is still being drawn.
  const autosaveDelay = settings.autosave.delaySeconds;
  useEffect(() => {
    if (!autosave || !dirty || saving || drawingId !== null || !name.trim() || failedSave === data) return;
    const timer = setTimeout(() => void save(), autosaveDelay * 1000);
    return () => clearTimeout(timer);
  }, [autosave, dirty, saving, drawingId, name, vehicleId, data, failedSave, autosaveDelay, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA");
      if ((e.ctrlKey || e.metaKey) && !typing && !viewing && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
        e.preventDefault();
        if (e.key.toLowerCase() === "y" || e.shiftKey) redoData();
        else undoData();
        setDirty(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      } else if (e.key === " " && !typing && target?.tagName !== "BUTTON" && target?.tagName !== "A") {
        e.preventDefault();
        if (player.playing) player.pause();
        else player.play(Math.abs(player.rate) || 1);
      } else if (e.key === "Escape") {
        finishDrawing();
        if (toolRef.current !== "none") setTool("none");
        else setPick(null);
        setSelected(null);
      } else if (e.key === "Enter" && drawingRef.current && !typing) {
        e.preventDefault();
        finishDrawing();
      } else if (e.key === "Delete" && !typing && !viewing && liveRef.current.pick) {
        const gone = liveRef.current.pick;
        finishDrawing();
        setPick(null);
        setData((d) =>
          gone.kind === "obstacle"
            ? { ...d, obstacles: d.obstacles.filter((o) => o.id !== gone.id) }
            : gone.kind === "dimension"
              ? { ...d, dimensions: d.dimensions.filter((m) => m.id !== gone.id) }
              : { ...d, hazards: d.hazards.filter((h) => h.id !== gone.id) },
        );
        setDirty(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, player, finishDrawing, viewing, undoData, redoData, setData]);

  useEffect(() => {
    if (!dirty || viewing) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, viewing]);

  /* -------------------------------------------------------------- search */

  const search = async () => {
    const map = mapRef.current;
    if (!map || !query.trim()) return;
    const coords = parseLatLng(query);
    if (coords) {
      setPlaces(null);
      map.flyTo({ center: [coords.lng, coords.lat], zoom: 18 });
      return;
    }
    setSearching(true);
    try {
      setPlaces(await api(`/api/geocode?q=${encodeURIComponent(query)}`));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  /* -------------------------------------------------------------- render */

  if (!scene) {
    return (
      <div className="p-6">
        {error ? <Notice>{error}</Notice> : <p className="text-sm text-slate-500">Loading the location…</p>}
        {viewing ? null : (
          <Link href="/" className="mt-3 inline-block text-sm text-blue-700 underline">
            Back to projects
          </Link>
        )}
      </div>
    );
  }

  const points = data.waypoints;
  const conflicts = data.obstacles.flatMap((o) => {
    const r = results.get(o.id);
    return r && !o.remove && r.status !== "clear" ? [{ o, r }] : [];
  });
  const toRemove = data.obstacles.filter((o) => o.remove).length;
  const drawingActive = drawingId !== null && (data.obstacles.some((o) => o.id === drawingId) || data.dimensions.some((m) => m.id === drawingId));
  const names = obstacleNames(data.obstacles);
  const hoverObstacle = hover?.pick.kind === "obstacle" ? data.obstacles.find((o) => o.id === hover.pick.id) : undefined;
  const hoverHazard = hover?.pick.kind === "hazard" ? data.hazards.find((h) => h.id === hover.pick.id) : undefined;
  const hoverItem = hoverObstacle ?? hoverHazard;
  const hoverPointIndex = hover?.pick.kind === "point" ? Number(hover.pick.id) : -1;
  const hoverPoint = hoverPointIndex >= 0 ? data.waypoints[hoverPointIndex] : undefined;
  const hoverDimension = hover?.pick.kind === "dimension" ? data.dimensions.find((m) => m.id === hover.pick.id) : undefined;
  const sectionTitle = "mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500";

  return (
    <div className="flex h-screen flex-col">
      {viewing ? (
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-slate-200 bg-white px-4">
        <BrandLogo mark className="h-10" />
        <span className="h-7 w-px shrink-0 bg-slate-200" aria-hidden />
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-slate-900">{name}</h1>
          <p className="truncate text-xs text-slate-500">
            {scene.project.name}
            {vehicles[0] ? ` · ${vehicles[0].name}` : ""}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">View only</span>
          {shared?.options.allowExport ? (
            <Button onClick={() => setExportOpen(true)} disabled={!usableSim}>
              <Film size={15} /> Export video
            </Button>
          ) : null}
        </div>
      </header>
      ) : (
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3">
        <BrandLogo mark home className="h-9" />
        <Link
          href={`/projects/${scene.projectId}`}
          className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
          title="Back to the project"
        >
          <ChevronLeft size={16} />
          <span className="max-w-40 truncate">{scene.project.name}</span>
        </Link>
        <input
          aria-label="Location name"
          className={`${inputClass} max-w-xs font-medium`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setDirty(true);
          }}
        />
        <select
          aria-label="Vehicle"
          className={`${inputClass} max-w-60`}
          value={vehicleId ?? ""}
          onChange={(e) => {
            setVehicleId(e.target.value || null);
            setDirty(true);
          }}
        >
          <option value="">No vehicle selected</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-slate-500" role="status">
            {saving
              ? "Saving…"
              : dirty
                ? !name.trim()
                  ? "Not saved: the location needs a name"
                  : autosave && failedSave === data
                    ? "Autosave failed"
                    : "Unsaved changes"
                : "All changes saved"}
          </span>
          <label
            className="flex items-center gap-1.5 text-xs text-slate-600"
            title={`Save by itself ${autosaveDelay} s after the last change. The delay is set on the Settings page.`}
          >
            <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
            Autosave
          </label>
          <span className="flex">
            <Button
              variant="ghost"
              className="px-2!"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!canUndo}
              onClick={() => {
                undoData();
                setDirty(true);
              }}
            >
              <Undo2 size={16} />
            </Button>
            <Button
              variant="ghost"
              className="px-2!"
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              disabled={!canRedo}
              onClick={() => {
                redoData();
                setDirty(true);
              }}
            >
              <Redo2 size={16} />
            </Button>
          </span>
          <Button onClick={() => setShareOpen(true)} title="Create a view-only link for a client">
            <Share2 size={15} /> Share
          </Button>
          <Button onClick={() => setExportOpen(true)} disabled={!usableSim}>
            <Film size={15} /> Export video
          </Button>
          <Button variant="primary" onClick={save} disabled={saving || !dirty}>
            <Save size={15} /> {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </header>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 space-y-5 overflow-y-auto border-r border-slate-200 bg-white p-4">
          {error ? <Notice>{error}</Notice> : null}
          {!config ? (
            <Notice tone="warn">
              {viewing ? "No vehicle is set for this location, so there is no movement to show." : vehicles.length ? "Select a vehicle in the top bar to run the simulation." : (
                <>
                  No vehicles exist yet.{" "}
                  <Link href="/vehicles/new" className="font-medium underline">
                    Add a vehicle
                  </Link>{" "}
                  first.
                </>
              )}
            </Notice>
          ) : null}

          {viewing && basemaps.length < 2 ? null : (
          <section>
            <h2 className={sectionTitle}>Map</h2>
            {viewing ? null : (
            <>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <input
                className={inputClass}
                placeholder="Place name or lat, lng"
                aria-label="Search for a place"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button type="submit" aria-label="Search" disabled={searching}>
                <Search size={15} />
              </Button>
            </form>
            {places ? (
              places.length ? (
                <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
                  {places.map((p) => (
                    <li key={`${p.lat},${p.lng}`}>
                      <button
                        type="button"
                        className="block w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-50"
                        onClick={() => {
                          mapRef.current?.flyTo({ center: [p.lng, p.lat], zoom: 17 });
                          setPlaces(null);
                        }}
                      >
                        {p.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500">No places found. Try a nearby town, or paste coordinates.</p>
              )
            ) : null}
            </>
            )}
            <div className={`${viewing ? "" : "mt-3 "}flex gap-1 rounded-md bg-slate-100 p-1`}>
              {basemaps.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={data.basemap === b.id}
                  onClick={() => change((d) => ({ ...d, basemap: b.id }))}
                  className={`flex-1 rounded px-2 py-1.5 text-xs font-medium ${
                    data.basemap === b.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </section>
          )}

          <div className="flex gap-1 rounded-md bg-slate-100 p-1" role="tablist" aria-label="Location tools">
            {(
              [
                ["route", "Route"],
                ["obstacles", `Obstacles (${data.obstacles.length + data.hazards.length})`],
                ["dimensions", `Dimensions (${data.dimensions.length})`],
              ] as const
            )
              // A viewer with no dimensions to see gets no empty tab.
              .filter(([id]) => id !== "dimensions" || !viewing || data.dimensions.length > 0)
              .map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex-1 whitespace-nowrap rounded px-1 py-1.5 text-[11px] font-medium ${
                  tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "dimensions" ? (
            <DimensionPanel
              data={data}
              change={change}
              tool={tool}
              setTool={chooseTool}
              drawing={drawingActive && tool === "dimN"}
              finishDrawing={finishDrawing}
              pick={pick}
              setPick={setPick}
              focus={focus}
              readOnly={viewing}
            />
          ) : null}

          {tab === "obstacles" ? (
            <ObstaclePanel
              data={data}
              change={change}
              tool={tool}
              setTool={chooseTool}
              drawing={drawingActive && tool !== "dim2" && tool !== "dimN"}
              finishDrawing={finishDrawing}
              pick={pick}
              setPick={setPick}
              results={results}
              config={config}
              focus={focus}
              showContact={showContact}
              onError={setError}
              readOnly={viewing}
              showRemoval={!shared || shared.options.removal}
            />
          ) : null}

          {tab === "route" ? (
          <>
          {viewing ? (
            <section>
              <h2 className={sectionTitle}>Movement</h2>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-md bg-slate-50 p-2">
                  <dt className="text-slate-500">Speed</dt>
                  <dd className="text-sm font-semibold tabular-nums text-slate-900">{data.speedKmh} km/h</dd>
                </div>
                <div className="rounded-md bg-slate-50 p-2">
                  <dt className="text-slate-500">Side clearance margin</dt>
                  <dd className="text-sm font-semibold tabular-nums text-slate-900">{Math.round(data.margins.lateral * 1000) / 10} cm</dd>
                </div>
              </dl>
            </section>
          ) : (
          <>
          <section>
            <h2 className={sectionTitle}>Path</h2>
            <Button
              variant={drawMode ? "primary" : "secondary"}
              className="w-full"
              aria-pressed={drawMode}
              onClick={() => chooseTool(drawMode ? "none" : "path")}
            >
              {drawMode ? <Check size={15} /> : <MousePointerClick size={15} />}
              {drawMode ? "Done adding points" : "Add path points"}
            </Button>
            {drawMode ? (
              <p className="mt-2 rounded-md bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900">
                Click the map to add each point. Press this button, the Done button on the map, or Esc when you have finished.
              </p>
            ) : null}
            <p className="mt-2 text-xs text-slate-500">
              The path is the track of the front pivot: the front bolster, or the kingpin on a semi-trailer. Drag a
              point on the map to move it.
            </p>

            {points.length ? (
              <ol className="mt-3 space-y-1">
                {points.map((w, i) => {
                  const interior = i > 0 && i < points.length - 1;
                  return (
                    <li
                      key={i}
                      className={`rounded-md border px-2 py-1 text-sm ${selected === i ? "border-amber-400 bg-amber-50" : "border-slate-200"}`}
                    >
                      <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="flex-1 text-left text-slate-700"
                        onClick={() => {
                          setSelected(i);
                          if (data.origin) mapRef.current?.panTo(toLngLat(data.origin, w.x, w.y));
                        }}
                      >
                        <span className="font-medium">Point {i + 1}</span>
                        {i === 0 ? <span className="text-slate-500"> · start</span> : null}
                        {i === points.length - 1 && i > 0 ? <span className="text-slate-500"> · end</span> : null}
                      </button>
                      {interior ? (
                        <button
                          type="button"
                          aria-pressed={Boolean(w.cusp)}
                          title="Stop here and change direction (forward to reverse, or back)"
                          onClick={() =>
                            change((d) => ({
                              ...d,
                              waypoints: d.waypoints.map((p, k) => (k === i ? { ...p, cusp: !p.cusp } : p)),
                            }))
                          }
                          className={`flex h-7 items-center gap-1 rounded px-1.5 text-xs font-medium ${
                            w.cusp ? "bg-fuchsia-600 text-white" : "text-slate-500 hover:bg-slate-100"
                          }`}
                        >
                          <CornerUpLeft size={13} /> {w.cusp ? "Direction change" : "Change dir."}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        aria-label={w.note ? `Edit the text of point ${i + 1}` : `Add text to point ${i + 1}`}
                        aria-expanded={noteOpen === i}
                        title={w.note ? "Edit the text shown with this point" : "Add text shown with this point on the map"}
                        className={`flex h-7 w-7 items-center justify-center rounded hover:bg-slate-100 ${w.note ? "text-amber-600" : "text-slate-400"}`}
                        onClick={() => setNoteOpen(noteOpen === i ? null : i)}
                      >
                        <MessageSquareText size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete point ${i + 1}`}
                        className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-700"
                        onClick={() => {
                          setSelected(null);
                          setNoteOpen(null);
                          change((d) => ({ ...d, waypoints: d.waypoints.filter((_, k) => k !== i) }));
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                      </div>
                      {noteOpen === i ? (
                        <label className="mt-1 block pb-1">
                          <span className="sr-only">Text for point {i + 1}</span>
                          <textarea
                            className={`${inputClass} h-16 py-1.5 text-xs`}
                            value={w.note ?? ""}
                            maxLength={1000}
                            autoFocus
                            placeholder="Text shown when this point is pointed at or clicked on the map."
                            onChange={(e) =>
                              change((d) => ({
                                ...d,
                                waypoints: d.waypoints.map((p, k) => (k === i ? { ...p, note: e.target.value || undefined } : p)),
                              }))
                            }
                          />
                        </label>
                      ) : w.note ? (
                        <p className="truncate pb-0.5 text-xs text-slate-500">{w.note}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="mt-3 rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500">
                No path yet. Zoom in to the turn, press &quot;Add path points&quot; and click along the route.
              </p>
            )}

            {points.length ? (
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => change((d) => ({ ...d, waypoints: d.waypoints.slice(0, -1) }))}>
                  <Undo2 size={14} /> Remove last
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: "Clear the whole path?",
                      message: `All ${points.length} path points are removed. Obstacles and hazard pins stay.`,
                      confirmLabel: "Clear path",
                    });
                    if (!ok) return;
                    setSelected(null);
                    player.pause();
                    // Obstacles, pins and dimensions are placed relative to the origin, so it stays while any exist.
                    change((d) => ({ ...d, waypoints: [], origin: d.obstacles.length || d.hazards.length || d.dimensions.length ? d.origin : null }));
                  }}
                >
                  Clear path
                </Button>
              </div>
            ) : null}

            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-medium text-slate-600">The vehicle starts by moving</span>
              <select
                className={inputClass}
                value={data.startReversed ? "reverse" : "forward"}
                onChange={(e) => change((d) => ({ ...d, startReversed: e.target.value === "reverse" }))}
              >
                <option value="forward">Forward</option>
                <option value="reverse">In reverse</option>
              </select>
            </label>
            <p className="mt-2 text-xs text-slate-500">
              For a multi-point manoeuvre, mark the stop point as a direction change. On a reverse leg the tail leads, so
              the trailer reaches past the end of the drawn leg.
            </p>
          </section>

          <section>
            <h2 className={sectionTitle}>Movement</h2>
            <div className="grid grid-cols-2 gap-3">
              <NumberField
                label="Speed"
                unit="km/h"
                step={0.5}
                min={0.5}
                max={60}
                value={data.speedKmh}
                onChange={(v) => v !== null && v > 0 && v <= 60 && change((d) => ({ ...d, speedKmh: v }))}
              />
              <NumberField
                label="Side clearance margin"
                unit="cm"
                step={5}
                min={0}
                max={1000}
                value={Math.round(data.margins.lateral * 1000) / 10}
                onChange={(v) => v !== null && v >= 0 && v <= 1000 && change((d) => ({ ...d, margins: { ...d.margins, lateral: v / 100 } }))}
              />
              <NumberField
                label="Overhead margin"
                unit="cm"
                step={5}
                min={0}
                max={1000}
                value={Math.round(data.margins.overhead * 1000) / 10}
                onChange={(v) => v !== null && v >= 0 && v <= 1000 && change((d) => ({ ...d, margins: { ...d.margins, overhead: v / 100 } }))}
                hint="Spare height wanted under cables and structures."
              />
            </div>
          </section>
          </>
          )}

          <section>
            <h2 className={sectionTitle}>Show</h2>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm text-slate-700">
              {(
                [
                  ["vehicle", "Vehicle"],
                  ["swept", "Swept path"],
                  ["margin", "Clearance margin"],
                  ["path", "Path line"],
                  ["points", "Path points"],
                  ["obstacles", "Obstacles and pins"],
                  ["labels", "Obstacle labels"],
                  ["dimensions", "Dimensions"],
                ] as const
              )
                // A link that hides the path points gives the viewer no switch for them.
                .filter(([key]) => key !== "points" || pointsAllowed)
                .map(([key, label]) => (
                <label key={key} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={data.display[key]}
                    onChange={(e) => change((d) => ({ ...d, display: { ...d.display, [key]: e.target.checked } }))}
                  />
                  {label}
                </label>
              ))}
            </div>
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              <li><Swatch color={COLORS.swept} /> Swept path: every place the vehicle or load passes over</li>
              <li><Swatch color={COLORS.margin} /> Clearance margin around the swept path</li>
              <li><Swatch color={COLORS.pathForward} /> Forward leg <Swatch color={COLORS.pathReverse} /> Reverse leg</li>
              <li><Swatch color={COLORS.limit} /> Steering limit exceeded <Swatch color={OBSTACLE_COLORS.hit} /> obstacle hit</li>
              <li><Swatch color={OBSTACLE_COLORS.clear} /> Obstacle clear <Swatch color={OBSTACLE_COLORS.margin} /> inside the margin</li>
              <li><Swatch color={OBSTACLE_COLORS.unknown} /> Overhead, height not entered <Swatch color={OBSTACLE_COLORS.remove} /> to be removed or filled</li>
              <li><Swatch color="#0f172a" /> Pit or trench: checked against the wheels only</li>
            </ul>
          </section>
          </>
          ) : null}

          <section>
            <h2 className={sectionTitle}>Checks</h2>
            {usableSim && config ? (
              <>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-md bg-slate-50 p-2">
                    <dt className="text-slate-500">Path length</dt>
                    <dd className="text-sm font-semibold tabular-nums text-slate-900">{usableSim.length.toFixed(1)} m</dd>
                  </div>
                  <div className="rounded-md bg-slate-50 p-2">
                    <dt className="text-slate-500">Tightest radius</dt>
                    <dd className="text-sm font-semibold tabular-nums text-slate-900">{minGuideRadius(config).toFixed(1)} m</dd>
                  </div>
                </dl>
                {/* A share link can leave the cautions (and the all-clear messages with them) out of the viewer's page. */}
                {cautionsShown ? (
                <>
                {runs.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {runs.map((r) => (
                      <li key={r.index}>
                        <button
                          type="button"
                          className="flex w-full items-start gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-left text-xs text-red-900 hover:bg-red-100"
                          onClick={() => {
                            player.pause();
                            player.seek(timeline?.t[r.index] ?? 0);
                          }}
                        >
                          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                          <span>
                            Turn too tight for the {r.which} steering between {r.from.toFixed(0)} m and {r.to.toFixed(0)} m.
                            Click to view.
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
                    The vehicle can steer along the whole path within its {config.steering.maxAngleDeg}° limit.
                  </p>
                )}
                {conflicts.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {conflicts.map(({ o, r }) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs ${
                            r.status === "hit"
                              ? "border-red-200 bg-red-50 text-red-900 hover:bg-red-100"
                              : r.status === "margin"
                                ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                : "border-purple-200 bg-purple-50 text-purple-900 hover:bg-purple-100"
                          }`}
                          onClick={() => {
                            setPick({ kind: "obstacle", id: o.id });
                            setTab("obstacles");
                            showContact(r.index);
                          }}
                        >
                          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
                          <span>
                            <span className="font-medium">{names.get(o.id)}:</span> {describeResult(o, r, config.overallHeight)}. Click
                            to view.
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : data.obstacles.length ? (
                  <p className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
                    No obstacle is touched or inside the safety margins ({data.obstacles.length} checked
                    {toRemove ? `, ${toRemove} marked for removal or filling` : ""}).
                  </p>
                ) : null}
                </>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-slate-500">Add at least two path points and select a vehicle to see the checks.</p>
            )}
          </section>
        </aside>

        <div className="relative min-w-0 flex-1">
          {/* MapLibre makes its container position: relative, so size it with a wrapper. */}
          <div className="absolute inset-0">
            <div ref={containerRef} className="h-full w-full" />
          </div>
          {/* Watermark, linking to the company's LBI page in a new tab so that the map is not left. It is also drawn into exported video. */}
          <a
            href={BRAND_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="RACE Innovations: Location Based Intelligence (opens in a new tab)"
            className="absolute left-3 top-3 rounded-md bg-white/85 px-2 py-1.5 shadow-sm hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- small static file */}
            <img src={BRAND_WORDMARK} alt="RACE Innovations" className="h-5 w-auto" />
          </a>
          {tool !== "none" && !viewing ? (
            <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-48">
              <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-slate-900/90 py-1.5 pl-3.5 pr-1.5 text-white shadow-lg" role="status">
                <span className="text-sm">
                  <span className="font-semibold">{TOOL_BAR[tool]}</span>
                  <span className="ml-2 hidden text-xs text-slate-300 md:inline">Click to add · drag to move the map</span>
                </span>
                <span className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={() => {
                      undoData();
                      setDirty(true);
                    }}
                    title="Undo the last change (Ctrl+Z)"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:text-slate-500 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <Undo2 size={14} /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      finishDrawing();
                      setTool("none");
                    }}
                    title="Stop adding (Esc, or right-click the map)"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <Check size={14} /> Done
                  </button>
                </span>
              </div>
            </div>
          ) : null}
          {hover && (hoverPoint || hoverDimension) ? (
            <div
              className="pointer-events-none absolute z-10 w-60 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-lg"
              style={{ left: hover.x, top: hover.y }}
            >
              <p className="text-sm font-semibold text-slate-900">{hoverPoint ? `Point ${hoverPointIndex + 1}` : hoverDimension ? dimensionText(hoverDimension) : ""}</p>
              {hoverPoint?.cusp ? <p className="text-slate-500">The vehicle stops here and changes direction.</p> : null}
              {(hoverPoint ?? hoverDimension)?.note ? (
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{(hoverPoint ?? hoverDimension)?.note}</p>
              ) : null}
            </div>
          ) : null}
          {hover && hoverItem ? (
            <div
              className="pointer-events-none absolute z-10 w-60 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-lg"
              style={{ left: hover.x, top: hover.y }}
            >
              {hoverObstacle ? (
                <>
                  <p className="text-sm font-semibold text-slate-900">{names.get(hoverObstacle.id)}</p>
                  <p className="text-slate-500">
                    {hoverObstacle.category} · {describeSize(hoverObstacle)}
                  </p>
                  <p className="mt-1 text-slate-800">
                    {hoverObstacle.remove ? (hoverObstacle.pit ? "To be filled. " : "To be removed. ") : ""}
                    {hoverObstacle.pit && hoverObstacle.depth !== null ? `${hoverObstacle.depth} m deep. ` : ""}
                    {describeResult(hoverObstacle, results.get(hoverObstacle.id), config?.overallHeight ?? 0)}
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-slate-900">{hoverHazard?.category}</p>
              )}
              {hoverItem.note ? <p className="mt-1 line-clamp-3 text-slate-600">{hoverItem.note}</p> : null}
              {hoverItem.photos.length ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the app's own API */}
                  <img src={photoUrl(hoverItem.photos[0])} alt="" className="mt-2 max-h-40 w-full rounded object-cover" />
                  {hoverItem.photos.length > 1 ? (
                    <p className="mt-1 text-slate-500">+{hoverItem.photos.length - 1} more: click it, then a photo in the list, to view them full page</p>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-slate-400">No photo yet</p>
              )}
            </div>
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 pr-44">
            <div className="w-full max-w-4xl">
              <PlaybackBar
                player={player}
                totalDistance={usableSim?.length ?? 0}
                distanceAt={(t) => (usableSim && timeline && config ? poseAt(usableSim, config, indexAtTime(timeline, t)).dist : 0)}
                reverseAt={(t) => (usableSim && timeline && config ? poseAt(usableSim, config, indexAtTime(timeline, t)).reverse : false)}
              />
            </div>
          </div>
        </div>
      </div>

      {shareOpen && scene ? <ShareDialog sceneId={scene.id} sceneName={name} onClose={() => setShareOpen(false)} /> : null}
      {exportOpen ? (
        <ExportDialog
          onClose={() => setExportOpen(false)}
          simSeconds={timeline?.duration ?? 0}
          defaults={settings.video}
          player={player}
          mapRef={mapRef}
          liveRef={liveRef}
          renderOverlay={renderOverlay}
        />
      ) : null}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: color }} />;
}

/* -------------------------------------------------------------- export */

function ExportDialog({
  onClose,
  simSeconds,
  defaults,
  player,
  mapRef,
  liveRef,
  renderOverlay,
}: {
  onClose: () => void;
  /** Length of the simulation at real speed. */
  simSeconds: number;
  /** Starting frame rate and speed, from the Settings page. */
  defaults: AppSettings["video"];
  player: Player;
  mapRef: React.RefObject<MapLibreMap | null>;
  liveRef: React.RefObject<Live>;
  renderOverlay: (ctx: CanvasRenderingContext2D, scratch: HTMLCanvasElement, pixelScale: number, time: number, forVideo?: boolean) => void;
}) {
  const [fps, setFps] = useState<number>(defaults.fps);
  const [speed, setSpeed] = useState<number>(defaults.speed);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [problem] = useState(videoExportProblem);
  const supported = problem === null;
  const videoSeconds = simSeconds / speed + 1.5;

  const run = async () => {
    const map = mapRef.current;
    const live = liveRef.current;
    if (!map || !live.sim || !live.timeline || !live.config) return;
    player.pause();
    setError(null);
    setProgress(0);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      // Wait for the map tiles, then copy the map picture. The camera stays fixed during the video.
      if (!map.loaded() || !map.areTilesLoaded()) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 8000);
          map.once("idle", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      const source = map.getCanvas();
      const cssWidth = source.clientWidth;
      const fit = Math.min(1, 1920 / Math.max(source.width, source.height));
      const width = Math.floor((source.width * fit) / 2) * 2;
      const height = Math.floor((source.height * fit) / 2) * 2;
      const pixelScale = width / cssWidth;

      const background = document.createElement("canvas");
      background.width = width;
      background.height = height;
      await new Promise<void>((resolve) => {
        map.once("render", () => {
          background.getContext("2d")!.drawImage(source, 0, 0, width, height);
          resolve();
        });
        map.triggerRepaint();
      });
      const scratch = document.createElement("canvas");
      scratch.width = width;
      scratch.height = height;
      // The watermark is optional: the video is still made if the picture cannot be loaded.
      const mark = new Image();
      mark.src = BRAND_WORDMARK;
      await mark.decode().catch(() => undefined);

      const sim = live.sim;
      const timeline = live.timeline;
      const cfg = live.config;
      const blob = await exportVideo({
        width,
        height,
        fps,
        duration: videoSeconds,
        signal: abort.signal,
        onProgress: setProgress,
        drawFrame: (ctx, t) => {
          const simTime = Math.min(timeline.duration, t * speed);
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(background, 0, 0);
          renderOverlay(ctx, scratch, pixelScale, simTime, true);
          const pose = poseAt(sim, cfg, indexAtTime(timeline, simTime));
          drawCaption(ctx, width, height, pixelScale, live.name, pose.dist, sim.length, pose.reverse, live.attribution);
          if (mark.naturalWidth) drawWatermark(ctx, mark, pixelScale);
        },
      });
      const safe = live.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "simulation";
      downloadBlob(blob, `${safe}-${fps}fps.mp4`);
      setProgress(null);
      onClose();
    } catch (err) {
      setProgress(null);
      if ((err as Error).name !== "AbortError") setError(errorMessage(err));
    }
  };

  const busy = progress !== null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export video"
      onKeyDown={(e) => {
        // Keep the editor's shortcuts (space, Delete, undo) from acting behind the window.
        e.stopPropagation();
        if (e.key === "Escape" && progress === null) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <h2 className="text-base font-semibold text-slate-900">Export video</h2>
        <p className="mt-1 text-sm text-slate-500">
          The video shows the map exactly as it is framed now, so pan, zoom and rotate the map first. It is saved as an MP4
          file.
        </p>
        {!supported ? (
          <div className="mt-3">
            <Notice tone="warn">{problem}</Notice>
          </div>
        ) : null}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Frame rate</span>
            <select className={inputClass} value={fps} disabled={busy} onChange={(e) => setFps(Number(e.target.value))}>
              <option value={30}>30 frames per second</option>
              <option value={60}>60 frames per second</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Video speed</span>
            <select className={inputClass} value={speed} disabled={busy} onChange={(e) => setSpeed(Number(e.target.value))}>
              {[1, 2, 4, 8].map((s) => (
                <option key={s} value={s}>
                  {s === 1 ? "Real time" : `${s}× faster`}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Video length: about {Math.round(videoSeconds)} seconds ({Math.round(videoSeconds * fps)} frames).
        </p>
        {busy ? (
          <div className="mt-4">
            <div className="h-2 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-blue-600 transition-[width]" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-slate-600">Rendering… {Math.round((progress ?? 0) * 100)}%</p>
          </div>
        ) : null}
        {error ? (
          <div className="mt-3">
            <Notice>{error}</Notice>
          </div>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <Button
            onClick={() => {
              abortRef.current?.abort();
              if (!busy) onClose();
            }}
          >
            {busy ? "Cancel export" : "Close"}
          </Button>
          <Button variant="primary" onClick={run} disabled={busy || !supported}>
            <Film size={15} /> Export MP4
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The logo on a white plate in the top left corner of a video frame, as on the map. */
function drawWatermark(ctx: CanvasRenderingContext2D, mark: HTMLImageElement, s: number) {
  const h = 20 * s;
  const w = (mark.naturalWidth / mark.naturalHeight) * h;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.beginPath();
  ctx.roundRect(12 * s, 12 * s, w + 16 * s, h + 12 * s, 6 * s);
  ctx.fill();
  ctx.drawImage(mark, 20 * s, 18 * s, w, h);
  ctx.restore();
}

/** Scene name, distance and map credit burnt into each video frame. */
function drawCaption(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
  title: string,
  dist: number,
  total: number,
  reverse: boolean,
  attribution: string,
) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const pad = 10 * s;
  ctx.font = `600 ${15 * s}px ui-sans-serif, system-ui, sans-serif`;
  const line2 = `${dist.toFixed(1)} / ${total.toFixed(1)} m  ·  ${reverse ? "Reverse" : "Forward"}`;
  const titleWidth = ctx.measureText(title).width;
  ctx.font = `${13 * s}px ui-sans-serif, system-ui, sans-serif`;
  const boxWidth = Math.max(titleWidth, ctx.measureText(line2).width, 170 * s) + pad * 2;
  const boxHeight = 52 * s;
  const x = 14 * s;
  const y = height - boxHeight - 14 * s;
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.beginPath();
  ctx.roundRect(x, y, boxWidth, boxHeight, 8 * s);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.font = `600 ${15 * s}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(title, x + pad, y + 9 * s);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `${13 * s}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(line2, x + pad, y + 30 * s);

  if (attribution) {
    ctx.font = `${10 * s}px ui-sans-serif, system-ui, sans-serif`;
    const w = ctx.measureText(attribution).width + 10 * s;
    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    ctx.fillRect(width - w, height - 16 * s, w, 16 * s);
    ctx.fillStyle = "#1e293b";
    ctx.fillText(attribution, width - w + 5 * s, height - 13 * s);
  }
  ctx.restore();
}
