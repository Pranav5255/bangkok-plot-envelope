// Public core API (CONTRACT.md "Core API"). Pure TypeScript, no DOM.

import type { Check, Design, Envelope, Rule, SiteContext } from "./types";

export type {
  BuildingType, Check, Design, DesignFloor, Envelope, EnvelopeFloor, MultiRing, Plan, Ring, Rule, RuleId, RuleSource,
  SiteContext, ZoneRules,
} from "./types";
export { toLocal, toLngLat } from "./geo";
export type { LngLat, XY } from "./geo";
export { normalizeZoneCode, zoneCategory, zoneRules } from "./zones";
export {
  cleanRing, distanceToNearestM, MIN_PLOT_M2, plotArea, pointInRing, pointSegDist, segmentsIntersect, segSegDist,
  signedArea, thaiUnits, validatePlot,
} from "./geometry";
export {
  condoTier, HIGH_RISE_M, heightPlaneMaxM, highRiseGate, isLargeBuilding, openSpaceRequired, roadSetbackM, sideSetbackM,
  STATION_RADIUS_M, zoningOpenSpace,
} from "./rules";
export type { BuildingSize } from "./rules";
export { setbackFootprint } from "./offset";
export { computeEnvelope } from "./envelope";

// --- Not built yet: rules list, design generator and checks (A02). ---

const notImplemented = (): never => {
  throw new Error("not implemented (A02)");
};

export function applicableRules(_ctx: SiteContext): Rule[] {
  return notImplemented();
}

/** R29: no design on a plot with no buildable floor. The generator itself is A02. */
export function generateDesigns(_ctx: SiteContext, env: Envelope): Design[] {
  if (env.floors.length === 0) return [];
  throw new Error("not implemented (A02)");
}

export function checkDesign(_ctx: SiteContext, _d: Design): Check[] {
  return notImplemented();
}
