// Edge cases beyond the oracle files (builder-owned; the oracle tests stay the reference).
import { test, expect } from "vitest";
import * as c from "./index";
// Timing thresholds are asserted only in a quiet dedicated run (PERF=1, `npm run test:perf`): under the parallel
// build lanes the CPU is contended and wall-clock thresholds become flaky. Correctness is asserted everywhere.
const PERF = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF === "1";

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

test("zoneRules: built-in object property names are not zones", () => {
  expect(c.zoneRules("2556", "constructor")).toBeNull();
  expect(c.zoneRules("2556", "__proto__")).toBeNull();
  expect(c.zoneRules("2556", "toString-1")).toBeNull();
});

const L: c.Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
const ctx = (o: Partial<c.SiteContext>): c.SiteContext => ({
  plot: L, roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, ...o,
});
const multiArea = (m: c.MultiRing) => m.reduce((s, r) => s + c.plotArea(r), 0);

test("setbackFootprint: segment buffer keeps the rounded corner at a reflex vertex", () => {
  // L, 3 m all round: mitred inset 756 plus the part of [17,20]² outside the radius-3 circle at (20,20):
  // 9 − 9π/4 = 1.931 → 757.931. The circumscribed caps may remove a little more, never less.
  const a = multiArea(c.setbackFootprint(L, Array(6).fill(3)));
  expect(a).toBeLessThanOrEqual(756 + 9 - (9 * Math.PI) / 4 + 1e-6);
  expect(a).toBeGreaterThan(757.9);
  // CW input gives the same footprint, CCW output.
  const cw = [...L].reverse();
  const dCw = [3, 3, 3, 3, 3, 6]; // reversed ring: edge k is original edge n−2−k, so edge 5 here is original edge 0
  expect(multiArea(c.setbackFootprint(cw, dCw))).toBeCloseTo(multiArea(c.setbackFootprint(L, [6, 3, 3, 3, 3, 3])), 6);
  for (const r of c.setbackFootprint(cw, dCw)) expect(c.signedArea(r)).toBeGreaterThan(0);
});

test("envelope: office (f2f 3.6) on the L-shape, floors add up to geomGfaM2", () => {
  const env = c.computeEnvelope(ctx({ type: "office", floorToFloorM: undefined }));
  expect(env.floors.length).toBeGreaterThan(10);
  expect(env.floors[1].z).toBeCloseTo(3.6, 9);
  expect(env.geomGfaM2).toBeCloseTo(env.floors.reduce((s, f) => s + f.area, 0), 6);
  expect(env.maxHeightM).toBeCloseTo(env.floors.length * 3.6, 9);
  // On this small plot the geometry (6 m all round + height plane) is below FAR 7 × 1,200 = 8,400, so it binds.
  expect(env.geomGfaM2).toBeLessThan(8400);
  expect(env.maxGfaM2).toBeCloseTo(env.geomGfaM2, 6);
  expect(env.binding).toContain("height-plane");
  expect(env.binding).not.toContain("condo-tier");
});

test("envelope: a waisted plot whose setbacks split the footprint into two rings", () => {
  // Two 30 × 30 squares joined by a 4 m wide, 10 m long neck. 6 m all round closes the neck.
  const plot: c.Ring = [[0, 0], [30, 0], [30, 13], [40, 13], [40, 0], [70, 0], [70, 30], [40, 30], [40, 17], [30, 17], [30, 30], [0, 30]];
  expect(c.validatePlot(plot).ok).toBe(true);
  const env = c.computeEnvelope(ctx({ plot, roadRowM: 30 }));
  expect(env.footprint.length).toBe(2);
  // Each half is [6,24]² = 324 m² plus a small bulge towards the neck mouth, where the nearest boundary points are
  // the neck's reflex corners (a point like (24.2, 15) is 6.1 m from (30,13) and (30,17)).
  const a = multiArea(env.footprint);
  expect(a).toBeGreaterThan(2 * 324);
  expect(a).toBeLessThan(2 * 324 + 2);
});

test("envelope: unknown zone gives an empty envelope, not a crash; infeasible plot gives no designs", () => {
  const env = c.computeEnvelope(ctx({ zoneCode: "constructor" }));
  expect(env).toMatchObject({ floors: [], maxGfaM2: 0, binding: ["zone"] });
  expect(c.generateDesigns(ctx({}), env)).toEqual([]);
});

