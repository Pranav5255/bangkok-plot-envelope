// "We will try to break it" (R29, R32): hostile plots through the whole core pipeline. Every case runs
// applicableRules → computeEnvelope → generateDesigns → checkDesign (every design) and must not throw, must return
// only finite numbers, must refuse invalid input with a reason, and must never offer a plate thinner than
// MIN_PLATE_THICKNESS_M. Builder-owned (DECISIONS D-18); the oracle tests stay the reference for the numbers.
import { describe, expect, test } from "vitest";
import * as c from "./index";
// Timing thresholds are asserted only in a quiet dedicated run (PERF=1, `npm run test:perf`): under the parallel
// build lanes the CPU is contended and wall-clock thresholds become flaky. Correctness is asserted everywhere.
const PERF = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF === "1";

type Pt = [number, number];

// The demo plot context from core.test.ts: an L on a 12 m road in พ.3-33, condo, 200 m from a platform.
const L: c.Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
const site = (o: Partial<c.SiteContext> = {}): c.SiteContext => ({
  plot: L, roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, ...o,
});

const rect = (w: number, h: number): c.Ring => [[0, 0], [w, 0], [w, h], [0, h]];
const square = (m2: number) => rect(Math.sqrt(m2), Math.sqrt(m2));
const circle = (n: number, r: number): c.Ring =>
  Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)] as Pt);
const CIRCLE200 = circle(200, 40);
/** Reverse a ring and map edge i to the same physical edge of the reversed ring (edge i = p[i] → p[i+1]). */
const reversed = (plot: c.Ring, roadEdge: number) => ({ plot: [...plot].reverse(), roadEdge: (2 * plot.length - 2 - roadEdge) % plot.length });

// An asymmetric L (no mirror symmetry), so a mis-mapped edge or orientation would change the result.
const L2: c.Ring = [[0, 0], [52, 0], [52, 18], [24, 18], [24, 45], [0, 45]];

interface Case { name: string; ctx: c.SiteContext; invalid?: boolean }

const ORIGIN0: c.LngLat = [0, 0];
const lonLat0: c.Ring = [[0, 0], [0.0004, 0], [0.0004, 0.0003], [0, 0.0003]].map((p) => c.toLocal([0.0002, 0.00015], p as Pt));
const BKK: c.LngLat = [100.6002, 13.705];

