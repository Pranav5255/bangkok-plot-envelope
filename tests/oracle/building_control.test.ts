// Sources (extracted Thai text in /Users/froncort.ai/school/gm-hiring/brief/research/sources/, checked line by line):
//   MR55 = กฎกระทรวง ฉบับที่ 55 (2543) as amended, https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf  → sources/mr55.txt
//   MR33 = กฎกระทรวง ฉบับที่ 33 (2535) as amended, https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf  → sources/mr33.txt
//   BKK  = ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544, https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf (transcribed in building_control.md)
import { describe, test, expect } from "vitest";
import { core } from "./_core";

const TALL = { storeys: 8, heightM: 24, floorAreaM2: 5000, isHouse: false };
const SMALL = { storeys: 2, heightM: 7, floorAreaM2: 200, isHouse: true };

describe("road setback (MR55 ข้อ 41, mr55.txt:361-370; BKK ข้อ 50, building_control.md:259)", () => {
  test("[R14] narrow roads: W < 6 → 3 m from the centreline; tall buildings W < 10 → 6 m from the centreline", async () => {
    const c = await core();
    // mr55.txt:361-362 "ความกว้างน้อยกว่า 6 เมตร ให้ร่นแนวอาคารห่างจากกึงกลาง... อย่างน้อย 3 เมตร".
    // From the road boundary: d = 3 − W/2. W = 4 → 3 − 2 = 1 m.
    expect(c.roadSetbackM(4, SMALL)).toBeCloseTo(1, 9);
    // mr55.txt:363-366 (1): tall building (> 2 storeys or > 8 m), W < 10 → 6 m from the centreline: 6 − W/2.
    // W = 4 → max(3 − 2, 6 − 2) = 4 m. W = 8 → 6 − 4 = 2 m.
    expect(c.roadSetbackM(4, TALL)).toBeCloseTo(4, 9);
    expect(c.roadSetbackM(8, TALL)).toBeCloseTo(2, 9);
  });

  test("[R14] 10 <= W <= 20 → W/10 from the boundary; W > 20 → 2 m", async () => {
    const c = await core();
    // mr55.txt:367-368 (2): "ตั้งแต่ 10 เมตรขึ้นไป แต่ไม่เกิน 20 เมตร ... 1 ใน 10 ของความกว้าง".
    // W = 10 → 1.0; W = 16 → 1.6; W = 20 → 2.0 (both ends inclusive).
    expect(c.roadSetbackM(10, TALL)).toBeCloseTo(1.0, 9);
    expect(c.roadSetbackM(16, TALL)).toBeCloseTo(1.6, 9);
    expect(c.roadSetbackM(20, TALL)).toBeCloseTo(2.0, 9);
    // mr55.txt:369-370 (3): "เกิน 20 เมตร ... อย่างน้อย 2 เมตร". W = 30 (Sukhumvit, zoning.md:216) → 2.
    expect(c.roadSetbackM(30, TALL)).toBeCloseTo(2, 9);
  });

  test("[R14] boundary inclusivity: W = 9.99 is the centreline tier (1.005 m); 8 m-high 2-storey is not 'tall' (edge)", async () => {
    const c = await core();
    // W = 9.99 < 10 → 6 − 9.99/2 = 1.005 m.
    expect(c.roadSetbackM(9.99, TALL)).toBeCloseTo(1.005, 9);
    // mr55.txt:363 "สูงเกินสองชั้นหรือเกิน 8 เมตร": exactly 2 storeys and 8.0 m is NOT in the list → W = 12 needs 0.
    expect(c.roadSetbackM(12, { storeys: 2, heightM: 8, floorAreaM2: 300, isHouse: false })).toBeCloseTo(0, 9);
    // 8.5 m is "เกิน 8 เมตร" → W/10 = 1.2.
    expect(c.roadSetbackM(12, { storeys: 2, heightM: 8.5, floorAreaM2: 300, isHouse: false })).toBeCloseTo(1.2, 9);
  });

  test("[R14] BKK ข้อ 50 low-rise house exemption (<= 3 storeys or <= 10 m, and <= 1,000 m2)", async () => {
    const c = await core();
    // building_control.md:259: houses ≤ 3 storeys or ≤ 10 m with area ≤ 1,000 m2 are exempt from the 6 m / W/10 / 2 m tier.
    // 3 storeys, 9.5 m, 800 m2 house on W = 12 → exempt → 0 (W ≥ 6, so the 3 m centreline rule does not apply).
    expect(c.roadSetbackM(12, { storeys: 3, heightM: 9.5, floorAreaM2: 800, isHouse: true })).toBeCloseTo(0, 9);
    // Same house at 1,200 m2 is not exempt → 12/10 = 1.2.
    expect(c.roadSetbackM(12, { storeys: 3, heightM: 9.5, floorAreaM2: 1200, isHouse: true })).toBeCloseTo(1.2, 9);
  });

  test("[R14] setback is never negative and is 0 or more for every width (property)", async () => {
    const c = await core();
    for (let w = 0; w <= 60; w += 0.5) for (const b of [TALL, SMALL]) {
      const d = c.roadSetbackM(w, b);
      expect(d, `W=${w}`).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(d)).toBe(true);
    }
  });
});

