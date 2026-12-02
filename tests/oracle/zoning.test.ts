// Oracles for the city-plan layer (G56 = กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556,
// https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf). The gazette is a scan with no text layer in
// brief/research/sources/, so the cited lines are the transcriptions in brief/research/zoning.md, which were
// cross-checked against the official GIS (VERIFIED.md rows 8-9).
import { describe, test, expect } from "vitest";
import { core } from "./_core";

describe("zone rules from the gazette table", () => {
  test("[R11] พ.3-33 is FAR 7 and OSR 4.5%", async () => {
    const c = await core();
    // G56 ข้อ 20 (1)/(2): พ.3 FAR 7:1, OSR 4.5%. zoning.md:76. Confirmed by GIS point query, VERIFIED.md:13.
    const r = c.zoneRules("2556", "พ.3-33");
    expect(r).not.toBeNull();
    expect(r!.far).toBe(7);
    expect(r!.osrPct).toBe(4.5);
    expect(r!.zone).toBe("พ.3");
  });

  test("[R11] พ.3-16 uses the gazette 7 / 4.5, not the GIS error 8 / 4", async () => {
    const c = await core();
    // GIS56 OBJECTID 214 and 234 carry LUP_FAR 8 / LUP_OSR 4; G56 ข้อ 20 has no sub-zone override, so 7 / 4.5.
    // zoning.md:94-97, VERIFIED.md:14 (42 of 44 พ.3 polygons say 7 / 4.5).
    const r = c.zoneRules("2556", "พ.3-16");
    expect(r).not.toBeNull();
    expect(r!.far).toBe(7);
    expect(r!.osrPct).toBe(4.5);
  });

  test("[R11] ย.10-7 is FAR 8 and OSR 4%; an unknown code returns null", async () => {
    const c = await core();
    // G56 ข้อ 17: ย.10 FAR 8:1, OSR 4%. zoning.md:73. Unknown codes must not borrow another zone's numbers.
    const y = c.zoneRules("2556", "ย.10-7");
    expect(y?.far).toBe(8);
    expect(y?.osrPct).toBe(4);
    expect(c.zoneRules("2556", "ZZ.99-1")).toBeNull();
  });

  test("[R11] every พ.3 sub-zone resolves to the same gazette numbers (property)", async () => {
    const c = await core();
    // G56 sets FAR/OSR per zone category, not per sub-zone (zoning.md:60, 96-97).
    for (let n = 1; n <= 44; n++) {
      const r = c.zoneRules("2556", `พ.3-${n}`);
      expect(r, `พ.3-${n}`).not.toBeNull();
      expect([r!.far, r!.osrPct], `พ.3-${n}`).toEqual([7, 4.5]);
    }
  });

  test("[R38] the comparison zone ย.10 table is loaded (FAR 8, OSR 4%)", async () => {
    const c = await core();
    // G56 ข้อ 17, zoning.md:73.
    expect(c.zoneRules("2556", "ย.10-7")).toMatchObject({ far: 8, osrPct: 4 });
  });
});

describe("OSR and permeable ground", () => {
  test("[R12] พ.3 with 14,000 m2 built needs 630 m2 open space and 315 m2 permeable", async () => {
    const c = await core();
    const r = c.zoneRules("2556", "พ.3-33")!;
    // G56 ข้อ 4: OSR = open space / total floor area (zoning.md:188-190). min open = 4.5% × 14,000 = 630.
    // G56 zone clause: permeable planting ≥ 50% of the open space (zoning.md:194) → 0.5 × 630 = 315.
    // Worked example in zoning.md:196-199.
    const o = c.zoningOpenSpace(r, 14_000);
    expect(o.minOpenM2).toBeCloseTo(630, 6);
    expect(o.minPermeableM2).toBeCloseTo(315, 6);
  });

  test("[R12] OSR scales with the GFA actually designed: 2,500 m2 → 112.5 / 56.25; 0 → 0", async () => {
    const c = await core();
    const r = c.zoneRules("2556", "พ.3-33")!;
    // 4.5% × 2,500 = 112.5; 50% × 112.5 = 56.25 (zoning.md:189-191: "building less GFA requires less open space").
    expect(c.zoningOpenSpace(r, 2_500).minOpenM2).toBeCloseTo(112.5, 6);
    expect(c.zoningOpenSpace(r, 2_500).minPermeableM2).toBeCloseTo(56.25, 6);
    // Edge: nothing built → nothing required.
    expect(c.zoningOpenSpace(r, 0)).toEqual({ minOpenM2: 0, minPermeableM2: 0 });
  });

  test("[R12] ย.10 (OSR 4%) and linearity in GFA (property)", async () => {
    const c = await core();
    const y = c.zoneRules("2556", "ย.10-7")!;
    // 4% × 10,000 = 400 (G56 ข้อ 17, zoning.md:73).
    expect(c.zoningOpenSpace(y, 10_000).minOpenM2).toBeCloseTo(400, 6);
    const p = c.zoneRules("2556", "พ.3-33")!;
    for (const g of [1, 777, 5_000, 12_345.6]) {
      const a = c.zoningOpenSpace(p, g), b = c.zoningOpenSpace(p, 2 * g);
      expect(b.minOpenM2).toBeCloseTo(2 * a.minOpenM2, 6);
      expect(a.minPermeableM2).toBeCloseTo(a.minOpenM2 / 2, 6);
    }
  });
});