const CASES: Case[] = [
  { name: "3.0001 m wide strip (60 m deep, road on the short side)", ctx: site({ plot: rect(3.0001, 60) }) },
  { name: "3.0001 m wide strip (road on the long side)", ctx: site({ plot: rect(60, 3.0001) }) },
  { name: "14 m wide plot on a 30 m road", ctx: site({ plot: rect(14, 60), roadRowM: 30 }) },
  { name: "25 m² square", ctx: site({ plot: square(25) }) },
  { name: "20 m² square (the minimum plot)", ctx: site({ plot: square(20) }) },
  { name: "19 m² square (below the minimum)", ctx: site({ plot: square(19) }), invalid: true },
  { name: "5 ha square on a 12 m road", ctx: site({ plot: square(50_000) }) },
  { name: "5 ha square on a 40 m road, office", ctx: site({ plot: square(50_000), roadRowM: 40, type: "office" }) },
  { name: "200-vertex circle-like polygon", ctx: site({ plot: CIRCLE200 }) },
  { name: "200-vertex circle, road edge 100, 30 m road", ctx: site({ plot: CIRCLE200, roadEdge: 100, roadRowM: 30 }) },
  {
    name: "collinear and duplicate consecutive vertices",
    ctx: site({ plot: [[0, 0], [10, 0], [20, 0], [20, 0], [40, 0], [40, 20], [40, 30], [40, 40], [40, 40], [0, 40], [0, 20]] }),
  },
  { name: "duplicate vertex makes the road edge zero-length", ctx: site({ plot: [[0, 0], [0, 0], [40, 0], [40, 40], [0, 40]] }) },
  { name: "L, counter-clockwise", ctx: site({ plot: L2 }) },
  { name: "L, clockwise", ctx: site(reversed(L2, 0)) },
  {
    name: "plot with a 0.5 m notch",
    ctx: site({ plot: [[0, 0], [40, 0], [40, 40], [20.25, 40], [20.25, 20], [19.75, 20], [19.75, 40], [0, 40]] }),
  },
  { name: "bow-tie (self-intersecting)", ctx: site({ plot: [[0, 0], [40, 40], [40, 0], [0, 40]] }), invalid: true },
  { name: "spike that doubles back", ctx: site({ plot: [[0, 0], [40, 0], [60, 0], [40, 0], [40, 40], [0, 40]] }), invalid: true },
  { name: "all corners collinear", ctx: site({ plot: [[0, 0], [10, 0], [20, 0]] }), invalid: true },
  { name: "NaN coordinate", ctx: site({ plot: [[0, 0], [40, 0], [NaN, 40], [0, 40]] }), invalid: true },
  { name: "Infinity coordinate", ctx: site({ plot: [[0, 0], [Infinity, 0], [40, 40], [0, 40]] }), invalid: true },
  { name: "-Infinity coordinate", ctx: site({ plot: [[0, 0], [40, 0], [40, 40], [0, -Infinity]] }), invalid: true },
  { name: "two vertices", ctx: site({ plot: [[0, 0], [40, 0]] }), invalid: true },
  { name: "empty plot", ctx: site({ plot: [] }), invalid: true },
  { name: "plot is not an array", ctx: site({ plot: null as unknown as c.Ring }), invalid: true },
  { name: "vertex is not a pair", ctx: site({ plot: [[0, 0], [40, 0], [40] as unknown as Pt, [0, 40]] }), invalid: true },
  { name: "coordinates of 1e12 m (beyond any real plot)", ctx: site({ plot: rect(40, 40).map(([x, y]) => [x + 1e12, y + 1e12] as Pt) }), invalid: true },
  { name: "roadEdge -1", ctx: site({ roadEdge: -1 }), invalid: true },
  { name: "roadEdge n", ctx: site({ roadEdge: L.length }), invalid: true },
  { name: "roadEdge 1.5", ctx: site({ roadEdge: 1.5 }), invalid: true },
  { name: "roadEdge NaN", ctx: site({ roadEdge: NaN }), invalid: true },
  { name: "roadRowM NaN", ctx: site({ roadRowM: NaN }), invalid: true },
  { name: "roadRowM negative", ctx: site({ roadRowM: -5 }), invalid: true },
  { name: "roadRowM Infinity", ctx: site({ roadRowM: Infinity }), invalid: true },
  { name: "roadRowM 0", ctx: site({ roadRowM: 0 }) },
  { name: "roadRowM 500", ctx: site({ roadRowM: 500 }) },
  // Corner plots (DECISIONS D-A07): a bad extra road is ignored, never a throw.
  { name: "corner: extra road with NaN rowM", ctx: site({ extraRoads: [{ edge: 1, rowM: NaN }] }) },
  { name: "corner: extra roads on every edge, ROW 0 and junk", ctx: site({ extraRoads: [
    { edge: 1, rowM: 0 }, { edge: 2, rowM: 0 }, { edge: 3, rowM: 0 }, { edge: 4, rowM: 0 }, { edge: 5, rowM: 0 },
    { edge: 99, rowM: 8 }, null as unknown as { edge: number; rowM: number },
  ] }) },
  { name: "floorToFloorM NaN", ctx: site({ floorToFloorM: NaN }), invalid: true },
  { name: "floorToFloorM 0", ctx: site({ floorToFloorM: 0 }), invalid: true },
  { name: "floorToFloorM 0.01", ctx: site({ floorToFloorM: 0.01 }) },
  { name: "stationDistanceM NaN", ctx: site({ stationDistanceM: NaN }) },
  { name: "unknown zone", ctx: site({ zoneCode: "ข.9-99" }), invalid: true },
  ...(["condo", "office", "lowrise"] as const).flatMap((type) => [
    { name: `${type}, 2556 plan`, ctx: site({ type, plan: "2556" as const }) },
    // พ.3-33 has no verified draft numbers (zones.ts), so the draft plan must refuse it, not guess.
    { name: `${type}, draft plan, 2556 zone code`, ctx: site({ type, plan: "draft" as const }), invalid: true },
    { name: `${type}, draft plan, draft zone พ.5-42`, ctx: site({ type, plan: "draft" as const, zoneCode: "พ.5-42" }) },
  ]),
  { name: "plot at lon/lat 0,0 (local metres around its own centroid)", ctx: site({ plot: lonLat0 }) },
  {
    name: "plot at lon/lat 0,0 in a Bangkok-centred frame (~11,000 km out)",
    ctx: site({ plot: [[0, 0], [0.0004, 0], [0.0004, 0.0003], [0, 0.0003]].map((p) => c.toLocal(BKK, p as Pt)) }),
  },
];

