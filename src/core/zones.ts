// Zone rule tables, transcribed from the gazette (DECISIONS D-5). FAR and OSR are never read from the
// GIS attributes: the city GIS is wrong on 2 of 44 พ.3 polygons (พ.3-16 says 8 / 4; the gazette says 7 / 4.5).
// The GIS only supplies the zone code; the numbers come from here.
//
// 2556 plan: กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556 (G56). Each FAR/OSR is the "(๑)/(๒)"
// paragraph at the end of the zone clause cited on its row (brief/research/zoning.md §2).
// Every zone clause also requires permeable planting ground ≥ 50% of the open space ("ให้มีพื้นที่น้ำซึมผ่านได้
// เพื่อปลูกต้นไม้ไม่น้อยกว่าร้อยละห้าสิบของพื้นที่ว่าง", zoning.md §4 (b)).
//
// Colours approximate the plan-map legend named in the gazette (yellow, orange, brown, red, ...).

import type { Plan, ZoneRules } from "./types";

type Row = Omit<ZoneRules, "zone" | "permeablePctOfOpen">;

const YELLOW = "#f5e04a", ORANGE = "#f39a3c", BROWN = "#8c5a32", RED = "#e0312b", PURPLE = "#8e3c96",
  PLUM = "#c48a9e", WHITE_GREEN = "#dcefd2", GREEN = "#4f9d47", LIGHT_BROWN = "#c9a57a";

const LOW = { nameTh: "ที่อยู่อาศัยหนาแน่นน้อย", nameEn: "Low-density residential", colour: YELLOW };
const MID = { nameTh: "ที่อยู่อาศัยหนาแน่นปานกลาง", nameEn: "Medium-density residential", colour: ORANGE };
const HIGH = { nameTh: "ที่อยู่อาศัยหนาแน่นมาก", nameEn: "High-density residential", colour: BROWN };
const COM = { nameTh: "พาณิชยกรรม", nameEn: "Commercial", colour: RED };
const IND = { nameTh: "อุตสาหกรรม", nameEn: "Industrial", colour: PURPLE };
const WH = { nameTh: "คลังสินค้า", nameEn: "Warehousing", colour: PLUM };
const RCONS = { nameTh: "อนุรักษ์ชนบทและเกษตรกรรม", nameEn: "Rural and agricultural conservation", colour: WHITE_GREEN };
const RUR = { nameTh: "ชนบทและเกษตรกรรม", nameEn: "Rural and agricultural", colour: GREEN };
const HER = { nameTh: "อนุรักษ์เพื่อส่งเสริมเอกลักษณ์ศิลปวัฒนธรรมไทย", nameEn: "Thai cultural heritage conservation", colour: LIGHT_BROWN };

