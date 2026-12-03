// The rules that apply to a plot (CONTRACT applicableRules, fixed ids). Values are numbers for this plot.
// affects: "envelope" = the rule shapes the 3D envelope or its allowed GFA; "check" = it is checked per design.

import { LOWRISE_ARTICLE, minFloorHeightM } from "./checks";
import { blankEdges, computeEnvelope, roadEdges, switchedOff, TOGGLEABLE_RULES } from "./envelope";
import { plotArea } from "./geometry";
import {
  blankSideSetbackM, BLANK_WALL_LOW_M, condoTier, condoTierStatus, frontageLinkAt, HIGH_RISE_M, lowRiseTopM, officeTier, officeTierStatus, roadSetbackM,
  sideSetbackM,
} from "./rules";
import { EIA_ARTICLE, SRC, zoneSource } from "./sources";
import type { Envelope, Rule, SiteContext } from "./types";
import { zoneRules } from "./zones";

const fmt = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : "no limit");
const r2 = (x: number) => Math.round(x * 100) / 100;

/** `ctx` with only rule `id` switched on or off; every other entry of disabledRules is kept as it was. */
function withRule(ctx: SiteContext, id: string, on: boolean): SiteContext {
  const rest = (Array.isArray(ctx.disabledRules) ? ctx.disabledRules : []).filter((x) => x !== id);
  return { ...ctx, disabledRules: on ? rest : [...rest, id] };
}

/**
 * Rule.gfaEffectM2 (kept for CONTRACT compatibility; the UI reads offEffect, D-25): allowed GFA with the rule off minus allowed GFA with it on (the floor area the rule takes away),
 * ≥ 0. When the allowed GFA does not move (another cap, usually FAR, binds both ways), it is the envelope floor area
 * the rule takes away instead. For `height-plane` that is counted only up to the plane-on envelope's top level,
 * because with the plane off the column's height is a drawing cut, not a rule (envelope.ts PlaneOff).
 */
function gfaEffect(id: string, on: Envelope, off: Envelope): number {
  const dAllowed = off.maxGfaM2 - on.maxGfaM2;
  if (Math.abs(dAllowed) > 1e-6) return Math.max(0, r2(dAllowed));
  const offGeom = id === "height-plane"
    ? off.floors.slice(0, on.floors.length).reduce((s, f) => s + f.area, 0)
    : off.geomGfaM2;
  return Math.max(0, r2(offGeom - on.geomGfaM2));
}

/**
 * Rule.offEffect (D-25): what switching rule `id` off does, from the rule-on envelope `on` to the rule-off `off`.
 * Both numbers are signed (off − on). The envelope number for `height-plane` counts the plane-off floors only up to
 * the plane-on top level, because above it the plane-off column is a drawing cut, not a rule (envelope.ts PlaneOff).
 * When the allowed GFA does not move, limitedBy names the limit that binds instead (from the rule-on envelope).
 */
export function offEffect(id: string, on: Envelope, off: Envelope): NonNullable<Rule["offEffect"]> {
  const allowedM2 = r2(off.maxGfaM2 - on.maxGfaM2);
  const offGeom = id === "height-plane"
    ? off.floors.slice(0, on.floors.length).reduce((s, f) => s + f.area, 0)
    : off.geomGfaM2;
  const envelopeM2 = r2(offGeom - on.geomGfaM2);
  let limitedBy: string | null = null;
  if (Math.abs(allowedM2) < 0.5) {
    const others = (b: string[]) => b.filter((x) => x !== id);
    limitedBy = others(on.binding)[0] ?? others(off.binding)[0] ?? null;
  }
  return { allowedM2: Object.is(allowedM2, -0) ? 0 : allowedM2, envelopeM2: Object.is(envelopeM2, -0) ? 0 : envelopeM2, limitedBy };
}

/** CONTRACT applicableRules: listRules plus each switchable rule's effect (ruleOffEffects). Never throws. */
export function applicableRules(ctx: SiteContext): Rule[] {
  const rules = listRules(ctx);
  if (rules.length === 0) return rules;
  const fx = ruleOffEffects(ctx);
  for (const r of rules) if (fx[r.id]) Object.assign(r, fx[r.id]);
  return rules;
}

export type RuleOffEffects = Record<string, { gfaEffectM2: number; offEffect: NonNullable<Rule["offEffect"]> }>;