/** Paths of every number in `v` that is not finite. `allowInf(path)` admits CONTRACT's "no limit" Infinity. */
function nonFinite(v: unknown, path: string, allowInf: (p: string) => boolean, out: string[] = []): string[] {
  if (typeof v === "number") {
    if (!Number.isFinite(v) && !(v === Infinity && allowInf(path))) out.push(`${path}=${v}`);
  } else if (Array.isArray(v)) v.forEach((x, i) => nonFinite(x, `${path}[${i}]`, allowInf, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) nonFinite(x, `${path}.${k}`, allowInf, out);
  return out;
}

const perimeter = (r: c.Ring) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);

function pipeline(ctx: c.SiteContext) {
  const rules = c.applicableRules(ctx);
  const env = c.computeEnvelope(ctx);
  const designs = c.generateDesigns(ctx, env);
  const checks = designs.map((d) => c.checkDesign(ctx, d));
  return { rules, env, designs, checks };
}

test("corner: an extra road with a NaN rowM is ignored (same result as no extra road)", () => {
  const bad = pipeline(site({ extraRoads: [{ edge: 1, rowM: NaN }] }));
  expect(JSON.stringify(bad)).toBe(JSON.stringify(pipeline(site())));
});

describe("hostile plots never break the pipeline", () => {
  test.each(CASES)("$name", ({ ctx, invalid }) => {
    let out: ReturnType<typeof pipeline> | undefined;
    expect(() => { out = pipeline(ctx); }).not.toThrow();
    const { rules, env, designs, checks } = out!;

    // Finite numbers only. CONTRACT: a size tier with no cap is Infinity ("no limit"), as a rule value and as the
    // tier check's `required`; nothing else may be Infinity, and nothing may be NaN.
    expect(nonFinite(env, "env", () => false)).toEqual([]);
    expect(nonFinite(designs, "designs", () => false)).toEqual([]);
    checks.forEach((cs, i) => {
      for (const ch of cs) {
        const tier = ch.id === "condo-tier" || ch.id === "office-tier";
        expect(nonFinite(ch, `${designs[i].id}.${ch.id}`, (p) => tier && p.endsWith(".required"))).toEqual([]);
      }
    });
    for (const r of rules) {
      const tier = r.id === "condo-tier" || r.id === "office-tier";
      expect(nonFinite(r, `rule.${r.id}`, (p) => tier && p.endsWith(".value"))).toEqual([]);
    }

    // Internal consistency of the envelope.
    expect(env.geomGfaM2).toBeCloseTo(env.floors.reduce((s, f) => s + f.area, 0), 6);
    expect(env.maxGfaM2).toBeLessThanOrEqual(env.geomGfaM2 + 1e-6);
    expect(env.maxGfaM2).toBeGreaterThanOrEqual(0);

    // R29: no envelope → a reason; invalid input → empty envelope with a reason and no design at all.
    if (env.floors.length === 0) {
      expect(env.binding.length).toBeGreaterThan(0);
      expect(env.maxGfaM2).toBe(0);
      expect(designs).toEqual([]);
    }
    if (invalid) {
      expect(env.floors).toEqual([]);
      expect(env.binding.length).toBeGreaterThan(0);
      expect(designs).toEqual([]);
    } else {
      expect(c.validatePlot(ctx.plot).ok).toBe(true);
    }

    // Designs: every check present and passing (EIA may flag); no plate thinner than the minimum; GFA within the cap.
    designs.forEach((d, i) => {
      expect(checks[i].length).toBeGreaterThanOrEqual(11);
      for (const ch of checks[i]) if (ch.id !== "eia") expect(ch.pass, `${d.id} ${ch.id}`).not.toBe(false);
      expect(d.gfa).toBeLessThanOrEqual(env.maxGfaM2 + 1e-6);
      for (const f of d.floors) for (const r of f.polygon) {
        expect(c.plotArea(r)).toBeGreaterThan(0);
        expect((2 * c.plotArea(r)) / perimeter(r), `${d.id} level ${f.level}`).toBeGreaterThanOrEqual(c.MIN_PLATE_THICKNESS_M - 1e-9);
      }
    });
  }, 30_000);
});