describe("condo size tier in พ.3 (G56 ข้อ 20(9), zoning.md:127, 131-134; inclusive thresholds zoning.md:249)", () => {
  test("[R18] up to 5,000 m2 is allowed on any road; 5,000.01 on a 15.99 m road with no station is not", async () => {
    const c = await core();
    // "อาคารอยู่อาศัยรวมที่มีพื้นที่อาคารรวมเกิน ๕,๐๐๐ ตารางเมตร" is prohibited → exactly 5,000 passes.
    expect(c.condoTier(5_000, 8, null).allowed).toBe(true);
    expect(c.condoTier(5_000.01, 15.99, null).allowed).toBe(false);
    expect(c.condoTier(5_000.01, 15.99, null).maxGfaM2).toBe(5_000);
  });

  test("[R18] 5,000-10,000 needs ROW >= 16 m or a platform within 500 m", async () => {
    const c = await core();
    // (ก): "ไม่เกิน ๑๐,๐๐๐ ... เขตทางไม่น้อยกว่า ๑๖ เมตร หรือ ... ภายในระยะ ๕๐๐ เมตร" → ROW 16.0 passes, 10,000 is in this tier.
    expect(c.condoTier(10_000, 16, null)).toEqual({ allowed: true, maxGfaM2: 10_000 });
    expect(c.condoTier(10_000.01, 16, null).allowed).toBe(false);
    expect(c.condoTier(8_000, 12, 500).allowed).toBe(true);   // station at exactly 500 m: "ภายในระยะ ๕๐๐ เมตร"
    expect(c.condoTier(8_000, 12, 500.5).allowed).toBe(false);
  });

  test("[R18] above 10,000 needs ROW >= 30 m or a platform within 500 m (ROW 30.0 passes)", async () => {
    const c = await core();
    // (ข): "เกิน ๑๐,๐๐๐ ... เขตทางไม่น้อยกว่า ๓๐ เมตร หรือ ... ภายในระยะ ๕๐๐ เมตร".
    // Sukhumvit at On Nut is ROW 30.0 in the BMA registry (zoning.md:216): exactly on the threshold.
    expect(c.condoTier(16_800, 30, null)).toEqual({ allowed: true, maxGfaM2: Infinity });
    expect(c.condoTier(16_800, 29.9, null).allowed).toBe(false);
    expect(c.condoTier(16_800, 29.9, null).maxGfaM2).toBe(10_000);
    expect(c.condoTier(16_800, 8, 120).allowed).toBe(true);
  });

  test("[R18] allowed is exactly gfa <= maxGfaM2 (property)", async () => {
    const c = await core();
    for (const row of [6, 15.99, 16, 29.99, 30, 40]) for (const st of [null, 100, 500, 501]) for (const g of [1_000, 5_000, 7_500, 10_000, 10_001, 50_000]) {
      const t = c.condoTier(g, row, st);
      expect(t.allowed, `${g} ${row} ${st}`).toBe(g <= t.maxGfaM2);
    }
  });
});

describe("zone code normalisation", () => {
  test("[R20] Thai digits normalise to Arabic: พ.๓-๓๓ → พ.3-33", async () => {
    const c = await core();
    // GIS56 stores LUP_SUBZON with Thai digits, e.g. 'พ.๓-๓๓' (zoning.md:236, 246).
    expect(c.normalizeZoneCode("พ.๓-๓๓")).toBe("พ.3-33");
    expect(c.normalizeZoneCode("ย.๑๐-๗")).toBe("ย.10-7");
  });

  test("[R20] whitespace is trimmed and already-normal codes are unchanged (edge)", async () => {
    const c = await core();
    expect(c.normalizeZoneCode("  พ.3-33 ")).toBe("พ.3-33");
    expect(c.normalizeZoneCode("พ.3-33")).toBe("พ.3-33");
  });

  test("[R20] all ten Thai digits map, idempotent, and both forms give the same rules (property)", async () => {
    const c = await core();
    // Thai digits ๐-๙ are U+0E50..U+0E59.
    expect(c.normalizeZoneCode("พ.๐๑๒๓๔๕๖๗๘๙")).toBe("พ.0123456789");
    for (const s of ["พ.๓-๓๑", "ย.๗-๒๐", "ส.-๑"]) expect(c.normalizeZoneCode(c.normalizeZoneCode(s))).toBe(c.normalizeZoneCode(s));
    expect(c.zoneRules("2556", "พ.๓-๓๓")).toEqual(c.zoneRules("2556", "พ.3-33"));
  });
});
