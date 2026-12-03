// Building-control and city-plan helpers. Boundary inclusivity follows the Thai text:
// "ไม่น้อยกว่า" = ≥, "ไม่เกิน" = ≤, "เกิน" = >, "ไม่ถึง" = <, "ตั้งแต่ … ขึ้นไป" = ≥.
//
// Sources (text in brief/research/sources/ and brief/research/building_control.md):
//   MR55 = กฎกระทรวง ฉบับที่ 55 (2543) as amended  https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf
//   MR33 = กฎกระทรวง ฉบับที่ 33 (2535) as amended  https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf
//   BKK  = ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544  https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf
//   G56  = กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556  https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf

import type { BuildingType, LinkStatus, Plan, SiteContext, ZoneRules } from "./types";
import { zoneCategory } from "./zones";

export interface BuildingSize { storeys: number; heightM: number; floorAreaM2: number; isHouse: boolean }

/** Road right-of-way bounds the core accepts (DECISIONS D-A09). Bangkok public roads are about 4-80 m wide, and the tallest height plane is 2 × the distance to the far road boundary. */
export const MIN_ROW_M = 3;
export const MAX_ROW_M = 100;

/** High-rise threshold: 23.00 m (Building Control Act s.4; MR33). */
export const HIGH_RISE_M = 23;

/**
 * Top of the highest whole floor strictly below the 23 m high-rise line for a floor-to-floor height `f2fM`: 21 m at
 * 3.0 m, 21.6 m at 3.6 m. The mid-height envelope class and the low-rise cap (`lowrise-height`) stop here.
 */
export const lowRiseTopM = (f2fM: number): number => Math.floor((HIGH_RISE_M - 1e-9) / f2fM) * f2fM;

/** MR55 ข้อ 22 (mr55.txt:185-189): dwelling rooms 2.60 m, offices 3.00 m. */
export const minFloorHeightM = (t: BuildingType) => (t === "office" ? 3.0 : 2.6);

/** MR55 ข้อ 1: "large building" = total or any floor > 2,000 m², or height ≥ 15 m with area > 1,000 m². */
export function isLargeBuilding(b: { heightM: number; floorAreaM2: number }): boolean {
  return b.floorAreaM2 > 2000 || (b.heightM >= 15 && b.floorAreaM2 > 1000);
}

/**
 * Road setback, metres from the road boundary (= the plot's road edge).
 * MR55 ข้อ 41 (mr55.txt:361-370), repeated in BKK ข้อ 50:
 *   - any building on a road W < 6 m: ≥ 3 m from the centreline → 3 − W/2 from the boundary;
 *   - buildings > 2 storeys or > 8 m (BKK ข้อ 50 adds large buildings):
 *       W < 10: ≥ 6 m from the centreline → 6 − W/2;  10 ≤ W ≤ 20: W/10;  W > 20: 2 m.
 *   - BKK ข้อ 50 exempts houses ≤ 3 storeys or ≤ 10 m, with area ≤ 1,000 m², from that second tier.
 *     MR55 ข้อ 41 itself has no house exemption (brief/research/sources/mr55.txt:361-370, quoted in
 *     building_control.md:126-130); the exemption is BKK's (building_control.md:259), so it applies only through
 *     `isHouse`, and never to the condo, office or low-rise blocks this tool designs (all pass isHouse: false).
 * Centreline distances become max(0, c − W/2).
 */
export function roadSetbackM(rowM: number, b: BuildingSize): number {
  const w = Math.max(0, rowM);
  let d = 0;
  if (w < 6) d = Math.max(d, 3 - w / 2);
  const tall = b.storeys > 2 || b.heightM > 8 || isLargeBuilding(b);
  const houseExempt = b.isHouse && (b.storeys <= 3 || b.heightM <= 10) && b.floorAreaM2 <= 1000;
  if (tall && !houseExempt) {
    if (w < 10) d = Math.max(d, 6 - w / 2);
    else if (w <= 20) d = Math.max(d, w / 10);
    else d = Math.max(d, 2);
  }
  return Math.max(0, d);
}