describe("a valid envelope or design paired with a hostile context (a stale envelope while the inputs change)", () => {
  const demo = site();
  const demoEnv = c.computeEnvelope(demo);
  const demoDesigns = c.generateDesigns(demo, demoEnv);
  test.each(CASES.filter((k) => k.invalid))("$name", ({ ctx }) => {
    expect(demoDesigns.length).toBeGreaterThanOrEqual(2);
    let ds: c.Design[] = [];
    expect(() => { ds = c.generateDesigns(ctx, demoEnv); }).not.toThrow();
    expect(ds).toEqual([]); // never a design for inputs that cannot be checked
    for (const d of demoDesigns) {
      let cs: c.Check[] = [];
      expect(() => { cs = c.checkDesign(ctx, d); }).not.toThrow();
      for (const ch of cs) {
        const tier = ch.id === "condo-tier" || ch.id === "office-tier";
        expect(nonFinite(ch, ch.id, (p) => tier && p.endsWith(".required"))).toEqual([]);
      }
    }
  });
});

describe("orientation", () => {
  const gfa = (ctx: c.SiteContext) => c.computeEnvelope(ctx).geomGfaM2;
  test.each([
    { name: "asymmetric L, road on edge 0", plot: L2, roadEdge: 0, roadRowM: 12 },
    { name: "asymmetric L, road on edge 3, 30 m road", plot: L2, roadEdge: 3, roadRowM: 30 },
    { name: "demo L, road on edge 5, 8 m road", plot: L, roadEdge: 5, roadRowM: 8 },
    { name: "200-vertex circle, road on edge 17", plot: CIRCLE200, roadEdge: 17, roadRowM: 16 },
  ])("clockwise and counter-clockwise give the same envelope GFA: $name", ({ plot, roadEdge, roadRowM }) => {
    const ccw = site({ plot, roadEdge, roadRowM });
    const cw = site({ ...reversed(plot, roadEdge), roadRowM });
    expect(c.signedArea(cw.plot)).toBeLessThan(0);
    const a = gfa(ccw), b = gfa(cw);
    expect(a).toBeGreaterThan(0);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(c.computeEnvelope(ccw).maxGfaM2 - c.computeEnvelope(cw).maxGfaM2)).toBeLessThanOrEqual(0.01);
  });
});

