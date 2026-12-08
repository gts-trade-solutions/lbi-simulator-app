import type { VehicleConfig } from "@/lib/sim/types";

/** One line of recognised text. Position is in page points, y measured downwards. */
export interface OcrLine {
  text: string;
  x: number;
  y: number;
  conf: number;
}

export interface Detection {
  /** Value in metres. */
  value: number;
  radius: boolean;
  text: string;
  x: number;
  y: number;
  conf: number;
}

const NUMBER = /(R)?\s*(?<![\d.,])(\d{1,5}(?:[.,]\d{1,3})?)\s*(MM|M)?(?![A-Za-z0-9])/gi;

/** Pull dimension values out of recognised text and merge duplicates found by different passes. */
export function parseDetections(lines: OcrLine[]): Detection[] {
  const found: Detection[] = [];
  for (const line of lines) {
    // "4. 5M" is one number read with a gap after the decimal point.
    const text = line.text.replace(/(\d)\s*[.,]\s+(\d)/g, "$1.$2");
    for (const m of text.matchAll(NUMBER)) {
      const unit = (m[3] ?? "").toUpperCase();
      const hasDecimal = /[.,]/.test(m[2]);
      // A bare whole number is too likely to be noise; require a unit, a decimal or an R prefix.
      if (!unit && !hasDecimal && !m[1]) continue;
      let value = Number(m[2].replace(",", "."));
      if (unit === "MM") value /= 1000;
      if (!Number.isFinite(value) || value < 0.5 || value > 500) continue;
      found.push({ value, radius: Boolean(m[1]), text: line.text, x: line.x, y: line.y, conf: line.conf });
    }
  }
  // A label is sometimes read with its first character cut off ("18.8M" as "8.8M", "12M" as "2M").
  // Drop a value when a longer value ending in the same digits was read at the same place.
  const whole = found.filter(
    (d) =>
      !found.some(
        (o) =>
          o.value !== d.value &&
          (String(o.value).endsWith(String(d.value)) || String(o.value).startsWith(String(d.value) + ".")) &&
          Math.hypot(o.x - d.x, o.y - d.y) < 60,
      ),
  );
  const merged: Detection[] = [];
  for (const d of whole.sort((a, b) => b.conf - a.conf)) {
    const twin = merged.find((o) => o.value === d.value && Math.hypot(o.x - d.x, o.y - d.y) < 30);
    if (twin) {
      twin.radius ||= d.radius;
      if (/spacer/i.test(d.text) && !/spacer/i.test(twin.text)) twin.text = d.text;
    } else {
      merged.push({ ...d });
    }
  }
  return merged.sort((a, b) => a.y - b.y || a.x - b.x);
}

export interface Assignment {
  field: string;
  value: number;
  /** Measured from the drawing's proportions, not read from a label. */
  estimated?: boolean;
}

export interface Interpretation {
  patch: (config: VehicleConfig) => VehicleConfig;
  assigned: Assignment[];
}

/**
 * Match values from a general-arrangement drawing to vehicle fields.
 * These are best guesses from the layout conventions of the sample drawings;
 * the user confirms or corrects every value in the form.
 */
