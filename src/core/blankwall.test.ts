// Blank side walls (DECISIONS D-A10): SiteContext.blankWallEdges marks plot edges whose wall facing the neighbour has
// no openings. Such an edge needs 1 m up to 15 m tall and 2 m below 23 m (BKK ข้อ 55; MR55 ข้อ 50 ¶2) instead of
// 2 m / 3 m (MR55 ข้อ 50); a high-rise keeps 6 m on every side (MR33 ข้อ 4). Builder-owned, untagged helper tests.
//
// Plot N: a 6 × 20 m shophouse plot, edge 0 = (0,0)→(6,0) on a 10 m road, edges 1 and 3 the long neighbour sides,
// edge 2 the rear. On a rectangle every setback is an exact strip, so the envelope floors are rectangles:
//   ข้อ 41 on a 10 m road for a building over 2 storeys: W/10 = 1 m; rear (openings): 2 m (≤ 9 m) or 3 m (9-23 m).
import { describe, expect, test } from "vitest";
import * as c from "./index";
import { PRESETS } from "../ui/presets";

const N: c.Ring = [[0, 0], [6, 0], [6, 20], [0, 20]];
const narrow = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: N, roadEdge: 0, roadRowM: 10, zoneCode: "พ.3-33", plan: "2556", type: "lowrise", stationDistanceM: null, ...o,
});

function run(ctx: c.SiteContext) {
  const rules = c.applicableRules(ctx);
  const env = c.computeEnvelope(ctx);
  const designs = c.generateDesigns(ctx, env);
  const checks = designs.map((d) => c.checkDesign(ctx, d));
  return { rules, env, designs, checks };
}
const xs = (m: c.MultiRing) => m.flat().map((p) => p[0]);
const width = (m: c.MultiRing) => Math.max(...xs(m)) - Math.min(...xs(m));
/** Smallest distance from any vertex of `m` to the infinite line through plot edge i (rectangles: exact). */
const distToEdge = (plot: c.Ring, i: number, m: c.MultiRing) =>
  Math.min(...m.flat().map((p) => c.pointSegDist(p, plot[i], plot[(i + 1) % plot.length])));

describe("blankSideSetbackM (BKK ข้อ 55; MR55 ข้อ 50 ¶2; MR33 ข้อ 4)", () => {
  test("1 m up to and including 15 m, 2 m above 15 m and below 23 m, 6 m from 23 m", () => {
    expect([9, 15, 15.01, 21, 22.99, 23, 60].map(c.blankSideSetbackM)).toEqual([1, 1, 2, 2, 2, 6, 6]);
  });
});

