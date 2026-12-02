import { describe, test, expect } from "vitest";
import { core, type Ring } from "./_core";

const RECT: Ring = [[0, 0], [30, 0], [30, 40], [0, 40]];
const L: Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]];
const TRI: Ring = [[0, 0], [30, 0], [0, 40]];

describe("plot area and Thai units", () => {
  // Units: 1 rai = 1,600 m2; 1 ngan = 400 m2; 1 square wah = 4 m2 (requirements.json R03; zoning.md:247).
  test("[R03] 30x40 rectangle, L-shape and triangle areas (shoelace)", async () => {
    const c = await core();
    // 30 × 40 = 1,200. L = 40×20 + 20×20 = 1,200. Triangle = ½ × 30 × 40 = 600.
    expect(c.plotArea(RECT)).toBeCloseTo(1200, 6);
    expect(c.plotArea(L)).toBeCloseTo(1200, 6);
    expect(c.plotArea(TRI)).toBeCloseTo(600, 6);
    // Edge: clockwise input still gives a positive area.
    expect(c.plotArea([...L].reverse() as Ring)).toBeCloseTo(1200, 6);
  });

  test("[R03] 1,200 m2 = 0-3-0; 2,400 m2 = 1-2-0; 1,000 m2 = 0-2-50", async () => {
    const c = await core();
    // 1,200 / 1,600 = 0 rai r 1,200; 1,200 / 400 = 3 ngan r 0 → 0-3-0.
    expect(c.thaiUnits(1200)).toEqual({ rai: 0, ngan: 3, wah: 0 });
    // 2,400 = 1 × 1,600 + 2 × 400 → 1-2-0.
    expect(c.thaiUnits(2400)).toEqual({ rai: 1, ngan: 2, wah: 0 });
    // 1,000 = 2 × 400 + 200; 200 / 4 = 50 wah → 0-2-50.
    expect(c.thaiUnits(1000)).toEqual({ rai: 0, ngan: 2, wah: 50 });
  });

  test("[R03] fractional square wah and zero (edge)", async () => {
    const c = await core();
    // 1,801.4 = 1,600 + 0 × 400 + 201.4; 201.4 / 4 = 50.35 wah (the Sukhumvit fixture plot, tests/fixtures/plots.json).
    const u = c.thaiUnits(1801.4);
    expect(u.rai).toBe(1); expect(u.ngan).toBe(0); expect(u.wah).toBeCloseTo(50.35, 6);
    expect(c.thaiUnits(0)).toEqual({ rai: 0, ngan: 0, wah: 0 });
  });

  test("[R03] units always recombine to the m2 value, ngan < 4, wah < 100 (property)", async () => {
    const c = await core();
    for (let m2 = 0; m2 < 20_000; m2 += 137.3) {
      const u = c.thaiUnits(m2);
      expect(u.rai * 1600 + u.ngan * 400 + u.wah * 4).toBeCloseTo(m2, 6);
      expect(Number.isInteger(u.rai) && Number.isInteger(u.ngan)).toBe(true);
      expect(u.ngan).toBeLessThan(4); expect(u.wah).toBeLessThan(100); expect(u.wah).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("plot validation", () => {
  test("[R04] a bow-tie (self-intersecting) plot is rejected with a reason", async () => {
    const c = await core();
    const v = c.validatePlot([[0, 0], [20, 20], [20, 0], [0, 20]]);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason.length).toBeGreaterThan(5);
  });

  test("[R04] fewer than 3 distinct vertices, collinear, and 15 m2 plots are rejected", async () => {
    const c = await core();
    expect(c.validatePlot([[0, 0], [10, 0], [10, 0], [0, 0]]).ok).toBe(false);   // 2 distinct
    expect(c.validatePlot([[0, 0], [10, 0], [20, 0]]).ok).toBe(false);           // area 0
    // 3 × 5 = 15 m2 < 20 m2 threshold (R04).
    expect(c.validatePlot([[0, 0], [3, 0], [3, 5], [0, 5]]).ok).toBe(false);
  });

  test("[R04] exactly 20 m2, the L-shape and a clockwise plot are accepted (edge)", async () => {
    const c = await core();
    // 4 × 5 = 20 m2: "area < 20 m2" is invalid, so 20 is valid.
    expect(c.validatePlot([[0, 0], [4, 0], [4, 5], [0, 5]]).ok).toBe(true);
    expect(c.validatePlot(L).ok).toBe(true);
    expect(c.validatePlot([...L].reverse() as Ring).ok).toBe(true);
  });
});

describe("distance to the nearest platform", () => {
  const SQ: Ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  test("[R19] square to a platform polygon 20 m east, and to a point platform", async () => {
    const c = await core();
    // Platform [30,40]×[0,5]: nearest pair is x=10 → x=30 at the same y → 20 m.
    expect(c.distanceToNearestM(SQ, [[[30, 0], [40, 0], [40, 5], [30, 5]]])).toBeCloseTo(20, 6);
    // Point (13,14): nearest plot point is the corner (10,10); √(3² + 4²) = 5 m.
    expect(c.distanceToNearestM(SQ, [[[13, 14]]])).toBeCloseTo(5, 6);
    // The minimum over several targets.
    expect(c.distanceToNearestM(SQ, [[[13, 14]], [[30, 0], [40, 0], [40, 5], [30, 5]]])).toBeCloseTo(5, 6);
  });

  test("[R19] overlapping platform gives 0; no platforms gives null (edge)", async () => {
    const c = await core();
    expect(c.distanceToNearestM(SQ, [[[5, 5], [15, 5], [15, 15], [5, 15]]])).toBe(0);
    expect(c.distanceToNearestM(SQ, [])).toBeNull();
  });

  test("[R19] toLocal is accurate to 0.1% near On Nut (ellipsoid, not a sphere)", async () => {
    const c = await core();
    // Point A 13.7050 N, 100.6002 E (zoning.md:223) to the BTS On Nut node 13.70563 N, 100.60100 E (zoning.md:221):
    // Vincenty inverse on WGS84 = 111.12 m (zoning.md:223 says "~111 m").
    // 0.0144° east of A = 1,557.65 m; 0.0144° north of A = 1,593.17 m (Vincenty, WGS84). A sphere of
    // R = 6,371 km gives 1,601.2 m north (0.5% off), so a spherical model fails the contract's 0.1%.
    const o: [number, number] = [100.6002, 13.705];
    const s = c.toLocal(o, [100.601, 13.70563]);
    expect(Math.hypot(s[0], s[1])).toBeGreaterThan(111.12 * 0.999);
    expect(Math.hypot(s[0], s[1])).toBeLessThan(111.12 * 1.001);
    const e = c.toLocal(o, [100.6002 + 0.0144, 13.705]);
    expect(e[0]).toBeGreaterThan(1557.65 * 0.999); expect(e[0]).toBeLessThan(1557.65 * 1.001);
    expect(Math.abs(e[1])).toBeLessThan(1);
    const n = c.toLocal(o, [100.6002, 13.705 + 0.0144]);
    expect(n[1]).toBeGreaterThan(1593.17 * 0.999); expect(n[1]).toBeLessThan(1593.17 * 1.001);
  });

  test("[R19] distance is symmetric in translation and never negative (property)", async () => {
    const c = await core();
    for (let k = 0; k < 10; k++) {
      const dx = 7 * k - 30, dy = 11 - 3 * k;
      const move = (r: Ring): Ring => r.map(([x, y]) => [x + dx, y + dy]);
      const t: Ring = [[25, -3], [31, -3], [31, 2]];
      const a = c.distanceToNearestM(SQ, [t])!, b = c.distanceToNearestM(move(SQ), [move(t)])!;
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeCloseTo(a, 6);
    }
  });
});