export function interpretDimensions(found: Detection[], lines: OcrLine[]): Interpretation {
  const dets = found.map((d) => ({ ...d }));
  // A lost decimal point ("4.4M" read as "44M") is the commonest misread. Heights add up
  // (deck + load = overall), so a two-digit whole number that fits that sum when divided by ten
  // is put right.
  for (const d of dets) {
    if (!Number.isInteger(d.value) || d.value < 10 || d.value >= 100) continue;
    const v = d.value / 10;
    const others = dets.filter((o) => o !== d && o.value <= 9);
    const fits = others.some((a) =>
      others.some(
        (b) => a !== b && a.value <= 2.5 && (Math.abs(a.value + v - b.value) < 0.06 || Math.abs(a.value + b.value - v) < 0.06),
      ),
    );
    if (fits) d.value = v;
  }
  const used = new Set<Detection>();
  const out: Record<string, number> = {};
  const take = (field: string, d: Detection | undefined, inBothViews = false) => {
    if (!d) return;
    out[field] = d.value;
    used.add(d);
    // Overall dimensions are usually labelled once in each view.
    if (inBothViews) dets.filter((o) => o.value === d.value).forEach((o) => used.add(o));
  };
  const free = () => dets.filter((d) => !used.has(d) && !d.radius);

  const byValue = [...free()].sort((a, b) => b.value - a.value);
  if (byValue.length >= 2 && byValue[0].value > 15) {
    take("overallLength", byValue[0], true);
    take("loadLength", byValue.find((d) => d.value < byValue[0].value && d.value > 8), true);
  }

  const spacer = free().find((d) => /spac/i.test(d.text));
  if (spacer) {
    take("spacerLength", spacer);
    const row = free().filter((d) => Math.abs(d.y - spacer.y) < 14 && d.value >= 2);
    take("frontModuleLength", row.filter((d) => d.x < spacer.x).sort((a, b) => b.x - a.x)[0]);
    take("rearModuleLength", row.filter((d) => d.x > spacer.x).sort((a, b) => a.x - b.x)[0]);
  }

  // Heights add up: deck height + load height = overall height. That identifies all three.
  const small = free().filter((d) => d.value <= 9);
  let stacked = false;
  for (const deck of small) {
    if (stacked || deck.value > 2.5) continue;
    for (const loadH of small) {
      if (stacked || loadH === deck || loadH.value <= deck.value) continue;
      const total = small.find((d) => d !== deck && d !== loadH && Math.abs(deck.value + loadH.value - d.value) < 0.06);
      if (total) {
        // Different reading passes can report the same label at slightly different places.
        take("deckHeight", deck, true);
        take("loadHeight", loadH, true);
        take("overallHeight", total, true);
        stacked = true;
      }
    }
  }

  const heightNote = stacked ? undefined : lines.find((l) => /height|saddle/i.test(l.text));
  if (heightNote) {
    const near = free()
      .filter((d) => d.value >= 2 && d.value <= 8)
      .map((d) => ({ d, dist: Math.hypot(d.x - heightNote.x, d.y - heightNote.y) }))
      .filter((o) => o.dist < 90)
      .sort((a, b) => a.dist - b.dist)[0];
    take("overallHeight", near?.d);
  }

  // A modular trailer drawing labels its axle modules and spacer; a semi-trailer drawing does not.
  const modular = out.spacerLength !== undefined || out.frontModuleLength !== undefined || out.rearModuleLength !== undefined;

  if (modular) {
    take("tractorLength", free().find((d) => d.value >= 5 && d.value <= 9.5 && Number.isInteger(d.value * 2)));
  }

  // Remaining mid-sized values: the one lowest on the page belongs to the plan view (width).
  const mid = free()
    .filter((d) => d.value >= 2 && d.value <= 6.5)
    .sort((a, b) => b.y - a.y);
  take("loadWidth", mid[0]);
  if (out.loadHeight === undefined) take("loadHeight", free().filter((d) => d.value >= 2 && d.value <= 6.5)[0]);

  const assigned = Object.entries(out)
    .filter(([field]) => field !== "deckHeight")
    .map(([field, value]) => ({ field, value }));

  return { patch: layoutPatch(out), assigned };
}

/**
 * Lay a vehicle out from the values read off a drawing. Fields the drawing does not give keep
 * their current value or are derived from the ones it does give.
 * Without `kind`, the type is inferred: axle modules or a spacer mean a modular trailer.
 */
