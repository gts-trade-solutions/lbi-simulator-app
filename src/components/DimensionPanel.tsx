"use client";

import { useEffect } from "react";
import { Check, Ruler, Spline, Trash2 } from "lucide-react";
import { moved, Reorder, type Pick, type Tool } from "@/components/ObstaclePanel";
import { Button, inputClass, NumberField } from "@/components/ui";
import { DIMENSION_LABELS, dimensionText, mapLength, type Dimension } from "@/lib/sim/dimensions";
import type { SceneData } from "@/lib/sim/types";

const TOOLS: { tool: Tool; label: string; icon: typeof Ruler; hint: string }[] = [
  { tool: "dim2", label: "Straight line", icon: Ruler, hint: "Click the two ends of what you are measuring, for example the two edges of the road." },
  { tool: "dimN", label: "Along a curve", icon: Spline, hint: "Click along the line to measure. Double-click or press Enter to finish." },
];

/** Value of the drop-down entry that lets the user type a name of their own. */
const OTHER = "__other__";
const listed = (label: string) => (DIMENSION_LABELS as readonly string[]).includes(label);

const sectionTitle = "mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500";

/** Measurements drawn on the map: road widths, gaps, openings and other lengths. */
export function DimensionPanel({
  data,
  change,
  tool,
  setTool,
  drawing,
  finishDrawing,
  pick,
  setPick,
  focus,
  readOnly = false,
}: {
  data: SceneData;
  change: (fn: (d: SceneData) => SceneData) => void;
  tool: Tool;
  setTool: (tool: Tool) => void;
  /** A line along a curve is being drawn. */
  drawing: boolean;
  finishDrawing: () => void;
  pick: Pick;
  setPick: (pick: Pick) => void;
  focus: (x: number, y: number) => void;
  readOnly?: boolean;
}) {
  const active = TOOLS.find((t) => t.tool === tool);
  // A dimension picked on the map may be far down the list: bring its row into view.
  const pickedId = pick?.kind === "dimension" ? pick.id : null;
  useEffect(() => {
    if (pickedId) document.getElementById(`item-${pickedId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [pickedId]);
  const patch = (id: string, values: Partial<Dimension>) =>
    change((d) => ({ ...d, dimensions: d.dimensions.map((m) => (m.id === id ? { ...m, ...values } : m)) }));

  return (
    <div className="space-y-5">
      {readOnly ? null : (
        <section>
          <h2 className={sectionTitle}>Measure</h2>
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
            <p className="mt-2 rounded-md bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900">{active.hint} Press Esc to stop measuring.</p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Choose a tool, then click the map. A distance taken from the map is marked &quot;≈&quot;: it is only as accurate as
              the imagery, so type the figure measured on site when you have it.
            </p>
          )}
          {drawing ? (
            <Button size="sm" variant="primary" className="mt-2 w-full" onClick={finishDrawing}>
              <Check size={14} /> Finish line
            </Button>
          ) : null}
          {active ? (
            <Button size="sm" className="mt-2 w-full" onClick={() => setTool("none")}>
              <Check size={14} /> Done measuring
            </Button>
          ) : null}
        </section>
      )}

      <section>
        <h2 className={sectionTitle}>Dimensions ({data.dimensions.length})</h2>
        {data.dimensions.length ? (
          <ul className="space-y-1.5">
            {data.dimensions.map((m, index) => {
              const open = pick?.kind === "dimension" && pick.id === m.id;
              const fromMap = mapLength(m);
              return (
                <li key={m.id} id={`item-${m.id}`} className={`rounded-md border ${open ? "border-amber-400 bg-amber-50/60" : "border-slate-200"}`}>
                  <div className="flex items-start">
                    <button
                      type="button"
                      aria-expanded={open}
                      className="flex min-w-0 flex-1 items-start gap-2 px-2 py-1.5 text-left"
                      onClick={() => {
                        setPick(open ? null : { kind: "dimension", id: m.id });
                        if (!open) focus(m.points[0].x, m.points[0].y);
                      }}
                    >
                      <Ruler size={14} className="mt-1 shrink-0 text-slate-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{dimensionText(m)}</span>
                        <span className="block text-xs text-slate-500">
                          {m.measured === null ? "Taken from the map" : `Measured on site · map shows ${fromMap.toFixed(2)} m`}
                        </span>
                        {m.note ? <span className={`block text-xs text-slate-600 ${open || readOnly ? "whitespace-pre-wrap" : "truncate"}`}>{m.note}</span> : null}
                      </span>
                    </button>
                    {readOnly ? null : (
                      <Reorder
                        label={m.label || "dimension"}
                        index={index}
                        count={data.dimensions.length}
                        move={(to) => change((d) => ({ ...d, dimensions: moved(d.dimensions, index, to) }))}
                      />
                    )}
                  </div>
                  {open && !readOnly ? (
                    <div className="space-y-3 border-t border-amber-200 px-2 py-2.5">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">What it measures</span>
                        <select
                          className={inputClass}
                          value={listed(m.label) ? m.label : OTHER}
                          onChange={(e) => patch(m.id, { label: e.target.value === OTHER ? "" : e.target.value })}
                        >
                          {DIMENSION_LABELS.map((l) => (
                            <option key={l}>{l}</option>
                          ))}
                          <option value={OTHER}>Other (type your own)</option>
                        </select>
                      </label>
                      {listed(m.label) ? null : (
                        <label className="block">
                          <span className="mb-1 block text-xs font-medium text-slate-600">Your own name for it</span>
                          <input
                            className={inputClass}
                            value={m.label}
                            maxLength={80}
                            placeholder="For example: Culvert width"
                            onChange={(e) => patch(m.id, { label: e.target.value })}
                          />
                        </label>
                      )}
                      <NumberField
                        label="Measured on site"
                        step={0.05}
                        min={0.01}
                        nullable
                        value={m.measured}
                        onChange={(v) => (v === null || (v > 0 && v <= 100000)) && patch(m.id, { measured: v })}
                        hint={`Leave empty to show the distance from the map (${fromMap.toFixed(2)} m).`}
                      />
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Text shown on the map</span>
                        <textarea
                          className={`${inputClass} h-16 py-1.5`}
                          value={m.note}
                          maxLength={1000}
                          placeholder="Optional. Shown when the dimension is pointed at or clicked."
                          onChange={(e) => patch(m.id, { note: e.target.value })}
                        />
                      </label>
                      <div className="flex">
                        <Button
                          size="sm"
                          variant="danger"
                          className="ml-auto"
                          onClick={() => {
                            setPick(null);
                            change((d) => ({ ...d, dimensions: d.dimensions.filter((x) => x.id !== m.id) }));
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
            {readOnly ? "No dimensions are marked on this location." : "No dimensions yet. Measure the road width, a gate opening or a gap to show it on the map."}
          </p>
        )}
      </section>
    </div>
  );
}
