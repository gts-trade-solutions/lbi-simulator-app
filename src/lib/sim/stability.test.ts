import { describe, expect, it } from "vitest";
import { stability } from "./stability";
import { defaultVehicleConfig, vehicleConfigSchema, type VehicleConfig } from "./types";

const make = (fn: (c: VehicleConfig) => void) => {
  const c = structuredClone(defaultVehicleConfig);
  fn(c);
  return c;
};

describe("sideways stability", () => {
  it("assumes the middle of the load and the trailer's width", () => {
    // The sample drawing: load 4.4 m high, 5.6 m overall, so a 1.2 m deck.
    const s = stability(
      make((c) => {
        c.load.height = 4.4;
        c.overallHeight = 5.6;
      }),
    );
    expect(s.deck).toBeCloseTo(1.2);
    expect(s.cgHeight).toBeCloseTo(3.4);
    expect(s.cgAssumed).toBe(true);
    expect(s.wheelWidth).toBe(3);
    expect(s.wheelAssumed).toBe(true);
    expect(s.tipAngle).toBeCloseTo(23.81, 1);
    expect(s.safeAngle).toBe(7);
    expect(s.ok).toBe(true);
  });

  it("uses the entered centre of gravity and wheel width", () => {
    const s = stability(make((c) => (c.stability = { safeAngleDeg: 7, cgHeight: 3, wheelWidth: 2.4 })));
    expect(s.cgAssumed).toBe(false);
    expect(s.wheelAssumed).toBe(false);
    expect(s.tipAngle).toBeCloseTo(21.8, 1);
  });

  it("flags a safe angle at or past the tipping angle", () => {
    const s = stability(make((c) => (c.stability = { safeAngleDeg: 30, cgHeight: 4, wheelWidth: 2.4 })));
    expect(s.ok).toBe(false);
  });

  it("opens a vehicle saved before stability existed", () => {
    const { stability: _removed, ...old } = defaultVehicleConfig;
    void _removed;
    expect(vehicleConfigSchema.parse(old).stability).toEqual({ safeAngleDeg: 7, cgHeight: null, wheelWidth: null });
  });
});
