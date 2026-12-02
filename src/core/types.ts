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
  | "highrise-gate" | "height-plane" | "condo-tier" | "office-tier" | "floor-height" | "parking" | "eia";

export interface RuleSource { instrument: string; article: string; url: string }

export interface Rule {
  id: RuleId | string;
  title: string;
  value: unknown;
  unit: string;
  source: RuleSource;
  affects: "envelope" | "check";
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
