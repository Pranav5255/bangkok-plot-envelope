// Corner plots (MR55 ข้อ 41 and ข้อ 44 apply to every edge that faces a public road): SiteContext.extraRoads gives a
// second (third, fourth) road edge its own road setback and its own height plane. Builder-owned, untagged helper
// tests (DECISIONS D-A07). The expected numbers are worked by hand from the rules, not read back from the code.
//
// Plot: 40 × 60 m rectangle, edge 0 = (0,0)→(40,0) on the main road, edge 1 = (40,0)→(40,60) on the side street.
// On a rectangle a segment buffer is an exact strip inside the plot, so every envelope floor is a rectangle:
//   x ∈ [d3, 40 − d1], y ∈ [d0, 60 − d2], with d_i the setback (or height-plane depth) of edge i at that floor's top.
import { describe, expect, test } from "vitest";
import * as c from "./index";

const RECT: c.Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
const L: c.Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
const L2: c.Ring = [[0, 0], [52, 0], [52, 18], [24, 18], [24, 45], [0, 45]];
const site = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: RECT, roadEdge: 0, roadRowM: 20, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 300, ...o,
});
const F2F = 3;

/** Everything the core returns for a context: rules, envelope, designs and every design's checks. */
function run(ctx: c.SiteContext) {
  const rules = c.applicableRules(ctx);
  const env = c.computeEnvelope(ctx);
  const designs = c.generateDesigns(ctx, env);
  const checks = designs.map((d) => c.checkDesign(ctx, d));
  return { rules, env, designs, checks };
}

/** FNV-1a (32-bit) of a string: a byte-exact fingerprint without node:crypto (src/ is type-checked for the browser). */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const fingerprint = (ctx: c.SiteContext) => {
  const s = JSON.stringify(run(ctx));
  return `${s.length}:${fnv1a(s)}`;
};

/**
 * Hand-worked envelope of the high-rise class on RECT with roads on edges 0 and 1 (6 m all round, MR33 ข้อ 4):
 * floor n (top t = 3n) is x ∈ [6, 40 − max(6, t/2 − W1)], y ∈ [max(6, t/2 − W0), 54]; it exists while its area > 0.5.
 */
function cornerFloors(W0: number, W1: number): { level: number; area: number }[] {
  const out: { level: number; area: number }[] = [];
  for (let n = 1; n < 400; n++) {
    const t = n * F2F;
    const w = 40 - Math.max(6, t / 2 - W1) - 6;
    const h = 54 - Math.max(6, t / 2 - W0);
    if (w <= 0 || h <= 0 || w * h <= 0.5) break;
    out.push({ level: n, area: w * h });
  }
  return out;
}

const ruleOf = (rules: c.Rule[], id: string) => rules.find((r) => r.id === id);
const checkOf = (checks: c.Check[], id: string) => checks.find((k) => k.id === id);
const multiArea = (m: c.MultiRing) => m.reduce((s, r) => s + c.plotArea(r), 0);

