// Edge cases beyond the oracle files (builder-owned; the oracle tests stay the reference).
import { test, expect } from "vitest";
import * as c from "./index";

test("toLngLat inverts toLocal", () => {
  const o: [number, number] = [100.6002, 13.705];
  const p = c.toLngLat(o, c.toLocal(o, [100.61, 13.71]));
  expect(p[0]).toBeCloseTo(100.61, 10);
  expect(p[1]).toBeCloseTo(13.71, 10);
});

test("validatePlot: vertex-touching figure-8 and a spike are rejected; a repeated closing vertex is fine", () => {
  expect(c.validatePlot([[0, 0], [10, 0], [10, 10], [5, 0], [0, 10]]).ok).toBe(false);
  expect(c.validatePlot([[0, 0], [10, 0], [20, 0], [10, 0], [10, 10], [0, 10]]).ok).toBe(false);
  expect(c.validatePlot([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]).ok).toBe(true);
});

test("draft table holds only verified codes; ส. has no gazette FAR", () => {
  expect(c.zoneRules("draft", "พ.5-42")).toMatchObject({ far: 7, osrPct: 5.5, permeablePctOfOpen: 50 });
  expect(c.zoneRules("draft", "ย.15-6")).toMatchObject({ far: 8, osrPct: 5 });
  expect(c.zoneRules("draft", "พ.3-33")).toBeNull();
  expect(c.zoneRules("2556", "ส.-1")).toBeNull();
});

test("distanceToNearestM: plot inside a platform and a point on the plot edge are 0", () => {
  expect(c.distanceToNearestM([[1, 1], [2, 1], [2, 2]], [[[0, 0], [10, 0], [10, 10], [0, 10]]])).toBe(0);
  expect(c.distanceToNearestM([[0, 0], [10, 0], [10, 10], [0, 10]], [[[10, 5]]])).toBe(0);
});

test("envelope and design entry points are stubs until T02/T03", () => {
  expect(() => c.computeEnvelope({} as c.SiteContext)).toThrow("not implemented (T02/T03)");
});
