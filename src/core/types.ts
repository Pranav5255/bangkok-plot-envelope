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
  // Corner plots (DECISIONS D-A07): other plot edges that also face a public road, each with its own right-of-way.
  // Each gets its own MR55 ข้อ 41 road setback and its own ข้อ 44 height plane (the envelope keeps the lowest plane
  // at every point). Entries with a non-integer or out-of-range edge, the main roadEdge, a repeated edge, or a rowM
  // that is not a finite number ≥ 0 are ignored; of the rest only the first 3 are used. Omitted or [] = one road,
  // exactly as before. The high-rise gate and the size tiers still use the main road (roadEdge, roadRowM).
  extraRoads?: { edge: number; rowM: number }[];
  // MR33 ข้อ 2 (DECISIONS D-B14): does the frontage road run on at ROW ≥ 10 m (row10) / ≥ 18 m (row18) until it joins
  // another public road of that width? Computed by the UI from the road data (src/ui/roadlink.ts). The high-rise gate
  // reads the tier it uses: "not-connected" fails it, "unknown" passes it with a flag on the checklist, "connected"
  // names the road it joins. Omitted (or malformed) = not checked, exactly as before.
  frontageLink?: { row10: LinkStatus; row18: LinkStatus };
  // Blank side walls (DECISIONS D-A10): plot edges whose wall facing the neighbour is blank (no windows, doors, vents
  // or light openings; MR55 ข้อ 1 as amended by MR68). Such an edge takes 1 m (H ≤ 15 m) or 2 m (15 < H < 23 m)
  // instead of 2 m / 3 m (BKK ข้อ 55; MR55 ข้อ 50 ¶2). No effect on a high-rise or extra-large building (MR33 ข้อ 4:
  // 6 m all round). Entries that are not an integer in range, a road edge (roadEdge or a used extraRoads edge) or a
  // repeat are ignored. Omitted or [] = every wall has openings, exactly as before.
  blankWallEdges?: number[];
}

/** Result of the MR33 ข้อ 2 road-link walk for one ROW tier (DECISIONS D-B14). */
export interface LinkStatus {
  status: "connected" | "not-connected" | "unknown";
  via?: { name: string; rowM: number }; // the other public road reached ("connected" only)
  reason: string; // plain words: which road it joins, or why it does not / could not be checked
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
  | "lowrise-height" | "blank-side-setback";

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
  // Toggleable envelope rules only: what switching the rule OFF does, measured from the rule-on state (DECISIONS
  // D-25). allowedM2 = allowed GFA (rule off) − allowed GFA (rule on), signed: > 0 the rule costs floor area,
  // < 0 switching it off loses floor area, 0 another limit binds both ways (named in limitedBy). envelopeM2 is the
  // same difference for the geometric envelope's floor area (geomGfaM2). limitedBy is the binding limit id of the
  // rule-on envelope (e.g. "far") when allowedM2 is 0, else null.
  offEffect?: { allowedM2: number; envelopeM2: number; limitedBy: string | null };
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
  // D-B25: one or two plain sentences: the threshold the design stays under and what it trades, numbers from the
  // designs themselves (e.g. "Stays below 23 m ... Gives up 2,800 m² against the slab.").
  note?: string;
  // D-B25: set only when the design was cut from computeEnvelope(ctx, { belowHighRise: true }) (held under 10,000 m²)
  // instead of the envelope passed to generateDesigns: the mid-rise, and the under-EIA design when that plate held more.
  fromEnvelope?: "below-high-rise";
  // D-B28: set only when the user capped the design's floors (capFloors): the floor count the design had before.
  cappedFrom?: number;
}

export interface Check {
  id: RuleId | string;
  label: string;
  required: unknown;
  actual: unknown;
  pass: boolean | "flag";
  source: RuleSource;
}