describe("corner plot envelope: each road edge has its own setback and height plane", () => {
  for (const [label, W1] of [["(a) side street ROW 8", 8], ["(b) side street ROW 12", 12], ["(c) side street ROW 4 (centreline tier)", 4]] as const) {
    test(`${label}: floors follow the side street's height plane`, () => {
      const env = c.computeEnvelope(site({ extraRoads: [{ edge: 1, rowM: W1 }] }));
      const want = cornerFloors(20, W1);
      expect(env.floors.map((f) => f.level)).toEqual(want.map((f) => f.level));
      env.floors.forEach((f, i) => expect(f.area).toBeCloseTo(want[i].area, 1));
      expect(env.maxHeightM).toBe(want.length * F2F);
      expect(env.geomGfaM2).toBeCloseTo(want.reduce((s, f) => s + f.area, 0), 0);
      // Allowed GFA: the smaller of FAR 7 × 2,400 m² (station within 500 m, so no condo tier) and the envelope's
      // floor area, which the side street's plane ends; the plane is named as binding when it is the smaller.
      const geom = want.reduce((s, f) => s + f.area, 0);
      expect(env.maxGfaM2).toBeCloseTo(Math.min(7 * 2400, geom), 0);
      expect(env.binding).toContain(geom < 7 * 2400 ? "height-plane" : "far");
      // Every floor point satisfies top ≤ 2 (W + d) for BOTH roads (CONTRACT "Envelope semantics", per road).
      for (const f of env.floors) {
        const top = f.z + F2F;
        for (const ring of f.polygon) for (const [x, y] of ring) {
          expect(top).toBeLessThanOrEqual(c.heightPlaneMaxM(y, 20) + 1e-6);
          expect(top).toBeLessThanOrEqual(c.heightPlaneMaxM(40 - x, W1) + 1e-6);
        }
      }
    });
  }

  test("(a) without the side street the same plot climbs much higher (the side edge was a plain 6 m side)", () => {
    const single = c.computeEnvelope(site());
    const corner = c.computeEnvelope(site({ extraRoads: [{ edge: 1, rowM: 8 }] }));
    // Main road only: y ≥ max(6, t/2 − 20) and y ≤ 54, so the last floor has t/2 − 20 < 54 − 0.5/28 → t = 147 m.
    expect(single.maxHeightM).toBe(147);
    // Side street ROW 8: x ≤ 40 − (t/2 − 8) ends the floors at t = 81 m (width 1.5 m, 50.25 m²).
    expect(corner.maxHeightM).toBe(81);
    expect(corner.floors.at(-1)!.area).toBeCloseTo(1.5 * 33.5, 1);
    // Level 1 is the same 28 × 48 m: the 6 m high-rise strip beats both road setbacks (6 m main, 2 m side).
    expect(corner.floors[0].area).toBeCloseTo(28 * 48, 1);
  });

  test("(c) mid-rise class on a narrow main road: the ROW 4 side street's 4 m road setback beats the 3 m side setback", () => {
    // Main ROW 8 fails the high-rise gate (MR33 ข้อ 2 needs ROW ≥ 10), so floors stop below 23 m with 3 m sides.
    // Main road setback (ข้อ 41(1), ROW 8): 6 − 8/2 = 2 m. Side street ROW 4: max(3 − 2, 6 − 2) = 4 m from its edge.
    expect(c.roadSetbackM(4, { storeys: 7, heightM: 21, floorAreaM2: 7 * 2400, isHouse: false })).toBe(4);
    const env = c.computeEnvelope(site({ roadRowM: 8, extraRoads: [{ edge: 1, rowM: 4 }] }));
    expect(env.binding).toContain("highrise-gate");
    // Level n (top t ≤ 21): x ∈ [3, 40 − max(4, t/2 − 4)], y ∈ [max(2, t/2 − 8), 57].
    const want = Array.from({ length: 7 }, (_, i) => {
      const t = (i + 1) * F2F;
      return (40 - Math.max(4, t / 2 - 4) - 3) * (57 - Math.max(2, t / 2 - 8));
    });
    expect(env.floors.length).toBe(7);
    env.floors.forEach((f, i) => expect(f.area).toBeCloseTo(want[i], 1));
    expect(env.floors[0].area).toBeCloseTo(33 * 55, 1);
    // Without the side street, edge 1 is a 3 m side: level 1 is 34 × 55.
    expect(c.computeEnvelope(site({ roadRowM: 8 })).floors[0].area).toBeCloseTo(34 * 55, 1);
  });

  test("(d) an extra road on the main road edge is ignored", () => {
    expect(fingerprint(site({ extraRoads: [{ edge: 0, rowM: 8 }] }))).toBe(fingerprint(site()));
  });

  test("(e) out-of-range, non-integer, NaN and duplicate edges are ignored without throwing", () => {
    const one = fingerprint(site({ extraRoads: [{ edge: 1, rowM: 8 }] }));
    const junk = [
      { edge: 4, rowM: 8 }, { edge: -1, rowM: 8 }, { edge: 1.5, rowM: 8 }, { edge: Number.NaN, rowM: 8 },
      { edge: 2, rowM: Number.NaN }, { edge: 2, rowM: -3 }, { edge: 3, rowM: Infinity },
    ];
    expect(fingerprint(site({ extraRoads: [...junk, { edge: 1, rowM: 8 }] }))).toBe(one);
    // A duplicate edge: the first entry wins.
    expect(fingerprint(site({ extraRoads: [{ edge: 1, rowM: 8 }, { edge: 1, rowM: 4 }] }))).toBe(one);
    // Not an array, or entries that are not objects: same as no extra road.
    const none = fingerprint(site());
    expect(fingerprint(site({ extraRoads: "edge 1" as unknown as c.SiteContext["extraRoads"] }))).toBe(none);
    expect(fingerprint(site({ extraRoads: [null, 3, "x"] as unknown as c.SiteContext["extraRoads"] }))).toBe(none);
  });

  test("only the first 3 usable extra roads are used", () => {
    // A 5-edge plot with four candidate extra roads: the fourth (edge 4) changes nothing.
    const penta: c.Ring = [[0, 0], [60, 0], [60, 50], [30, 70], [0, 50]];
    const three = [{ edge: 1, rowM: 30 }, { edge: 2, rowM: 30 }, { edge: 3, rowM: 30 }];
    const a = fingerprint(site({ plot: penta, extraRoads: three }));
    expect(fingerprint(site({ plot: penta, extraRoads: [...three, { edge: 4, rowM: 4 }] }))).toBe(a);
    // …whereas edge 4 as one of the first three does change the result.
    expect(fingerprint(site({ plot: penta, extraRoads: [{ edge: 4, rowM: 4 }, ...three] }))).not.toBe(a);
  });
});

