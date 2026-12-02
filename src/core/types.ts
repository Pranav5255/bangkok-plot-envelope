// Types from CONTRACT.md ("Core API"). Pure data, no DOM.

export type Ring = [number, number][]; // outer ring, CCW, closing point not repeated
export type MultiRing = Ring[];
export type Plan = "2556" | "draft";
export type BuildingType = "condo" | "office" | "lowrise";

export interface SiteContext {
  plot: Ring; // local metres, CCW
  roadEdge: number; // index i of the edge plot[i] -> plot[i+1] that faces the road
  roadRowM: number; // right-of-way width, metres
  zoneCode: string; // e.g. "พ.3-33" (normalised)
  plan: Plan;
  type: BuildingType;
  stationDistanceM: number | null; // to the nearest platform edge; null = no platform in data
  floorToFloorM?: number; // default: 3.0 condo/lowrise, 3.6 office
  assumptions?: { efficiency: number; avgUnitM2: number }; // R49 yield inputs; default DEFAULT_ASSUMPTIONS (yield.ts)
  // Rule ids the user switched off. Only ids in TOGGLEABLE_RULES (envelope.ts) have an effect; any other id,
  // including the mandatory zone limits "far" and "osr", is ignored.
  disabledRules?: string[];
  // Corner plots (DECISIONS D-24): other plot edges that also face a public road, each with its own right-of-way.
  // Each gets its own MR55 ข้อ 41 road setback and its own ข้อ 44 height plane (the envelope keeps the lowest plane
  // at every point). Entries with a non-integer or out-of-range edge, the main roadEdge, a repeated edge, or a rowM
  // that is not a finite number ≥ 0 are ignored; of the rest only the first 3 are used. Omitted or [] = one road,
  // exactly as before. The high-rise gate and the size tiers still use the main road (roadEdge, roadRowM).
  extraRoads?: { edge: number; rowM: number }[];
}

export interface ZoneRules {
  zone: string;
  far: number;
  osrPct: number;
  permeablePctOfOpen: number;
  nameTh: string;
  nameEn: string;
  colour: string;
}

export type RuleId =
  | "far" | "osr" | "permeable" | "open-space-bc" | "road-setback" | "side-setback" | "highrise-setback"
  | "highrise-gate" | "height-plane" | "condo-tier" | "office-tier" | "floor-height" | "parking" | "eia"
  | "lowrise-height";

export interface RuleSource { instrument: string; article: string; url: string }

export interface Rule {
  id: RuleId | string;
  title: string;
  value: unknown;
  unit: string;
  source: RuleSource;
  affects: "envelope" | "check";
  // Envelope rules only: allowed GFA with the rule off minus allowed GFA with it on, m² (≥ 0; the floor area the
  // rule takes away). Falls back to envelope floor area when the allowed GFA does not move (DECISIONS D-16).
  gfaEffectM2?: number;
  // false only for a toggleable rule whose id is in ctx.disabledRules; the rule is still listed so it can be turned back on.
  enabled?: boolean;
}

export interface EnvelopeFloor { level: number; z: number; polygon: MultiRing; area: number }

export interface Envelope {
  footprint: MultiRing;
  floors: EnvelopeFloor[];
  maxHeightM: number;
  maxGfaM2: number;
  geomGfaM2: number;
  binding: string[];
}

export interface DesignFloor { level: number; z: number; h: number; polygon: MultiRing; area: number; use: string }

export interface Design {
  id: string;
  name: string;
  floors: DesignFloor[];
  gfa: number;
  footprintArea: number;
  heightM: number;
  units: number;
  nsaM2: number; // sellable area = designYield(gfa, assumptions).nsaM2
  parking: number;
  permeableM2: number;
  floorToFloorM: number;
}

export interface Check {
  id: RuleId | string;
  label: string;
  required: unknown;
  actual: unknown;
  pass: boolean | "flag";
  source: RuleSource;
}
