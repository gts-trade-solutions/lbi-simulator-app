import { describe, expect, it } from "vitest";
import { FLAG_REAR_LIMIT, minGuideRadius, simulate, turningCircle } from "./engine";
import { defaultVehicleConfig, pivotSpacing, type VehicleConfig } from "./types";

const base = defaultVehicleConfig;
const deg = (r: number) => (r * 180) / Math.PI;

describe("movement engine", () => {
  it("keeps the vehicle straight on a straight path", () => {
    const sim = simulate(base, [{ x: 0, y: 0 }, { x: 120, y: 0 }], false);
    expect(sim.length).toBeCloseTo(120, 1);
    for (let i = 0; i < sim.n; i += 50) {
      expect(Math.abs(sim.th[i])).toBeLessThan(1e-6);
      expect(Math.abs(sim.psi[i])).toBeLessThan(1e-6);
      expect(sim.flags[i]).toBe(0);
    }
  });

  it("steered rear follows the same circle as the front", () => {
    const R = 24;
    const L = pivotSpacing(base);
    const res = turningCircle(base, R);
    expect(res.limited).toBe(false);
    expect(res.rearRadius).toBeCloseTo(R, 1);
    // Symmetric steering: both groups steer by asin(L / 2R), in opposite directions.
    const expected = deg(Math.asin(L / (2 * R)));
    expect(res.frontSteerDeg).toBeCloseTo(expected, 0);
    expect(res.rearSteerDeg).toBeCloseTo(-expected, 0);
    // Inner edge of the load: mid-chord radius minus half the load width.
    const mid = Math.sqrt(R * R - (L / 2) ** 2);
    expect(res.innerRadius).toBeCloseTo(mid - base.load.width / 2, 1);
  });

  it("passive rear settles on the classic trailer radius", () => {
    const short: VehicleConfig = {
      ...base,
      frontModule: { length: 4, width: 3, axles: 3, wheelsAcross: 2 },
      spacerLength: 4,
      rearModule: { length: 4, width: 3, axles: 3, wheelsAcross: 2 },
      frontPivot: 2,
      rearPivot: 10,
      load: { ...base.load, length: 12 },
      steering: { mode: "passive", maxAngleDeg: 55 },
    };
    const R = 20;
    const res = turningCircle(short, R);
    expect(res.rearRadius).toBeCloseTo(Math.sqrt(R * R - 8 * 8), 1);
    expect(Math.abs(res.rearSteerDeg)).toBeLessThan(1e-6);
  });

  it("flags the rear steering limit on a turn tighter than the vehicle can make", () => {
    const min = minGuideRadius(base);
    expect(turningCircle(base, min + 1.5).limited).toBe(false);
    const tight = turningCircle(base, min - 3);
    expect(tight.limited).toBe(true);
    let rearFlag = false;
    for (let i = 0; i < tight.sim.n; i++) if (tight.sim.flags[i] & FLAG_REAR_LIMIT) rearFlag = true;
    expect(rearFlag).toBe(true);
  });

  it("reverses along a leg after a direction change", () => {
    const sim = simulate(
      base,
      [{ x: 0, y: 0 }, { x: 60, y: 0, cusp: true }, { x: 20, y: 0 }],
      false,
    );
    expect(sim.cusps.length).toBe(1);
    expect(sim.length).toBeCloseTo(100, 1);
    const last = sim.n - 1;
    expect(sim.x[last]).toBeCloseTo(20, 2);
    expect(sim.reverse[last]).toBe(1);
    expect(sim.reverse[10]).toBe(0);
    for (let i = 0; i < sim.n; i += 40) {
      expect(Math.abs(sim.th[i])).toBeLessThan(1e-6);
      expect(sim.flags[i]).toBe(0);
    }
  });

  it("reverses the rear into a side road", () => {
    // Forward east, stop, then back up with the tail swinging north into a side road.
    const sim = simulate(
      base,
      [
        { x: 0, y: 0 },
        { x: 80, y: 0, cusp: true },
        { x: 50, y: 0 },
        { x: 20, y: 12 },
        { x: 5, y: 45 },
      ],
      false,
    );
    const last = sim.n - 1;
    let flagged = 0;
    for (let i = 0; i < sim.n; i++) if (sim.flags[i]) flagged++;
    expect(flagged).toBe(0);
    // Rear steering centre ends up beyond the drawn end, further into the side road.
    const L = pivotSpacing(base);
    const ry = sim.y[last] - L * Math.sin(sim.th[last]);
    expect(ry).toBeGreaterThan(sim.y[last] + 15);
    expect(Number.isFinite(sim.th[last])).toBe(true);
  });
});