describe("corner plot rules and checks use the same per-edge numbers", () => {
  test("applicableRules lists a road setback and a height plane for each road edge, with edge number and source", () => {
    const rules = c.applicableRules(site({ extraRoads: [{ edge: 1, rowM: 8 }] }));
    const main = ruleOf(rules, "road-setback")!, side = ruleOf(rules, "road-setback-edge-1")!;
    expect(main.title).toMatch(/edge 0/);
    expect(side.title).toMatch(/edge 1/);
    // ข้อ 41: ROW 20 → 20/10 = 2 m; ROW 8 → 6 − 8/2 = 2 m (buildings over 2 storeys or 8 m).
    expect(main.value).toBe(2);
    expect(side.value).toBe(2);
    expect(side.source.article).toMatch(/ข้อ 41/);
    expect(side.affects).toBe("envelope");
    const hpMain = ruleOf(rules, "height-plane")!, hpSide = ruleOf(rules, "height-plane-edge-1")!;
    expect(hpMain.title).toMatch(/edge 0/);
    expect(hpSide.title).toMatch(/edge 1/);
    expect(hpMain.value).toBe(40);
    expect(hpSide.value).toBe(16);
    expect(hpSide.source.article).toMatch(/ข้อ 44/);
    // Each id appears once (UI test ids rule-<id> stay unique).
    const ids = rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);

    // ROW 4 side street: ข้อ 41 centreline tier, max(3 − 2, 6 − 2) = 4 m; plane 2 × 4 = 8 m at the boundary.
    const narrow = c.applicableRules(site({ extraRoads: [{ edge: 1, rowM: 4 }] }));
    expect(ruleOf(narrow, "road-setback-edge-1")!.value).toBe(4);
    expect(ruleOf(narrow, "height-plane-edge-1")!.value).toBe(8);
  });

  for (const [label, o] of [
    ["(a) side ROW 8", { extraRoads: [{ edge: 1, rowM: 8 }] }],
    ["(b) side ROW 12", { extraRoads: [{ edge: 1, rowM: 12 }] }],
    ["(c) side ROW 4", { extraRoads: [{ edge: 1, rowM: 4 }] }],
    ["(c) mid-rise, main ROW 8, side ROW 4", { roadRowM: 8, extraRoads: [{ edge: 1, rowM: 4 }] }],
    ["three road edges on an L", { plot: L, roadRowM: 12, extraRoads: [{ edge: 1, rowM: 6 }, { edge: 5, rowM: 10 }] }],
    ["office, side ROW 8", { type: "office", extraRoads: [{ edge: 1, rowM: 8 }] }],
    ["lowrise, side ROW 8", { type: "lowrise", extraRoads: [{ edge: 1, rowM: 8 }] }],
  ] as [string, Partial<c.SiteContext>][]) {
    test(`${label}: designs stay inside the corner envelope and pass every per-edge check`, () => {
      const ctx = site(o);
      const { env, designs, checks } = run(ctx);
      expect(designs.length).toBeGreaterThanOrEqual(2);
      const roads = [ctx.roadEdge, ...(ctx.extraRoads ?? []).map((r) => r.edge)];
      designs.forEach((d, k) => {
        expect(d.heightM).toBeLessThanOrEqual(env.maxHeightM + 1e-9);
        for (const f of d.floors) {
          const e = env.floors[f.level - 1];
          expect(e.z).toBe(f.z);
          // The floor is inside its envelope floor: removing the envelope floor leaves nothing.
          expect(multiArea(f.polygon)).toBeLessThanOrEqual(e.area + 0.01);
        }
        const ks = checks[k];
        for (const ch of ks) if (ch.id !== "eia") expect([ch.id, ch.pass]).not.toEqual([ch.id, false]);
        for (const edge of roads.slice(1)) {
          expect(checkOf(ks, `road-setback-edge-${edge}`)?.pass).toBe(true);
          expect(checkOf(ks, `height-plane-edge-${edge}`)?.pass).toBe(true);
          expect(checkOf(ks, `height-plane-edge-${edge}`)?.source.article).toMatch(/ข้อ 44/);
          expect(checkOf(ks, `road-setback-edge-${edge}`)?.label).toMatch(new RegExp(`edge ${edge}`));
        }
        const ids = ks.map((ch) => ch.id);
        expect(new Set(ids).size).toBe(ids.length);
      });
    });
  }

  test("a design made for the single-road envelope fails the side street's height plane", () => {
    const tall = run(site()).designs.find((d) => d.id === "tower")!;
    // Taller than the side street's plane allows at the 6 m strip line (2 × (8 + 6) = 28 m).
    expect(tall.heightM).toBeGreaterThan(2 * (8 + 6));
    const ks = c.checkDesign(site({ extraRoads: [{ edge: 1, rowM: 8 }] }), tall);
    expect(checkOf(ks, "height-plane-edge-1")!.pass).toBe(false);
    // …and it is still fine against the main road alone.
    expect(checkOf(ks, "height-plane")!.pass).toBe(true);
  });

  test("side-setback no longer measures the side street edge (it has its own road setback check)", () => {
    // Mid-rise, main ROW 8, side ROW 4: a design 4 m from edge 1 meets its 4 m road setback.
    const ctx = site({ roadRowM: 8, extraRoads: [{ edge: 1, rowM: 4 }] });
    const { checks } = run(ctx);
    for (const ks of checks) {
      expect(checkOf(ks, "road-setback-edge-1")!.required).toBe(4);
      expect(checkOf(ks, "road-setback-edge-1")!.actual as number).toBeGreaterThanOrEqual(4 - 1e-6);
      expect(checkOf(ks, "side-setback")!.required).toBe(3);
    }
  });

  test("road-setback switched off relaxes every road edge to the side setback; height-plane off drops every plane", () => {
    const ctx = site({ roadRowM: 8, extraRoads: [{ edge: 1, rowM: 4 }], disabledRules: ["road-setback"] });
    // Level 1: edge 1 now takes the 3 m side setback, so x ∈ [3, 37] and y ∈ [3, 57].
    expect(c.computeEnvelope(ctx).floors[0].area).toBeCloseTo(34 * 54, 1);
    const rules = c.applicableRules(ctx);
    expect(ruleOf(rules, "road-setback")!.enabled).toBe(false);
    expect(ruleOf(rules, "road-setback-edge-1")!.enabled).toBe(false);
    const planeOff = c.computeEnvelope(site({ extraRoads: [{ edge: 1, rowM: 8 }], disabledRules: ["height-plane"] }));
    expect(planeOff.maxHeightM).toBeGreaterThan(81);
  });
});

