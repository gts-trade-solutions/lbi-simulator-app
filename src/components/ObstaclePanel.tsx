"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronDown, ChevronUp, Circle, CircleDashed, Download, Eye, Minus, Pentagon, Square, Trash2, TriangleAlert, X } from "lucide-react";
import { openPhotos } from "@/components/PhotoViewer";
import { Button, inputClass, NumberField } from "@/components/ui";
import { errorMessage } from "@/lib/client";
import { toLngLat } from "@/lib/geo";
import { photoUrl, uploadPhoto } from "@/lib/photo";
import {
  HAZARD_CATEGORIES,
  KIND_CATEGORIES,
  kindOf,
  obstacleNames,
  ownName,
  withKind,
  type Hazard,
  type Obstacle,
  type ObstacleKind,
} from "@/lib/sim/obstacle-types";
import { describeResult, describeSize, fillVolume, type ObstacleResult } from "@/lib/sim/obstacles";
import { obstacleColor, OBSTACLE_COLORS } from "@/lib/sim/render-obstacles";
import type { SceneData, VehicleConfig } from "@/lib/sim/types";
import { downloadBlob } from "@/lib/video-export";

export type Tool = "none" | "path" | "circle" | "box" | "polygon" | "line" | "pit" | "hazard" | "dim2" | "dimN";
/** Something on the map that is selected or pointed at. A path point is identified by its position in the path. */
export type Pick = { kind: "obstacle" | "hazard" | "dimension" | "point"; id: string } | null;

const TOOLS: { tool: Tool; label: string; icon: typeof Circle; hint: string }[] = [
  { tool: "circle", label: "Pole or tree", icon: Circle, hint: "Click the map at each pole or tree. Set the diameter in the list below." },
  { tool: "box", label: "Box", icon: Square, hint: "Click the map at the centre of the object, then type its length, width and angle." },
  { tool: "polygon", label: "Outline", icon: Pentagon, hint: "Click each corner of the footprint. Double-click or press Enter to finish." },
  { tool: "line", label: "Cable or line", icon: Minus, hint: "Click along the cable, fence or kerb. Double-click or press Enter to finish." },
  { tool: "pit", label: "Pit or trench", icon: CircleDashed, hint: "Click each corner of the pit, trench or open drain. Double-click or press Enter to finish, then enter its depth." },
  { tool: "hazard", label: "Hazard pin", icon: TriangleAlert, hint: "Click the map where the hazard is, then add a photo and a note." },
];

const KINDS: { kind: ObstacleKind; label: string; hint: string }[] = [
  { kind: "ground", label: "Ground", hint: "The vehicle and its load must not touch it." },
  { kind: "overhead", label: "Overhead", hint: "The vehicle passes under it, so its height is checked." },
  { kind: "pit", label: "Pit", hint: "Only the wheels must stay off it; the load may pass over." },
];

const sectionTitle = "mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500";
const thumbButton = "block cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const checkRow = "flex items-center gap-2 text-sm text-slate-700";

