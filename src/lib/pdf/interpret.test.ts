import { describe, expect, it } from "vitest";
import { defaultVehicleConfig, overallLength } from "@/lib/sim/types";
import { interpretDimensions, interpretTurning, parseDetections, type OcrLine } from "./interpret";

// Text as recognised from the sample GA drawing, with approximate page positions.
const gaLines: OcrLine[] = [
  { text: "41.25M", x: 376, y: 163, conf: 90 },
  { text: "4.05M", x: 635, y: 175, conf: 80 },
  { text: "5.25M", x: 690, y: 204, conf: 90 },
  { text: "(including Saddle height)", x: 690, y: 214, conf: 81 },
  { text: "12M", x: 232, y: 283, conf: 96 },
  { text: "12M (SPACER)", x: 367, y: 282, conf: 84 },
  { text: "13.9M", x: 507, y: 283, conf: 89 },
  { text: "1.2M§+/—300mm}", x: 570, y: 243, conf: 45 },
  { text: "4.2M", x: 617, y: 360, conf: 91 },
  { text: "- 7M =", x: 128, y: 400, conf: 74 },
  { text: "41.25 M", x: 358, y: 415, conf: 90 },
  { text: "52.6M", x: 325, y: 443, conf: 91 },
];

describe("drawing interpretation", () => {
  it("reads values and units", () => {
    const dets = parseDetections([
      { text: "‘R24M", x: 10, y: 10, conf: 50 },
      { text: "18.8M", x: 10, y: 80, conf: 90 },
      { text: "2500 mm", x: 10, y: 120, conf: 90 },
      { text: "ee 3 eee", x: 10, y: 160, conf: 90 },
    ]);
    expect(dets.map((d) => d.value)).toEqual([24, 18.8, 2.5]);
    expect(dets[0].radius).toBe(true);
  });

  it("maps the sample GA drawing to vehicle fields", () => {
    const dets = parseDetections(gaLines);
    const { patch, assigned } = interpretDimensions(dets, gaLines);
    const got = Object.fromEntries(assigned.map((a) => [a.field, a.value]));
    expect(got).toMatchObject({
      overallLength: 52.6,
      loadLength: 41.25,
      spacerLength: 12,
      frontModuleLength: 12,
      rearModuleLength: 13.9,
      overallHeight: 5.25,
      tractorLength: 7,
      loadWidth: 4.2,
      loadHeight: 4.05,
    });
    const c = patch({ ...defaultVehicleConfig, drawbarLength: 1 });
    expect(c.drawbarLength).toBeCloseTo(4.35, 2);
    expect(c.frontPivot).toBe(6);
    expect(c.rearPivot).toBeCloseTo(30.95, 2);
  });

  it("maps a semi-trailer drawing, where only overall and load sizes are labelled", () => {
    // Text of the low-bed sample (plan view on top, side view below).
    const lines: OcrLine[] = [
      { text: "13M", x: 378, y: 28, conf: 92 },
      { text: "4.2", x: 590, y: 100, conf: 88 },
      { text: "13M", x: 388, y: 228, conf: 60 },
      { text: "25M (OVERALL TRAILER LENGTH)", x: 348, y: 252, conf: 90 },
      { text: "4.4M", x: 586, y: 332, conf: 85 },
      { text: "5.6M", x: 682, y: 343, conf: 85 },
      { text: "1.2M", x: 612, y: 402, conf: 80 },
      { text: "25M (OVERALL TRAILER LENGTH)", x: 348, y: 439, conf: 91 },
    ];
    const { patch, assigned } = interpretDimensions(parseDetections(lines), lines);
    const got = Object.fromEntries(assigned.map((a) => [a.field, a.value]));
    expect(got).toEqual({ overallLength: 25, loadLength: 13, loadHeight: 4.4, overallHeight: 5.6, loadWidth: 4.2 });
    const c = patch(defaultVehicleConfig);
    expect(c.kind).toBe("semi");
    expect(c.steering.mode).toBe("passive");
    expect(c.load).toMatchObject({ length: 13, width: 4.2, height: 4.4 });
    expect(overallLength(c)).toBeCloseTo(25, 2);
  });

  it("maps the turning diagram to inner and outer radius", () => {
    const dets = parseDetections([
      { text: "R24M", x: 740, y: 260, conf: 60 },
      { text: "18.8M", x: 620, y: 372, conf: 91 },
      // The same label read by another pass with its first digit cut off.
      { text: "rT 8.8M", x: 612, y: 374, conf: 37 },
    ]);
    const c = interpretTurning(dets).patch(defaultVehicleConfig);
    expect(c.turning).toEqual({ innerRadius: 18.8, outerRadius: 24 });
  });
});
