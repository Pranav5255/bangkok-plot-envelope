// Edge cases beyond the oracle files (builder-owned; the oracle tests stay the reference).
import { test, expect } from "vitest";
import * as c from "./index";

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

// The name is kept verbatim because the merge ratchet (harness/checks/req_coverage.mjs) keys tests by name and
// counts a removed test as a regression. Since A01 the envelope half is real; the design half (rules list,
// generator on a buildable plot, checks) stays a stub until A02, which should replace this test.
test("envelope and design entry points are stubs until T02/T03", () => {
  const sq: c.Ring = [[0, 0], [40, 0], [40, 40], [0, 40]];
  const site: c.SiteContext = {
    plot: sq, roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200,
  };
  const env = c.computeEnvelope(site);
  expect(env.floors.length).toBeGreaterThan(0);
  expect(() => c.applicableRules(site)).toThrow("not implemented (A02)");
  expect(() => c.generateDesigns(site, env)).toThrow("not implemented (A02)");
  expect(() => c.checkDesign(site, {} as c.Design)).toThrow("not implemented (A02)");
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
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    c.computeEnvelope(k);
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  const p95 = ms[Math.ceil(0.95 * ms.length) - 1];
  console.info(`computeEnvelope p95 = ${p95.toFixed(1)} ms (12 vertices, ${c.computeEnvelope(k).floors.length} floors)`);
  expect(p95).toBeLessThan(100);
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
