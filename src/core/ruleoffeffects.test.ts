// listRules / ruleOffEffects (D-25): the cheap rule list and the per-rule off-effects are separate, so the UI can run
// the costly part after its main update. Together they must equal applicableRules.
import { expect, test } from "vitest";
import * as c from "./index";

const L: c.Ring = [[0, 0], [60, 0], [60, 25], [30, 25], [30, 50], [0, 50]];
const site = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: L, roadEdge: 0, roadRowM: 30, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 2000, ...o,
});

test("listRules has no effects; ruleOffEffects + listRules equals applicableRules", () => {
  for (const o of [{}, { disabledRules: ["height-plane"] }, { type: "lowrise" as const }, { type: "office" as const, roadRowM: 12 }]) {
    const ctx = site(o);
    const plain = c.listRules(ctx);
    expect(plain.length).toBeGreaterThan(0);
    for (const r of plain) {
      expect(r.offEffect, r.id).toBeUndefined();
      expect(r.gfaEffectM2, r.id).toBeUndefined();
    }
    const fx = c.ruleOffEffects(ctx);
    const merged = plain.map((r) => (fx[r.id] ? { ...r, ...fx[r.id] } : r));
    expect(merged).toEqual(c.applicableRules(ctx));
    const ids = plain.filter((r) => r.affects === "envelope" && (c.TOGGLEABLE_RULES as readonly string[]).includes(r.id)).map((r) => r.id);
    expect(Object.keys(fx).sort()).toEqual(ids.sort());
  }
});

test("ruleOffEffects with the precomputed base envelope gives the same result", () => {
  for (const o of [{}, { disabledRules: ["highrise-setback", "road-setback"] }]) {
    const ctx = site(o);
    expect(c.ruleOffEffects(ctx, c.computeEnvelope(ctx))).toEqual(c.ruleOffEffects(ctx));
  }
});

test("ruleOffEffects on unusable input is empty and does not throw", () => {
  expect(c.ruleOffEffects(site({ zoneCode: "nope" }))).toEqual({});
  expect(c.ruleOffEffects(site({ roadRowM: NaN }))).toEqual({});
});
