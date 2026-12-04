// Public core API (CONTRACT.md "Core API"). Pure TypeScript, no DOM.

export type {
  BuildingType, Check, Design, DesignFloor, Envelope, EnvelopeFloor, LinkStatus, MultiRing, Plan, Ring, Rule, RuleId, RuleSource,
  SiteContext, ZoneRules,
} from "./types";
export { toLocal, toLngLat } from "./geo";
export type { LngLat, XY } from "./geo";
export { normalizeZoneCode, zoneCategory, zoneRules } from "./zones";
export {
  cleanRing, distanceToNearestM, MAX_COORD_M, MIN_PLOT_M2, plotArea, pointInRing, pointSegDist, segmentsIntersect, segSegDist,
  signedArea, thaiUnits, usablePlot, validatePlot,
} from "./geometry";
export {
  blankSideSetbackM, condoTier, condoTierStatus, frontageLinkAt, HIGH_RISE_M, heightPlaneMaxM, highRiseGate, isLargeBuilding, MAX_ROW_M, MIN_ROW_M,
  officeTier, officeTierStatus,
  openSpaceRequired, roadSetbackM, sideSetbackM, STATION_RADIUS_M, zoningOpenSpace,
} from "./rules";
export type { BuildingSize, TierStatus } from "./rules";
export { setbackFootprint } from "./offset";
export { blankEdges, computeEnvelope, TOGGLEABLE_RULES } from "./envelope";
export type { EnvelopeOptions, ToggleableRule } from "./envelope";

export { applicableRules, listRules, ruleOffEffects } from "./rulelist";
export type { RuleOffEffects } from "./rulelist";
export { capFloors, generateDesigns, isHighRiseDesign, MIN_PLATE_THICKNESS_M } from "./designs";
export type { GenerateOptions } from "./designs";
export { checkDesign, EIA_AREA_M2, EIA_UNITS, parkingRequired } from "./checks";
export { assumptionsOf, DEFAULT_ASSUMPTIONS, designYield } from "./yield";
export type { YieldAssumptions } from "./yield";