/**
 * Side and rear setback for walls with openings (façades are assumed to have them, CONTRACT "Envelope semantics").
 * MR55 ข้อ 50 (mr55.txt:446-450): H ≤ 9 → 2 m; 9 < H < 23 → 3 m. MR33 ข้อ 4 (mr33.txt:76-78): H ≥ 23 → 6 m.
 */
export function sideSetbackM(heightM: number): number {
  if (heightM <= 9) return 2;
  if (heightM < HIGH_RISE_M) return 3;
  return 6;
}

/** BKK ข้อ 55: the 1 m all-round open space applies to buildings up to this height; above it, 2 m. */
export const BLANK_WALL_LOW_M = 15;

/**
 * Side and rear setback for a BLANK wall facing a neighbour (DECISIONS D-A10). A blank wall (ผนังทึบ, MR55 ข้อ 1 as
 * amended by MR68) has no windows, doors, vents or light openings; glass block is allowed only ≥ 1.80 m above the
 * floor and on ≤ 10% of the wall per floor per side.
 *   MR55 ข้อ 50 ¶2: a wall closer than ข้อ 50(1)(2)'s 2 m / 3 m must be blank and ≥ 0.50 m from the boundary
 *     (0 m only with the neighbour's written consent and H ≤ 15 m: not modelled).
 *   BKK ข้อ 55 (stricter in Bangkok, so it binds): open space all round the building ≥ 1 m if H ≤ 15 m, ≥ 2 m if
 *     H > 15 m (its exception for houses ≤ 300 m², and BKK ข้อ 56, are not modelled).
 * So: H ≤ 15 → 1 m; 15 < H < 23 → 2 m. H ≥ 23 m is high-rise: MR33 ข้อ 4 asks 6 m on every side, blank or not.
 */
export function blankSideSetbackM(heightM: number): number {
  if (heightM <= BLANK_WALL_LOW_M) return 1;
  if (heightM < HIGH_RISE_M) return 2;
  return 6;
}

/**
 * MR33 ข้อ 2 (mr33.txt:62-69): land for a high-rise / extra-large building needs one side ≥ 12.00 m on a public road
 * with ROW ≥ 10.00 m (GFA ≤ 30,000 m²) or ≥ 18.00 m (GFA > 30,000 m²), and that road must run on at that width until it
 * joins another public road of that width (¶1/¶2, DECISIONS D-B14). `link` is the road-link result for the tier this
 * GFA needs (frontageLinkAt): "not-connected" fails the gate; "unknown" leaves it allowed with `unverified: true` (the
 * checklist shows a flag); omitted = the link is not checked, as before D-B14.
 */
export function highRiseGate(a: { frontageM: number; rowM: number; gfaM2: number; link?: LinkStatus | null }): { allowed: boolean; reason: string; unverified?: boolean } {
  const needRow = a.gfaM2 > 30_000 ? 18 : 10;
  const tier = a.gfaM2 > 30_000 ? "over 30,000 m²" : "up to 30,000 m²";
  const okFront = a.frontageM >= 12;
  const okRow = a.rowM >= needRow;
  const link = a.link ?? null;
  const okLink = link?.status !== "not-connected";
  if (okFront && okRow && okLink) {
    const base = `Road frontage ${fmt(a.frontageM)} m ≥ 12 m on a ${fmt(a.rowM)} m road (≥ ${needRow} m for ${tier})`;
    if (!link) return { allowed: true, reason: `${base}, MR33 ข้อ 2.` };
    if (link.status === "connected") {
      const via = link.via ? `joins ${link.via.name}, ROW ${fmt(link.via.rowM)} m` : link.reason;
      return { allowed: true, reason: `${base}; the road ${via} (MR33 ข้อ 2).` };
    }
    return {
      allowed: true, unverified: true,
      reason: `${base}; not verified that it runs on at ≥ ${needRow} m to another public road ≥ ${needRow} m: ${link.reason} (MR33 ข้อ 2).`,
    };
  }
  const why: string[] = [];
  if (!okFront) why.push(`road frontage ${fmt(a.frontageM)} m is under 12 m`);
  if (!okRow) why.push(`the road's right-of-way ${fmt(a.rowM)} m is under ${needRow} m (required for ${tier})`);
  // A road under the tier already fails the gate; the link note would only repeat it.
  if (!okLink && okRow) why.push(`the road does not run on at ≥ ${needRow} m to another public road ≥ ${needRow} m: ${link!.reason}`);
  return { allowed: false, reason: `High-rise not allowed: ${why.join(" and ")} (MR33 ข้อ 2).` };
}