describe("side and rear setbacks (MR55 ข้อ 50, mr55.txt:446-450; MR33 ข้อ 4, mr33.txt:76-78)", () => {
  test("[R15] <= 9 m → 2 m; 9 < H < 23 → 3 m", async () => {
    const c = await core();
    // mr55.txt:448 (1) "ความสูงไม่เกิน 9 เมตร ... ไม่น้อยกว่า 2 เมตร"; mr55.txt:449-450 (2) "เกิน 9 เมตร แต่ไม่ถึง 23 เมตร ... 3 เมตร".
    expect(c.sideSetbackM(6)).toBe(2);
    expect(c.sideSetbackM(15)).toBe(3);
  });

  test("[R15] boundaries: 9.0 → 2; 9.01 → 3; 22.99 → 3; 23 → 6 (MR33) (edge)", async () => {
    const c = await core();
    expect(c.sideSetbackM(9)).toBe(2);        // "ไม่เกิน 9" includes 9
    expect(c.sideSetbackM(9.01)).toBe(3);
    expect(c.sideSetbackM(22.99)).toBe(3);    // "ไม่ถึง 23"
    expect(c.sideSetbackM(23)).toBe(6);       // high-rise from 23.00 m (mr33.txt:11), 6.00 m from all boundaries (mr33.txt:76-77)
  });

  test("[R15] setback never decreases as the building gets taller (property)", async () => {
    const c = await core();
    let prev = 0;
    for (let h = 0; h <= 200; h += 0.25) { const s = c.sideSetbackM(h); expect(s).toBeGreaterThanOrEqual(prev); prev = s; }
  });
});

describe("high-rise gate (MR33 ข้อ 2, mr33.txt:62-69)", () => {
  test("[R16] 12 m frontage on a 10 m road passes (inclusive); 11.99 m or a 9.99 m road fails", async () => {
    const c = await core();
    // mr33.txt:63-64: "ยาวไม่น้อยกว่า 12.00 เมตร ติดถนนสาธารณะที่มีเขตทางกว้างไม่น้อยกว่า 10.00 เมตร".
    expect(c.highRiseGate({ frontageM: 12, rowM: 10, gfaM2: 16_800 }).allowed).toBe(true);
    expect(c.highRiseGate({ frontageM: 11.99, rowM: 10, gfaM2: 16_800 }).allowed).toBe(false);
    const f = c.highRiseGate({ frontageM: 40, rowM: 9.99, gfaM2: 16_800 });
    expect(f.allowed).toBe(false);
    expect(f.reason.length).toBeGreaterThan(5);
  });

  test("[R16] above 30,000 m2 the road must be >= 18 m (edge)", async () => {
    const c = await core();
    // mr33.txt:62 "ไม่เกิน 30,000 ตารางเมตร" → 10 m road; mr33.txt:65-67 "มากกว่า 30,000" → 18.00 m road.
    expect(c.highRiseGate({ frontageM: 40, rowM: 16, gfaM2: 30_000 }).allowed).toBe(true);
    expect(c.highRiseGate({ frontageM: 40, rowM: 16, gfaM2: 30_001 }).allowed).toBe(false);
    expect(c.highRiseGate({ frontageM: 40, rowM: 18, gfaM2: 30_001 }).allowed).toBe(true);
  });
});

