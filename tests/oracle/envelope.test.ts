// Hand-worked envelope oracles. Rule sources (extracted Thai text in brief/research/sources/):
//   MR55 ข้อ 41 road setback (mr55.txt:361-370), ข้อ 44 height plane (mr55.txt:382-385), ข้อ 50 side setback (mr55.txt:446-450)
//   MR33 ข้อ 1 high-rise >= 23.00 m (mr33.txt:11), ข้อ 2 gate (mr33.txt:62-64), ข้อ 4 6.00 m all round (mr33.txt:76-77), ข้อ 5 FAR <= 10 (mr33.txt:79-80)
//   G56 ข้อ 20: พ.3 FAR 7 (zoning.md:76); ข้อ 20(9) condo tier (zoning.md:131-134)
// The geometry is chosen so the segment-buffer footprint (building_control.md:381-382) and a mitred polygon offset agree exactly.
import { describe, test, expect } from "vitest";
import { core, multiArea, segDist, pointInRing, verts, type Ring, type SiteContext } from "./_core";

const RECT: Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];          // 2,400 m2, road on edge 0 (y = 0), 40 m frontage
const L: Ring = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]]; // 1,200 m2, reflex vertex at (20,20)
const TRI: Ring = [[0, 0], [30, 0], [0, 40]];                       // 600 m2, inradius (30 + 40 − 50) / 2 = 10
const ctx = (o: Partial<SiteContext>): SiteContext => ({ plot: RECT, roadEdge: 0, roadRowM: 10, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, floorToFloorM: 3.0, ...o });
const floor = (env: { floors: { level: number; area: number }[] }, n: number) => env.floors.find((f) => f.level === n);

describe("setback footprint (per-edge strip, concave-safe)", () => {
  test("[R22] 30x40 rectangle: road edge 2 m, other edges 3 m → 24 × 35 = 840 m2", async () => {
    const c = await core();
    // x ∈ [3, 27] (24 m), y ∈ [2, 37] (35 m) → 840 m2.
    const fp = c.setbackFootprint([[0, 0], [30, 0], [30, 40], [0, 40]], [2, 3, 3, 3]);
    expect(multiArea(fp)).toBeCloseTo(840, 3);
  });

  test("[R22] L-shape, 3 m all round → 756 m2; road edge 6 m → 654 m2", async () => {
    const c = await core();
    // Inset L: [3,37]×[3,17] = 34 × 14 = 476, plus [3,17]×[17,37] = 14 × 20 = 280 → 756.
    // CORRECTED (tests-05, planner; caught by AUDIT-4's grid check): a setback is a distance from the boundary, so at the
    // reflex vertex (20,20) the points of the square [17,20]² that lie ≥ 3 m from (20,20) are ALSO allowed. That sliver is
    // 3² − π·3²/4 = 1.931 m² → 756 + 1.931 = 757.931 (a grid count at 5 cm gives 757.94). Precision 1: the arc is polygonised.
    expect(multiArea(c.setbackFootprint(L, [3, 3, 3, 3, 3, 3]))).toBeCloseTo(757.931, 1);
    // Edge 0 at 6 m: [3,37]×[6,17] = 34 × 11 = 374, plus 280 → 654.
    // Edge 0 at 6 m does not touch the reflex corner sliver (it is the 3 m edges 2 and 3 that meet there) → 654 + 1.931 = 655.931.
    expect(multiArea(c.setbackFootprint(L, [6, 3, 3, 3, 3, 3]))).toBeCloseTo(655.931, 1);
  });

  test("[R22] triangle: uniform 2 m → 384 m2; road edge 5 m, others 2 m → 315.375 m2", async () => {
    const c = await core();
    // Uniform inset d of a triangle scales it by (r − d)/r: (10 − 2)/10 = 0.8 → 600 × 0.64 = 384.
    expect(multiArea(c.setbackFootprint(TRI, [2, 2, 2]))).toBeCloseTo(384, 3);
    // Lines y ≥ 5, x ≥ 2, 4x + 3y ≤ 120 − 2 × 5 = 110 → vertices (2,5), (23.75,5), (2,34)
    // → right triangle with legs 21.75 and 29 → ½ × 21.75 × 29 = 315.375.
    expect(multiArea(c.setbackFootprint(TRI, [5, 2, 2]))).toBeCloseTo(315.375, 3);
  });

  test("[R22] setbacks wider than the plot leave nothing (edge)", async () => {
    const c = await core();
    // 30 m wide: 16 + 16 > 30 → empty.
    expect(multiArea(c.setbackFootprint([[0, 0], [30, 0], [30, 40], [0, 40]], [16, 16, 16, 16]))).toBe(0);
  });

  test("[R22] footprint stays inside the plot and at least d_i from every edge (property)", async () => {
    const c = await core();
    const combos = [[1, 1, 1, 1, 1, 1], [6, 2, 3, 2, 3, 2], [0, 4, 0, 4, 0, 4], [2.5, 6, 6, 1, 1, 6], [8, 8, 8, 8, 8, 8]];
    let prevArea = Infinity;
    for (const d of combos) {
      const fp = c.setbackFootprint(L, d);
      const a = multiArea(fp);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1200);
      for (const v of verts(fp)) {
        for (let i = 0; i < L.length; i++) expect(segDist(v, L[i], L[(i + 1) % L.length]), `d=${d} edge ${i}`).toBeGreaterThanOrEqual(d[i] - 1e-6);
      }
    }
    for (const u of [0.5, 1, 2, 4, 7]) { const a = multiArea(c.setbackFootprint(L, Array(6).fill(u))); expect(a).toBeLessThan(prevArea); prevArea = a; }
  });

  test("[R22] envelope footprint on the L-shape (high-rise, 6 m all round) = 384 m2", async () => {
    const c = await core();
    // L on a 12 m road: frontage 40 ≥ 12 and ROW 12 ≥ 10 → high-rise allowed (mr33.txt:63-64) → 6 m on every edge (mr33.txt:76-77);
    // road setback 12/10 = 1.2 < 6. Inset: [6,34]×[6,14] = 28 × 8 = 224, plus [6,14]×[14,34] = 8 × 20 = 160 → 384.
    const env = c.computeEnvelope(ctx({ plot: L, roadRowM: 12 }));
    // CORRECTED (tests-05): the reflex-corner sliver at 6 m is 6² − π·6²/4 = 7.726 m² → 384 + 7.726 = 391.726.
    expect(multiArea(env.footprint)).toBeCloseTo(391.726, 0);
    expect(floor(env, 1)?.area).toBeCloseTo(391.726, 0);
    // Level 12 top = 36 m: height plane needs d ≥ 36/2 − 12 = 6 → still 384. Level 13 top 39: d ≥ 7.5 → 28 × 6.5 + 160 = 342.
    // + the 7.726 m² reflex-corner sliver (the height plane cuts the road side, far from the corner at (20,20)).
    expect(floor(env, 12)?.area).toBeCloseTo(391.726, 0);
    expect(floor(env, 13)?.area).toBeCloseTo(349.726, 0);
  });
});

