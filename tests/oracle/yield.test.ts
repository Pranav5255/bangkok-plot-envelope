// R49 oracles: units and sellable area per design, from labelled assumptions passed in as parameters.
// Formula (requirement R49, brief/requirements.json; decision D-10, app/DECISIONS.md; competitor practice:
// "Sales-area efficiency (NSA/GFA)", brief/research/competition.md:43, 66, 144):
//   NSA = GFA × efficiency;  units = floor(NSA / average unit size)   (a part-unit cannot be sold)
// Efficiency and unit size are assumptions, not sourced facts, so every oracle here is plain arithmetic on
// the inputs; no default value is tested.
import { describe, test, expect } from "vitest";
import { core, type Core, type Ring, type SiteContext } from "./_core";

type Assumptions = { efficiency: number; avgUnitM2: number };
type Core03 = Core & { designYield(gfaM2: number, a: Assumptions): { nsaM2: number; units: number } };
const c03 = async () => (await core()) as Core03;

describe("designYield", () => {
  test("[R49] 13,440 m² GFA at 70% and 35 m² units → 9,408 m² NSA, 268 units", async () => {
    const c = await c03();
    // NSA = 13,440 × 0.70 = 9,408. Units = floor(9,408 / 35) = floor(268.8) = 268.
    const y = c.designYield(13_440, { efficiency: 0.7, avgUnitM2: 35 });
    expect(y.nsaM2).toBeCloseTo(9_408, 6);
    expect(y.units).toBe(268);
  });

  test("[R49] 10,000 m² at 75% and 30 m² → 7,500 m² NSA, exactly 250 units", async () => {
    const c = await c03();
    // NSA = 10,000 × 0.75 = 7,500. Units = 7,500 / 30 = 250 (exact, no rounding).
    const y = c.designYield(10_000, { efficiency: 0.75, avgUnitM2: 30 });
    expect(y.nsaM2).toBeCloseTo(7_500, 6);
    expect(y.units).toBe(250);
  });

  test("[R49] edge: 10,000 m² at 57% and 30 m² is 190 units, not 189 (float error)", async () => {
    const c = await c03();
    // NSA = 10,000 × 0.57 = 5,700 exactly, so units = 5,700 / 30 = 190.
    // In IEEE doubles 10000 * 0.57 = 5699.999999999999, and a naive Math.floor gives 189.
    const y = c.designYield(10_000, { efficiency: 0.57, avgUnitM2: 30 });
    expect(y.nsaM2).toBeCloseTo(5_700, 6);
    expect(y.units).toBe(190);
  });

  test("[R49] edge: zero GFA gives zero; impossible assumptions throw", async () => {
    const c = await c03();
    // 0 × 0.8 = 0 → 0 units.
    expect(c.designYield(0, { efficiency: 0.8, avgUnitM2: 40 })).toEqual({ nsaM2: 0, units: 0 });
    // Efficiency is a share of GFA (0..1); a unit size must be positive (CONTRACT.md "Additions (tests-03)").
    expect(() => c.designYield(1_000, { efficiency: 1.2, avgUnitM2: 40 })).toThrow(RangeError);
    expect(() => c.designYield(1_000, { efficiency: -0.1, avgUnitM2: 40 })).toThrow(RangeError);
    expect(() => c.designYield(1_000, { efficiency: 0.8, avgUnitM2: 0 })).toThrow(RangeError);
  });

  test("[R49] NSA never exceeds GFA, units × size never exceed NSA, and one more unit would (property)", async () => {
    const c = await c03();
    for (const g of [0, 450, 1_344, 9_999, 13_440, 25_200]) for (const e of [0, 0.55, 0.57, 0.7, 0.85, 1]) for (const a of [22, 30, 35, 47.5, 80]) {
      const y = c.designYield(g, { efficiency: e, avgUnitM2: a });
      const nsa = (g * Math.round(e * 100)) / 100;       // exact NSA in hundredths
      expect(y.nsaM2, `${g} ${e} ${a}`).toBeCloseTo(nsa, 6);
      expect(y.nsaM2).toBeLessThanOrEqual(g + 1e-6);
      expect(Number.isInteger(y.units)).toBe(true);
      expect(y.units * a).toBeLessThanOrEqual(nsa + 1e-6);
      expect((y.units + 1) * a).toBeGreaterThan(nsa + 1e-6);
    }
  });
});

describe("designs use the assumptions (R49)", () => {
  const RECT: Ring = [[0, 0], [40, 0], [40, 60], [0, 60]]; // 2,400 m², road on edge 0
  const ctx = (assumptions: Assumptions): SiteContext & { assumptions: Assumptions } =>
    ({ plot: RECT, roadEdge: 0, roadRowM: 16, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, floorToFloorM: 3.0, assumptions });

  test("[R49] each condo design's NSA and units follow GFA × efficiency ÷ unit size", async () => {
    const c = await c03();
    for (const a of [{ efficiency: 0.8, avgUnitM2: 40 }, { efficiency: 0.6, avgUnitM2: 28 }]) {
      const x = ctx(a);
      const designs = c.generateDesigns(x, c.computeEnvelope(x)) as (ReturnType<Core["generateDesigns"]>[number] & { nsaM2: number })[];
      expect(designs.length).toBeGreaterThanOrEqual(2);
      for (const d of designs) {
        // e.g. GFA 12,000 at 80% → NSA 9,600 → floor(9,600 / 40) = 240 units.
        const nsa = d.gfa * a.efficiency;
        expect(d.nsaM2, `${d.id} nsa`).toBeCloseTo(nsa, 3);
        expect(d.units, `${d.id} units`).toBe(Math.floor(nsa / a.avgUnitM2 + 1e-9));
      }
    }
  });
});
