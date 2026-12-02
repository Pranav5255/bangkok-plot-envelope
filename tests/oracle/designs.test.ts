// Checklist and reconciliation oracles on a hand-built design. Sources:
//   G56 ข้อ 20 พ.3 FAR 7 / OSR 4.5% (zoning.md:76), permeable ≥ 50% of open space (zoning.md:194), condo tier ข้อ 20(9) (zoning.md:131-134)
//   MR55 ข้อ 22 floor-to-floor 2.60 m dwelling / 3.00 m office (mr55.txt:185-189); ข้อ 33 open space (mr55.txt:286-291); ข้อ 44 (mr55.txt:382-383)
//   MR33 ข้อ 2 gate (mr33.txt:62-64), ข้อ 4 6 m (mr33.txt:76-77); BKK ข้อ 52 (building_control.md:272-276)
//   BKK ข้อ 84(16) parking 1 per 120 m2 for large buildings (building_control.md:305, 320-324)
//   EIA notification 2566 ลำดับ 31: ≥ 80 units or ≥ 4,000 m2 (building_control.md:334, 339)
import { describe, test, expect } from "vitest";
import { core, multiArea, type Ring, type SiteContext, type Design, type Check } from "./_core";

const RECT: Ring = [[0, 0], [40, 0], [40, 60], [0, 60]]; // 2,400 m2, road on edge 0
const ctx = (o: Partial<SiteContext> = {}): SiteContext => ({ plot: RECT, roadEdge: 0, roadRowM: 10, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, floorToFloorM: 3.0, ...o });
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function design(o: { n: number; f2f?: number; fp?: Ring; units?: number; parking?: number; permeable?: number }): Design {
  const f2f = o.f2f ?? 3.0, fp = o.fp ?? box(6, 6, 34, 54), a = multiArea([fp]);
  const floors = Array.from({ length: o.n }, (_, i) => ({ level: i + 1, z: i * f2f, h: f2f, polygon: [fp], area: a, use: "residential" }));
  return { id: "hand", name: "hand", floors, gfa: a * o.n, footprintArea: a, heightM: o.n * f2f, units: o.units ?? 100, parking: o.parking ?? 112, permeableM2: o.permeable ?? 600, floorToFloorM: f2f };
}
const byId = (cs: Check[]) => Object.fromEntries(cs.map((x) => [x.id, x]));

describe("pass/fail checklist (R27)", () => {
  test("[R27] a 10-floor 28 × 48 m condo on the 40 × 60 plot passes every check; EIA is a flag", async () => {
    const c = await core();
    // GFA = 10 × 1,344 = 13,440. FAR = 13,440 / 2,400 = 5.6 ≤ 7 → pass.
    // Open space = 2,400 − 1,344 = 1,056 ≥ OSR 4.5% × 13,440 = 604.8 → pass; permeable 600 ≥ 50% × 1,056 = 528 → pass.
    // BC open space: max(0.3 × 1,344 = 403.2, 0.3 × 2,400 = 720) = 720 ≤ 1,056 → pass.
    // Top 30 m at d = 6: 2 × (10 + 6) = 32 ≥ 30 → pass. High-rise (30 ≥ 23): frontage 40 ≥ 12, ROW 10 ≥ 10 → pass; 6 m all round → pass.
    // Condo 13,440 > 10,000 with station 200 ≤ 500 → pass. f2f 3.0 ≥ 2.60 → pass.
    // Parking: large building → ceil(13,440 / 120) = 112 (≥ 100 units) → 112 provided → pass. EIA: 100 units ≥ 80 → "flag".
    const cs = byId(c.checkDesign(ctx(), design({ n: 10 })));
    for (const id of ["far", "osr", "permeable", "open-space-bc", "road-setback", "side-setback", "height-plane", "highrise-gate", "condo-tier", "floor-height", "parking"]) {
      expect(cs[id], id).toBeDefined();
      expect(cs[id].pass, id).toBe(true);
    }
    expect(cs["eia"].pass).toBe("flag");
  });

  test("[R27] 13 floors break FAR (7.28 > 7), the height plane (39 > 32) and parking (146 needed)", async () => {
    const c = await core();
    // GFA 13 × 1,344 = 17,472 → FAR 7.28. Top 39 m at d = 6 → limit 32. Parking ceil(17,472 / 120) = 146 > 112.
    const cs = byId(c.checkDesign(ctx(), design({ n: 13 })));
    expect(cs["far"].pass).toBe(false);
    expect(cs["height-plane"].pass).toBe(false);
    expect(cs["parking"].pass).toBe(false);
    expect(cs["floor-height"].pass).toBe(true);
  });

  test("[R27] single failures: 111 spaces, no permeable ground, 2.50 m floors, no station for a 13,440 m2 condo", async () => {
    const c = await core();
    expect(byId(c.checkDesign(ctx(), design({ n: 10, parking: 111 })))["parking"].pass).toBe(false);   // 111 < 112
    expect(byId(c.checkDesign(ctx(), design({ n: 10, permeable: 0 })))["permeable"].pass).toBe(false);
    // 2.50 < 2.60 (mr55.txt:187, dwelling rooms).
    expect(byId(c.checkDesign(ctx(), design({ n: 10, f2f: 2.5 })))["floor-height"].pass).toBe(false);
    // 13,440 > 10,000, ROW 10 < 30 and no platform → condo tier fails (G56 ข้อ 20(9)(ข)).
    expect(byId(c.checkDesign(ctx({ stationDistanceM: null }), design({ n: 10 })))["condo-tier"].pass).toBe(false);
  });

  test("[R27] low 3-floor block covering 36 × 56 m: BC open space fails, OSR passes; office passes both (edge)", async () => {
    const c = await core();
    // Footprint [2,38]×[2,58] = 2,016; open = 384. BC (residential): 0.3 × 2,400 = 720 > 384 → fail.
    // OSR: 4.5% × (3 × 2,016 = 6,048) = 272.16 ≤ 384 → pass.
    const d = design({ n: 3, fp: box(2, 2, 38, 58), units: 40, parking: 51, permeable: 384 });
    const cs = byId(c.checkDesign(ctx(), d));
    expect(cs["open-space-bc"].pass).toBe(false);
    expect(cs["osr"].pass).toBe(true);
    // As an office: BC 10% → max(0.1 × 2,016, 0.1 × 2,400) = 240 ≤ 384 → pass; no condo-tier check at all.
    const co = byId(c.checkDesign(ctx({ type: "office", floorToFloorM: 3.6 }), { ...d, floorToFloorM: 3.6, floors: d.floors.map((f, i) => ({ ...f, z: i * 3.6, h: 3.6 })), heightM: 10.8, parking: 101 }));
    expect(co["open-space-bc"].pass).toBe(true);
    expect(co["condo-tier"]).toBeUndefined();
    expect(co["floor-height"].pass).toBe(true); // 3.6 ≥ 3.00 (mr55.txt:188)
  });

  test("[R27] EIA: 79 units and 3,999 m2 is not flagged; 80 units is (edge)", async () => {
    const c = await core();
    // 2 floors of 1,999.5 m2 = 3,999 m2 < 4,000 and 79 < 80 → no EIA (pass true). EIA ลำดับ 31, building_control.md:334.
    const small = design({ n: 2, fp: box(0.25, 3, 39.75, 53.6215), units: 79, parking: 34, permeable: 400 });
    expect(small.gfa).toBeLessThan(4000);
    expect(byId(c.checkDesign(ctx(), small))["eia"].pass).toBe(true);
    expect(byId(c.checkDesign(ctx(), { ...small, units: 80 }))["eia"].pass).toBe("flag");
  });

  test("[R27] every check carries a source and a required/actual value (property)", async () => {
    const c = await core();
    for (const d of [design({ n: 10 }), design({ n: 13 }), design({ n: 3, fp: box(2, 2, 38, 58) })]) {
      for (const k of c.checkDesign(ctx(), d)) {
        expect(k.source, k.id).toBeTruthy();
        expect(k.required, k.id).not.toBeUndefined();
        expect(k.actual, k.id).not.toBeUndefined();
        expect([true, false, "flag"]).toContain(k.pass);
      }
    }
  });
});

