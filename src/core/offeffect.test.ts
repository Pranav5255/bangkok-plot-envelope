// AUDIT-4 critical 3 (D-24): a rule's effect is reported on ALLOWED GFA (min of FAR × plot, envelope GFA, caps),
// signed, with the geometric envelope's change as a separate number. Probe plots: zone พ.3-33, plan 2556, condo.
import { expect, test } from "vitest";
import * as c from "./index";

const SQ30: c.Ring = [[0, 0], [30, 0], [30, 30], [0, 30]];
const site = (roadRowM: number, o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: SQ30, roadEdge: 0, roadRowM, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 2000, ...o,
});
const effect = (ctx: c.SiteContext, id: string) => c.applicableRules(ctx).find((r) => r.id === id)!.offEffect!;
const allowed = (ctx: c.SiteContext) => c.computeEnvelope(ctx).maxGfaM2;
const geom = (ctx: c.SiteContext) => c.computeEnvelope(ctx).geomGfaM2;

test("FAR binds both ways: switching the high-rise setback off gains 0 allowed GFA, names FAR, and the envelope grows", () => {
  const ctx = site(30);
  const offCtx = { ...ctx, disabledRules: ["highrise-setback"] };
  expect(allowed(ctx)).toBeCloseTo(7 * 900, 6); // FAR 7 × 900 m²
  expect(allowed(offCtx)).toBeCloseTo(allowed(ctx), 6);
  const e = effect(ctx, "highrise-setback");
  expect(e.allowedM2).toBe(0);
  expect(e.limitedBy).toBe("far");
  expect(e.envelopeM2).toBeGreaterThan(0);
  expect(e.envelopeM2).toBeCloseTo(geom(offCtx) - geom(ctx), 1);
});

test("switching the road setback off can REDUCE allowed GFA: the effect is negative and equals the real change", () => {
  // An 8 m road: MR55 ข้อ 41 asks 2 m at the road; with it off the 3 m side setback (ข้อ 50) applies there instead.
  const ctx = site(8);
  const offCtx = { ...ctx, disabledRules: ["road-setback"] };
  const delta = allowed(offCtx) - allowed(ctx);
  expect(delta).toBeLessThan(-1);
  const e = effect(ctx, "road-setback");
  expect(e.allowedM2).toBeLessThan(0);
  expect(e.allowedM2).toBeCloseTo(delta, 1);
  expect(e.limitedBy).toBeNull();
  // Reported the same way while the rule is off (still off − on, measured from the rule-on state).
  expect(effect(offCtx, "road-setback").allowedM2).toBeCloseTo(e.allowedM2, 6);
});

test("a positive allowed-GFA effect is the real gain of switching the rule off", () => {
  const ctx = site(6);
  const offCtx = { ...ctx, disabledRules: ["height-plane"] };
  const e = effect(ctx, "height-plane");
  expect(e.allowedM2).toBeGreaterThan(0);
  expect(e.allowedM2).toBeCloseTo(allowed(offCtx) - allowed(ctx), 1);
});

test("every toggleable rule reports offEffect; the allowed effect never exceeds the plot's FAR GFA", () => {
  for (const W of [6, 8, 12, 30]) {
    const ctx = site(W);
    for (const r of c.applicableRules(ctx).filter((r) => (c.TOGGLEABLE_RULES as readonly string[]).includes(r.id))) {
      const e = r.offEffect!;
      expect(Number.isFinite(e.allowedM2) && Number.isFinite(e.envelopeM2), r.id).toBe(true);
      expect(Math.abs(e.allowedM2), r.id).toBeLessThanOrEqual(7 * 900 + 1e-6);
      if (Math.abs(e.allowedM2) < 0.5) expect(e.limitedBy, `${r.id} at ${W} m`).toBeTruthy();
    }
  }
});