test("envelope: p95 time on a 12-vertex plot over 50 runs", () => {
  const plot: c.Ring = Array.from({ length: 12 }, (_, i) => {
    const t = (2 * Math.PI * i) / 12, r = i % 2 ? 32 : 40;
    return [r * Math.cos(t), r * Math.sin(t)] as [number, number];
  });
  const k = ctx({ plot, roadRowM: 16 });
  c.computeEnvelope(k); // warm up
  const ms: number[] = [];
  for (let i = 0; i < (PERF ? 50 : 5); i++) {
    const t0 = performance.now();
    c.computeEnvelope(k);
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  const p95 = ms[Math.ceil(0.95 * ms.length) - 1];
  console.info(`computeEnvelope p95 = ${p95.toFixed(1)} ms (12 vertices, ${c.computeEnvelope(k).floors.length} floors)`);
  if (PERF) expect(p95).toBeLessThan(100); else expect(Number.isFinite(p95)).toBe(true);
});

test("envelope: 120 random star-shaped plots never throw and respect the height plane and the plot (fuzz)", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 120; k++) {
    const n = 3 + Math.floor(rnd() * 14);
    const angles = Array.from({ length: n }, () => rnd() * 2 * Math.PI).sort((a, b) => a - b);
    const plot: c.Ring = angles.map((t) => { const r = 8 + rnd() * 60; return [r * Math.cos(t), r * Math.sin(t)]; });
    if (!c.validatePlot(plot).ok) continue;
    const W = [4, 8, 10, 12, 16, 30][Math.floor(rnd() * 6)];
    const roadEdge = Math.floor(rnd() * n);
    const plotM2 = c.plotArea(plot);
    const env = c.computeEnvelope(ctx({ plot, roadEdge, roadRowM: W, type: (["condo", "office", "lowrise"] as const)[k % 3], floorToFloorM: undefined }));
    expect(env.geomGfaM2).toBeLessThanOrEqual(plotM2 * env.floors.length + 1e-6);
    expect(env.maxGfaM2).toBeLessThanOrEqual(env.geomGfaM2 + 1e-6);
    const a = plot[roadEdge], b = plot[(roadEdge + 1) % n];
    for (const f of env.floors) {
      const top = f.z + (env.floors[1] ? env.floors[1].z : env.maxHeightM);
      for (const v of f.polygon.flat()) {
        expect(c.pointInRing(v, plot) || plot.some((_, i) => c.pointSegDist(v, plot[i], plot[(i + 1) % n]) < 1e-6)).toBe(true);
        expect(top).toBeLessThanOrEqual(2 * (W + c.pointSegDist(v, a, b)) + 1e-6);
      }
    }
    if (env.floors.length === 0) expect(env.binding.length).toBeGreaterThan(0);
  }
}, 30_000);

// --- A02: rules list, design generator and checks. ---

const RECT: c.Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
const STAR12: c.Ring = Array.from({ length: 12 }, (_, i) => {
  const t = (2 * Math.PI * i) / 12, r = i % 2 ? 32 : 40;
  return [r * Math.cos(t), r * Math.sin(t)] as [number, number];
});

test("designs: generateDesigns + checkDesign p95 over 30 runs on a 12-vertex plot", () => {
  const k = ctx({ plot: STAR12, roadRowM: 16 });
  const env = c.computeEnvelope(k);
  const run = () => c.generateDesigns(k, env).map((d) => c.checkDesign(k, d));
  const first = run(); // warm up
  expect(first.length).toBeGreaterThanOrEqual(2);
  const ms: number[] = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    run();
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  const p95 = ms[Math.ceil(0.95 * ms.length) - 1];
  console.info(`generateDesigns + checkDesign p95 = ${p95.toFixed(1)} ms, median ${ms[15].toFixed(1)}, max ${ms[29].toFixed(1)} (12 vertices, ${env.floors.length} envelope floors)`);
  if (PERF) expect(p95).toBeLessThan(100); else expect(Number.isFinite(p95)).toBe(true);
});

test("designs: an office on the 40 × 60 plot with an 8 m road passes every check except the EIA flag", () => {
  const k = ctx({ plot: RECT, roadRowM: 8, type: "office", floorToFloorM: undefined });
  const ds = c.generateDesigns(k, c.computeEnvelope(k));
  expect(ds.length).toBeGreaterThanOrEqual(2);
  for (const d of ds) {
    expect(d.units).toBe(0);
    const cs = c.checkDesign(k, d);
    expect(cs.find((x) => x.id === "office-tier")).toBeDefined();
    expect(cs.find((x) => x.id === "condo-tier")).toBeUndefined();
    for (const x of cs) if (x.id !== "eia") expect(x.pass, `${d.id} ${x.id}`).toBe(true);
  }
});