// G56 (2556, in force). ส. (government/institutional, ข้อ 33) sets no FAR or OSR, so it is deliberately absent:
// zoneRules returns null for it rather than inventing numbers.
const G56: Record<string, Row> = {
  "ย.1": { ...LOW, far: 1, osrPct: 40 },        // G56 ข้อ 8
  "ย.2": { ...LOW, far: 1.5, osrPct: 20 },      // G56 ข้อ 9
  "ย.3": { ...LOW, far: 2.5, osrPct: 12.5 },    // G56 ข้อ 10
  "ย.4": { ...LOW, far: 3, osrPct: 10 },        // G56 ข้อ 11
  "ย.5": { ...MID, far: 4, osrPct: 7.5 },       // G56 ข้อ 12
  "ย.6": { ...MID, far: 4.5, osrPct: 6.5 },     // G56 ข้อ 13
  "ย.7": { ...MID, far: 5, osrPct: 6 },         // G56 ข้อ 14
  "ย.8": { ...HIGH, far: 6, osrPct: 5 },        // G56 ข้อ 15
  "ย.9": { ...HIGH, far: 7, osrPct: 4.5 },      // G56 ข้อ 16
  "ย.10": { ...HIGH, far: 8, osrPct: 4 },       // G56 ข้อ 17
  "พ.1": { ...COM, far: 5, osrPct: 6 },         // G56 ข้อ 18
  "พ.2": { ...COM, far: 6, osrPct: 5 },         // G56 ข้อ 19
  "พ.3": { ...COM, far: 7, osrPct: 4.5 },       // G56 ข้อ 20 (no sub-zone override, so พ.3-16 is also 7 / 4.5)
  "พ.4": { ...COM, far: 8, osrPct: 4 },         // G56 ข้อ 21
  "พ.5": { ...COM, far: 10, osrPct: 3 },        // G56 ข้อ 22
  "อ.1": { ...IND, far: 2, osrPct: 15 },        // G56 ข้อ 23
  "อ.2": { ...IND, far: 1.5, osrPct: 20 },      // G56 ข้อ 24
  "อ.3": { ...WH, far: 1, osrPct: 40 },         // G56 ข้อ 25
  "ก.1": { ...RCONS, far: 0.5, osrPct: 100 },   // G56 ข้อ 26
  "ก.2": { ...RCONS, far: 1, osrPct: 40 },      // G56 ข้อ 27
  "ก.3": { ...RCONS, far: 0.5, osrPct: 100 },   // G56 ข้อ 28
  "ก.4": { ...RUR, far: 1, osrPct: 40 },        // G56 ข้อ 29
  "ก.5": { ...RUR, far: 1, osrPct: 40 },        // G56 ข้อ 30
  "ศ.1": { ...HER, far: 3, osrPct: 10 },        // G56 ข้อ 31
  "ศ.2": { ...HER, far: 4, osrPct: 7.5 },       // G56 ข้อ 32
};

// Draft 4th revision (NOT in force, D-4). It renumbers zones, so it is a separate table and never mixed with G56.
// Only codes whose numbers were verified are listed; any other draft code returns null (see DECISIONS D-5).
// The 50% permeable share is carried over from G56; the draft's own wording on it was not verified per zone.
const DRAFT: Record<string, Row> = {
  // zoning.md:47: draft พ.5-42 at 13.7110, 100.5950 = FAR 7, OSR 5.5% (GISD point query, cross-checked with GIS56 พ.3-33).
  "พ.5": { nameTh: "ที่ดินประเภทพาณิชยกรรม (ร่าง)", nameEn: "Commercial (draft)", colour: RED, far: 7, osrPct: 5.5 },
  // zoning.md:48: draft ย.15-6 at 13.7279, 100.5668 = FAR 8, OSR 5% (GISD point query).
  "ย.15": { nameTh: "ที่ดินประเภทที่อยู่อาศัย (ร่าง)", nameEn: "Residential (draft)", colour: BROWN, far: 8, osrPct: 5 },
  // zoning.md:49: draft ย.8 = FAR 4.5, OSR 8.5% (DRAFT ข้อ 13).
  "ย.8": { nameTh: "ที่ดินประเภทที่อยู่อาศัย (ร่าง)", nameEn: "Residential (draft)", colour: ORANGE, far: 4.5, osrPct: 8.5 },
};

const TABLES: Record<Plan, Record<string, Row>> = { "2556": G56, draft: DRAFT };

const THAI_ZERO = 0x0e50; // ๐ … ๙ are U+0E50 … U+0E59

/** Thai digits → Arabic digits, trimmed. */
export function normalizeZoneCode(code: string): string {
  return code.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - THAI_ZERO)).trim();
}

/** Category prefix of a sub-zone code: "พ.3-16" → "พ.3". */
export function zoneCategory(code: string): string {
  const n = normalizeZoneCode(code);
  const dash = n.indexOf("-");
  return (dash >= 0 ? n.slice(0, dash) : n).trim();
}

/** Gazette numbers for a zone code in the given plan; null if the code is unknown in that plan. */
export function zoneRules(plan: Plan, zoneCode: string): ZoneRules | null {
  const zone = zoneCategory(zoneCode);
  const table = Object.hasOwn(TABLES, plan) ? TABLES[plan] : undefined;
  // Own keys only: "constructor", "__proto__", "toString" are not zones.
  const row = table && Object.hasOwn(table, zone) ? table[zone] : undefined;
  if (!row) return null;
  return { zone, ...row, permeablePctOfOpen: 50 };
}
