// Loads src/core/index.ts lazily so every oracle test is registered (and fails on its own) even
// before the core exists. Types mirror CONTRACT.md.
export type Ring = [number, number][];
export type MultiRing = Ring[];
export type BuildingType = "condo" | "office" | "lowrise";
export interface SiteContext {
  plot: Ring; roadEdge: number; roadRowM: number; zoneCode: string; plan: "2556" | "draft";
  type: BuildingType; stationDistanceM: number | null; floorToFloorM?: number;
}
export interface Floor { level: number; z: number; polygon: MultiRing; area: number }
export interface Envelope { footprint: MultiRing; floors: Floor[]; maxHeightM: number; maxGfaM2: number; geomGfaM2: number; binding: string[] }
export interface Design {
  id: string; name: string; floors: { level: number; z: number; h: number; polygon: MultiRing; area: number; use: string }[];
  gfa: number; footprintArea: number; heightM: number; units: number; parking: number; permeableM2: number; floorToFloorM: number;
}
export interface Check { id: string; label: string; required: unknown; actual: unknown; pass: boolean | "flag"; source: unknown }
export interface Core {
  toLocal(origin: [number, number], p: [number, number]): [number, number];
  normalizeZoneCode(c: string): string;
  zoneRules(plan: "2556" | "draft", code: string): { zone: string; far: number; osrPct: number; permeablePctOfOpen: number } | null;
  plotArea(p: Ring): number;
  thaiUnits(m2: number): { rai: number; ngan: number; wah: number };
  validatePlot(p: Ring): { ok: true } | { ok: false; reason: string };
  applicableRules(ctx: SiteContext): { id: string; title: string; value: unknown; unit: string; source: { instrument: string; article: string; url: string }; affects: string }[];
  computeEnvelope(ctx: SiteContext): Envelope;
  generateDesigns(ctx: SiteContext, env: Envelope): Design[];
  checkDesign(ctx: SiteContext, d: Design): Check[];
  roadSetbackM(rowM: number, b: { storeys: number; heightM: number; floorAreaM2: number; isHouse: boolean }): number;
  sideSetbackM(h: number): number;
  highRiseGate(a: { frontageM: number; rowM: number; gfaM2: number }): { allowed: boolean; reason: string };
  heightPlaneMaxM(d: number, rowM: number): number;
  openSpaceRequired(t: BuildingType, plotAreaM2: number, largestFloorM2: number): { byFloorM2: number; byLandM2: number; requiredM2: number; binding: string };
  zoningOpenSpace(r: { osrPct: number; permeablePctOfOpen: number; far: number; zone: string }, gfa: number): { minOpenM2: number; minPermeableM2: number };
  condoTier(gfa: number, rowM: number, st: number | null): { allowed: boolean; maxGfaM2: number };
  setbackFootprint(plot: Ring, d: number[]): MultiRing;
  distanceToNearestM(plot: Ring, targets: Ring[]): number | null;
}
const CORE_PATH = "../../src/core/index.ts";
export async function core(): Promise<Core> {
  return (await import(/* @vite-ignore */ CORE_PATH)) as Core;
}

// --- test-side geometry (independent of the product) ---
export const ringArea = (r: Ring) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
export const multiArea = (m: MultiRing) => m.reduce((s, r) => s + ringArea(r), 0);
export const segDist = (p: [number, number], a: [number, number], b: [number, number]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
export const pointInRing = (p: [number, number], r: Ring) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
export const verts = (m: MultiRing) => m.flat();