describe("floor areas add up (R28)", () => {
  test("[R28] the hand design: FAR actual = 13,440 / 2,400 = 5.6; open space actual = 2,400 − 1,344 = 1,056", async () => {
    const c = await core();
    const cs = byId(c.checkDesign(ctx(), design({ n: 10 })));
    expect(Number(cs["far"].actual)).toBeCloseTo(5.6, 3);
    expect(Number(cs["far"].required)).toBeCloseTo(7, 6);
    expect(Number(cs["osr"].actual)).toBeCloseTo(1056, 1);
  });

  test("[R28] generated designs: GFA = Σ floors, footprint = ground floor, all fit the envelope", async () => {
    const c = await core();
    for (const W of [10, 30]) {
      const k = ctx({ roadRowM: W });
      const env = c.computeEnvelope(k);
      const ds = c.generateDesigns(k, env);
      expect(ds.length).toBeGreaterThanOrEqual(2);
      expect(new Set(ds.map((d) => d.id)).size).toBe(ds.length);
      for (const d of ds) {
        const sum = d.floors.reduce((s, f) => s + f.area, 0);
        expect(d.gfa).toBeCloseTo(sum, 1);
        d.floors.forEach((f) => expect(f.area).toBeCloseTo(multiArea(f.polygon), 0));
        expect(d.footprintArea).toBeCloseTo(multiArea(d.floors[0].polygon), 0);
        expect(d.gfa).toBeLessThanOrEqual(env.maxGfaM2 + 0.5);
        expect(d.gfa).toBeGreaterThan(0.3 * env.maxGfaM2); // a real design, not a token box
        const cs = byId(c.checkDesign(k, d));
        expect(Number(cs["far"].actual)).toBeCloseTo(d.gfa / 2400, 2);
        for (const x of Object.values(cs)) if (x.pass !== "flag") expect(x.pass, `${d.id} ${x.id}`).toBe(true);
      }
    }
  });
});

describe("rules listed for the plot (R09, R21)", () => {
  test("[R21] every rule has an instrument, article, URL and a value", async () => {
    const c = await core();
    const rules = c.applicableRules(ctx());
    expect(rules.length).toBeGreaterThanOrEqual(8);
    for (const r of rules) {
      expect(r.source.instrument, r.id).toBeTruthy();
      expect(r.source.article, r.id).toBeTruthy();
      expect(r.source.url, r.id).toMatch(/^https?:\/\//);
      expect(r.value, r.id).not.toBeUndefined();
    }
    const far = rules.find((r) => r.id === "far");
    expect(Number(far?.value)).toBe(7);
  });

  test("[R09] condo vs office: open space 30 → 10, condo tier only for condos", async () => {
    const c = await core();
    const condo = Object.fromEntries(c.applicableRules(ctx()).map((r) => [r.id, r]));
    const office = Object.fromEntries(c.applicableRules(ctx({ type: "office", floorToFloorM: 3.6 })).map((r) => [r.id, r]));
    expect(condo["condo-tier"]).toBeDefined();
    expect(office["condo-tier"]).toBeUndefined();
    expect(Number(condo["open-space-bc"].value)).toBe(30);
    expect(Number(office["open-space-bc"].value)).toBe(10);
  });
});