test("envelope: NaN road width or an out-of-range road edge gives an empty envelope, not a throw", () => {
  for (const o of [{ roadRowM: NaN }, { roadEdge: 99 }, { roadRowM: -1 }, { roadEdge: 1.5 }]) {
    const k = ctx({ plot: RECT, ...o });
    let env: c.Envelope | undefined;
    expect(() => { env = c.computeEnvelope(k); }).not.toThrow();
    expect(env).toMatchObject({ floors: [], maxGfaM2: 0, binding: ["input"] });
    expect(c.generateDesigns(k, env!)).toEqual([]);
    expect(c.applicableRules(k).length === 0 || o.roadEdge !== undefined).toBe(true);
  }
});

test("rules: an unknown zone gives no rules, no checks and no designs", () => {
  const k = ctx({ plot: RECT, zoneCode: "constructor" });
  expect(c.applicableRules(k)).toEqual([]);
  expect(c.generateDesigns(k, c.computeEnvelope(k))).toEqual([]);
});

test("designs: a 14 m wide plot's 2 m sliver envelope gives no design (plates under 3 m thick are rejected)", () => {
  const k = ctx({ plot: [[0, 0], [14, 0], [14, 60], [0, 60]], roadRowM: 30 });
  const env = c.computeEnvelope(k);
  expect(env.floors.length).toBeGreaterThan(0);
  expect(c.generateDesigns(k, env)).toEqual([]);
});

test("designs: invalid yield assumptions fall back to the defaults instead of throwing in the generator", () => {
  const k = ctx({ plot: RECT, roadRowM: 16, assumptions: { efficiency: 2, avgUnitM2: 0 } });
  const ds = c.generateDesigns(k, c.computeEnvelope(k));
  expect(ds.length).toBeGreaterThanOrEqual(2);
  for (const d of ds) expect(d.units).toBe(c.designYield(d.gfa, c.DEFAULT_ASSUMPTIONS).units);
});

test("checks: parking follows BKK ข้อ 84: 1 per 120 m² for a large building, 1 per unit only for units ≥ 60 m²", () => {
  expect(c.parkingRequired("condo", 13_440, 30, 100, 35)).toBe(112);
  expect(c.parkingRequired("condo", 13_440, 30, 150, 70)).toBe(150);
  expect(c.parkingRequired("condo", 1_500, 9, 40, 35)).toBe(0); // not large, small units
  expect(c.parkingRequired("office", 6_048, 10.8, 0, 35)).toBe(101);
});

test("designs: a size-tier cap smaller than one plate still gives two designs that fit (condo and office tiers)", () => {
  const sq = (w: number, h: number): c.Ring => [[0, 0], [w, 0], [w, h], [0, h]];
  const cases: [c.Ring, c.BuildingType, string][] = [
    [sq(150, 150), "condo", "condo-tier"], [sq(100, 80), "condo", "condo-tier"], [sq(150, 150), "office", "office-tier"],
  ];
  for (const [plot, type, tierId] of cases) {
    const k = ctx({ plot, type, roadRowM: 12, stationDistanceM: 2000, floorToFloorM: undefined });
    const env = c.computeEnvelope(k);
    expect(env.binding).toContain(tierId);
    expect(env.maxGfaM2).toBe(5000);
    const ds = c.generateDesigns(k, env);
    expect(ds.length, `${type} ${plot[2]}`).toBeGreaterThanOrEqual(2);
    expect(new Set(ds.map((d) => d.id)).size).toBe(ds.length);
    for (const d of ds) {
      expect(d.gfa).toBeLessThanOrEqual(env.maxGfaM2);
      expect(d.gfa).toBeGreaterThan(0.4 * env.maxGfaM2); // the cap is used, not a token sliver
      for (const x of c.checkDesign(k, d)) if (x.id !== "eia") expect(x.pass, `${type} ${d.id} ${x.id}`).toBe(true);
    }
  }
});

// ---- Rule toggles (SiteContext.disabledRules), Rule.gfaEffectM2 / enabled, citations (DECISIONS D-16) ----

// tests/fixtures/plots.json sukhumvit_p331_rect (also the UI preset), 1,801 m², Sukhumvit ROW 30 m.
const SUKHUMVIT: [number, number][] = [[100.6006386, 13.7067601], [100.6007979, 13.7064336], [100.6011734, 13.7066089], [100.6010141, 13.7069354]];
const sukhumvit = (o: Partial<c.SiteContext> = {}) =>
  ctx({ plot: SUKHUMVIT.map((p) => c.toLocal(SUKHUMVIT[0], p)), roadRowM: 30, zoneCode: "พ.3-31", ...o });
const rect30: c.Ring = [[0, 0], [30, 0], [30, 50], [0, 50]];
const fpArea = (e: c.Envelope) => multiArea(e.footprint);

