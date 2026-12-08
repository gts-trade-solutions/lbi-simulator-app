"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeft, FileUp, Maximize2, Save, Trash2 } from "lucide-react";
import { confirmDialog } from "@/components/confirm";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button, Card, inputClass, Notice, NumberField, TextField } from "@/components/ui";
import { StabilityCheck } from "@/components/StabilityView";
import { maxDimensions, sideViewNote, TurningTest, VehicleFullView, VehiclePreview, VehicleSideView } from "@/components/VehicleViews";
import { api, errorMessage, uploadFile, type VehicleRow } from "@/lib/client";
import { dimensionsFields, stabilityFields, turningFields, type AiRead } from "@/lib/pdf/ai-schema";
import {
  FIELD_LABELS,
  fieldUnit,
  interpretDimensions,
  interpretTurning,
  layoutPatch,
  parseDetections,
  type Assignment,
  type Detection,
} from "@/lib/pdf/interpret";
import { fitSemiToDiagram, minGuideRadius } from "@/lib/sim/engine";
import { defaultVehicleConfig, pivotSpacing, vehicleConfigSchema, type VehicleConfig } from "@/lib/sim/types";

const REAR_OPTIONS: { value: "steered" | "passive"; title: string; text: string; example: string }[] = [
  {
    value: "steered",
    title: "Yes, the rear wheels steer",
    text: "The rear wheels turn so the back of the trailer follows the same track as the front. It needs less room on the inside of a turn.",
    example: "Typical for hydraulic modular trailers.",
  },
  {
    value: "passive",
    title: "No, the rear wheels are fixed",
    text: "The rear wheels always point straight along the trailer, so the back cuts across the inside of a turn and needs more room there.",
    example: "Typical for low-bed and other semi-trailers.",
  },
];

/** Small picture of a trailer on a bend: the rear on the same track as the front, or cutting inside it. */
function RearSketch({ steered }: { steered: boolean }) {
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0" aria-hidden>
      <path d="M8 58 Q8 12 56 10" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 3" />
      {steered ? (
        <path d="M9 46 Q12 24 30 15" fill="none" stroke="#b45309" strokeWidth="7" strokeLinecap="round" />
      ) : (
        <path d="M17 49 L32 15" fill="none" stroke="#b45309" strokeWidth="7" strokeLinecap="round" />
      )}
      <circle cx={steered ? 9 : 17} cy={steered ? 46 : 49} r="2.6" fill="#1e293b" />
      <rect x="32" y="8" width="13" height="8" rx="1.5" fill="#1d4ed8" transform="rotate(-8 38 12)" />
    </svg>
  );
}

type DrawingKind = "dimensions" | "turning" | "stability";

interface DrawingState {
  file: File | null;
  preview: string | null;
  status: string | null;
  error: string | null;
  detections: Detection[];
  assigned: Assignment[];
  /** What read the drawing: Claude, or the built-in text reader. */
  reader: "ai" | "ocr" | null;
  note: string | null;
}

const emptyDrawing: DrawingState = {
  file: null,
  preview: null,
  status: null,
  error: null,
  detections: [],
  assigned: [],
  reader: null,
  note: null,
};

/** Whether the server has an Anthropic API key, asked once per page load. */
let aiAvailable: Promise<boolean> | null = null;
const canUseAi = () =>
  (aiAvailable ??= api<{ available: boolean }>("/api/read-drawing")
    .then((r) => r.available)
    .catch(() => false));

