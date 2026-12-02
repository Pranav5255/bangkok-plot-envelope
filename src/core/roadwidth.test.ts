// Road-width bound (DECISIONS D-A09): a right-of-way above MAX_ROW_M or NaN gets an empty "input" envelope and no design.
import { describe, expect, test } from "vitest";
import * as c from "./index";

const L: c.Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
const site = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: L, roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, ...o,
});

describe("[R22][R23] road width bound", () => {
  test("the exported bounds are 3 and 100", () => {
    expect(c.MIN_ROW_M).toBe(3);
    expect(c.MAX_ROW_M).toBe(100);
  });

  test("100 m is accepted", () => {
    const env = c.computeEnvelope(site({ roadRowM: 100 }));
    expect(env.floors.length).toBeGreaterThan(0);
    expect(env.binding).not.toContain("input");
  });

  test.each([100.01, 1000, 1e6, Number.NaN, Infinity, -Infinity])("%s m is rejected: empty envelope, input, no design", (w) => {
    const ctx = site({ roadRowM: w });
    const env = c.computeEnvelope(ctx);
    expect(env.floors).toEqual([]);
    expect(env.footprint).toEqual([]);
    expect(env.maxHeightM).toBe(0);
    expect(env.binding).toContain("input");
    expect(c.generateDesigns(ctx, env)).toEqual([]);
  });

  test.each([1e6, Infinity, 1000, Number.NaN])("rules, checks and designs do not throw for %s m", (w) => {
    const ctx = site({ roadRowM: w });
    expect(() => c.applicableRules(ctx)).not.toThrow();
    expect(() => c.listRules(ctx)).not.toThrow();
    const env = c.computeEnvelope(ctx);
    expect(env.binding).toContain("input");
    const good = c.generateDesigns(site(), c.computeEnvelope(site()));
    expect(good.length).toBeGreaterThan(0);
    for (const d of good) expect(() => c.checkDesign(ctx, d)).not.toThrow();
  });

  test("an extra road above the limit or NaN is ignored", () => {
    const base = c.computeEnvelope(site());
    for (const w of [1e6, 100.01, Number.NaN, Infinity]) {
      const env = c.computeEnvelope(site({ extraRoads: [{ edge: 5, rowM: w }] }));
      expect(env).toEqual(base);
    }
    // a legal extra road (30 m) still changes the envelope
    expect(c.computeEnvelope(site({ extraRoads: [{ edge: 5, rowM: 30 }] })).maxHeightM).toBe(87);
    expect(base.maxHeightM).toBe(90);
  });

  test("at 100 m the envelope is finite and under the height plane 2 × (100 + setback)", () => {
    const env = c.computeEnvelope(site({ roadRowM: 100 }));
    const setback = c.roadSetbackM(100, { storeys: 1, heightM: 3, floorAreaM2: 1, isHouse: false });
    expect(Number.isFinite(env.maxHeightM)).toBe(true);
    expect(env.maxHeightM).toBeGreaterThan(0);
    // the tallest point is the plot depth at the far end of the plane: 2 × (100 + distance), distance ≤ setback + plot depth 40
    expect(env.maxHeightM).toBeLessThanOrEqual(2 * (100 + setback + 40));
    for (const f of env.floors) expect(Number.isFinite(f.z)).toBe(true);
  });
});
