import { describe, expect, it } from "vitest";
import { simulate, vehicleShapes } from "./engine";
import { newObstacle, obstacleNames, type Obstacle } from "./obstacle-types";
import { checkObstacles, describeResult, describeSize, fillVolume, outlineOf, pointDistance, rectDistance } from "./obstacles";
import { sceneDataSchema, defaultSceneData, defaultVehicleConfig as config } from "./types";

// A straight run east. The load is 4.2 m wide, so the swept path reaches 2.1 m each side.
const sim = simulate(config, [{ x: 0, y: 0 }, { x: 120, y: 0 }], false);
const shapes = vehicleShapes(config);
const margins = { lateral: 0.5, overhead: 0.3 };

const check = (o: Obstacle) => checkObstacles(sim, config, shapes, [o], margins).get(o.id)!;
const pole = (x: number, y: number): Obstacle => ({ ...newObstacle("circle", x, y), diameter: 0.4 });
const cable = (points: { x: number; y: number }[], clearance: number | null): Obstacle => ({
  ...newObstacle("line", 0, 0),
  points,
  clearance,
});

describe("outline distances", () => {
  const square = [1, 1, 1, -1, -1, -1, -1, 1];

  it("measures the gap to a circle", () => {
    expect(rectDistance(square, { kind: "circle", cx: 3, cy: 0, r: 0.5 })).toBeCloseTo(1.5);
    expect(rectDistance(square, { kind: "circle", cx: 1.2, cy: 0, r: 0.5 })).toBe(0);
    expect(rectDistance(square, { kind: "circle", cx: 0, cy: 0, r: 0.1 })).toBe(0);
  });

  it("measures the gap to a polygon, and finds overlap and containment", () => {
    const box = (cx: number, half: number) => ({ kind: "poly" as const, closed: true, pts: [cx + half, half, cx + half, -half, cx - half, -half, cx - half, half] });
    expect(rectDistance(square, box(4, 1))).toBeCloseTo(2);
    expect(rectDistance(square, box(1.5, 1))).toBe(0);
    expect(rectDistance(square, box(0, 0.2))).toBe(0);
    expect(rectDistance(square, box(0, 5))).toBe(0);
  });

  it("treats a line as open", () => {
    const line = { kind: "poly" as const, closed: false, pts: [-5, 3, 5, 3, 5, -3] };
    expect(rectDistance(square, line)).toBeCloseTo(2);
    expect(pointDistance(line, 0, 0)).toBeCloseTo(3);
  });

  it("turns a box into its corners", () => {
    const o: Obstacle = { ...newObstacle("box", 10, 0), length: 6, width: 2, rotation: 90 };
    const s = outlineOf(o);
    expect(pointDistance(s, 10, 2.9)).toBe(0);
    expect(pointDistance(s, 12.9, 0)).toBeCloseTo(1.9);
    expect(describeSize(o)).toBe("6 × 2 m");
  });
});

describe("obstacle check", () => {
  it("reports a pole on the path as hit, at the point of first contact", () => {
    const r = check(pole(60, 1));
    expect(r.status).toBe("hit");
    // The nose of the prime mover reaches it long before the front pivot does.
    expect(sim.x[r.index]).toBeLessThan(60);
  });

  it("reports a pole just beside the swept path as inside the margin", () => {
    const r = check(pole(60, 2.1 + 0.3 + 0.2));
    expect(r.status).toBe("margin");
    expect(r.distance).toBeCloseTo(0.3, 2);
  });

  it("reports a pole well aside as clear", () => {
    const r = check(pole(60, 2.1 + 1.5 + 0.2));
    expect(r.status).toBe("clear");
    expect(r.distance).toBeCloseTo(1.5, 2);
  });

  it("compares an overhead cable with the vehicle height", () => {
    const across = [{ x: 60, y: -10 }, { x: 60, y: 10 }];
    expect(check(cable(across, 5)).status).toBe("hit");
    const tight = check(cable(across, 5.4));
    expect(tight.status).toBe("margin");
    expect(tight.spare).toBeCloseTo(0.15);
    expect(check(cable(across, 6)).status).toBe("clear");
    expect(check(cable(across, 6)).under).toBe(true);
    expect(check(cable(across, null)).status).toBe("unknown");
  });

  it("checks a pit against the wheels only", () => {
    // The trailer modules are 3 m wide and the load 4.2 m, so this pit lies under the load overhang only.
    const beside: Obstacle = { ...newObstacle("box", 60, 1.9, true), length: 2, width: 0.4 };
    expect(check(beside).status).toBe("margin");
    expect(check(beside).distance).toBeCloseTo(0.2, 2);
    expect(check({ ...beside, pit: false }).status).toBe("hit");
    // Under the wheels it is a conflict until it is filled.
    const under: Obstacle = { ...newObstacle("box", 60, 1, true), length: 2, width: 1, depth: 0.5 };
    expect(check(under).status).toBe("hit");
    expect(describeResult(under, check(under), 5)).toBe("The wheels pass over it");
    expect(fillVolume(under)).toBeCloseTo(1);
  });

  it("ignores an overhead cable the vehicle does not pass under", () => {
    const r = check(cable([{ x: 0, y: 8 }, { x: 120, y: 8 }], 3));
    expect(r.status).toBe("clear");
    expect(r.under).toBe(false);
  });
});

describe("obstacle names", () => {
  it("numbers unnamed obstacles within their kind, in list order", () => {
    const pit = { ...newObstacle("polygon", 0, 0, true), id: "pit" };
    const pole = { ...newObstacle("circle", 0, 0), id: "pole" };
    const tree = { ...newObstacle("circle", 0, 0), id: "tree", category: "Tree" };
    const second = { ...newObstacle("circle", 0, 0), id: "pole2" };
    const named = { ...newObstacle("box", 0, 0), id: "gate", name: "School gate" };
    const names = (list: Obstacle[]) => list.map((o) => obstacleNames(list).get(o.id));
    expect(names([pit, pole, tree, second, named])).toEqual(["Pit 1", "Pole 1", "Tree 1", "Pole 2", "School gate"]);
    expect(names([second, pole])).toEqual(["Pole 1", "Pole 2"]);
    // Names given by earlier versions are replaced; a name the user typed is kept.
    expect(names([{ ...pit, name: "Pit 1" }, { ...pole, name: "Pole 2" }])).toEqual(["Pit 1", "Pole 1"]);
  });
});

describe("scene data", () => {
  it("reads scenes saved before obstacles existed", () => {
    const { display, ...rest } = defaultSceneData;
    const old = { ...rest, display: { swept: display.swept, margin: display.margin, path: display.path, vehicle: display.vehicle } };
    const parsed = sceneDataSchema.parse(JSON.parse(JSON.stringify({ ...old, obstacles: undefined, hazards: undefined })));
    expect(parsed.obstacles).toEqual([]);
    expect(parsed.hazards).toEqual([]);
    expect(parsed.display.obstacles).toBe(true);
  });
});
