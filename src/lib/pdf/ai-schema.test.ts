import { describe, expect, it } from "vitest";
import { defaultVehicleConfig, overallLength } from "@/lib/sim/types";
import { stability } from "@/lib/sim/stability";
import { dimensionsFields, stabilityFields, turningFields, type DimensionsRead } from "./ai-schema";
import { layoutPatch } from "./interpret";

const blank: DimensionsRead = {
  vehicleType: "unknown",
  overallLength: null,
  overallHeight: null,
  loadLength: null,
  loadWidth: null,
  loadHeight: null,
  tractorLength: null,
  tractorWidth: null,
  tractorHeight: null,
  wheelDiameter: null,
  trailerLength: null,
  trailerWidth: null,
  frontModuleLength: null,
  spacerLength: null,
  rearModuleLength: null,
  drawbarLength: null,
  frontAxleLines: null,
  rearAxleLines: null,
  wheelSetsAcross: null,
  estimated: [],
  notes: "",
};

const apply = (r: DimensionsRead) => {
  const f = dimensionsFields(r);
  return { config: layoutPatch(f.out, f.kind)(defaultVehicleConfig), assigned: f.assigned };
};

describe("values read by Claude", () => {
  it("lays out a modular trailer", () => {
    const { config } = apply({
      ...blank,
      vehicleType: "modular",
      overallLength: 52.6,
      overallHeight: 5.25,
      loadLength: 41.25,
      loadWidth: 4.2,
      loadHeight: 4.05,
      tractorLength: 7,
      frontModuleLength: 12,
      spacerLength: 12,
      rearModuleLength: 13.9,
      frontAxleLines: 10,
      rearAxleLines: 12,
    });
    expect(config.kind).toBe("modular");
    expect(config.frontModule.axles).toBe(10);
    expect(config.rearModule.axles).toBe(12);
    expect(config.rearPivot).toBeCloseTo(30.95);
    expect(overallLength(config)).toBeCloseTo(52.6, 1);
  });

  it("lays out a semi-trailer and keeps the labelled overall length", () => {
    const { config, assigned } = apply({
      ...blank,
      vehicleType: "semi",
      overallLength: 25,
      overallHeight: 5.6,
      loadLength: 13,
      loadWidth: 4.2,
      loadHeight: 4.4,
      tractorLength: 6.5,
      trailerLength: 19,
      rearAxleLines: 3,
      wheelSetsAcross: 4,
      estimated: ["tractorLength", "trailerLength"],
    });
    expect(config.semi.wheelsAcross).toBe(4);
    expect(config.kind).toBe("semi");
    expect(config.steering.mode).toBe("passive");
    expect(config.tractor.length).toBe(6.5);
    expect(config.semi.rearAxles).toBe(3);
    // An estimated trailer length is ignored: the trailer is sized from the overall length.
    expect(assigned.some((a) => a.field === "trailerLength")).toBe(false);
    expect(assigned.find((a) => a.field === "tractorLength")?.estimated).toBe(true);
    expect(overallLength(config)).toBeCloseTo(25, 1);
  });

  it("uses a labelled trailer length", () => {
    const { config } = apply({ ...blank, vehicleType: "semi", overallLength: 25, loadLength: 13, trailerLength: 20 });
    expect(config.semi.trailerLength).toBe(20);
    expect(overallLength(config)).toBeCloseTo(25, 1);
  });

  it("switches type even when the overall length is missing", () => {
    const { config } = apply({ ...blank, vehicleType: "semi", loadLength: 13 });
    expect(config.kind).toBe("semi");
    expect(config.steering.mode).toBe("passive");
  });

  it("drops values outside a believable range", () => {
    const { config, assigned } = apply({ ...blank, vehicleType: "modular", loadWidth: -4, loadLength: 9000, rearAxleLines: 400 });
    expect(config.load).toEqual(defaultVehicleConfig.load);
    expect(assigned).toEqual([]);
  });

  it("fills in a stability drawing", () => {
    // The sample drawing: three labelled sizes and the angle; the wheel width measured from its proportions.
    const f = stabilityFields({
      loadWidth: 4.2,
      loadHeight: 4.4,
      overallHeight: 5.6,
      safeTiltAngleDeg: 7,
      cgHeight: null,
      wheelWidth: 2.4,
      estimated: ["wheelWidth"],
      notes: "",
    });
    const config = f.patch(defaultVehicleConfig);
    expect(config.load.height).toBe(4.4);
    expect(config.stability).toEqual({ safeAngleDeg: 7, cgHeight: null, wheelWidth: 2.4 });
    expect(f.assigned.find((a) => a.field === "wheelWidth")?.estimated).toBe(true);
    expect(f.assigned.some((a) => a.field === "cgHeight")).toBe(false);
    expect(stability(config).tipAngle).toBeCloseTo(19.44, 1);
  });

  it("drops a stability angle outside a believable range", () => {
    const f = stabilityFields({ loadWidth: null, loadHeight: null, overallHeight: null, safeTiltAngleDeg: 70, cgHeight: -1, wheelWidth: null, estimated: [], notes: "" });
    expect(f.assigned).toEqual([]);
    expect(f.patch(defaultVehicleConfig)).toEqual(defaultVehicleConfig);
  });

  it("orders turning radii and checks the angle", () => {
    const t = turningFields({ outerRadius: 4.5, innerRadius: 15, maxSteeringAngleDeg: 120, wheelSetsAcross: 4, notes: "" });
    expect(t.across).toBe(4);
    expect(t.outer).toBe(15);
    expect(t.inner).toBe(4.5);
    expect(t.angle).toBeNull();
  });
});