const LINK_STATUSES = new Set(["connected", "not-connected", "unknown"]);
const validLink = (l: unknown): l is LinkStatus =>
  !!l && typeof l === "object" && LINK_STATUSES.has((l as LinkStatus).status) && typeof (l as LinkStatus).reason === "string";

/**
 * The road-link result (SiteContext.frontageLink, DECISIONS D-B14) for the ROW tier `needRow` (10 or 18 m), or null
 * when it is omitted or malformed (then the gate does not check the link, exactly as before).
 */
export function frontageLinkAt(link: SiteContext["frontageLink"] | undefined, needRow: number): LinkStatus | null {
  if (!link || typeof link !== "object") return null;
  const l = needRow >= 18 ? link.row18 : link.row10;
  return validLink(l) ? l : null;
}

/**
 * MR55 ข้อ 44 (mr55.txt:382-385): height at any point ≤ 2 × the horizontal distance to the far boundary of the road.
 * The far boundary is rowM beyond the plot's road edge, so H ≤ 2 (rowM + d).
 */
export function heightPlaneMaxM(distFromRoadEdgeM: number, rowM: number): number {
  return 2 * (rowM + distFromRoadEdgeM);
}

const isResidential = (t: BuildingType) => t === "condo" || t === "lowrise";

/**
 * Building-control open space, both bases; the stricter binds (DECISIONS D-6).
 *   MR55 ข้อ 33 (mr55.txt:286-291): residential ≥ 30/100, other ≥ 10/100 of the largest floor.
 *   BKK ข้อ 52(1)(2): residential ≥ 30/100, other ≥ 10/100 of the land area.
 * Ties report BKK ข้อ 52.
 */
export function openSpaceRequired(
  type: BuildingType, plotAreaM2: number, largestFloorM2: number,
): { byFloorM2: number; byLandM2: number; requiredM2: number; binding: "MR55 ข้อ 33" | "BKK ข้อ 52" } {
  const pct = isResidential(type) ? 30 : 10;
  const byFloorM2 = (pct * largestFloorM2) / 100;
  const byLandM2 = (pct * plotAreaM2) / 100;
  const floorBinds = byFloorM2 > byLandM2;
  return {
    byFloorM2, byLandM2,
    requiredM2: floorBinds ? byFloorM2 : byLandM2,
    binding: floorBinds ? "MR55 ข้อ 33" : "BKK ข้อ 52",
  };
}

/**
 * City-plan open space (G56 ข้อ 4 definition of OSR): min open = OSR% × GFA actually built;
 * permeable planting ≥ permeablePctOfOpen% of that (every G56 zone clause: 50%).
 */
export function zoningOpenSpace(r: Pick<ZoneRules, "osrPct" | "permeablePctOfOpen">, gfaM2: number): { minOpenM2: number; minPermeableM2: number } {
  const g = Math.max(0, gfaM2);
  const minOpenM2 = (r.osrPct * g) / 100;
  return { minOpenM2, minPermeableM2: (r.permeablePctOfOpen * minOpenM2) / 100 };
}

/** G56 station radius: "ภายในระยะ ๕๐๐ เมตร" from the platform edge (G56 ข้อ 37), inclusive. */
export const STATION_RADIUS_M = 500;

