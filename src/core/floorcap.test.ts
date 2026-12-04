// B28 (DECISIONS D-B28): capFloors, the user's floor cap on a design.
import { describe, expect, test } from "vitest";
import * as c from "./index";

const L_PLOT: c.SiteContext = {
  plan: "2556", type: "condo", zoneCode: "พ.3-33", roadEdge: 0, roadRowM: 31, stationDistanceM: 2.34,
  plot: [[26.932, -12.477], [9.701, 23.635], [-30.917, 4.241], [-22.307, -13.815], [-4.253, -5.197], [4.368, -23.253]],
};

describe("capFloors", () => {
  for (const type of ["condo", "office", "lowrise"] as const) {
    test(`${type}: every design capped at every floor count reconciles and passes its own checks`, () => {
      const ctx = { ...L_PLOT, type };
      const designs = c.generateDesigns(ctx, c.computeEnvelope(ctx), { all: true });
      expect(designs.length).toBeGreaterThan(0);
      for (const d of designs) {
        for (let n = 1; n < d.floors.length; n++) {
          const k = c.capFloors(ctx, d, n);
          expect(k.id).toBe(d.id);
          expect(k.floors.length).toBe(n);
          expect(k.cappedFrom).toBe(d.floors.length);
          expect(k.gfa).toBeCloseTo(k.floors.reduce((s, f) => s + f.area, 0), 6);
          expect(k.gfa).toBeLessThan(d.gfa);
          expect(k.heightM).toBeCloseTo(k.floors[n - 1].z + k.floors[n - 1].h, 9);
          expect(k.units).toBeLessThanOrEqual(d.units);
          expect(k.footprintArea).toBe(d.footprintArea);
          const checks = c.checkDesign(ctx, k);
          expect(checks.length).toBeGreaterThan(0);
          expect(checks.filter((x) => x.pass === false)).toEqual([]);
          expect(k.note).toContain(`You capped it at ${n} of ${d.floors.length} floors`);
        }
      }
    });
  }
  test("out-of-range caps return the design unchanged; a capped design re-capped keeps the original count", () => {
    const d = c.generateDesigns(L_PLOT, c.computeEnvelope(L_PLOT), { all: true })[0];
    for (const n of [0, -1, 1.5, d.floors.length, d.floors.length + 3, NaN]) expect(c.capFloors(L_PLOT, d, n)).toBe(d);
    const k = c.capFloors(L_PLOT, c.capFloors(L_PLOT, d, d.floors.length - 1), 2);
    expect(k.floors.length).toBe(2);
    expect(k.cappedFrom).toBe(d.floors.length);
  });
  test("a cap of n floors on the slab gives n × its plate when every floor is the same", () => {
    const d = c.generateDesigns(L_PLOT, c.computeEnvelope(L_PLOT), { all: true })[0];
    const k = c.capFloors(L_PLOT, d, 3);
    expect(k.gfa).toBeCloseTo(d.floors[0].area + d.floors[1].area + d.floors[2].area, 6);
  });
});