describe("envelope: height plane on a 10 m and a 30 m road (40 × 60 m plot, condo, f2f 3.0 m)", () => {
  test("[R17] 10 m road: full 1,344 m2 floors to level 10, 1,330 at level 11, 952 at level 20, last level 42", async () => {
    const c = await core();
    // High-rise allowed (40 ≥ 12, W = 10 ≥ 10): footprint [6,34]×[6,54] = 28 × 48 = 1,344.
    // Level n top = 3n; MR55 ข้อ 44: need d ≥ 3n/2 − 10. n ≤ 10 → ≤ 5 < 6 → 1,344.
    // n = 11: d ≥ 6.5 → 28 × (54 − 6.5) = 1,330. n = 20: d ≥ 20 → 28 × 34 = 952.
    // n = 42: d ≥ 53 → 28 × 1 = 28; n = 43: d ≥ 54.5 > 54 → empty. Max height 42 × 3 = 126 m.
    const env = c.computeEnvelope(ctx({ roadRowM: 10 }));
    expect(floor(env, 1)?.area).toBeCloseTo(1344, 1);
    expect(floor(env, 10)?.area).toBeCloseTo(1344, 1);
    expect(floor(env, 11)?.area).toBeCloseTo(1330, 1);
    expect(floor(env, 20)?.area).toBeCloseTo(952, 1);
    expect(floor(env, 42)?.area).toBeCloseTo(28, 1);
    expect(env.floors.length).toBe(42);
    expect(env.maxHeightM).toBeCloseTo(126, 6);
  });

  test("[R17] 30 m road: full floors to level 24, 1,302 at level 25, last level 55 (165 m)", async () => {
    const c = await core();
    // Road setback max(6 high-rise, 2 for W > 20) = 6. Need d ≥ 3n/2 − 30.
    // n = 24: 6 → 1,344. n = 25: 7.5 → 28 × 46.5 = 1,302. n = 55: 52.5 → 28 × 1.5 = 42. n = 56: 54 → 0 (dropped).
    const env = c.computeEnvelope(ctx({ roadRowM: 30 }));
    expect(floor(env, 24)?.area).toBeCloseTo(1344, 1);
    expect(floor(env, 25)?.area).toBeCloseTo(1302, 1);
    expect(floor(env, 55)?.area).toBeCloseTo(42, 1);
    expect(env.floors.length).toBe(55);
    expect(env.maxHeightM).toBeCloseTo(165, 6);
  });

  test("[R17] every floor vertex satisfies top <= 2 × (W + distance to the road edge) (property)", async () => {
    const c = await core();
    for (const W of [10, 12, 16, 30]) for (const plot of [RECT, L]) {
      const env = c.computeEnvelope(ctx({ plot, roadRowM: W }));
      expect(env.floors.length).toBeGreaterThan(0);
      for (const f of env.floors) for (const v of verts(f.polygon)) {
        const d = segDist(v, plot[0], plot[1]);
        expect(f.z + 3.0, `W=${W} level ${f.level}`).toBeLessThanOrEqual(2 * (W + d) + 1e-6);
      }
    }
  });
});