/**
 * Condo (อาคารอยู่อาศัยรวม) size tier, G56 ข้อ 20(9) (พ.3; ข้อ 19(9) is identical for พ.2):
 *   GFA ≤ 5,000: allowed anywhere;
 *   5,000 < GFA ≤ 10,000: ROW ≥ 16 m or within 500 m of a platform;
 *   GFA > 10,000: ROW ≥ 30 m or within 500 m of a platform.
 * maxGfaM2 is the largest GFA this site may have (Infinity = no city-plan cap).
 */
export function condoTier(gfaM2: number, rowM: number, stationDistanceM: number | null): { allowed: boolean; maxGfaM2: number } {
  const nearStation = stationDistanceM !== null && stationDistanceM <= STATION_RADIUS_M;
  const maxGfaM2 = nearStation || rowM >= 30 ? Infinity : rowM >= 16 ? 10_000 : 5_000;
  return { allowed: gfaM2 <= maxGfaM2, maxGfaM2 };
}

/**
 * Office size tier, G56 ข้อ 20 (พ.3), by operating area (พื้นที่ประกอบการ, ข้อ 4), zoning.md §3c:
 *   area ≤ 5,000: allowed on any road (the plan is a negative list);
 *   5,000 < area ≤ 10,000: ROW ≥ 16 m or within 500 m of a platform;
 *   area > 10,000: ROW ≥ 30 m or within 500 m of a platform.
 * maxOperatingAreaM2 is the largest operating area this site may have (Infinity = no city-plan cap).
 */
export function officeTier(
  operatingAreaM2: number, rowM: number, stationDistanceM: number | null,
): { allowed: boolean; maxOperatingAreaM2: number } {
  const nearStation = stationDistanceM !== null && stationDistanceM <= STATION_RADIUS_M;
  const maxOperatingAreaM2 = nearStation || rowM >= 30 ? Infinity : rowM >= 16 ? 10_000 : 5_000;
  return { allowed: operatingAreaM2 <= maxOperatingAreaM2, maxOperatingAreaM2 };
}

/**
 * Does this zone's clause carry the size × road/station tier that `condoTier` / `officeTier` encode?
 *   "modelled": the tier applies and is encoded (condo: 2556 พ.2 ข้อ 19(9) and พ.3 ข้อ 20(9); office: 2556 พ.3 ข้อ 20);
 *   "none": the zone clause has no such restriction, so the city plan sets no size cap (condo: 2556 ย.8–ย.10,
 *           พ.4, พ.5, zoning.md §3b);
 *   "unknown": the zone has a different clause that is not encoded, or the plan's text was not verified (draft).
 */
export type TierStatus = "modelled" | "none" | "unknown";

const CONDO_TIER: Record<Plan, { modelled: string[]; none: string[] }> = {
  "2556": { modelled: ["พ.2", "พ.3"], none: ["ย.8", "ย.9", "ย.10", "พ.4", "พ.5"] },
  draft: { modelled: [], none: [] },
};
const OFFICE_TIER: Record<Plan, { modelled: string[]; none: string[] }> = {
  "2556": { modelled: ["พ.3"], none: [] },
  draft: { modelled: [], none: [] },
};

function tierStatus(t: Record<Plan, { modelled: string[]; none: string[] }>, plan: Plan, zoneCode: string): TierStatus {
  const row = Object.hasOwn(t, plan) ? t[plan] : undefined;
  const z = zoneCategory(zoneCode);
  if (row?.modelled.includes(z)) return "modelled";
  if (row?.none.includes(z)) return "none";
  return "unknown";
}

export const condoTierStatus = (plan: Plan, zoneCode: string): TierStatus => tierStatus(CONDO_TIER, plan, zoneCode);
export const officeTierStatus = (plan: Plan, zoneCode: string): TierStatus => tierStatus(OFFICE_TIER, plan, zoneCode);

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
