// R39 oracles: office size limits by road width in พ.3 (2556 plan).
// Source: G56 = กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556, ข้อ 20 (พ.3),
//   https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf
// The gazette is a scan with no text layer, so the rule is taken from the VERIFIED transcription table in
// brief/research/zoning.md §3c, row "Office (operating area)", column "พ.3 (20)" (zoning.md:142):
//   "5–10k: ROW≥16/500m; >10k: ROW≥30/500m"
// Notation (zoning.md:115): "ROW≥X" = "ตั้งอยู่ริมถนนสาธารณะที่มีขนาดเขตทางไม่น้อยกว่า X เมตร" (≥, inclusive);
//   "500m" = "ภายในระยะ ๕๐๐ เมตร จากบริเวณโดยรอบสถานีรถไฟฟ้าขนส่งมวลชน" (within, inclusive).
// The plan is a negative list (zoning.md:105): an office of 5,000 m² operating area or less is not restricted.
// The metric is operating area (พื้นที่ประกอบการ, ข้อ 4), not GFA (zoning.md:109, 250).
// Gap: the office clause of ข้อ 20 is not quoted verbatim in our sources, so these tests avoid the exact
// 5,000 / 10,000 m² area boundaries and test interior areas; road and station boundaries use the notation above.
import { describe, test, expect } from "vitest";
import { core, type Core, type Ring, type SiteContext } from "./_core";

type OfficeTier = { allowed: boolean; maxOperatingAreaM2: number };
type Core03 = Core & { officeTier(operatingAreaM2: number, rowM: number, stationDistanceM: number | null): OfficeTier };
const c03 = async () => (await core()) as Core03;

const RECT: Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
const ctx = (o: Partial<SiteContext> = {}): SiteContext => ({ plot: RECT, roadEdge: 0, roadRowM: 10, zoneCode: "พ.3-33", plan: "2556", type: "office", stationDistanceM: null, floorToFloorM: 3.6, ...o });

describe("office size by road width, พ.3 (G56 ข้อ 20)", () => {
  test("[R39] an office of 4,000 m² operating area is allowed on any road, even 6 m with no station", async () => {
    const c = await c03();
    // 4,000 ≤ 5,000: below every listed threshold, so not prohibited (negative list, zoning.md:105, 142).
    // Cap on ROW 6 m, no station: only the "≤ 5,000" tier is open → maxOperatingAreaM2 = 5,000.
    expect(c.officeTier(4_000, 6, null)).toEqual({ allowed: true, maxOperatingAreaM2: 5_000 });
  });

  test("[R39] 7,000 m² needs ROW >= 16 m or a platform within 500 m (ROW 16.0 and 500 m pass)", async () => {
    const c = await c03();
    // 5,000 < 7,000 ≤ 10,000 → tier "5–10k: ROW≥16/500m" (zoning.md:142).
    // ROW 16.0: "ไม่น้อยกว่า ๑๖ เมตร" → 16.0 ≥ 16 passes; cap becomes 10,000.
    expect(c.officeTier(7_000, 16, null)).toEqual({ allowed: true, maxOperatingAreaM2: 10_000 });
    // ROW 15.99 < 16, no station → only ≤ 5,000 open → 7,000 > 5,000 → prohibited.
    expect(c.officeTier(7_000, 15.99, null)).toEqual({ allowed: false, maxOperatingAreaM2: 5_000 });
    // ROW 12 but platform at exactly 500 m: "ภายในระยะ ๕๐๐ เมตร" → 500 ≤ 500 passes. The station also opens
    // the > 10k tier ("ROW≥30/500m"), so the cap is unlimited.
    expect(c.officeTier(7_000, 12, 500)).toEqual({ allowed: true, maxOperatingAreaM2: Infinity });
    // Platform at 500.5 m: outside → as if no station → ROW 12 < 16 → cap 5,000 → prohibited.
    expect(c.officeTier(7_000, 12, 500.5).allowed).toBe(false);
  });

  test("[R39] 12,000 m² needs ROW >= 30 m or a platform within 500 m; ROW 16 caps it at 10,000", async () => {
    const c = await c03();
    // 12,000 > 10,000 → tier ">10k: ROW≥30/500m" (zoning.md:142).
    // Sukhumvit at On Nut is ROW 30.0 (zoning.md:110, BMA ROAD registry) → 30.0 ≥ 30 passes → unlimited.
    expect(c.officeTier(12_000, 30, null)).toEqual({ allowed: true, maxOperatingAreaM2: Infinity });
    // ROW 29.9, no station: the 5–10k tier is open (29.9 ≥ 16), the > 10k tier is not → cap 10,000 → 12,000 prohibited.
    expect(c.officeTier(12_000, 29.9, null)).toEqual({ allowed: false, maxOperatingAreaM2: 10_000 });
    // ROW 8 with a platform 120 m away → within 500 m → unlimited.
    expect(c.officeTier(12_000, 8, 120)).toEqual({ allowed: true, maxOperatingAreaM2: Infinity });
  });

  test("[R39] allowed is exactly area <= cap; the cap never falls as ROW widens or the station gets closer (property)", async () => {
    const c = await c03();
    const rows = [6, 12, 15.99, 16, 20, 29.99, 30, 40];
    const stations = [null, 1_000, 500.5, 500, 100];   // ordered from farthest (none) to closest
    for (const row of rows) for (const st of stations) for (const a of [1_000, 4_000, 7_000, 9_000, 12_000, 50_000]) {
      const t = c.officeTier(a, row, st);
      expect(t.allowed, `${a} ${row} ${st}`).toBe(a <= t.maxOperatingAreaM2);
      expect([5_000, 10_000, Infinity], `${row} ${st}`).toContain(t.maxOperatingAreaM2);
    }
    for (const st of stations) for (let i = 1; i < rows.length; i++)
      expect(c.officeTier(1, rows[i], st).maxOperatingAreaM2).toBeGreaterThanOrEqual(c.officeTier(1, rows[i - 1], st).maxOperatingAreaM2);
    for (const row of rows) for (let i = 1; i < stations.length; i++)
      expect(c.officeTier(1, row, stations[i]).maxOperatingAreaM2).toBeGreaterThanOrEqual(c.officeTier(1, row, stations[i - 1]).maxOperatingAreaM2);
  });
});

describe("office rule in the rules list (R39)", () => {
  test("[R39] type=office lists office-tier with its cap and G56 ข้อ 20 as the source; condo does not", async () => {
    const c = await core();
    const rule = (o: Partial<SiteContext>) => c.applicableRules(ctx(o)).find((r) => r.id === "office-tier");
    // ROW 10, no station → only ≤ 5,000 m² operating area (zoning.md:142).
    const r10 = rule({ roadRowM: 10 });
    expect(r10).toBeDefined();
    expect(Number(r10!.value)).toBe(5_000);
    expect(r10!.source.article).toMatch(/ข้อ\s*(20|๒๐)/);
    expect(r10!.source.instrument).toMatch(/2556|๒๕๕๖/);
    expect(r10!.source.url).toMatch(/^https?:\/\//);
    // ROW 16 → 10,000. Platform 200 m away → unlimited (Infinity, CONTRACT.md "Additions (tests-03)").
    expect(Number(rule({ roadRowM: 16 })!.value)).toBe(10_000);
    expect(Number(rule({ roadRowM: 10, stationDistanceM: 200 })!.value)).toBe(Infinity);
    // The office rule is for offices only.
    expect(rule({ type: "condo", floorToFloorM: 3.0 })).toBeUndefined();
  });
});