export function ObstaclePanel({
  data,
  change,
  tool,
  setTool,
  drawing,
  finishDrawing,
  pick,
  setPick,
  results,
  config,
  focus,
  showContact,
  onError,
  readOnly = false,
  showRemoval = true,
}: {
  data: SceneData;
  change: (fn: (d: SceneData) => SceneData) => void;
  tool: Tool;
  setTool: (tool: Tool) => void;
  /** An outline or line is being drawn. */
  drawing: boolean;
  finishDrawing: () => void;
  pick: Pick;
  setPick: (pick: Pick) => void;
  results: Map<string, ObstacleResult>;
  config: VehicleConfig | null;
  /** Centre the map on a point of the local grid. */
  focus: (x: number, y: number) => void;
  /** Move the playback to a simulation sample. */
  showContact: (index: number) => void;
  onError: (message: string | null) => void;
  /** View-only page: details are shown as text and nothing can be added, moved or changed. */
  readOnly?: boolean;
  showRemoval?: boolean;
}) {
  const active = TOOLS.find((t) => t.tool === tool);
  const patch = (id: string, values: Partial<Obstacle>) =>
    change((d) => ({ ...d, obstacles: d.obstacles.map((o) => (o.id === id ? { ...o, ...values } : o)) }));
  const patchHazard = (id: string, values: Partial<Hazard>) =>
    change((d) => ({ ...d, hazards: d.hazards.map((h) => (h.id === id ? { ...h, ...values } : h)) }));
  const removal = data.obstacles.filter((o) => o.remove);
  // An item picked on the map may be far down the list: bring its row into view.
  const pickedId = pick?.id;
  useEffect(() => {
    if (pickedId) document.getElementById(`item-${pickedId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [pickedId]);
  const names = obstacleNames(data.obstacles);
  const nameOf = (o: Obstacle) => names.get(o.id) ?? "";

  const downloadRemovalList = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [
      ["No.", "Action", "Name", "Type", "Size", "Depth (m)", "Fill volume (m3, approx.)", "Latitude", "Longitude", "Check result", "Note"].map(cell).join(","),
    ];
    removal.forEach((o, i) => {
      const [lng, lat] = data.origin ? toLngLat(data.origin, o.points[0].x, o.points[0].y) : [0, 0];
      const r = results.get(o.id);
      const conflict = !r ? "Not checked" : r.status === "clear" ? "No conflict found" : describeResult(o, r, config?.overallHeight ?? 0);
      const volume = fillVolume(o);
      rows.push(
        [
          i + 1,
          o.pit ? "Fill" : "Remove",
          nameOf(o),
          o.category,
          describeSize(o),
          o.pit && o.depth !== null ? o.depth : "",
          volume !== null ? volume.toFixed(1) : "",
          lat.toFixed(6),
          lng.toFixed(6),
          conflict,
          o.note,
        ]
          .map(cell)
          .join(","),
      );
    });
    // The leading mark makes Excel read the file as UTF-8.
    downloadBlob(new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv" }), "removal-and-filling-list.csv");
  };

  return (
    <div className="space-y-5">
      {readOnly ? null : (
      <section>
        <h2 className={sectionTitle}>Add</h2>
        <div className="grid grid-cols-2 gap-1.5">
          {TOOLS.map((t) => (
            <Button
              key={t.tool}
              size="sm"
              variant={tool === t.tool ? "primary" : "secondary"}
              aria-pressed={tool === t.tool}
              onClick={() => setTool(tool === t.tool ? "none" : t.tool)}
            >
              <t.icon size={14} /> {t.label}
            </Button>
          ))}
        </div>
        {active ? (
          <p className="mt-2 rounded-md bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900">
            {active.hint} Press Esc to stop adding.
          </p>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            Choose what to add, then click the map. Click an obstacle on the map to select it, and drag its handles to
            reshape it.
          </p>
        )}
        {drawing ? (
          <Button size="sm" variant="primary" className="mt-2 w-full" onClick={finishDrawing}>
            <Check size={14} /> Finish shape
          </Button>
        ) : null}
        {active ? (
          <Button size="sm" className="mt-2 w-full" onClick={() => setTool("none")}>
            <Check size={14} /> Done adding
          </Button>
        ) : null}
      </section>
      )}

      <section>
        <h2 className={sectionTitle}>Obstacles ({data.obstacles.length})</h2>
        {data.obstacles.length ? (
          <ul className="space-y-1.5">
            {data.obstacles.map((o, index) => {
              const r = results.get(o.id);
              const open = pick?.kind === "obstacle" && pick.id === o.id;
              return (
                <li key={o.id} id={`item-${o.id}`} className={`rounded-md border ${open ? "border-amber-400 bg-amber-50/60" : "border-slate-200"}`}>
                  <div className="flex items-start">
                  <button
                    type="button"
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
                    onClick={() => {
                      setPick(open ? null : { kind: "obstacle", id: o.id });
                      if (!open) focus(o.points[0].x, o.points[0].y);
                    }}
                  >
                    <span
                      className="mt-1 h-3 w-3 shrink-0 rounded-sm border border-slate-500"
                      style={{ background: obstacleColor(o, r) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">{nameOf(o)}</span>
                      <span className="block text-xs text-slate-500">
                        {describeSize(o)}
                        {o.photos.length ? ` · ${o.photos.length} photo${o.photos.length > 1 ? "s" : ""}` : ""}
                      </span>
                      <span className={`block text-xs ${statusTone(o, r)}`}>
                        {o.remove ? (o.pit ? "To be filled · " : "To be removed · ") : ""}
                        {describeResult(o, r, config?.overallHeight ?? 0)}
                      </span>
                    </span>
                  </button>
                    {readOnly ? null : <Reorder label={nameOf(o)} index={index} count={data.obstacles.length} move={(to) => change((d) => ({ ...d, obstacles: moved(d.obstacles, index, to) }))} />}
                  </div>
                  {open && readOnly ? (
                    <div className="space-y-2 border-t border-amber-200 px-2 py-2.5 text-xs text-slate-700">
                      <p>
                        <span className="text-slate-500">Type:</span> {o.category}
                      </p>
                      {o.overhead ? (
                        <p>
                          <span className="text-slate-500">Clearance height:</span>{" "}
                          {o.clearance !== null ? `${o.clearance} m` : "not measured"}
                        </p>
                      ) : null}
                      {o.pit ? (
                        <p>
                          <span className="text-slate-500">Depth:</span> {o.depth !== null ? `${o.depth} m` : "not measured"}
                          {fillVolume(o) !== null ? ` · about ${fillVolume(o)!.toFixed(1)} m³ of fill` : ""}
                        </p>
                      ) : null}
                      {o.note ? <p className="whitespace-pre-wrap">{o.note}</p> : null}
                      <PhotoStrip ids={o.photos} title={nameOf(o)} />
                      {r && (r.status !== "clear" || r.under) ? (
                        <Button size="sm" onClick={() => showContact(r.index)}>
                          <Eye size={14} /> Show in playback
                        </Button>
                      ) : null}
                    </div>
                  ) : open ? (
                    <div className="space-y-3 border-t border-amber-200 px-2 py-2.5">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Name</span>
                        <input
                          className={inputClass}
                          value={ownName(o)}
                          placeholder={nameOf(o)}
                          maxLength={120}
                          onChange={(e) => patch(o.id, { name: e.target.value })}
                        />
                        <span className="mt-1 block text-xs text-slate-500">
                          Leave empty to number it by type and position in the list.
                        </span>
                      </label>
                      <fieldset>
                        <legend className="mb-1 block text-xs font-medium text-slate-600">How the vehicle meets it</legend>
                        <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1">
                          {KINDS.map((k) => (
                            <button
                              key={k.kind}
                              type="button"
                              aria-pressed={kindOf(o) === k.kind}
                              title={k.hint}
                              onClick={() => patch(o.id, withKind(o, k.kind))}
                              className={`rounded px-1 py-1.5 text-xs font-medium ${
                                kindOf(o) === k.kind ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              {k.label}
                            </button>
                          ))}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{KINDS.find((k) => k.kind === kindOf(o))?.hint}</p>
                      </fieldset>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Type</span>
                        <select className={inputClass} value={o.category} onChange={(e) => patch(o.id, { category: e.target.value })}>
                          {/* A type saved by an earlier version stays selectable. */}
                          {[...new Set([...KIND_CATEGORIES[kindOf(o)], o.category])].map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      {o.shape === "circle" ? (
                        <NumberField
                          label="Diameter"
                          step={0.05}
                          min={0.05}
                          max={200}
                          value={o.diameter}
                          onChange={(v) => v !== null && v > 0 && v <= 200 && patch(o.id, { diameter: v })}
                        />
                      ) : null}
                      {o.shape === "box" ? (
                        <div className="grid grid-cols-3 gap-2">
                          <NumberField
                            label="Length"
                            step={0.1}
                            min={0.05}
                            max={500}
                            value={o.length}
                            onChange={(v) => v !== null && v > 0 && v <= 500 && patch(o.id, { length: v })}
                          />
                          <NumberField
                            label="Width"
                            step={0.1}
                            min={0.05}
                            max={500}
                            value={o.width}
                            onChange={(v) => v !== null && v > 0 && v <= 500 && patch(o.id, { width: v })}
                          />
                          <NumberField
                            label="Turned by"
                            unit="°"
                            step={5}
                            min={-360}
                            max={360}
                            value={o.rotation}
                            onChange={(v) => v !== null && Math.abs(v) <= 360 && patch(o.id, { rotation: v })}
                          />
                        </div>
                      ) : null}
                      {o.shape === "box" ? (
                        <p className="-mt-1 text-xs text-slate-500">
                          Length runs east to west at 0°; a larger angle turns it anticlockwise. Drag the handle on the map to move it.
                        </p>
                      ) : null}
                      {o.shape === "polygon" || o.shape === "line" ? (
                        <p className="text-xs text-slate-500">Size: {describeSize(o)}. Drag the handles on the map to change its shape.</p>
                      ) : null}
                      {o.pit ? (
                        <NumberField
                          label="Depth"
                          step={0.05}
                          min={0}
                          max={50}
                          nullable
                          value={o.depth}
                          onChange={(v) => (v === null || (v >= 0 && v <= 50)) && patch(o.id, { depth: v })}
                          hint={
                            fillVolume(o) !== null
                              ? `About ${fillVolume(o)!.toFixed(1)} m³ of fill (area × depth).`
                              : "Enter the depth to estimate the fill needed."
                          }
                        />
                      ) : null}
                      {o.overhead ? (
                        <NumberField
                          label="Clearance height above the road"
                          step={0.05}
                          min={0}
                          max={100}
                          nullable
                          value={o.clearance}
                          onChange={(v) => (v === null || (v >= 0 && v <= 100)) && patch(o.id, { clearance: v })}
                          hint={config ? `The vehicle is ${config.overallHeight} m high.` : undefined}
                        />
                      ) : null}
                      <label className={checkRow}>
                        <input type="checkbox" checked={o.remove} onChange={(e) => patch(o.id, { remove: e.target.checked })} />
                        {o.pit ? "To be filled before the move" : "To be removed before the move"}
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Note</span>
                        <textarea
                          className={`${inputClass} h-16 py-1.5`}
                          value={o.note}
                          maxLength={2000}
                          onChange={(e) => patch(o.id, { note: e.target.value })}
                        />
                      </label>
                      <Photos ids={o.photos} title={nameOf(o)} onChange={(photos) => patch(o.id, { photos })} onError={onError} />
                      <div className="flex gap-2">
                        {r && (r.status !== "clear" || r.under) ? (
                          <Button size="sm" onClick={() => showContact(r.index)}>
                            <Eye size={14} /> Show in playback
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="danger"
                          className="ml-auto"
                          onClick={() => {
                            setPick(null);
                            change((d) => ({ ...d, obstacles: d.obstacles.filter((x) => x.id !== o.id) }));
                          }}
                        >
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500">
            {readOnly
              ? "No obstacles are marked in this location."
              : "No obstacles yet. Mark poles, walls, trees, overhead cables and pits near the path to check them against the vehicle."}
          </p>
        )}
      </section>

      <section>
        <h2 className={sectionTitle}>Hazard pins ({data.hazards.length})</h2>
        {data.hazards.length ? (
          <ul className="space-y-1.5">
            {data.hazards.map((h, i) => {
              const open = pick?.kind === "hazard" && pick.id === h.id;
              return (
                <li key={h.id} id={`item-${h.id}`} className={`rounded-md border ${open ? "border-amber-400 bg-amber-50/60" : "border-slate-200"}`}>
                  <div className="flex items-start">
                  <button
                    type="button"
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
                    onClick={() => {
                      setPick(open ? null : { kind: "hazard", id: h.id });
                      if (!open) focus(h.x, h.y);
                    }}
                  >
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ background: OBSTACLE_COLORS.hazard }}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-800">{h.category}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {h.note || "No note"}
                        {h.photos.length ? ` · ${h.photos.length} photo${h.photos.length > 1 ? "s" : ""}` : ""}
                      </span>
                    </span>
                  </button>
                    {readOnly ? null : <Reorder label={`pin ${i + 1}, ${h.category}`} index={i} count={data.hazards.length} move={(to) => change((d) => ({ ...d, hazards: moved(d.hazards, i, to) }))} />}
                  </div>
                  {open && readOnly ? (
                    <div className="space-y-2 border-t border-amber-200 px-2 py-2.5 text-xs text-slate-700">
                      {h.note ? <p className="whitespace-pre-wrap">{h.note}</p> : null}
                      <PhotoStrip ids={h.photos} title={`Hazard pin ${i + 1}: ${h.category}`} />
                    </div>
                  ) : open ? (
                    <div className="space-y-3 border-t border-amber-200 px-2 py-2.5">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Category</span>
                        <select className={inputClass} value={h.category} onChange={(e) => patchHazard(h.id, { category: e.target.value })}>
                          {HAZARD_CATEGORIES.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Note</span>
                        <textarea
                          className={`${inputClass} h-16 py-1.5`}
                          value={h.note}
                          maxLength={2000}
                          onChange={(e) => patchHazard(h.id, { note: e.target.value })}
                        />
                      </label>
                      <Photos ids={h.photos} title={`Hazard pin ${i + 1}: ${h.category}`} onChange={(photos) => patchHazard(h.id, { photos })} onError={onError} />
                      <div className="flex">
                        <Button
                          size="sm"
                          variant="danger"
                          className="ml-auto"
                          onClick={() => {
                            setPick(null);
                            change((d) => ({ ...d, hazards: d.hazards.filter((x) => x.id !== h.id) }));
                          }}
                        >
                          <Trash2 size={14} /> Delete
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">
            {readOnly ? "No hazard pins are shown for this location." : "Pins mark things to report that have no footprint to check, each with a photo and a note."}
          </p>
        )}
      </section>

      {showRemoval ? (
      <section>
        <h2 className={sectionTitle}>Removal and filling list ({removal.length})</h2>
        {removal.length ? (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-700">
              {removal.map((o) => {
                const r = results.get(o.id);
                return (
                  <li key={o.id}>
                    <span className="font-medium">
                      {o.pit ? "Fill" : "Remove"}: {nameOf(o)}
                    </span>{" "}
                    · {describeSize(o)}
                    {o.pit && o.depth !== null ? ` · ${o.depth} m deep` : ""}
                    {fillVolume(o) !== null ? ` · about ${fillVolume(o)!.toFixed(1)} m³` : ""}
                    {r && r.status === "clear" ? (
                      <span className="text-slate-500"> · no conflict found, {o.pit ? "filling" : "removal"} may not be needed</span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <Button size="sm" className="mt-2" onClick={downloadRemovalList}>
              <Download size={14} /> Download list (CSV)
            </Button>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            {readOnly ? "Nothing is marked to be removed or filled." : <>Tick &quot;To be removed&quot; on an obstacle, or &quot;To be filled&quot; on a pit, to list it here.</>}
          </p>
        )}
      </section>
      ) : null}
    </div>
  );
}

/** A copy of the list with the item at `from` moved to position `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

/** Up and down buttons that move a row one place in its list. */
export function Reorder({ label, index, count, move }: { label: string; index: number; count: number; move: (to: number) => void }) {
  const button = "flex h-5 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 disabled:text-slate-300 disabled:hover:bg-transparent";
  return (
    <span className="flex shrink-0 flex-col py-1 pr-1">
      <button type="button" className={button} disabled={index === 0} aria-label={`Move ${label} up`} title="Move up" onClick={() => move(index - 1)}>
        <ChevronUp size={15} />
      </button>
      <button type="button" className={button} disabled={index === count - 1} aria-label={`Move ${label} down`} title="Move down" onClick={() => move(index + 1)}>
        <ChevronDown size={15} />
      </button>
    </span>
  );
}

function statusTone(o: Obstacle, r: ObstacleResult | undefined): string {
  if (!r || o.remove) return "text-slate-500";
  if (r.status === "hit") return "font-medium text-red-700";
  if (r.status === "margin") return "font-medium text-amber-700";
  if (r.status === "unknown") return "font-medium text-purple-700";
  return "text-emerald-700";
}

/** Photos as thumbnails that open full size in a new tab. */
function PhotoStrip({ ids, title }: { ids: string[]; title: string }) {
  if (!ids.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id, i) => (
        <button key={id} type="button" className={thumbButton} title="View the photo full page" onClick={() => openPhotos(ids, i, title)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the app's own API */}
          <img src={photoUrl(id)} alt={`Photo ${i + 1} of ${title}: view full page`} className="h-20 w-20 rounded border border-slate-300 object-cover" />
        </button>
      ))}
    </div>
  );
}

function Photos({
  ids,
  title,
  onChange,
  onError,
}: {
  ids: string[];
  /** What the photos belong to, shown in the full-page viewer. */
  title: string;
  onChange: (ids: string[]) => void;
  onError: (message: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    onError(null);
    const added: string[] = [];
    try {
      for (const file of Array.from(files).slice(0, 12 - ids.length)) added.push(await uploadPhoto(file));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      if (added.length) onChange([...ids, ...added]);
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-slate-600">Photos</span>
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id, i) => (
          <span key={id} className="relative">
            <button type="button" className={thumbButton} title="View the photo full page" onClick={() => openPhotos(ids, i, title)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- private file served by the app's own API */}
              <img src={photoUrl(id)} alt={`Photo ${i + 1} of ${title}: view full page`} className="h-16 w-16 rounded border border-slate-300 object-cover" />
            </button>
            <button
              type="button"
              aria-label={`Remove photo ${i + 1}`}
              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-800 text-white hover:bg-red-700"
              onClick={() => onChange(ids.filter((x) => x !== id))}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        {ids.length < 12 ? (
          <button
            type="button"
            disabled={busy}
            className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded border border-dashed border-slate-400 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-60"
            onClick={() => inputRef.current?.click()}
          >
            <Camera size={16} />
            {busy ? "Uploading…" : "Add"}
          </button>
        ) : null}
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target.files)} />
    </div>
  );
}