export function layoutPatch(out: Record<string, number | undefined>, kind?: "modular" | "semi"): (c: VehicleConfig) => VehicleConfig {
  const modular = kind
    ? kind === "modular"
    : out.spacerLength !== undefined || out.frontModuleLength !== undefined || out.rearModuleLength !== undefined;
  const clampInt = (v: number, max: number) => Math.min(max, Math.max(1, Math.round(v)));
  return (c: VehicleConfig): VehicleConfig => {
    const next: VehicleConfig = structuredClone(c);
    if (out.tractorWidth) next.tractor.width = out.tractorWidth;
    if (out.tractorHeight && out.tractorHeight <= 10) next.tractor.height = out.tractorHeight;
    if (out.wheelDiameter && out.wheelDiameter <= 3) next.wheelDiameter = out.wheelDiameter;
    if (out.trailerWidth) next.frontModule.width = next.rearModule.width = out.trailerWidth;
    if (out.loadLength) next.load.length = out.loadLength;
    if (out.loadWidth) next.load.width = out.loadWidth;
    if (out.loadHeight) next.load.height = out.loadHeight;
    if (out.overallHeight) next.overallHeight = out.overallHeight;
    if (out.tractorLength) next.tractor.length = out.tractorLength;
    if (out.frontModuleLength) next.frontModule.length = out.frontModuleLength;
    if (out.rearModuleLength) next.rearModule.length = out.rearModuleLength;
    if (out.spacerLength !== undefined) next.spacerLength = out.spacerLength;
    if (out.frontModuleLength || out.rearModuleLength || out.spacerLength !== undefined) {
      // No bolster positions on the drawing: place each at the centre of its axle module.
      next.frontPivot = round(next.frontModule.length / 2);
      next.rearPivot = round(next.frontModule.length + next.spacerLength + next.rearModule.length / 2);
      // Roughly one axle line per 1.5 m of module.
      next.frontModule.axles = Math.max(1, Math.round(next.frontModule.length / 1.5));
      next.rearModule.axles = Math.max(1, Math.round(next.rearModule.length / 1.5));
    }
    if (out.wheelSetsAcross) {
      next.frontModule.wheelsAcross = next.rearModule.wheelsAcross = next.semi.wheelsAcross = clampInt(out.wheelSetsAcross, 16);
    }
    if (out.frontAxleLines) next.frontModule.axles = clampInt(out.frontAxleLines, 40);
    if (out.rearAxleLines) next.rearModule.axles = clampInt(out.rearAxleLines, 40);
    if (!modular && out.overallLength && out.overallLength > next.tractor.length + 3) {
      // Semi-trailer: only overall and load sizes are labelled, so lay the trailer out from those.
      // The load is taken to sit at the rear of the deck, as low-bed drawings show it.
      next.kind = "semi";
      let trailerLength = round(out.overallLength - (next.tractor.length - next.semi.tractorKingpinFromRear) + next.semi.kingpin);
      if (out.trailerLength && out.trailerLength < out.overallLength) {
        // A labelled trailer length: seat the trailer on the prime mover so the overall length still agrees.
        const seat = round(next.tractor.length - (out.overallLength - out.trailerLength + next.semi.kingpin));
        if (seat >= 0 && seat <= next.tractor.length) {
          trailerLength = out.trailerLength;
          next.semi.tractorKingpinFromRear = seat;
        }
      }
      next.semi.trailerLength = trailerLength;
      next.semi.trailerWidth = out.trailerWidth ?? Math.min(next.load.width, 3);
      if (out.rearAxleLines) next.semi.rearAxles = clampInt(out.rearAxleLines, 12);
      next.semi.rearAxleCentre = round(next.semi.kingpin + (trailerLength - next.semi.kingpin) * 0.76);
      next.load.frontOffset = round(Math.min(0, next.load.length - trailerLength));
      next.steering = { mode: "passive", maxAngleDeg: 75 };
      return next;
    }
    if (kind === "semi") {
      // Known to be a semi-trailer, but without an overall length to lay it out from.
      if (next.kind !== "semi") next.steering = { mode: "passive", maxAngleDeg: 75 };
      next.kind = "semi";
      if (out.trailerLength) next.semi.trailerLength = out.trailerLength;
      if (out.trailerWidth) next.semi.trailerWidth = out.trailerWidth;
      if (out.rearAxleLines) next.semi.rearAxles = clampInt(out.rearAxleLines, 12);
      return next;
    }
    if (modular) next.kind = "modular";
    if (out.drawbarLength !== undefined) next.drawbarLength = out.drawbarLength;
    else if (out.overallLength) {
      const rearMost = Math.max(
        next.frontModule.length + next.spacerLength + next.rearModule.length,
        next.load.length - next.load.frontOffset,
      );
      const gap = out.overallLength - next.tractor.length - rearMost;
      if (gap >= 0.5 && gap <= 15) next.drawbarLength = round(gap);
    }
    return next;
  };
}

/** Turning diagram: the largest value is the outer radius, the smallest the inner. */
export function interpretTurning(dets: Detection[]): Interpretation {
  const values = [...new Set(dets.filter((d) => d.value >= 3 && d.value <= 200).map((d) => d.value))].sort((a, b) => a - b);
  const outer = values.length ? values[values.length - 1] : null;
  const inner = values.length >= 2 ? values[0] : null;
  const assigned: Assignment[] = [];
  if (outer !== null) assigned.push({ field: "outerRadius", value: outer });
  if (inner !== null) assigned.push({ field: "innerRadius", value: inner });
  return {
    assigned,
    patch: (c) => ({
      ...c,
      turning: { innerRadius: inner ?? c.turning.innerRadius, outerRadius: outer ?? c.turning.outerRadius },
    }),
  };
}

const round = (v: number) => Math.round(v * 100) / 100;

export const FIELD_LABELS: Record<string, string> = {
  overallLength: "Overall length",
  loadLength: "Load length",
  loadWidth: "Load width",
  loadHeight: "Load height",
  overallHeight: "Overall height",
  tractorLength: "Prime mover length",
  frontModuleLength: "Front module length",
  rearModuleLength: "Rear module length",
  spacerLength: "Spacer length",
  outerRadius: "Outer radius",
  innerRadius: "Inner radius",
  tractorWidth: "Prime mover width",
  tractorHeight: "Prime mover height",
  wheelDiameter: "Trailer wheel diameter",
  trailerLength: "Trailer length",
  trailerWidth: "Trailer width",
  drawbarLength: "Drawbar length",
  frontAxleLines: "Rows of front wheels",
  rearAxleLines: "Rows of rear wheels",
  wheelSetsAcross: "Wheel sets in each row",
  maxSteeringAngleDeg: "Maximum steering angle",
  safeTiltAngleDeg: "Safe tilt angle",
  cgHeight: "Centre of gravity height",
  wheelWidth: "Width across the wheels",
};

/** Unit shown after a value of this field. */
export const fieldUnit = (field: string) => (field.endsWith("AxleLines") || field === "wheelSetsAcross" ? "" : field.endsWith("Deg") ? "°" : " m");
