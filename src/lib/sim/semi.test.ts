import { describe, expect, it } from "vitest";
import { fitSemiToDiagram, simulate, turningCircle } from "./engine";
import { defaultVehicleConfig, geometry, overallLength, vehicleConfigSchema, type VehicleConfig } from "./types";

// The low-bed semi-trailer sample: 25 m overall, 13 m x 4.2 m load, diagram radii 15 m and 4.5 m.
const semi: VehicleConfig = {
  ...defaultVehicleConfig,
  kind: "semi",
  semi: { trailerLength: 20.5, trailerWidth: 3, kingpin: 1, rearAxleCentre: 15.8, rearAxles: 2, wheelsAcross: 2, tractorKingpinFromRear: 1.5 },
  tractor: { length: 7, width: 2.5, height: null },
  wheelDiameter: null,
  load: { length: 13, width: 4.2, height: 4.4, frontOffset: -7.5, weight: null },
  overallHeight: 5.6,
  steering: { mode: "passive", maxAngleDeg: 75 },
  turning: { innerRadius: 4.5, outerRadius: 15 },
};

describe("semi-trailer", () => {
  it("measures overall length from nose to trailer rear", () => {
    expect(overallLength(semi)).toBeCloseTo(25, 6);
  });

  it("reads vehicles saved before vehicle types existed as modular", () => {
    const { kind: _kind, semi: _semi, ...old } = defaultVehicleConfig;
    const parsed = vehicleConfigSchema.parse(old);
    expect(parsed.kind).toBe("modular");
    expect(parsed.semi.rearAxles).toBeGreaterThan(0);
  });

  it("places the rear axles so a steady turn matches the turning diagram", () => {
    const fitted = fitSemiToDiagram(semi);
    expect(fitted).not.toBeNull();
    const spacing = geometry(fitted!).spacing;
    expect(spacing).toBeGreaterThan(11);
    expect(spacing).toBeLessThan(13);

    // Drive the fitted vehicle round the circle the kingpin must follow and compare with the diagram.
    const kingpinRadius = Math.hypot(4.5 + 2.1, spacing);
    const res = turningCircle(fitted!, kingpinRadius);
    expect(res.limited).toBe(false);
    expect(Math.abs(res.rearSteerDeg)).toBeLessThan(1e-6);
    expect(res.innerRadius).toBeCloseTo(4.5, 0);
    expect(Math.abs(res.outerRadius - 15)).toBeLessThan(0.6);
  });

  it("does not fit a modular vehicle or missing radii", () => {
    expect(fitSemiToDiagram(defaultVehicleConfig)).toBeNull();
    expect(fitSemiToDiagram({ ...semi, turning: { innerRadius: null, outerRadius: 15 } })).toBeNull();
  });

  it("cuts the corner on a turn, unlike a steered trailer", () => {
    const fitted = fitSemiToDiagram(semi)!;
    const sim = simulate(fitted, [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 80, y: 20 }, { x: 80, y: 80 }], false);
    const spacing = geometry(fitted).spacing;
    // Furthest the rear axle centre strays from the drawn path (it cuts inside the corner).
    let worst = 0;
    for (let i = 0; i < sim.n; i += 10) {
      const rx = sim.x[i] - spacing * Math.cos(sim.th[i]);
      const ry = sim.y[i] - spacing * Math.sin(sim.th[i]);
      let nearest = Infinity;
      for (let k = 0; k < sim.n; k += 5) nearest = Math.min(nearest, Math.hypot(sim.x[k] - rx, sim.y[k] - ry));
      worst = Math.max(worst, nearest);
    }
    expect(worst).toBeGreaterThan(1.5);
    for (let i = 0; i < sim.n; i += 20) expect(sim.flags[i]).toBe(0);
  });
});
