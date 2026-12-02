// A05: "Low-rise residential" stays below the 23 m high-rise line (ACT s.4, MR33 ข้อ 1), so a low-rise result never
// falls under the high-rise rules. Probe plot: 40 × 60 m, road on edge 0, พ.3-33, plan 2556, station 300 m.
import { describe, expect, test } from "vitest";
import * as c from "./index";

const RECT: c.Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
const site = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: RECT, roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "lowrise", stationDistanceM: 300, ...o,
});
const failed = (ctx: c.SiteContext, d: c.Design) => c.checkDesign(ctx, d).filter((k) => k.pass === false).map((k) => k.id);

describe("low-rise residential stays below 23 m", () => {
  test.each([8, 12, 20, 30])("ROW %i m: envelope and every design below 23 m, no failing check", (W) => {
    const ctx = site({ roadRowM: W });
    const env = c.computeEnvelope(ctx);
    expect(env.maxHeightM).toBeLessThan(c.HIGH_RISE_M);
    expect(env.maxHeightM).toBeGreaterThan(0);
    const ds = c.generateDesigns(ctx, env);
    expect(ds.length).toBeGreaterThanOrEqual(1);
    for (const d of ds) {
      expect(d.heightM, d.name).toBeLessThan(c.HIGH_RISE_M);
      expect(failed(ctx, d), d.name).toEqual([]);
      const lr = c.checkDesign(ctx, d).find((k) => k.id === "lowrise-height");
      expect(lr?.pass, d.name).toBe(true);
      // Never high-rise, so neither the 6 m all-round setback nor the MR33 ข้อ 2 land gate is asked for.
      expect(c.checkDesign(ctx, d).find((k) => k.id === "side-setback")?.required, d.name).toBe(3);
    }
  });

  test("the cap is the tallest whole number of floors below 23 m: 21 m at 3.0 m, 22.5 m at 3.75 m", () => {
    expect(c.computeEnvelope(site()).maxHeightM).toBeCloseTo(21, 9);
    expect(c.computeEnvelope(site({ floorToFloorM: 3.75 })).maxHeightM).toBeCloseTo(22.5, 9);
    const rule = c.applicableRules(site()).find((r) => r.id === "lowrise-height");
    expect(rule?.value).toBeCloseTo(21, 9);
    expect(rule?.affects).toBe("envelope");
    expect(rule?.source.article).toMatch(/ข้อ 1/);
    expect(rule?.source.url).toMatch(/^https?:\/\//);
    expect(c.computeEnvelope(site()).binding).toContain("lowrise-height");
  });

  test("the low-rise rule is listed and checked only for type lowrise", () => {
    for (const type of ["condo", "office"] as const) {
      const ctx = site({ type });
      expect(c.applicableRules(ctx).map((r) => r.id)).not.toContain("lowrise-height");
      const env = c.computeEnvelope(ctx);
      expect(env.binding).not.toContain("lowrise-height");
      for (const d of c.generateDesigns(ctx, env)) expect(c.checkDesign(ctx, d).map((k) => k.id)).not.toContain("lowrise-height");
    }
  });

  test("condo on the same plot is unchanged: heights above 23 m still appear at ROW 12 m and wider", () => {
    for (const W of [12, 20, 30]) {
      const ctx = site({ type: "condo", roadRowM: W });
      const env = c.computeEnvelope(ctx);
      expect(env.maxHeightM).toBeGreaterThan(c.HIGH_RISE_M);
      expect(Math.max(...c.generateDesigns(ctx, env).map((d) => d.heightM))).toBeGreaterThan(c.HIGH_RISE_M);
    }
  });

  test("switched off, the low-rise cap gives back the high-rise envelope, and a design above 23 m is flagged, never passed", () => {
    const ctx = site({ disabledRules: ["lowrise-height"] });
    const env = c.computeEnvelope(ctx);
    expect(env.maxHeightM).toBeGreaterThan(c.HIGH_RISE_M);
    const rule = c.applicableRules(ctx).find((r) => r.id === "lowrise-height");
    expect(rule?.enabled).toBe(false);
    expect(rule?.gfaEffectM2).toBeGreaterThan(0);
    const tall = c.generateDesigns(ctx, env).filter((d) => d.heightM >= c.HIGH_RISE_M);
    expect(tall.length).toBeGreaterThan(0);
    for (const d of tall) {
      expect(c.checkDesign(ctx, d).find((k) => k.id === "lowrise-height")?.pass).toBe("flag");
      expect(c.checkDesign(site(), d).find((k) => k.id === "lowrise-height")?.pass).toBe(false);
    }
  });

  test("a plot too narrow for any low-rise design says so with a binding rule", () => {
    // 5 m wide: 2 m side setbacks leave a 1 m strip, thinner than any floor plate.
    const ctx = site({ plot: [[0, 0], [5, 0], [5, 60], [0, 60]] });
    const env = c.computeEnvelope(ctx);
    const ds = c.generateDesigns(ctx, env);
    expect(ds).toEqual([]);
    expect(env.binding).toContain("side-setback");
    // Only the ≤ 9 m class fits (2 m sides), so the floors stop at 9 m by that class, not by the low-rise cap.
    expect(env.maxHeightM).toBeLessThanOrEqual(9);
    expect(env.binding).not.toContain("lowrise-height");
    // Narrower still, there is no footprint at all, and the setback that empties it is named.
    const none = c.computeEnvelope(site({ plot: [[0, 0], [3.5, 0], [3.5, 60], [0, 60]] }));
    expect(none.floors).toEqual([]);
    expect(none.binding).toContain("side-setback");
  });
});