describe("height plane (MR55 ข้อ 44, mr55.txt:382-385)", () => {
  test("[R17] H <= 2 × (W + distance from the road edge): 10 m and 30 m roads", async () => {
    const c = await core();
    // mr55.txt:382-383: "ไม่เกินสองเท่าของระยะราบ วัดจากจุดนั้นไปตั้งฉากกับแนวเขตด้านตรงข้ามของถนน".
    // The far boundary is W beyond the plot's road edge, so H ≤ 2 (W + d).
    // W = 10, d = 6 → 2 × 16 = 32 m. W = 30, d = 0 → 60 m. W = 30, d = 20 → 100 m.
    expect(c.heightPlaneMaxM(6, 10)).toBeCloseTo(32, 9);
    expect(c.heightPlaneMaxM(0, 30)).toBeCloseTo(60, 9);
    expect(c.heightPlaneMaxM(20, 30)).toBeCloseTo(100, 9);
  });

  test("[R17] at the road edge of a 10 m road the limit is 20 m (edge); monotonic in distance (property)", async () => {
    const c = await core();
    expect(c.heightPlaneMaxM(0, 10)).toBeCloseTo(20, 9);
    let prev = -1;
    for (let d = 0; d < 100; d += 0.7) { const h = c.heightPlaneMaxM(d, 10); expect(h).toBeGreaterThan(prev); prev = h; }
  });
});

describe("building-control open space (MR55 ข้อ 33, mr55.txt:286-291; BKK ข้อ 52, building_control.md:258, 272-276)", () => {
  test("[R13] condo: 30% of the largest floor vs 30% of the land; the land binds", async () => {
    const c = await core();
    // mr55.txt:287-288 (1): residential ≥ 30/100 of the largest floor → 0.3 × 600 = 180.
    // BKK ข้อ 52(1): residential ≥ 30/100 of the land → 0.3 × 1,000 = 300. Stricter = 300 (DECISIONS D-6).
    const o = c.openSpaceRequired("condo", 1000, 600);
    expect(o.byFloorM2).toBeCloseTo(180, 9);
    expect(o.byLandM2).toBeCloseTo(300, 9);
    expect(o.requiredM2).toBeCloseTo(300, 9);
    expect(o.binding).toBe("BKK ข้อ 52");
  });

  test("[R13] office: 10% of each base; low-rise residential is 30%", async () => {
    const c = await core();
    // mr55.txt:289-290 (2): non-residential ≥ 10/100 → 0.1 × 600 = 60; BKK ข้อ 52(2): 0.1 × 1,000 = 100.
    expect(c.openSpaceRequired("office", 1000, 600)).toMatchObject({ byFloorM2: 60, byLandM2: 100, requiredM2: 100 });
    // Low-rise residential is "อาคารอยู่อาศัย" → (1): 0.3 × 400 = 120; 0.3 × 500 = 150.
    expect(c.openSpaceRequired("lowrise", 500, 400).requiredM2).toBeCloseTo(150, 9);
  });

  test("[R13] a cantilevered floor larger than the plot makes MR55 bind (edge)", async () => {
    const c = await core();
    // Largest floor 1,200 on a 1,000 m2 plot: 0.3 × 1,200 = 360 > 0.3 × 1,000 = 300 → MR55 ข้อ 33 binds.
    const o = c.openSpaceRequired("condo", 1000, 1200);
    expect(o.requiredM2).toBeCloseTo(360, 9);
    expect(o.binding).toBe("MR55 ข้อ 33");
  });

  test("[R13] required is always the max of the two bases (property)", async () => {
    const c = await core();
    for (const t of ["condo", "office", "lowrise"] as const) for (let p = 100; p < 5000; p += 613) for (let f = 50; f < 6000; f += 777) {
      const o = c.openSpaceRequired(t, p, f);
      expect(o.requiredM2).toBeCloseTo(Math.max(o.byFloorM2, o.byLandM2), 9);
    }
  });
});