/**
 * (f) Regression: with no extraRoads the core is byte-identical to the code before corner plots. The fingerprints
 * were recorded against main at 1747375 (before any corner-plot change) and re-recorded against main at aed75d9
 * (A07 merge: X01 added Rule.offEffect to applicableRules, A08 picks the class with the largest allowed GFA) with the same fingerprint code, still without corner plots.
 */
const BASELINE: [string, Partial<c.SiteContext>, string][] = [
  ["rect ROW 8 condo", { roadRowM: 8 }, "16105:394a8a57"],
  ["rect ROW 12 condo", { roadRowM: 12 }, "26466:42d8ef43"],
  ["rect ROW 20 condo", { roadRowM: 20 }, "26820:f18e4c33"],
  ["rect ROW 30 condo", { roadRowM: 30 }, "27707:0de3fe89"],
  ["rect ROW 4 condo", { roadRowM: 4 }, "16166:8a8e9aaa"],
  ["rect ROW 12 office", { roadRowM: 12, type: "office" }, "26166:5ad8f6e2"],
  ["rect ROW 20 lowrise", { roadRowM: 20, type: "lowrise" }, "16298:eea5e512"],
  ["rect ROW 20 condo, edge 1", { roadRowM: 20, roadEdge: 1 }, "24848:efb13677"],
  ["rect ROW 20 height-plane off", { roadRowM: 20, disabledRules: ["height-plane"] }, "27423:c1c90e42"],
  ["rect ROW 12 road+highrise setback off", { roadRowM: 12, disabledRules: ["road-setback", "highrise-setback"] }, "25100:f8c14f33"],
  ["L ROW 12 condo", { plot: L, roadRowM: 12, stationDistanceM: 200 }, "40333:2f3a065f"],
  ["L2 ROW 4 office, edge 3", { plot: L2, roadRowM: 4, roadEdge: 3, type: "office" }, "23853:d2a5a80f"],
];