/**
 * Per switchable envelope rule (TOGGLEABLE_RULES that apply to this plot): gfaEffectM2 and offEffect (D-25, D-26).
 * Costs one extra full envelope per such rule, so the UI runs it after the main update, not inside it.
 * `base`, when given, must be computeEnvelope(ctx) for this same ctx; it saves one envelope.
 * Unknown zone or unusable inputs → {} (never throws).
 */
export function ruleOffEffects(ctx: SiteContext, base?: Envelope): RuleOffEffects {
  const out: RuleOffEffects = {};
  const off = switchedOff(ctx);
  for (const rule of listRules(ctx)) {
    if (rule.affects !== "envelope" || !(TOGGLEABLE_RULES as readonly string[]).includes(rule.id)) continue;
    const enabled = !off.has(rule.id as (typeof TOGGLEABLE_RULES)[number]);
    base ??= computeEnvelope(ctx);
    const other = computeEnvelope(withRule(ctx, rule.id, !enabled));
    out[rule.id] = enabled
      ? { gfaEffectM2: gfaEffect(rule.id, base, other), offEffect: offEffect(rule.id, base, other) }
      : { gfaEffectM2: gfaEffect(rule.id, other, base), offEffect: offEffect(rule.id, other, base) };
  }
  return out;
}

