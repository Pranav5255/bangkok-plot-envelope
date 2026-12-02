// Public core API (CONTRACT.md "Core API"). Pure TypeScript, no DOM.

import type { Check, Design, Envelope, MultiRing, Ring, Rule, SiteContext } from "./types";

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

// --- Not built yet: the envelope slicer (T02) and the design generator (T03). ---

const notImplemented = (): never => {
  throw new Error("not implemented (T02/T03)");
};

export function setbackFootprint(_plot: Ring, _distances: number[]): MultiRing {
  return notImplemented();
}

export function applicableRules(_ctx: SiteContext): Rule[] {
  return notImplemented();
}

export function computeEnvelope(_ctx: SiteContext): Envelope {
  return notImplemented();
}

export function generateDesigns(_ctx: SiteContext, _env: Envelope): Design[] {
  return notImplemented();
}

export function checkDesign(_ctx: SiteContext, _d: Design): Check[] {
  return notImplemented();
}