describe("envelope: floors add up (R23)", () => {
  test("[R23] 10 m road: Σ floors = 35,168 m2 geometric; allowed GFA = FAR 7 × 2,400 = 16,800", async () => {
    const c = await core();
    // Σ = 10 × 1,344 + Σ_{n=11..42} 28 × (64 − 1.5n) = 13,440 + 28 × (32 × 64 − 1.5 × 848) = 13,440 + 28 × 776 = 35,168.
    // maxGfa = min(7 × 2,400 = 16,800 (G56 ข้อ 20), 35,168, condo tier unlimited (station 200 ≤ 500 m), 10 × 2,400 (MR33 ข้อ 5)) = 16,800.
    const env = c.computeEnvelope(ctx({ roadRowM: 10 }));
    expect(env.geomGfaM2).toBeCloseTo(35_168, 0);
    expect(env.maxGfaM2).toBeCloseTo(16_800, 3);
    expect(env.binding).toContain("far");
  });

  test("[R23] 30 m road: Σ floors = 53,088 m2", async () => {
    const c = await core();
    // 24 × 1,344 + 28 × Σ_{n=25..55}(84 − 1.5n) = 32,256 + 28 × (31 × 84 − 1.5 × 1,240) = 32,256 + 20,832 = 53,088.
    const env = c.computeEnvelope(ctx({ roadRowM: 30 }));
    expect(env.geomGfaM2).toBeCloseTo(53_088, 0);
    expect(env.maxGfaM2).toBeCloseTo(16_800, 3);
  });

  test("[R23] condo tier caps allowed GFA at 10,000 on a 16 m road with no station (edge)", async () => {
    const c = await core();
    // G56 ข้อ 20(9)(ก): ROW 16 and no platform → condo ≤ 10,000 m2 (zoning.md:132-134). FAR alone would give 16,800.
    const env = c.computeEnvelope(ctx({ roadRowM: 16, stationDistanceM: null }));
    expect(env.maxGfaM2).toBeCloseTo(10_000, 3);
    expect(env.binding).toContain("condo-tier");
    // With a platform 200 m away the condo tier no longer binds → back to FAR: 16,800.
    expect(c.computeEnvelope(ctx({ roadRowM: 16, stationDistanceM: 200 })).maxGfaM2).toBeCloseTo(16_800, 3);
  });

  test("[R23] Σ floor areas = geomGfaM2, each area matches its polygon, levels step by f2f (property)", async () => {
    const c = await core();
    for (const [plot, W, f2f] of [[RECT, 10, 3.0], [RECT, 30, 3.0], [L, 12, 3.0], [TRI, 10, 3.6], [RECT, 8, 3.0]] as [Ring, number, number][]) {
      const env = c.computeEnvelope(ctx({ plot, roadRowM: W, floorToFloorM: f2f }));
      const sum = env.floors.reduce((s, f) => s + f.area, 0);
      expect(env.geomGfaM2).toBeCloseTo(sum, 3);
      expect(env.maxGfaM2).toBeLessThanOrEqual(env.geomGfaM2 + 1e-6);
      env.floors.forEach((f, i) => {
        expect(f.level).toBe(i + 1);
        expect(f.z).toBeCloseTo(i * f2f, 6);
        expect(f.area).toBeCloseTo(multiArea(f.polygon), 1);
        expect(f.area).toBeGreaterThan(0.5);
        for (const v of verts(f.polygon)) expect(pointInRing(v, plot) || plot.some((_, k) => segDist(v, plot[k], plot[(k + 1) % plot.length]) < 1e-6)).toBe(true);
        if (i > 0) expect(f.area).toBeLessThanOrEqual(env.floors[i - 1].area + 1e-6);
      });
      if (env.floors.length) expect(env.maxHeightM).toBeCloseTo(env.floors.length * f2f, 6);
    }
  });
});