test("toggles: TOGGLEABLE_RULES ids are ids that applicableRules returns, all affecting the envelope", () => {
  // lowrise-height is listed only for type lowrise (DECISIONS D-19); the other toggles for every type.
  for (const type of ["condo", "office", "lowrise"] as const) {
    const rules = c.applicableRules(ctx({ plot: rect30, roadRowM: 20, type }));
    for (const id of c.TOGGLEABLE_RULES) {
      if (id === "lowrise-height" && type !== "lowrise") expect(rules.find((r) => r.id === id), `${type} ${id}`).toBeUndefined();
      else expect(rules.find((r) => r.id === id)?.affects, `${type} ${id}`).toBe("envelope");
    }
  }
  expect(c.TOGGLEABLE_RULES).not.toContain("far");
  expect(c.TOGGLEABLE_RULES).not.toContain("osr");
});

test("toggles: highrise-setback off on a 30 m wide rectangle gives a larger footprint; back on is deep-equal", () => {
  const base = ctx({ plot: rect30, roadRowM: 20 });
  const e0 = c.computeEnvelope(base);
  expect(e0.floors.length).toBeGreaterThan(8); // a high-rise: the 6 m strip applies
  const off = c.computeEnvelope({ ...base, disabledRules: ["highrise-setback"] });
  expect(fpArea(off)).toBeGreaterThanOrEqual(fpArea(e0) + 1);
  // 3 m sides (MR55 ข้อ 50) and a 2 m road edge (ข้อ 41, W/10): 24 × 45 = 1,080 vs 18 × 38 = 684.
  expect(fpArea(off)).toBeCloseTo(24 * 45, 3);
  expect(fpArea(e0)).toBeCloseTo(18 * 38, 3);
  expect(c.computeEnvelope({ ...base, disabledRules: [] })).toEqual(e0);
  expect(JSON.stringify(c.computeEnvelope({ ...base, disabledRules: [] }))).toBe(JSON.stringify(e0));
});

test("toggles: height-plane off gives a taller and larger envelope on a narrow road", () => {
  const base = ctx({ plot: rect30, roadRowM: 10 }); // narrowest road the high-rise gate accepts (MR33 ข้อ 2)
  const e0 = c.computeEnvelope(base);
  expect(e0.floors[e0.floors.length - 1].area).toBeLessThan(e0.floors[0].area); // the plane cuts the upper floors
  const off = c.computeEnvelope({ ...base, disabledRules: ["height-plane"] });
  expect(off.maxHeightM).toBeGreaterThan(e0.maxHeightM);
  expect(off.geomGfaM2).toBeGreaterThan(e0.geomGfaM2 + 1);
  expect(off.binding).not.toContain("height-plane");
  // Every plane-on level is still there and at least as large.
  e0.floors.forEach((f, i) => expect(off.floors[i].area).toBeGreaterThanOrEqual(f.area - 1e-6));
  // The column still holds the allowed GFA in full plates.
  expect(off.geomGfaM2).toBeGreaterThanOrEqual(off.maxGfaM2);
});

test("toggles: road-setback off puts the side setback on the road edge", () => {
  // Mid-rise (the gate fails on a 4 m road): ข้อ 41 gives 6 − 4/2 = 4 m at the road; the side setback is 3 m.
  const base = ctx({ plot: rect30, roadRowM: 4 });
  const e0 = c.computeEnvelope(base);
  const off = c.computeEnvelope({ ...base, disabledRules: ["road-setback"] });
  expect(fpArea(e0)).toBeCloseTo(24 * 43, 3);
  expect(fpArea(off)).toBeCloseTo(24 * 44, 3);
});

test("toggles: disabledRules ['far'] and unknown ids change nothing", () => {
  for (const b of [ctx({}), sukhumvit(), ctx({ plot: rect30, roadRowM: 8, type: "office" })]) {
    const e0 = c.computeEnvelope(b);
    expect(c.computeEnvelope({ ...b, disabledRules: ["far"] })).toEqual(e0);
    expect(c.computeEnvelope({ ...b, disabledRules: ["osr", "condo-tier", "highrise-gate"] })).toEqual(e0);
    expect(c.computeEnvelope({ ...b, disabledRules: ["no-such-rule", "__proto__"] })).toEqual(e0);
    const r0 = c.applicableRules(b);
    expect(c.applicableRules({ ...b, disabledRules: ["far", "no-such-rule"] })).toEqual(r0);
  }
});

