import { expect, test, vi } from "vitest";
import type { RuleOffEffects, SiteContext } from "../core";
import { effectsKey, OffEffectsScheduler, withEffects } from "./offeffects";

const ctx = (o: Partial<SiteContext> = {}): SiteContext => ({
  plot: [[0, 0], [30, 0], [30, 30], [0, 30]], roadEdge: 0, roadRowM: 20, zoneCode: "พ.3-33", plan: "2556", type: "condo",
  stationDistanceM: 900, ...o,
});
const fx = (n: number): RuleOffEffects => ({ "height-plane": { gfaEffectM2: n, offEffect: { allowedM2: n, envelopeM2: n, limitedBy: null } } });

/** A manual idle queue: run() fires what is still scheduled. */
function manualIdle() {
  const q = new Map<number, () => void>();
  let id = 0;
  return {
    idle: { request: (f: () => void) => { q.set(++id, f); return id; }, cancel: (h: number) => { q.delete(h); } },
    run: () => { const fs = [...q.values()]; q.clear(); fs.forEach((f) => f()); },
    size: () => q.size,
  };
}

test("effectsKey: same inputs → same key; plot, edge, width, type, plan or disabled rules change it; rule order does not", () => {
  const k = effectsKey(ctx({ disabledRules: ["a", "b"] }));
  expect(effectsKey(ctx({ disabledRules: ["b", "a"] }))).toBe(k);
  for (const o of [{ roadEdge: 1 }, { roadRowM: 21 }, { type: "office" as const }, { plan: "draft" as const }, { disabledRules: ["a"] },
    { plot: [[0, 0], [31, 0], [30, 30], [0, 30]] as SiteContext["plot"] }]) {
    expect(effectsKey(ctx({ disabledRules: ["a", "b"], ...o }))).not.toBe(k);
  }
});

test("a miss defers the work; the result is memoised and a repeat returns it at once", () => {
  const m = manualIdle();
  const compute = vi.fn((c: SiteContext) => fx(c.roadRowM));
  const s = new OffEffectsScheduler(compute, m.idle);
  const done = vi.fn();
  expect(s.request(ctx(), undefined, done)).toBeNull();
  expect(compute).not.toHaveBeenCalled(); // nothing inside the update
  m.run();
  expect(done).toHaveBeenCalledWith(fx(20));
  expect(s.request(ctx(), undefined, done)).toEqual(fx(20));
  expect(compute).toHaveBeenCalledTimes(1);
});

test("a newer request cancels the stale one: only the latest plot's effects are computed and delivered", () => {
  const m = manualIdle();
  const compute = vi.fn((c: SiteContext) => fx(c.roadRowM));
  const s = new OffEffectsScheduler(compute, m.idle);
  const old = vi.fn(), now = vi.fn();
  s.request(ctx({ roadRowM: 20 }), undefined, old);
  s.request(ctx({ roadRowM: 30 }), undefined, now);
  expect(m.size()).toBe(1);
  m.run();
  expect(old).not.toHaveBeenCalled();
  expect(now).toHaveBeenCalledWith(fx(30));
  expect(compute).toHaveBeenCalledTimes(1);
  s.request(ctx({ roadRowM: 40 }), undefined, old);
  s.cancel();
  m.run();
  expect(old).not.toHaveBeenCalled();
});

test("the memo is bounded and a throwing compute gives no effects", () => {
  const m = manualIdle();
  const s = new OffEffectsScheduler((c) => { if (c.roadRowM === 99) throw new Error("x"); return fx(c.roadRowM); }, m.idle, 2);
  const done = vi.fn();
  for (const w of [10, 11, 12]) { s.request(ctx({ roadRowM: w }), undefined, done); m.run(); }
  expect(s.request(ctx({ roadRowM: 10 }), undefined, done)).toBeNull(); // evicted
  expect(s.request(ctx({ roadRowM: 12 }), undefined, done)).toEqual(fx(12));
  s.request(ctx({ roadRowM: 99 }), undefined, done);
  m.run();
  expect(done).toHaveBeenLastCalledWith({});
});

test("withEffects merges into new rule objects", () => {
  const r = [{ id: "height-plane" }, { id: "far" }] as never[];
  const out = withEffects(r, fx(5));
  expect(out[0]).toMatchObject({ id: "height-plane", gfaEffectM2: 5 });
  expect(out[1]).toBe(r[1]);
  expect((r[0] as { gfaEffectM2?: number }).gfaEffectM2).toBeUndefined();
});