describe("(f) no extraRoads: byte-identical to before corner plots", () => {
  for (const [name, o, want] of BASELINE) {
    test(name, () => {
      const fp = fingerprint(site(o));
      expect(fp).toBe(want);
      expect(fingerprint(site({ ...o, extraRoads: [] }))).toBe(want);
      expect(fingerprint(site({ ...o, extraRoads: undefined }))).toBe(want);
    });
  }
});

describe("corner plot rule off-effects (D-25 offEffect, D-26 ruleOffEffects) cover every road edge", () => {
  const ctx = site({ extraRoads: [{ edge: 1, rowM: 8 }] });
  test("one effect per base rule, none for the per-edge ids", () => {
    const fx = c.ruleOffEffects(ctx);
    expect(Object.keys(fx).some((k) => /-edge-\d+$/.test(k))).toBe(false);
    expect(fx["height-plane"]).toBeDefined();
    expect(fx["road-setback"]).toBeDefined();
  });
  test("switching a base rule off measures it off on the side street too", () => {
    const on = c.computeEnvelope(ctx);
    const planeOff = c.computeEnvelope(site({ extraRoads: [{ edge: 1, rowM: 8 }], disabledRules: ["height-plane"] }));
    const noCornerOff = c.computeEnvelope(site({ disabledRules: ["height-plane"] }));
    // With the plane off on every road edge, the side street's plane is gone as well: same floor area as no corner.
    expect(planeOff.maxGfaM2).toBe(noCornerOff.maxGfaM2);
    const fx = c.ruleOffEffects(ctx);
    expect(fx["height-plane"].offEffect.allowedM2).toBeCloseTo(planeOff.maxGfaM2 - on.maxGfaM2, 1);
    // Both off-states are the same envelope and the corner's on-state is lower (81 m vs 147 m), so the corner's plane
    // costs at least as much allowed floor area as the main road's plane alone. (envelopeM2 is not compared: for the
    // height plane it counts only up to the plane-on top level, D-16.)
    const plain = c.ruleOffEffects(site());
    expect(on.maxHeightM).toBeLessThan(c.computeEnvelope(site()).maxHeightM);
    expect(fx["height-plane"].offEffect.allowedM2).toBeGreaterThanOrEqual(plain["height-plane"].offEffect.allowedM2);
  });
  test("with the base rule off, per-edge rules are off and the effect is still measured from the rule-on state", () => {
    const offCtx = site({ extraRoads: [{ edge: 1, rowM: 8 }], disabledRules: ["road-setback"] });
    const rules = c.listRules(offCtx);
    expect(rules.find((r) => r.id === "road-setback-edge-1")?.enabled).toBe(false);
    expect(c.ruleOffEffects(offCtx)["road-setback"]).toEqual(c.ruleOffEffects(ctx)["road-setback"]);
  });
});