test("toggles: each toggleable rule reports gfaEffectM2 ≥ 0; some is > 0 on the Sukhumvit rectangle", () => {
  const rules = c.applicableRules(sukhumvit());
  const tog = rules.filter((r) => (c.TOGGLEABLE_RULES as readonly string[]).includes(r.id));
  expect(tog.map((r) => r.id).sort()).toEqual(c.TOGGLEABLE_RULES.filter((id) => id !== "lowrise-height").sort()); // condo
  for (const r of tog) {
    expect(r.gfaEffectM2, r.id).toBeGreaterThanOrEqual(0);
    expect(r.enabled, r.id).toBe(true);
  }
  expect(tog.some((r) => (r.gfaEffectM2 ?? 0) > 0)).toBe(true);
  expect(rules.find((r) => r.id === "highrise-setback")?.gfaEffectM2).toBeGreaterThan(0);
  expect(rules.find((r) => r.id === "height-plane")?.gfaEffectM2).toBeGreaterThan(0);
  // Not set on non-toggleable or check rules.
  for (const r of rules.filter((r) => !tog.includes(r))) expect(r.gfaEffectM2, r.id).toBeUndefined();
});

test("toggles: a switched-off rule stays listed with enabled false and the same gfaEffectM2", () => {
  const on = c.applicableRules(sukhumvit());
  const off = c.applicableRules(sukhumvit({ disabledRules: ["highrise-setback"] }));
  expect(off.map((r) => r.id)).toEqual(on.map((r) => r.id));
  const hs = off.find((r) => r.id === "highrise-setback")!;
  expect(hs.enabled).toBe(false);
  expect(hs.gfaEffectM2).toBeCloseTo(on.find((r) => r.id === "highrise-setback")!.gfaEffectM2!, 6);
  expect(off.filter((r) => r.id !== "highrise-setback").every((r) => r.enabled)).toBe(true);
});

test("toggles: applicableRules on the L-shape at 60+ floors takes under 150 ms (median of 5)", () => {
  const big = ctx({ roadRowM: 60 });
  expect(c.computeEnvelope(big).floors.length).toBeGreaterThanOrEqual(60);
  const t: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    c.applicableRules(big);
    t.push(performance.now() - t0);
  }
  t.sort((a, b) => a - b);
  if (PERF) expect(t[2]).toBeLessThan(150); else expect(Number.isFinite(t[2])).toBe(true);
});

test("citations: every rule for condo, office and low-rise names an instrument or article the [R21] pattern matches", () => {
  const cite = /ข้อ|MR\s?\d|BKK|G56|กฎกระทรวง|ข้อบัญญัติ|Regulation|Ordinance|Act/;
  for (const type of ["condo", "office", "lowrise"] as const) {
    const rules = c.applicableRules(sukhumvit({ type }));
    expect(rules.length).toBeGreaterThan(8);
    for (const r of rules) {
      expect(cite.test(r.source.instrument) || cite.test(r.source.article), `${type} ${r.id}`).toBe(true);
      expect(r.source.url, `${type} ${r.id}`).toMatch(/^https?:\/\//);
    }
  }
  const eia = c.applicableRules(sukhumvit()).find((r) => r.id === "eia")!;
  expect(eia.source.article).toContain("ลำดับ 31");
  expect(c.applicableRules(sukhumvit({ type: "office" })).find((r) => r.id === "eia")!.source.article).toContain("ลำดับ 27");
});

test("toggles: designs on a relaxed envelope flag the switched-off rule, never pass it silently", () => {
  for (const id of c.TOGGLEABLE_RULES) {
    const x = sukhumvit({ disabledRules: [id] });
    const ds = c.generateDesigns(x, c.computeEnvelope(x));
    expect(ds.length, id).toBeGreaterThanOrEqual(1);
    for (const d of ds) {
      const checks = c.checkDesign(x, d);
      expect(checks.filter((k) => k.pass === false).map((k) => k.id), `${id} ${d.name}`).toEqual([]);
      // Checked against the law alone, any breach shows up as a fail there.
      const legal = c.checkDesign(sukhumvit(), d);
      for (const k of checks.filter((k) => k.pass === "flag" && k.id !== "eia")) {
        expect(legal.find((l) => l.id === k.id)?.pass, `${id} ${d.name} ${k.id}`).toBe(false);
        expect(k.label).toMatch(/switched off/);
      }
    }
  }
  const x = sukhumvit({ disabledRules: ["highrise-setback"] });
  const flagged = c.generateDesigns(x, c.computeEnvelope(x)).flatMap((d) => c.checkDesign(x, d))
    .filter((k) => k.id === "side-setback" && k.pass === "flag");
  expect(flagged.length).toBeGreaterThan(0);
});