/** Checks the schema cannot express: relationships between fields. */
function problems(c: VehicleConfig): string[] {
  const out: string[] = [];
  if (c.kind === "semi") {
    if (c.semi.rearAxleCentre <= c.semi.kingpin) out.push("The rear axle group must be behind the kingpin.");
    if (c.semi.rearAxleCentre > c.semi.trailerLength) out.push("The rear axle group lies behind the end of the trailer.");
    if (c.semi.kingpin > c.semi.trailerLength) out.push("The kingpin lies behind the end of the trailer.");
    if (c.semi.tractorKingpinFromRear > c.tractor.length) out.push("The kingpin lies ahead of the prime mover.");
  } else {
    const trailer = c.frontModule.length + c.spacerLength + c.rearModule.length;
    if (c.rearPivot <= c.frontPivot) out.push("The rear turning point must be behind the front one.");
    if (c.frontPivot > c.frontModule.length) out.push("The front turning point lies behind the front module.");
    if (c.rearPivot < c.frontModule.length + c.spacerLength || c.rearPivot > trailer) {
      out.push("The rear turning point lies outside the rear module.");
    }
  }
  if (c.turning.innerRadius && c.turning.outerRadius && c.turning.innerRadius >= c.turning.outerRadius) {
    out.push("The inner turning radius must be smaller than the outer one.");
  }
  return out;
}