describe("high-rise gate in the envelope (R16)", () => {
  test("[R16] 8 m road fails the gate: capped at 7 floors (21 m < 23), 3 m sides, GFA just under 10,000", async () => {
    const c = await core();
    // ROW 8 < 10 → no high-rise (mr33.txt:63-64). Top < 23 m with 3.0 m floors → 7 floors, top 21 m.
    // 9 < 21 < 23 → sides 3 m (mr55.txt:449). Road: tall building, W < 10 → 6 − 8/2 = 2 m (mr55.txt:365-366).
    // Ground: [3,37]×[2,57] = 34 × 55 = 1,870. Level 7 top 21: plane needs d ≥ 21/2 − 8 = 2.5 → 34 × 54.5 = 1,853.
    // Σ = 6 × 1,870 + 1,853 = 13,073 ≥ 10,000 → capped below 10,000 (not extra-large, mr33.txt:14-16).
    const env = c.computeEnvelope(ctx({ roadRowM: 8 }));
    expect(env.floors.length).toBe(7);
    expect(env.maxHeightM).toBeCloseTo(21, 6);
    expect(env.maxHeightM).toBeLessThan(23);
    expect(floor(env, 1)?.area).toBeCloseTo(1870, 1);
    expect(floor(env, 7)?.area).toBeCloseTo(1853, 1);
    expect(env.geomGfaM2).toBeCloseTo(13_073, 0);
    expect(env.maxGfaM2).toBeLessThan(10_000);
    expect(env.maxGfaM2).toBeGreaterThanOrEqual(9_900);
    expect(env.binding).toContain("highrise-gate");
  });

  test("[R16] 10 m road passes: 6 m from every boundary (MR33 ข้อ 4), not the 1 m road setback", async () => {
    const c = await core();
    // Footprint [6,34]×[6,54] = 28 × 48 = 1,344. Without MR33 ข้อ 4 (1 m road, 3 m sides) it would be 34 × 56 = 1,904; it must not be.
    const env = c.computeEnvelope(ctx({ roadRowM: 10 }));
    expect(multiArea(env.footprint)).toBeCloseTo(1344, 1);
    expect(env.maxHeightM).toBeGreaterThanOrEqual(23);
    for (const v of verts(env.footprint)) for (let i = 0; i < 4; i++) expect(segDist(v, RECT[i], RECT[(i + 1) % 4])).toBeGreaterThanOrEqual(6 - 1e-6);
  });

  test("[R16] 11 m frontage on a wide road fails the gate (edge)", async () => {
    const c = await core();
    // 11 × 60 plot, road on the 11 m edge, ROW 30: frontage 11 < 12 → capped below 23 m.
    const env = c.computeEnvelope(ctx({ plot: [[0, 0], [11, 0], [11, 60], [0, 60]], roadRowM: 30 }));
    expect(env.maxHeightM).toBeLessThan(23);
    expect(env.maxGfaM2).toBeLessThan(10_000);
    expect(env.binding).toContain("highrise-gate");
  });
});

describe("infeasible plots (R29)", () => {
  test("[R29] 4 m wide strip: 2 m side setbacks leave no footprint, no designs", async () => {
    const c = await core();
    // 4 × 10 = 40 m2 (valid), road on the 4 m edge. Side walls with openings need ≥ 2 m each (mr55.txt:448) → 4 − 2 − 2 = 0 width.
    const k = ctx({ plot: [[0, 0], [4, 0], [4, 10], [0, 10]], roadRowM: 10 });
    const env = c.computeEnvelope(k);
    expect(env.floors).toEqual([]);
    expect(env.maxGfaM2).toBe(0);
    expect(env.binding).toContain("side-setback");
    expect(c.generateDesigns(k, env)).toEqual([]);
  });

  test("[R29] thin triangle (4 m base, 30 m deep) is infeasible too (edge)", async () => {
    const c = await core();
    // Area ½ × 4 × 30 = 60 m2. Each slanted side needs 2 m; their inward offsets cross at the base already
    // (4 − 2 × 2 / cos(3.8°) < 0), so nothing is left whatever the road setback is.
    const k = ctx({ plot: [[0, 0], [4, 0], [2, 30]], roadRowM: 10 });
    const env = c.computeEnvelope(k);
    expect(env.floors.length).toBe(0);
    expect(env.maxGfaM2).toBe(0);
    expect(env.binding.length).toBeGreaterThan(0);
    expect(c.generateDesigns(k, env)).toEqual([]);
  });
});