describe("narrow 6 × 20 m plot, ROW 10 m, low-rise", () => {
  test("no blank edge: today's result, a 2 m-wide 3-storey envelope and no design", () => {
    // ≤ 9 m class: x ∈ [2, 4], y ∈ [1, 18] → 34 m² × 3 floors. The 9-23 m class has 6 − 2 × 3 = 0 m left.
    const { env, designs } = run(narrow());
    expect(env.floors.map((f) => f.area)).toEqual([34, 34, 34].map((a) => expect.closeTo(a, 3)));
    expect(env.maxHeightM).toBe(9);
    expect(env.binding).toContain("side-setback");
    expect(designs).toEqual([]);
  });

  test("both long edges blank: the ≤ 15 m class gives a 4 m-wide envelope and a design no wider than 6 − 2 × 1 = 4 m", () => {
    const ctx = narrow({ blankWallEdges: [1, 3] });
    const { env, designs, checks, rules } = run(ctx);
    // ≤ 15 m class: x ∈ [1, 5] (blank 1 m), y ∈ [1, 17] (rear 3 m) → 64 m² × 5 floors = 320 m². The 9-23 m class has
    // 2 m-wide floors (7 × 32 = 224 m²) and the ≤ 9 m class 4 × 17 × 3 = 204 m², so the 15 m class wins.
    expect(env.floors).toHaveLength(5);
    for (const f of env.floors) expect(f.area).toBeCloseTo(64, 3);
    expect(env.maxHeightM).toBe(15);
    expect(env.binding).toContain("blank-side-setback");
    expect(designs.length).toBeGreaterThanOrEqual(1);
    for (const d of designs) {
      for (const f of d.floors) expect(width(f.polygon)).toBeLessThanOrEqual(4 + 1e-6);
      expect(d.heightM).toBeLessThanOrEqual(15);
    }
    for (const ks of checks) {
      expect(ks.filter((k) => k.pass === false)).toEqual([]);
      const side = ks.find((k) => k.id === "side-setback")!;
      expect(side.label).toContain("edge 2 blank wall, ≥ 1 m (BKK ข้อ 55; MR55 ข้อ 50 ¶2)");
      expect(side.label).toContain("edge 4 blank wall, ≥ 1 m");
      expect(side.label).toContain("edge 3 openings, ≥ 3 m (MR55 ข้อ 50)");
      expect(side.label).toMatch(/no windows, doors, vents/);
      expect(side.label).toMatch(/0 m, with the neighbour's written consent.*not modelled/);
      expect(side.source.article).toMatch(/ข้อ 50.*ข้อ 55/);
    }
    const rule = rules.find((r) => r.id === "blank-side-setback")!;
    expect(rule).toBeDefined();
    expect(rule.value).toBe(1);
    expect(rule.source.article).toContain("ข้อ 55");
    expect(rule.title).toContain("edges 2, 4");
    expect(run(narrow()).rules.some((r) => r.id === "blank-side-setback")).toBe(false);
  });

  test("a design that steps over a blank edge's 1 m fails the check", () => {
    const ctx = narrow({ blankWallEdges: [1, 3] });
    const env = c.computeEnvelope(ctx);
    const [d] = c.generateDesigns(ctx, env);
    const moved = { ...d, floors: d.floors.map((f) => ({ ...f, polygon: f.polygon.map((r) => r.map(([x, y]) => [x - 0.5, y] as [number, number])) })) };
    const side = c.checkDesign(ctx, moved).find((k) => k.id === "side-setback")!;
    expect(side.pass).toBe(false);
    expect(side.required).toBe(1);
    expect(side.actual).toBeCloseTo(0.5, 6);
  });
});

describe("height classes with blank edges", () => {
  test("a 12 m-wide plot keeps the taller class: blank edges at 2 m (15 < H < 23)", () => {
    // 9-23 m class: x ∈ [2, 10], y ∈ [1, 27] → 208 m² × 7 = 1,456 m²; ≤ 15 m class: 10 × 26 × 5 = 1,300 m².
    const P: c.Ring = [[0, 0], [12, 0], [12, 30], [0, 30]];
    const ctx = narrow({ plot: P, type: "condo", blankWallEdges: [1, 3] });
    const { env, designs, checks } = run(ctx);
    expect(env.maxHeightM).toBe(21);
    expect(env.floors[0].area).toBeCloseTo(208, 3);
    expect(distToEdge(P, 1, env.floors[0].polygon)).toBeCloseTo(2, 6);
    expect(env.binding).not.toContain("blank-side-setback");
    expect(designs.length).toBeGreaterThanOrEqual(1);
    for (const [k, d] of designs.entries()) {
      const side = checks[k].find((x) => x.id === "side-setback")!;
      expect(side.pass).toBe(true);
      if (d.heightM > 15) expect(side.label).toContain("blank wall, ≥ 2 m");
    }
  });
});

describe("high-rise: the blank flag has no effect (MR33 ข้อ 4, 6 m on every side)", () => {
  // 40 × 60 m, ROW 20, frontage 40 m: the MR33 ข้อ 2 gate passes and the high class wins.
  const R: c.Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
  const hi = (o: Partial<c.SiteContext> = {}): c.SiteContext =>
    ({ plot: R, roadEdge: 0, roadRowM: 20, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 300, ...o });

  test("same envelope and designs; 6 m stands on the blank edge and the checklist says so", () => {
    const base = run(hi());
    const blank = run(hi({ blankWallEdges: [1, 3] }));
    expect(base.env.maxHeightM).toBeGreaterThanOrEqual(23);
    expect(JSON.stringify(blank.env)).toBe(JSON.stringify(base.env));
    expect(JSON.stringify(blank.designs)).toBe(JSON.stringify(base.designs));
    expect(distToEdge(R, 1, blank.env.floors[0].polygon)).toBeCloseTo(6, 6);
    for (const ks of blank.checks) {
      const side = ks.find((k) => k.id === "side-setback")!;
      expect(side.required).toBe(6);
      expect(side.pass).toBe(true);
      expect(side.label).toMatch(/blank walls on edges 2 and 4 change nothing here \(MR33 ข้อ 4/);
    }
  });
});

describe("input handling", () => {
  test("a blank flag on the road edge (main or extra road) is ignored, as are repeats and bad indices", () => {
    expect(c.blankEdges(narrow({ blankWallEdges: [0, 3, 3, 1, -1, 4, 1.5, NaN, "2" as unknown as number] }), 4)).toEqual([1, 3]);
    expect(c.blankEdges(narrow({ extraRoads: [{ edge: 1, rowM: 8 }], blankWallEdges: [0, 1, 3] }), 4)).toEqual([3]);
    expect(c.blankEdges(narrow({ blankWallEdges: "1" as unknown as number[] }), 4)).toEqual([]);
    const base = JSON.stringify(run(narrow()));
    expect(JSON.stringify(run(narrow({ blankWallEdges: [0] })))).toBe(base);
    expect(JSON.stringify(run(narrow({ blankWallEdges: [0, 7, -2] })))).toBe(base);
  });

  test("omitted and [] give identical results for the 3 preset plots (every edge as road, 3 types, ROW 6/10/20)", () => {
    for (const p of PRESETS) {
      const o: [number, number] = [p.ring.reduce((s, q) => s + q[0], 0) / p.ring.length, p.ring.reduce((s, q) => s + q[1], 0) / p.ring.length];
      let plot: c.Ring = p.ring.map((q) => c.toLocal(o, q));
      if (c.signedArea(plot) < 0) plot = plot.reverse();
      for (let e = 0; e < plot.length; e++) for (const type of ["condo", "office", "lowrise"] as const) for (const W of [6, 10, 20]) {
        const ctx: c.SiteContext = { plot, roadEdge: e, roadRowM: W, zoneCode: "พ.3-33", plan: "2556", type, stationDistanceM: 300 };
        const a = c.computeEnvelope(ctx);
        expect(JSON.stringify(c.computeEnvelope({ ...ctx, blankWallEdges: [] }))).toBe(JSON.stringify(a));
        expect(JSON.stringify(c.computeEnvelope({ ...ctx, blankWallEdges: [e] }))).toBe(JSON.stringify(a));
      }
    }
  });
});