/** The rules that apply to the plot with `enabled` set, WITHOUT the per-rule effects (cheap). Never throws. */
export function listRules(ctx: SiteContext): Rule[] {
  const r = zoneRules(ctx.plan, ctx.zoneCode);
  if (!r) return [];
  if (!Number.isFinite(ctx.roadRowM) || ctx.roadRowM < 0) return [];
  const W = ctx.roadRowM;
  const residential = ctx.type !== "office";
  const zs = zoneSource(ctx.plan, r.zone);
  const plotM2 = Array.isArray(ctx.plot) && ctx.plot.length >= 3 ? plotArea(ctx.plot) : 0;
  const n = ctx.plot?.length ?? 0;
  const frontageM = n >= 3 && Number.isInteger(ctx.roadEdge) && ctx.roadEdge >= 0 && ctx.roadEdge < n
    ? Math.hypot(ctx.plot[(ctx.roadEdge + 1) % n][0] - ctx.plot[ctx.roadEdge][0], ctx.plot[(ctx.roadEdge + 1) % n][1] - ctx.plot[ctx.roadEdge][1])
    : NaN;
  // Road setback for any building over 2 storeys or 8 m (every condo or office this tool designs).
  const roadSbOf = (w: number) => roadSetbackM(w, { storeys: 3, heightM: 9, floorAreaM2: 3 * plotM2, isHouse: false });
  const roadSb = roadSbOf(W);
  // Corner plots (DECISIONS D-A07): every road edge after the main one gets its own setback and height-plane rule,
  // and with more than one road each title names its edge.
  const roads = roadEdges(ctx, n);
  const corner = roads.length > 1;
  const edgeTag = (edge: number, main: boolean) => (corner ? `, edge ${edge}${main ? " (main road)" : ""}` : "");
  // Blank side walls (D-A10), 1-based in the title as the panel numbers edges.
  const blanks = n >= 3 ? blankEdges(ctx, n, roads) : [];
  const gateRow = r.far * plotM2 > 30_000 ? 18 : 10;
  // MR33 ข้อ 2 road link at this tier (D-B14); omitted = the title is exactly as before.
  const link = frontageLinkAt(ctx.frontageLink, gateRow);
  const frontOk = frontageM >= 12 && W >= gateRow;
  // A road under the tier is "not allowed" already; its link note would only repeat it.
  const linkNote = !link || W < gateRow ? "" : link.status === "connected"
    ? `, joins ${link.via ? `${link.via.name}, ROW ${fmt(link.via.rowM)} m` : "another road"}`
    : link.status === "unknown" ? `, link to another ≥ ${gateRow} m road not verified: ${link.reason}`
    : `, does not reach another ≥ ${gateRow} m road: ${link.reason}`;
  const gateText = !frontOk || link?.status === "not-connected" ? "not allowed" : link?.status === "unknown" ? "allowed, check the road link" : "allowed";
  const bcPct = residential ? 30 : 10;

  const rules: Rule[] = [
    { id: "far", title: `Floor area ratio: total floor area ≤ ${r.far} × plot area${plotM2 ? ` (${Math.round(r.far * plotM2).toLocaleString("en-US")} m²)` : ""}`,
      value: r.far, unit: "× plot area", source: zs, affects: "envelope" },
    { id: "osr", title: `Open space ratio: open land ≥ ${r.osrPct}% of the floor area built`,
      value: r.osrPct, unit: "% of GFA", source: zs, affects: "check" },
    { id: "permeable", title: `Permeable planting ground ≥ ${r.permeablePctOfOpen}% of the open space`,
      value: r.permeablePctOfOpen, unit: "% of open space", source: zs, affects: "check" },
    { id: "open-space-bc", title: `Building-control open space ≥ ${bcPct}% of the land and of the largest floor (stricter binds)`,
      value: bcPct, unit: "%", source: SRC.mr55("ข้อ 33; BKK Ordinance ข้อ 52"), affects: "check" },
    { id: "road-setback", title: `Setback from the road boundary on a ${fmt(W)} m road (buildings over 2 storeys or 8 m)${edgeTag(ctx.roadEdge, true)}`,
      value: roadSb, unit: "m", source: SRC.mr55("ข้อ 41 (BKK Ordinance ข้อ 50)"), affects: "envelope" },
    ...roads.slice(1).map(({ edge, rowM }): Rule => ({
      id: `road-setback-edge-${edge}`, title: `Setback from the road boundary on a ${fmt(rowM)} m road (buildings over 2 storeys or 8 m)${edgeTag(edge, false)}`,
      value: roadSbOf(rowM), unit: "m", source: SRC.mr55("ข้อ 41 (BKK Ordinance ข้อ 50)"), affects: "envelope" })),
    { id: "side-setback", title: "Side and rear setback for walls with openings: 2 m up to 9 m tall, 3 m below 23 m",
      value: sideSetbackM(HIGH_RISE_M - 1), unit: "m", source: SRC.mr55("ข้อ 50"), affects: "envelope" },
    // D-A10: listed only when the user marked a side edge as a blank wall.
    ...(blanks.length ? [{
      id: "blank-side-setback",
      title: `Blank side wall setback (${blanks.length === 1 ? "edge" : "edges"} ${blanks.map((e) => e + 1).join(", ")}: no windows, doors or vents): `
        + `${blankSideSetbackM(BLANK_WALL_LOW_M)} m up to ${BLANK_WALL_LOW_M} m tall, ${blankSideSetbackM(HIGH_RISE_M - 1)} m below 23 m; `
        + "a high-rise keeps 6 m. 0 m with the neighbour's consent is not modelled",
      value: blankSideSetbackM(BLANK_WALL_LOW_M), unit: "m", source: SRC.bkk("ข้อ 55; MR55 ข้อ 50 ¶2"), affects: "envelope",
    } satisfies Rule] : []),
    { id: "highrise-setback", title: "High-rise (≥ 23 m) or extra-large (≥ 10,000 m²): 6 m from every boundary",
      value: sideSetbackM(HIGH_RISE_M), unit: "m", source: SRC.mr33("ข้อ 4"), affects: "envelope" },
    { id: "highrise-gate", title: `High-rise or extra-large needs ≥ 12 m of frontage on a road with ROW ≥ ${gateRow} m`
        + (link ? ` that runs on to another public road ≥ ${gateRow} m` : "")
        + (Number.isFinite(frontageM) ? ` (this plot: ${fmt(frontageM)} m on ${fmt(W)} m${linkNote}: ${gateText})` : ""),
      value: gateRow, unit: "m ROW", source: SRC.mr33(link ? "ข้อ 2 ¶1/¶2" : "ข้อ 2"), affects: "envelope" },
    { id: "height-plane", title: `Height ≤ 2 × (road width + distance from the road); this is the limit at the road boundary${edgeTag(ctx.roadEdge, true)}`,
      value: 2 * W, unit: "m", source: SRC.mr55("ข้อ 44"), affects: "envelope" },
    ...roads.slice(1).map(({ edge, rowM }): Rule => ({
      id: `height-plane-edge-${edge}`,
      title: `Height ≤ 2 × (road width + distance from the road); this is the limit at the boundary of the ${fmt(rowM)} m road${edgeTag(edge, false)}`,
      value: 2 * rowM, unit: "m", source: SRC.mr55("ข้อ 44"), affects: "envelope" })),
  ];

  if (ctx.type === "lowrise") {
    // DECISIONS D-19: low-rise means below the 23 m high-rise line; the value is the top of the highest whole floor.
    const f2f = ctx.floorToFloorM ?? 3.0;
    const top = Number.isFinite(f2f) && f2f > 0 ? lowRiseTopM(f2f) : HIGH_RISE_M;
    rules.push({
      id: "lowrise-height", title: `Low-rise residential: below ${HIGH_RISE_M} m, no high-rise rules (top floor ≤ ${fmt(top)} m at ${fmt(f2f)} m floor-to-floor)`,
      value: r2(top), unit: "m", source: SRC.mr33(LOWRISE_ARTICLE), affects: "envelope",
    });
  }
  if (ctx.type === "condo" && condoTierStatus(ctx.plan, ctx.zoneCode) !== "unknown") {
    const modelled = condoTierStatus(ctx.plan, ctx.zoneCode) === "modelled";
    const cap = modelled ? condoTier(0, W, ctx.stationDistanceM).maxGfaM2 : Infinity;
    rules.push({
      id: "condo-tier", title: modelled
        ? "Condo size by road and station: ≤ 5,000 m² anywhere; ≤ 10,000 m² on ROW ≥ 16 m or within 500 m of a platform; more on ROW ≥ 30 m or within 500 m"
        : "No condo size clause in this zone",
      value: cap, unit: "m² GFA", source: zoneSource(ctx.plan, r.zone, modelled ? "(9)" : ""), affects: "envelope",
    });
  }
  if (ctx.type === "office" && officeTierStatus(ctx.plan, ctx.zoneCode) === "modelled") {
    rules.push({
      id: "office-tier",
      title: "Office size by road and station (operating area): ≤ 5,000 m² anywhere; ≤ 10,000 m² on ROW ≥ 16 m or within 500 m of a platform; more on ROW ≥ 30 m or within 500 m",
      value: officeTier(0, W, ctx.stationDistanceM).maxOperatingAreaM2, unit: "m² operating area", source: zs, affects: "envelope",
    });
  }
  rules.push(
    { id: "floor-height", title: `Floor-to-floor height ≥ ${minFloorHeightM(ctx.type).toFixed(2)} m (${residential ? "dwelling" : "office"} rooms)`,
      value: minFloorHeightM(ctx.type), unit: "m", source: SRC.mr55("ข้อ 22"), affects: "check" },
    residential
      ? { id: "parking", title: "Parking: 1 space per 120 m² of floor area for a large building; 1 per unit for units ≥ 60 m²",
          value: 120, unit: "m² per space", source: SRC.bkk("ข้อ 83(3), 84(3), 84(16)"), affects: "check" }
      : { id: "parking", title: "Parking: 1 space per 60 m² of office floor area",
          value: 60, unit: "m² per space", source: SRC.bkk("ข้อ 83(6), 84(6), 84(16)"), affects: "check" },
    residential
      ? { id: "eia", title: "EIA report needed from 80 units or 4,000 m² of usable area (flag, not a ban)",
          value: 80, unit: "units", source: SRC.eia(EIA_ARTICLE.residential), affects: "check" }
      : { id: "eia", title: "EIA report needed for a private office that is high-rise (≥ 23 m) or extra-large (flag, not a ban)",
          value: HIGH_RISE_M, unit: "m", source: SRC.eia(EIA_ARTICLE.office), affects: "check" },
  );
  // Toggles (envelope.ts TOGGLEABLE_RULES): every rule stays in the list, a switched-off one with enabled: false, so
  // the UI can turn it back on. The effects of switching each one are in ruleOffEffects (one envelope per rule).
  const off = switchedOff(ctx);
  for (const rule of rules) {
    // A corner plot's per-edge rule (`road-setback-edge-1`) follows its base rule's switch, which covers every road
    // edge (D-A07); its off-effect is reported once, on the base rule (ruleOffEffects).
    const baseId = rule.id.replace(/-edge-\d+$/, "");
    rule.enabled = !off.has(baseId as (typeof TOGGLEABLE_RULES)[number]);
  }
  return rules;
}