describe("high-rise gate label (A01 review note 2)", () => {
  test("gate passes but the 6 m all-round footprint is empty: the lower-class 9,999 m² cap is not labelled highrise-gate", () => {
    // 12 m frontage on a 30 m road passes MR33 ข้อ 2 (≥ 12 m); 6 m all round leaves nothing, so the mid-rise class
    // (3 m sides) is used and its 9,999 m² cap is the MR33 ข้อ 4 consequence, labelled highrise-setback.
    const ctx = site({ plot: rect(12, 300), roadRowM: 30 });
    const front = c.applicableRules(ctx).find((r) => r.id === "highrise-gate")!;
    expect(front.title).toContain("allowed");
    expect(front.title).not.toContain("not allowed");
    const env = c.computeEnvelope(ctx);
    expect(env.floors.length).toBeGreaterThan(0);
    expect(env.maxHeightM).toBeLessThan(c.HIGH_RISE_M);
    expect(env.binding).not.toContain("highrise-gate");
    expect(env.maxGfaM2).toBeLessThan(10_000);
    // 7 mid-rise floors of about 6 × 290 m and FAR 7 × 3,600 m² both allow more, so the 9,999 m² cap binds, under its MR33 ข้อ 4 id.
    expect(env.binding).toContain("highrise-setback");
    for (const d of c.generateDesigns(ctx, env)) {
      const gate = c.checkDesign(ctx, d).find((x) => x.id === "highrise-gate")!;
      expect(gate.pass).toBe(true);
    }
  });

  test("gate passes and the high-rise envelope is built: highrise-gate never binds", () => {
    for (const ctx of [site({ plot: rect(40, 60), roadRowM: 30 }), site({ plot: square(50_000), roadRowM: 40 })]) {
      const env = c.computeEnvelope(ctx);
      expect(env.maxHeightM).toBeGreaterThanOrEqual(c.HIGH_RISE_M);
      expect(env.binding).not.toContain("highrise-gate");
    }
  });

  test("gate fails (8 m road): the fallback keeps highrise-gate in the binding and below 10,000 m²", () => {
    const ctx = site({ plot: rect(60, 80), roadRowM: 8, type: "office" });
    const env = c.computeEnvelope(ctx);
    expect(env.floors.length).toBeGreaterThan(0);
    expect(env.maxHeightM).toBeLessThan(c.HIGH_RISE_M);
    expect(env.binding).toContain("highrise-gate");
    expect(env.maxGfaM2).toBeLessThan(10_000);
  });

  test("gate fails (frontage 10 m) on a plot too thin to build: the empty envelope still names highrise-gate", () => {
    const env = c.computeEnvelope(site({ plot: rect(10, 3.5), roadRowM: 30 }));
    expect(env.floors).toEqual([]);
    expect(env.binding).toContain("highrise-gate");
  });
});

describe("R32 timing: the full pipeline (rules, envelope, designs, checks)", () => {
  const time = (ctx: c.SiteContext, runs: number) => {
    for (let i = 0; i < 3; i++) pipeline(ctx); // warm up
    const ms: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      pipeline(ctx);
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    return { p95: ms[Math.ceil(0.95 * runs) - 1], max: ms[runs - 1], median: ms[Math.floor(runs / 2)] };
  };

  test("demo L-plot: p95 < 150 ms and max < 300 ms over 30 runs", () => {
    const ctx = site();
    expect(pipeline(ctx).designs.length).toBeGreaterThanOrEqual(2);
    const t = time(ctx, PERF ? 30 : 3);
    console.info(`pipeline on the demo L: median ${t.median.toFixed(1)} ms, p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(1)} ms`);
    if (PERF) expect(t.p95).toBeLessThan(150); else expect(Number.isFinite(t.p95)).toBe(true);
    if (PERF) expect(t.max).toBeLessThan(300); else expect(Number.isFinite(t.max)).toBe(true);
  }, 60_000);

  test("200-vertex plot: p95 < 300 ms over 30 runs", () => {
    const ctx = site({ plot: CIRCLE200 });
    const t = time(ctx, PERF ? 30 : 3);
    console.info(`pipeline on the 200-vertex plot: median ${t.median.toFixed(1)} ms, p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(1)} ms`);
    if (PERF) expect(t.p95).toBeLessThan(300); else expect(Number.isFinite(t.p95)).toBe(true);
  }, 60_000);
});