export function VehicleEditor({ vehicleId }: { vehicleId?: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [config, setConfig] = useState<VehicleConfig>(defaultVehicleConfig);
  const [fileIds, setFileIds] = useState<{ dimensions: string | null; turning: string | null }>({ dimensions: null, turning: null });
  const [drawings, setDrawings] = useState<Record<DrawingKind, DrawingState>>({ dimensions: emptyDrawing, turning: emptyDrawing, stability: emptyDrawing });
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(!vehicleId);
  const [error, setError] = useState<string | null>(null);
  const [fullView, setFullView] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The name and values as last loaded or saved, to tell whether there is unsaved work. */
  const [savedText, setSavedText] = useState(() => JSON.stringify({ name: "", config: defaultVehicleConfig }));
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  useEffect(() => {
    if (!vehicleId) return;
    api<VehicleRow>(`/api/vehicles/${vehicleId}`)
      .then((v) => {
        setName(v.name);
        const parsed = vehicleConfigSchema.safeParse(v.config);
        if (parsed.success) setConfig(parsed.data);
        else setError("This vehicle's saved data is incomplete. Default values are shown; review and save.");
        setSavedText(JSON.stringify({ name: v.name, config: parsed.success ? parsed.data : null }));
        setFileIds({ dimensions: v.dimensionFileId, turning: v.turningFileId });
        setLoaded(true);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [vehicleId]);

  const update = (fn: (c: VehicleConfig) => void) =>
    setConfig((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  /** Setter for a required number: ignores an empty box. */
  const num = (fn: (c: VehicleConfig, v: number) => void) => (v: number | null) => {
    if (v !== null) update((c) => fn(c, v));
  };

  const setDrawing = (kind: DrawingKind, patch: Partial<DrawingState>) =>
    setDrawings((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));

  const importDrawing = async (kind: DrawingKind, file: File) => {
    setDrawing(kind, { ...emptyDrawing, file, status: "Starting…" });
    try {
      const { readDrawing, renderForAi } = await import("@/lib/pdf/read-drawing");
      let aiProblem: string | null = null;
      if (await canUseAi()) {
        try {
          setDrawing(kind, { status: "Rendering the drawing…" });
          const image = await renderForAi(file);
          setDrawing(kind, { preview: image.preview, status: "Claude is reading the drawing…" });
          const read = await api<AiRead>("/api/read-drawing", {
            method: "POST",
            json: { kind, mediaType: image.mediaType, data: image.data },
          });
          let assigned: Assignment[];
          let patch: (c: VehicleConfig) => VehicleConfig;
          if (read.kind === "dimensions") {
            const fields = dimensionsFields(read.result);
            assigned = fields.assigned;
            patch = layoutPatch(fields.out, fields.kind);
          } else if (read.kind === "stability") {
            ({ assigned, patch } = stabilityFields(read.result));
          } else {
            const t = turningFields(read.result);
            assigned = t.assigned;
            patch = (c) => ({
              ...c,
              turning: { innerRadius: t.inner ?? c.turning.innerRadius, outerRadius: t.outer ?? c.turning.outerRadius },
              steering: t.angle !== null ? { ...c.steering, maxAngleDeg: t.angle } : c.steering,
              ...(t.across !== null
                ? {
                    semi: { ...c.semi, wheelsAcross: t.across },
                    frontModule: { ...c.frontModule, wheelsAcross: t.across },
                    rearModule: { ...c.rearModule, wheelsAcross: t.across },
                  }
                : {}),
            });
          }
          setConfig((prev) => {
            const next = patch(prev);
            return fitSemiToDiagram(next) ?? next;
          });
          setFilled((prev) => new Set([...prev, ...assigned.map((a) => a.field)]));
          setDrawing(kind, { status: null, assigned, reader: "ai", note: read.result.notes.trim() || null });
          if (kind === "dimensions" && !name.trim()) setName(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
          return;
        } catch (err) {
          aiProblem = errorMessage(err);
        }
      }
      if (kind === "stability") {
        // The built-in text reader cannot tell which label is which on a stability drawing.
        throw new Error(aiProblem ?? "a stability drawing can only be read by Claude, and no Anthropic API key is set. Enter the values by hand");
      }
      const read = await readDrawing(file, (status) => setDrawing(kind, { status }));
      // Kept in the browser console to help diagnose a drawing that reads badly.
      console.debug("[drawing] text read", JSON.stringify(read.lines.map((l) => [l.text, Math.round(l.x), Math.round(l.y), Math.round(l.conf)])));
      const detections = parseDetections(read.lines);
      const result = kind === "dimensions" ? interpretDimensions(detections, read.lines) : interpretTurning(detections);
      setConfig((prev) => {
        const next = result.patch(prev);
        // For a semi-trailer the diagram radii fix where the rear axles must be.
        return fitSemiToDiagram(next) ?? next;
      });
      setFilled((prev) => new Set([...prev, ...result.assigned.map((a) => a.field)]));
      setDrawing(kind, {
        preview: read.preview,
        status: null,
        detections,
        assigned: result.assigned,
        reader: "ocr",
        note: aiProblem ? `Claude could not read this drawing (${aiProblem}), so the built-in text reader was used.` : null,
      });
      if (kind === "dimensions" && !name.trim()) setName(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
    } catch (err) {
      setDrawing(kind, { status: null, error: `Could not read this drawing: ${errorMessage(err)}` });
    }
  };

  const issues = problems(config);

  const save = async () => {
    setError(null);
    const parsed = vehicleConfigSchema.safeParse(config);
    if (!name.trim()) return setError("Give the vehicle a name.");
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return setError(`Check the value for "${first.path.join(" › ")}": ${first.message}`);
    }
    if (issues.length) return setError(issues[0]);
    setSaving(true);
    try {
      const ids = { ...fileIds };
      for (const kind of ["dimensions", "turning"] as const) {
        const file = drawings[kind].file;
        if (file) ids[kind] = (await uploadFile(file)).id;
      }
      const body = { name: name.trim(), config: parsed.data, dimensionFileId: ids.dimensions, turningFileId: ids.turning };
      if (vehicleId) {
        await api(`/api/vehicles/${vehicleId}`, { method: "PUT", json: body });
        setFileIds(ids);
        setDrawings((prev) => ({
          ...prev,
          dimensions: { ...prev.dimensions, file: null },
          turning: { ...prev.turning, file: null },
        }));
        setSavedAt(new Date());
        setSavedText(JSON.stringify({ name: name.trim(), config: parsed.data }));
      } else {
        const created = await api<VehicleRow>("/api/vehicles", { method: "POST", json: body });
        router.push(`/vehicles/${created.id}`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Closing or reloading the tab with unsaved changes asks first.
  const unsaved = JSON.stringify({ name: name.trim(), config }) !== savedText || Boolean(drawings.dimensions.file || drawings.turning.file);
  useEffect(() => {
    if (!unsaved || saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, saving]);

  const remove = async () => {
    if (!vehicleId) return;
    const ok = await confirmDialog({
      title: `Delete the vehicle "${name}"?`,
      message: "Locations that use it will have no vehicle selected until you choose another. This cannot be undone.",
      confirmLabel: "Delete vehicle",
    });
    if (!ok) return;
    try {
      await api(`/api/vehicles/${vehicleId}`, { method: "DELETE" });
      router.push("/vehicles");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const hl = (field: string) => filled.has(field);
  const semi = config.kind === "semi";
  const fitted = fitSemiToDiagram(config);

  return (
    <AppShell wide>
      <Link href="/vehicles" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ChevronLeft size={15} /> Vehicles
      </Link>
      <PageHeader
        title={vehicleId ? name || "Vehicle" : "New vehicle"}
        subtitle="Upload the drawings to pre-fill the values, then check each one against the drawing."
        actions={
          <>
            {savedAt ? <span className="text-xs text-emerald-700">Saved {savedAt.toLocaleTimeString()}</span> : null}
            {vehicleId ? (
              <Button variant="danger" onClick={remove}>
                <Trash2 size={15} /> Delete
              </Button>
            ) : null}
            <Button variant="primary" onClick={save} disabled={saving || !loaded}>
              <Save size={15} /> {saving ? "Saving…" : "Save vehicle"}
            </Button>
          </>
        }
      />
      {error ? (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      ) : null}

      {!loaded ? (
        error ? null : <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
          <div className="space-y-5">
            <Card title="Drawings">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <DrawingImport
                  title="Vehicle dimensions drawing"
                  state={drawings.dimensions}
                  existingFileId={fileIds.dimensions}
                  onFile={(f) => importDrawing("dimensions", f)}
                />
                <DrawingImport
                  title="Turning radius diagram"
                  state={drawings.turning}
                  existingFileId={fileIds.turning}
                  onFile={(f) => importDrawing("turning", f)}
                />
                <DrawingImport
                  title="Stability drawing (rear view)"
                  state={drawings.stability}
                  existingFileId={null}
                  onFile={(f) => importDrawing("stability", f)}
                />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Values read from a drawing are filled in below with a green outline. Reading is automatic and can miss or
                misread a label, so compare every value with the drawing before saving.
              </p>
            </Card>

            <Card title="Name and type">
              <div className="grid gap-3 md:grid-cols-2">
                <TextField label="Vehicle name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 41 m girder combination" />
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Vehicle type</span>
                  <select
                    className={inputClass}
                    value={config.kind}
                    onChange={(e) =>
                      update((c) => {
                        c.kind = e.target.value as VehicleConfig["kind"];
                        // Sensible steering for the type; both stay editable below.
                        c.steering = c.kind === "semi" ? { mode: "passive", maxAngleDeg: 75 } : { mode: "steered", maxAngleDeg: 55 };
                      })
                    }
                  >
                    <option value="modular">Modular trailer with drawbar (two axle modules)</option>
                    <option value="semi">Semi-trailer on a kingpin (low-bed and similar)</option>
                  </select>
                </label>
              </div>
            </Card>

            <Card title="Load">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <NumberField label="Length" value={config.load.length} highlight={hl("loadLength")} onChange={num((c, v) => (c.load.length = v))} />
                <NumberField label="Width" value={config.load.width} highlight={hl("loadWidth")} onChange={num((c, v) => (c.load.width = v))} />
                <NumberField label="Height" value={config.load.height} highlight={hl("loadHeight")} onChange={num((c, v) => (c.load.height = v))} />
                <NumberField label="Overall height on trailer" value={config.overallHeight} highlight={hl("overallHeight")} onChange={num((c, v) => (c.overallHeight = v))} />
                <NumberField
                  label="Load front ahead of trailer front"
                  value={config.load.frontOffset}
                  onChange={num((c, v) => (c.load.frontOffset = v))}
                  hint="Negative if the load starts behind the trailer front."
                />
                <NumberField
                  label="Load weight"
                  unit="t"
                  step={0.5}
                  min={0}
                  max={10000}
                  nullable
                  value={config.load.weight}
                  onChange={(v) => (v === null || (v >= 0 && v <= 10000)) && update((c) => (c.load.weight = v))}
                  hint="In tonnes. Optional: kept for the record, it does not change the movement."
                />
              </div>
            </Card>

            {semi ? (
              <Card title="Semi-trailer">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  <NumberField label="Trailer length" value={config.semi.trailerLength} highlight={hl("trailerLength")} onChange={num((c, v) => (c.semi.trailerLength = v))} />
                  <NumberField label="Trailer width" value={config.semi.trailerWidth} onChange={num((c, v) => (c.semi.trailerWidth = v))} />
                  <NumberField
                    label="Rows of rear wheels"
                    unit="rows"
                    step={1}
                    value={config.semi.rearAxles}
                    highlight={hl("rearAxleLines")}
                    onChange={num((c, v) => (c.semi.rearAxles = Math.round(v)))}
                    hint="Axle lines, counted from front to back."
                  />
                  <NumberField
                    label="Wheel sets in each row"
                    unit="sets"
                    step={1}
                    min={1}
                    max={16}
                    value={config.semi.wheelsAcross}
                    highlight={hl("wheelSetsAcross")}
                    onChange={num((c, v) => (c.semi.wheelsAcross = Math.min(16, Math.max(1, Math.round(v)))))}
                    hint="Counted across the trailer. Two tyres mounted together count as one set."
                  />
                  <NumberField
                    label="Wheel diameter"
                    nullable
                    step={0.05}
                    min={0.2}
                    max={3}
                    value={config.wheelDiameter}
                    highlight={hl("wheelDiameter")}
                    onChange={(v) => (v === null || (v > 0 && v <= 3)) && update((c) => (c.wheelDiameter = v))}
                    hint="Of the trailer's wheels. Optional: only for the side view."
                  />
                  <NumberField
                    label="Kingpin position"
                    value={config.semi.kingpin}
                    onChange={num((c, v) => (c.semi.kingpin = v))}
                    hint="The pin that hooks onto the prime mover. Measured from the front of the trailer."
                  />
                  <NumberField
                    label="Middle of the rear wheels"
                    value={config.semi.rearAxleCentre}
                    onChange={num((c, v) => (c.semi.rearAxleCentre = v))}
                    hint="Centre of all the rear rows together. Measured from the front of the trailer."
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    disabled={!fitted}
                    onClick={() => fitted && setConfig(fitted)}
                    title="Places the rear axles so a steady turn matches the inner and outer radius of the turning diagram"
                  >
                    Work out the rear wheel position from the turning diagram
                  </Button>
                  {fitted ? (
                    <span className="text-xs text-slate-500">
                      Diagram radii give {fitted.semi.rearAxleCentre.toFixed(2)} m (now {config.semi.rearAxleCentre.toFixed(2)} m).
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">Needs both diagram radii, entered under Rear wheels and steering.</span>
                  )}
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Drawings of this type usually label only the overall and load sizes. The trailer length, kingpin and
                  axle positions here are estimates laid out from those; replace them with real figures when you have
                  them. The longer the distance from the kingpin to the rear wheels, the more the trailer cuts across the inside of a turn.
                </p>
              </Card>
            ) : null}

            <Card title="Trailer" className={semi ? "hidden" : ""}>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <NumberField label="Front module length" value={config.frontModule.length} highlight={hl("frontModuleLength")} onChange={num((c, v) => (c.frontModule.length = v))} />
                <NumberField label="Front module width" value={config.frontModule.width} onChange={num((c, v) => (c.frontModule.width = v))} />
                <NumberField label="Rows of front wheels" unit="rows" step={1} value={config.frontModule.axles} highlight={hl("frontAxleLines")} onChange={num((c, v) => (c.frontModule.axles = Math.round(v)))} hint="Axle lines of the front module." />
                <NumberField label="Spacer length" value={config.spacerLength} highlight={hl("spacerLength")} onChange={num((c, v) => (c.spacerLength = v))} />
                <NumberField label="Rear module length" value={config.rearModule.length} highlight={hl("rearModuleLength")} onChange={num((c, v) => (c.rearModule.length = v))} />
                <NumberField label="Rear module width" value={config.rearModule.width} onChange={num((c, v) => (c.rearModule.width = v))} />
                <NumberField label="Rows of rear wheels" unit="rows" step={1} value={config.rearModule.axles} highlight={hl("rearAxleLines")} onChange={num((c, v) => (c.rearModule.axles = Math.round(v)))} hint="Axle lines of the rear module." />
                <NumberField
                    label="Front wheel sets in each row"
                    unit="sets"
                    step={1}
                    min={1}
                    max={16}
                    value={config.frontModule.wheelsAcross}
                    highlight={hl("wheelSetsAcross")}
                    onChange={num((c, v) => (c.frontModule.wheelsAcross = Math.min(16, Math.max(1, Math.round(v)))))}
                    hint="Counted across the trailer. Two tyres mounted together count as one set."
                  />
                <NumberField
                    label="Rear wheel sets in each row"
                    unit="sets"
                    step={1}
                    min={1}
                    max={16}
                    value={config.rearModule.wheelsAcross}
                    highlight={hl("wheelSetsAcross")}
                    onChange={num((c, v) => (c.rearModule.wheelsAcross = Math.min(16, Math.max(1, Math.round(v)))))}
                    hint="Counted across the trailer. Two tyres mounted together count as one set."
                  />
                <NumberField
                  label="Wheel diameter"
                  nullable
                  step={0.05}
                  min={0.2}
                  max={3}
                  value={config.wheelDiameter}
                  highlight={hl("wheelDiameter")}
                  onChange={(v) => (v === null || (v > 0 && v <= 3)) && update((c) => (c.wheelDiameter = v))}
                  hint="Of the trailer's wheels. Optional: only for the side view."
                />
                <NumberField
                  label="Front turning point"
                  value={config.frontPivot}
                  onChange={num((c, v) => (c.frontPivot = v))}
                  hint="Where the front module pivots. Measured from the front of the trailer."
                />
                <NumberField
                  label="Rear turning point"
                  value={config.rearPivot}
                  onChange={num((c, v) => (c.rearPivot = v))}
                  hint="Where the rear module pivots. Measured from the front of the trailer."
                />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                The turning points are where the load rests on each module (the bolster or turntable). Drawings rarely
                give them, so each starts at the middle of its module, which is right for most trailers.
              </p>
            </Card>

            <Card title="Prime mover">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <NumberField label="Length" value={config.tractor.length} highlight={hl("tractorLength")} onChange={num((c, v) => (c.tractor.length = v))} />
                <NumberField label="Width" value={config.tractor.width} highlight={hl("tractorWidth")} onChange={num((c, v) => (c.tractor.width = v))} />
                <NumberField
                  label="Height"
                  nullable
                  min={0.5}
                  max={10}
                  value={config.tractor.height}
                  highlight={hl("tractorHeight")}
                  onChange={(v) => (v === null || (v > 0 && v <= 10)) && update((c) => (c.tractor.height = v))}
                  hint="Ground to the top of the cab. Optional: only for the side view."
                />
                {semi ? (
                  <NumberField
                    label="Kingpin ahead of rear end"
                    value={config.semi.tractorKingpinFromRear}
                    onChange={num((c, v) => (c.semi.tractorKingpinFromRear = v))}
                    hint="Where the trailer sits on the prime mover."
                  />
                ) : (
                  <NumberField
                    label="Drawbar length"
                    value={config.drawbarLength}
                    onChange={num((c, v) => (c.drawbarLength = v))}
                    hint="Gap between prime mover and trailer front."
                  />
                )}
              </div>
            </Card>

            <Card title="Stability (sideways tilt)">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <NumberField
                  label="Safe tilt angle"
                  unit="°"
                  step={0.5}
                  min={0}
                  max={45}
                  value={config.stability.safeAngleDeg}
                  highlight={hl("safeTiltAngleDeg")}
                  onChange={(v) => v !== null && v >= 0 && v <= 45 && update((c) => (c.stability.safeAngleDeg = v))}
                  hint="The sideways tilt your team allows."
                />
                <NumberField
                  label="Centre of gravity height"
                  nullable
                  min={0.1}
                  max={20}
                  value={config.stability.cgHeight}
                  highlight={hl("cgHeight")}
                  onChange={(v) => (v === null || (v > 0 && v <= 20)) && update((c) => (c.stability.cgHeight = v))}
                  hint="From the ground. Optional: left empty, the middle of the load is used."
                />
                <NumberField
                  label="Width across the wheels"
                  nullable
                  min={0.1}
                  max={20}
                  value={config.stability.wheelWidth}
                  highlight={hl("wheelWidth")}
                  onChange={(v) => (v === null || (v > 0 && v <= 20)) && update((c) => (c.stability.wheelWidth = v))}
                  hint="Outer edge to outer edge of the trailer's wheels. Optional: left empty, the trailer's width is used."
                />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                The load width, load height and overall height from the Load section are used too. The result is in the Stability card beside
                this form.
              </p>
            </Card>

            <Card title="Rear wheels and steering">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <fieldset className="col-span-2 md:col-span-4">
                  <legend className="mb-1.5 block text-sm font-medium text-slate-800">Do the rear wheels steer?</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {REAR_OPTIONS.map((o) => {
                      const chosen = config.steering.mode === o.value;
                      return (
                        <label
                          key={o.value}
                          className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${
                            chosen ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="radio"
                            name="rear-steering"
                            className="mt-1"
                            checked={chosen}
                            onChange={() => update((c) => (c.steering.mode = o.value))}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-slate-900">{o.title}</span>
                            <span className="mt-0.5 block text-xs text-slate-600">{o.text}</span>
                            <span className="mt-1 block text-xs text-slate-500">{o.example}</span>
                          </span>
                          <RearSketch steered={o.value === "steered"} />
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="col-span-2">
                  <NumberField
                    label={semi ? "Sharpest angle between prime mover and trailer" : "Most the wheels can turn"}
                    unit="°"
                    step={1}
                    min={5}
                    max={89}
                    value={config.steering.maxAngleDeg}
                    onChange={num((c, v) => (c.steering.maxAngleDeg = v))}
                    hint={
                      semi
                        ? "The tightest the combination can fold on a turn. Turns that need more are marked in red."
                        : "The maximum steering angle of the axles. Turns that need more are marked in red."
                    }
                  />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                <p className="col-span-2 text-sm font-medium text-slate-800 md:col-span-4">Radii from the turning diagram</p>
                <NumberField
                  label="Outer radius"
                  nullable
                  value={config.turning.outerRadius}
                  highlight={hl("outerRadius")}
                  onChange={(v) => update((c) => (c.turning.outerRadius = v))}
                />
                <NumberField
                  label="Inner radius"
                  nullable
                  value={config.turning.innerRadius}
                  highlight={hl("innerRadius")}
                  onChange={(v) => update((c) => (c.turning.innerRadius = v))}
                />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                These two radii are only for comparison: they are drawn as red rings in the turning test beside this form.
                The movement itself is worked out from the dimensions and the angle above.{" "}
                {semi
                  ? "For a semi-trailer the limit is the angle between prime mover and trailer; 75° is an assumed default."
                  : "The 55° default is a typical figure for hydraulic modular axles; replace it with the trailer's rated angle if you have it."}
              </p>
            </Card>
          </div>

          <div className="space-y-5 lg:sticky lg:top-4 lg:self-start">
            <Card
              title="Top and side view, to scale"
              action={
                <Button size="sm" onClick={() => setFullView(true)}>
                  <Maximize2 size={14} /> Full page
                </Button>
              }
            >
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Top view</h3>
              <VehiclePreview config={config} />
              <h3 className="mt-2 border-t border-slate-100 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Side view</h3>
              <VehicleSideView config={config} />
              <p className="mt-1 text-xs text-slate-500">{sideViewNote(config)}</p>
              <p className="mt-2 text-center text-xs text-slate-500">
                Main dimensions only.{" "}
                <button type="button" className="font-medium text-blue-700 underline" onClick={() => setFullView(true)}>
                  Open the full page view
                </button>{" "}
                to see both views with the dimensions of every part.
              </p>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                <Stat label="Maximum length" value={`${maxDimensions(config).length.toFixed(2)} m`} />
                <Stat label="Maximum width" value={`${maxDimensions(config).width.toFixed(2)} m`} />
                <Stat label="Maximum height" value={`${maxDimensions(config).height.toFixed(2)} m`} />
              </dl>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-center text-xs">
                <Stat label={semi ? "Kingpin to rear axles" : "Between steering centres"} value={`${pivotSpacing(config).toFixed(2)} m`} />
                <Stat label="Tightest radius" value={`${minGuideRadius(config).toFixed(1)} m`} />
              </dl>
              {issues.map((issue) => (
                <div key={issue} className="mt-3">
                  <Notice tone="warn">{issue}</Notice>
                </div>
              ))}
            </Card>
            <Card title="Stability: tilt before tipping">
              <StabilityCheck config={config} />
            </Card>
            <Card title="Turning circle test">
              {/* Restart the test at a matching radius when the type or the diagram radii change. */}
              <TurningTest
                key={`${config.kind}-${config.turning.innerRadius}-${config.turning.outerRadius}-${semi ? pivotSpacing(config) : ""}`}
                config={config}
              />
            </Card>
          </div>
        </div>
      )}
      {fullView ? <VehicleFullView config={config} name={name} onClose={() => setFullView(false)} /> : null}
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-50 px-2 py-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

function DrawingImport({
  title,
  state,
  existingFileId,
  onFile,
}: {
  title: string;
  state: DrawingState;
  existingFileId: string | null;
  onFile: (file: File) => void;
}) {
  const assignedValues = new Map(state.assigned.map((a) => [a.value, a.field]));
  const values = [...new Set(state.detections.map((d) => d.value))];
  const chip = "rounded px-1.5 py-0.5 text-xs tabular-nums";
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-slate-600">{title}</p>
      <label className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-400 bg-slate-50 text-sm text-slate-700 hover:bg-slate-100">
        <FileUp size={15} />
        {state.file ? "Choose a different file" : "Choose PDF or image"}
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
      </label>
      {state.file ? <p className="mt-1 truncate text-xs text-slate-500">{state.file.name}</p> : null}
      {!state.file && existingFileId ? (
        <a href={`/api/files/${existingFileId}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-blue-700 underline">
          View the saved drawing
        </a>
      ) : null}
      {state.status ? <p className="mt-2 text-xs text-blue-700">{state.status}</p> : null}
      {state.error ? (
        <div className="mt-2">
          <Notice>{state.error}</Notice>
        </div>
      ) : null}
      {state.preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- local data URL preview
        <img src={state.preview} alt={`${title} preview`} className="mt-2 w-full rounded border border-slate-200 bg-white" />
      ) : null}
      {state.reader === "ai" ? (
        <>
          <p className="mt-2 text-xs text-slate-500">Read by Claude.</p>
          {state.assigned.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {state.assigned.map((a) => (
                <span
                  key={a.field}
                  className={`${chip} ${a.estimated ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}
                  title={a.estimated ? "Estimated from the drawing's proportions; there is no label for it" : "Read from a label"}
                >
                  {FIELD_LABELS[a.field] ?? a.field}: {a.value}
                  {fieldUnit(a.field)}
                  {a.estimated ? " (estimated)" : ""}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-amber-800">No values could be read. Enter them by hand.</p>
          )}
        </>
      ) : state.reader === "ocr" ? (
        values.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {values.map((v) => {
              const field = assignedValues.get(v);
              return (
                <span
                  key={v}
                  className={`${chip} ${field ? "bg-emerald-100 text-emerald-900" : "bg-slate-100 text-slate-600"}`}
                  title={field ? `Used for: ${FIELD_LABELS[field] ?? field}` : "Read from the drawing but not matched to a field"}
                >
                  {v} m{field ? ` · ${FIELD_LABELS[field] ?? field}` : ""}
                </span>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-xs text-amber-800">No dimension labels could be read. Enter the values by hand.</p>
        )
      ) : null}
      {state.note ? (
        <div className="mt-2">
          <Notice tone="warn">{state.note}</Notice>
        </div>
      ) : null}
    </div>
  );
}
