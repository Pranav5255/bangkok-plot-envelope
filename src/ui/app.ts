// App state, recompute() and the window.__app test/automation hook (CONTRACT.md).
import {
  listRules, ruleOffEffects, checkDesign, DEFAULT_ASSUMPTIONS, cleanRing, computeEnvelope, TOGGLEABLE_RULES, distanceToNearestM, generateDesigns, capFloors, segmentsIntersect, signedArea, toLngLat, toLocal, validatePlot,
  type BuildingType, type Check, type Design, type Envelope, type LinkStatus, type Plan, type Ring, type Rule, type SiteContext,
} from "../core";
import { MercatorCoordinate } from "maplibre-gl";
import { BuildingLayer, buildingsOnPlot } from "./buildings3d";
import {
  loadBuildings, loadPlatforms, loadRoads, loadZones, gisValues, zonesLoaded,
  type BuildingSet, type LngLat, type LngLatRing, type Platform, type Road, type RoadSet,
} from "./data";
import { MeasureTool } from "./measure";
import { PlotDrawer, type ChangePhase } from "./draw";
import { findFrontage, roadForEdge } from "./frontage";
import { prepareRoadGraph, roadLink } from "./roadlink";
import { OffEffectsScheduler, withEffects } from "./offeffects";
import { createMap, SiteLayers } from "./map";
import { DesignsPanel } from "./designs";
import { BINDING, Panel, YieldPanel, roadLabel, roadShort, type BuildingsView, type RoadView } from "./panel";
import { PRESETS } from "./presets";
import { measureOrbit, type OrbitOptions } from "./perf";
import { Report, type ReportView } from "./report";
import { centroid, lookupSite, type SiteResult } from "./site";
import { decode, encode } from "./urlstate";
import { makeJumpBar, makeRegion, type Region } from "./layout";
import { BottomSheet, PHONE } from "./sheet";

/** What the UI knows so far. Road edge and width stay null when no road is known; never filled with guesses. */
export type PartialContext = Omit<SiteContext, "roadEdge" | "roadRowM" | "stationDistanceM" | "zoneCode"> & {
  zoneCode: string | null;
  roadEdge: number | null;
  roadRowM: number | null;
  stationDistanceM: number | null;
};

interface State {
  plot: LngLatRing | null;
  ctx: PartialContext | null;
  plan: Plan;
  type: BuildingType;
  site: SiteResult | null;
  invalidReason: string | null;
  lastUpdateMs: number;
  dataError: string | null;
  mapNote: string | null;
  drawing: boolean;
  canUndo: boolean;
  // Road and envelope (B02, D-13)
  roads: RoadSet | null;
  platforms: Platform[] | null;
  roadEdge: number | null; // edge of ctx.plot (local CCW ring)
  edgeUserPicked: boolean;
  pickedEdge: number | null;
  detectedEdge: number | null; // what findFrontage chose, for the "faces" label
  road: Road | null;
  rowOverrideM: number | null;
  blankEdges: number[]; // ctx.plot edges the user marked as blank side walls (D-A10); the core ignores road edges
  rowSource: string | null;
  roadNote: string | null;
  station: { name: string; distanceM: number } | null;
  rules: Rule[];
  effectsPending: boolean; // per-rule off-effects are computed after the update (D-26)
  rulesNote: string | null;
  disabledRules: string[];
  highlightRule: string | null;
  envelope: Envelope | null;
  envelopeNote: string | null;
  designs: Design[];
  assumptions: { efficiencyPct: number; avgUnitM2: number };
  checks: Record<string, Check[]>;
  designsNote: string | null;
  /** D-B25: the envelope below 23 m that a design marked fromEnvelope "below-high-rise" was cut from (3D only). */
  belowEnvelope: Envelope | null;
  /** D-B25: the design last drawn in 3D, so the envelope drawn with it is the one it was cut from. */
  shownDesign: Design | null;
  /** D-B28: the user's floor cap per design id (fewer floors than the design has); cleared for a new plot. */
  floorCaps: Record<string, number>;
  origin: LngLat | null;
  tilt: "jump" | "ease" | null; // tilt once after the first envelope of a newly set plot
  // Surrounding buildings and URL state (B03)
  buildings: BuildingSet | null;
  buildingsFailed: boolean;
  hiddenIds: string[]; // buildings standing on the plot, hidden from the 3D layer
  dragging: boolean; // a vertex drag is in progress: no URL write, no building re-check
}

const BUILDINGS_ERROR = "Could not load the surrounding buildings, so the 3D context is not shown. Reload the page to try again.";
export const NO_EDGE_ROAD_NAME = "No public road found along this edge: type its right-of-way";
export const NO_EDGE_ROAD_MSG = "No public road found along this edge: type its right-of-way to compute the envelope.";
export const NO_ROAD_MSG = "No public road found next to this plot. Pick the edge that faces the road and type its width.";
const ROW_SOURCE: Record<string, string> = { bma: "BMA road registry (กทม.)", osm_lanes: "OSM lanes × 3.5 m" };
const rowSourceText = (r: Road) => ROW_SOURCE[r.props.row_source] ?? `class default for ${r.props.class}: estimate`;

function localCcw(ring: LngLatRing): { ring: Ring; origin: LngLat } {
  const o = centroid(ring);
  const r: Ring = ring.map((p) => toLocal(o, p));
  return { ring: signedArea(r) < 0 ? r.reverse() : r, origin: o };
}

/**
 * Why a plot is rejected. The core checks "no area" before "crosses itself", so a symmetric bow-tie (net signed
 * area 0) is reported as collinear. When the core rejects a plot whose outline does cross itself, say so instead.
 * Uses the core's own segment test; it never accepts a plot the core rejects.
 */
function rejectReason(local: Ring): string | null {
  const v = validatePlot(local);
  if (v.ok) return null;
  const r = cleanRing(local), n = r.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) {
        return `The outline crosses itself (edge ${i + 1} meets edge ${j + 1}). Redraw it without crossing lines.`;
      }
    }
  }
  return v.reason;
}

export function boot() {
  const root = document.getElementById("app")!;
  const mapEl = root.querySelector<HTMLElement>("[data-testid=map]")!;
  const mapWrap = root.querySelector<HTMLElement>(".map-wrap")!;
  // D-B22: collapsible regions; map.resize() runs once each size change has finished, so the canvas fills the space.
  const resizeMap = () => map?.resize();
  const dockSum = document.createElement("span");
  dockSum.className = "dock-sum";
  const leftR: Region = makeRegion(root.querySelector<HTMLElement>(".side-left")!, "left", "Inputs", resizeMap);
  const rightR: Region = makeRegion(root.querySelector<HTMLElement>(".side-right")!, "right", "Rules", resizeMap);
  const dockR: Region = makeRegion(root.querySelector<HTMLElement>(".dock")!, "dock", "Designs", resizeMap, dockSum);
  makeJumpBar(root.querySelector<HTMLElement>(".jumpbar")!, [
    { label: "Inputs", id: "sec-inputs", region: leftR }, { label: "Rules", id: "sec-rules", region: rightR },
    { label: "Designs", id: "sec-designs", region: dockR }, { label: "Compare", id: "sec-compare", region: dockR },
  ], () => { if (PHONE.matches && sheet.snapState !== "full") sheet.snap("full"); });
  // D-B23: the Result card is the first thing in the sheet. Desktop: it floats over the map's top-left (>= 1280 px)
  // or heads the inputs column (900-1279 px); phones: it is the bottom sheet's peek.
  const card = document.createElement("section");
  card.className = "hl-card";
  card.setAttribute("data-testid", "headline-card");
  card.setAttribute("aria-label", "Result");
  const sheetEl = root.querySelector<HTMLElement>(".sheet")!;
  sheetEl.prepend(card);
  const sheet = new BottomSheet(sheetEl, card, root);

  const s: State = {
    plot: null, ctx: null, plan: "2556", type: "condo", site: null, invalidReason: null,
    lastUpdateMs: 0, dataError: null, mapNote: null, drawing: false, canUndo: false,
    roads: null, platforms: null, roadEdge: null, edgeUserPicked: false, pickedEdge: null, detectedEdge: null, road: null,
    rowOverrideM: null, blankEdges: [], rowSource: null, roadNote: null, station: null, rules: [], effectsPending: false, rulesNote: null, disabledRules: [], highlightRule: null, envelope: null, envelopeNote: null,
    designs: [], checks: {}, designsNote: null, belowEnvelope: null, shownDesign: null, origin: null, floorCaps: {},
    assumptions: { efficiencyPct: Math.round(DEFAULT_ASSUMPTIONS.efficiency * 100 * 100) / 100, avgUnitM2: DEFAULT_ASSUMPTIONS.avgUnitM2 },
    tilt: null, buildings: null, buildingsFailed: false, hiddenIds: [], dragging: false,
  };
  let buildingLayer: BuildingLayer | null = null;
  let roadError: string | null = null;
  let layers: SiteLayers | null = null;
  const effects = new OffEffectsScheduler(ruleOffEffects);

  function roadView(): RoadView | null {
    const plot = s.ctx?.plot;
    if (!plot || s.site?.kind !== "one" || s.invalidReason) return null;
    const conflict = s.road?.props.bma_name ? s.roads?.conflicts.get(s.road.props.bma_name) ?? null : null;
    return {
      pending: !s.roads || !s.platforms,
      name: s.road ? roadLabel(s.road.props) : s.edgeUserPicked && s.roadEdge != null ? NO_EDGE_ROAD_NAME : null,
      rowM: s.ctx?.roadRowM ?? null,
      source: s.rowSource,
      guess: s.rowOverrideM == null && s.road && (s.road.props.row_source === "class_default" || s.road.props.row_source === "osm_lanes")
        ? { kind: s.road.props.row_source, cls: s.road.props.class } : null,
      override: s.rowOverrideM,
      edges: plot.map((p, i) => Math.hypot(plot[(i + 1) % plot.length][0] - p[0], plot[(i + 1) % plot.length][1] - p[1])),
      roadEdge: s.roadEdge,
      blankEdges: s.blankEdges,
      detectedEdge: s.detectedEdge,
      detectedName: s.detectedEdge != null && s.road && s.detectedEdge === s.roadEdge ? roadLabel(s.road.props) : null,
      detectedShort: s.detectedEdge != null && s.road && s.detectedEdge === s.roadEdge ? roadShort(s.road.props) : null,
      note: s.roadNote,
      conflictRows: conflict && conflict.length > 1 ? conflict : null,
      station: s.station,
      stationMissing: !!s.platforms && s.platforms.length === 0,
    };
  }

  const report = new Report();
  const reportView = (): ReportView => {
    const rv = roadView();
    return {
      plot: s.ctx?.plot ?? null, invalidReason: s.invalidReason, plan: s.plan,
      zoneCode: s.site?.kind === "one" ? s.site.code : null,
      roadName: rv?.name ?? null, roadRowM: rv?.rowM ?? null, roadSource: rv?.source ?? null,
      blankEdges: s.roadEdge != null ? s.blankEdges.filter((e) => e !== s.roadEdge) : [],
      type: s.type, rules: s.rules, disabledRules: s.disabledRules, envelope: s.envelope, designs: s.designs, checks: s.checks, assumptions: s.assumptions,
      selectedId: s.shownDesign && s.designs.includes(s.shownDesign) ? s.shownDesign.id : null,
    };
  };
  const yieldPanel = new YieldPanel({
    onEfficiency: (pct) => {
      if (!Number.isFinite(pct) || pct < 1 || pct > 100) return "Efficiency must be between 1 and 100 percent. The value was not applied.";
      s.assumptions = { ...s.assumptions, efficiencyPct: pct }; recompute(); return null;
    },
    onUnitSize: (m2) => {
      if (!Number.isFinite(m2) || m2 <= 0) return "Unit size must be a number greater than 0 m². The value was not applied.";
      s.assumptions = { ...s.assumptions, avgUnitM2: m2 }; recompute(); return null;
    },
  });
  // D-B27: picking a design card frames its height (onPick fires on a card click only, not on every render).
  const designsPanel = new DesignsPanel((d) => drawDesign(d), () => frameView(), (id, n) => setFloorCap(id, n));
  /** D-B28: caps design `id` at `n` floors (null or the full count: no cap) and recomputes live. */
  function setFloorCap(id: string, n: number | null) {
    const caps = { ...s.floorCaps };
    if (n == null || !Number.isInteger(n) || n < 1) delete caps[id]; else caps[id] = n;
    s.floorCaps = caps;
    recompute();
  }
  const designsView = () => {
    let emptyReason: string | null = null;
    if (s.envelope && !s.designsNote && s.designs.length === 0) {
      const lab = (b: string) => BINDING[b] ?? b;
      emptyReason = s.envelope.floors.length === 0
        ? `Nothing can be built on this plot. Removed by: ${s.envelope.binding.map(lab).join(", ") || "the setbacks"}.`
        : `The allowed envelope is too small for a design that passes every check. Binding: ${s.envelope.binding.map(lab).join(", ") || "the envelope"}.`;
    }
    return { designs: s.designs, checks: s.checks, plot: s.ctx?.plot ?? null, note: s.designsNote, emptyReason };
  };
  const render = () => { panel.render({
    hasPlot: !!s.plot,
    localPlot: s.ctx?.plot ?? null,
    invalidReason: s.invalidReason,
    site: s.site,
    plan: s.plan,
    type: s.type,
    zonesPending: !!s.plot && !s.invalidReason && !zonesLoaded(s.plan) && !s.dataError,
    dataError: [s.dataError, roadError, s.buildingsFailed ? BUILDINGS_ERROR : null].filter(Boolean).join(" ") || null,
    mapNote: s.mapNote,
    drawing: s.drawing,
    canUndo: s.canUndo,
    road: roadView(),
    envelope: s.envelope,
    rules: s.rules,
    effectsPending: s.effectsPending,
    rulesNote: s.rulesNote,
    disabledRules: s.disabledRules,
    highlightRule: s.highlightRule,
    gis: s.site?.kind === "one" ? gisValues(s.plan, s.site.code) : null,
    envelopeNote: s.envelopeNote,
    designs: s.designs, checks: s.checks, designsNote: s.designsNote,
    buildings: buildingsView(),
    assumptions: s.assumptions,
    dataDates: { zones: zonesLoaded(s.plan)?.fetched || null, roads: s.roads?.fetched ?? null },
  }); designsPanel.render(designsView());
    dockSum.textContent = designsPanel.summary;
    yieldPanel.render({ ...s.assumptions, designs: s.designs.map((d) => ({ id: d.id, name: d.name, nsaM2: d.nsaM2, units: d.units })) });
    report.update(reportView()); };

  /** Draws the selected design (solid) beside the translucent envelope; null clears it. */
  function drawDesign(d: Design | null) {
    const changed = d?.id !== s.shownDesign?.id;
    s.shownDesign = d;
    // D-B25: the print report gives the selected design's full checklist, so it follows a card click.
    if (changed) report.update(reportView());
    if (!layers) return;
    drawEnvelope(s.origin);
    layers.setDesign(s.origin, d && s.origin ? d.floors.map((fl) => ({ z: fl.z, top: fl.z + fl.h, polygon: fl.polygon })) : []);
  }

  function buildingsView(): BuildingsView {
    const b = s.buildings;
    if (s.buildingsFailed) return { state: "error" };
    if (!b) return { state: "loading" };
    const sourceName = b.source && /overture/i.test(b.source) ? "Overture" : b.source ? b.source.split(",")[0] : null;
    return {
      state: "ready", total: b.total, estimated: b.estimated, sourceName, release: b.release, fetched: b.fetched,
      gobYear: b.gobYear, hidden: s.hiddenIds.length,
    };
  }

  /** Hides the buildings standing on the current plot. Run when a plot is set or a drag ends, never per frame. */
  function updateHidden() {
    if (!s.buildings) return;
    const t0 = performance.now();
    s.hiddenIds = s.invalidReason ? [] : buildingsOnPlot(s.buildings.index, s.plot);
    buildingLayer?.hide(s.hiddenIds);
    performance.measure("buildings:hide", { start: t0 }); // timing only, read by perf checks
  }

  /** Builds the share link for the current state. The address bar is never written (D-13). */
  function shareLink(): string | null {
    const plot = s.plot && s.plot.length ? s.plot : null;
    if (!plot) return null;
    return location.origin + location.pathname + encode({
      plot,
      edge: s.edgeUserPicked ? s.pickedEdge : null,
      width: s.rowOverrideM,
      type: s.type,
      plan: s.plan,
      blank: s.blankEdges.length ? [...s.blankEdges] : null,
    });
  }

  /** Road edge, width and source for the current plot (D-13). Fills s.road*, returns nothing. */
  function resolveRoad(plot: Ring, origin: LngLat) {
    const roads = s.roads!.roads;
    const n = plot.length;
    if (s.edgeUserPicked && (s.pickedEdge == null || s.pickedEdge >= n)) { s.edgeUserPicked = false; s.pickedEdge = null; }
    const auto = findFrontage(plot, roads, origin);
    s.detectedEdge = auto?.edge ?? null;
    let edge: number | null, match;
    if (s.edgeUserPicked) {
      edge = s.pickedEdge;
      match = edge === auto?.edge ? auto : roadForEdge(edge!, plot, roads, origin);
    } else {
      edge = auto?.edge ?? null;
      match = auto;
    }
    s.roadEdge = edge;
    let baseRow: number | null = null;
    if (match && match.road.props.row_m != null) {
      s.road = match.road;
      baseRow = match.road.props.row_m;
      s.rowSource = rowSourceText(match.road);
    } else {
      // No road along this edge: nothing is carried over from another edge (AUDIT-4 critical 4, D-13 as amended by
      // D-25). The user types this edge's right-of-way; until then nothing is computed.
      s.rowSource = null;
      if (s.rowOverrideM == null || edge == null) s.roadNote = s.edgeUserPicked && edge != null ? NO_EDGE_ROAD_MSG : NO_ROAD_MSG;
    }
    if (s.rowOverrideM != null) s.rowSource = "typed by user (override)";
    return s.rowOverrideM ?? baseRow;
  }

  /**
   * MR33 ข้อ 2 road link at both ROW tiers (D-B14): does the frontage road run on to another public road ≥ 10 m /
   * ≥ 18 m? A typed width replaces the frontage way's own. With no mapped road along the edge (width typed) it cannot
   * be checked: "unknown", so the gate shows a flag instead of a silent pass.
   */
  function frontageLink(): SiteContext["frontageLink"] {
    const tier = (min: number): LinkStatus => s.road && s.roads
      ? roadLink(s.road, s.roads.roads, min, s.rowOverrideM, s.roads.boxes)
      : { status: "unknown", reason: `no mapped public road runs along this edge, so whether it joins another public road ≥ ${min} m was not checked` };
    return { row10: tier(10), row18: tier(18) };
  }

  function stationDistance(plot: Ring, origin: LngLat): number | null {
    if (!s.platforms) return null;
    let best: { name: string; distanceM: number } | null = null;
    for (const p of s.platforms) {
      const d = distanceToNearestM(plot, [p.ring.map((q) => toLocal(origin, q))]);
      if (d != null && (!best || d < best.distanceM)) best = { name: p.nameTh ? `${p.name} (${p.nameTh})` : p.name, distanceM: d };
    }
    s.station = best;
    return best?.distanceM ?? null;
  }

  function drawSite(origin: LngLat | null) {
    if (!layers) return;
    const plot = s.ctx?.plot;
    const e = s.roadEdge;
    const edge: [LngLat, LngLat] | null = plot && origin && e != null && e < plot.length
      ? [toLngLat(origin, plot[e]), toLngLat(origin, plot[(e + 1) % plot.length])] : null;
    layers.setFrontage(s.road?.feature ?? null, edge);
    drawEnvelope(origin);
  }

  /** The envelope in 3D: the one the shown design was cut from (D-B25), else the plot's envelope. */
  function drawEnvelope(origin: LngLat | null) {
    if (!layers) return;
    const f2f = s.ctx?.floorToFloorM ?? (s.type === "office" ? 3.6 : 3.0);
    const env = s.shownDesign?.fromEnvelope === "below-high-rise" && s.belowEnvelope && s.designs.includes(s.shownDesign) ? s.belowEnvelope : s.envelope;
    // MR55 ข้อ 44's plane, measured from the road edge (the same edge and width the core used), unless switched off.
    const c = s.ctx;
    const re = c?.roadEdge, row = c?.roadRowM;
    const plane = c && re != null && row != null && re >= 0 && re < c.plot.length && !(c.disabledRules ?? []).includes("height-plane")
      ? { a: c.plot[re], b: c.plot[(re + 1) % c.plot.length], rowM: row } : null;
    layers.setEnvelope(origin, env && origin ? env.floors.map((fl) => ({ z: fl.z, top: fl.z + f2f, polygon: fl.polygon })) : [], plane);
  }

  /** Designs and their checklists for a valid envelope. Failures are shown, never swallowed. */
  function computeDesigns(ctx: SiteContext, env: Envelope) {
    try {
      // D-B25: all five designs, with notes. D-B28: then the user's floor cap, if any (checked again below).
      const designs = generateDesigns(ctx, env, { all: true }).map((d) => (s.floorCaps[d.id] ? capFloors(ctx, d, s.floorCaps[d.id]) : d));
      const checks: Record<string, Check[]> = {};
      for (const d of designs) checks[d.id] = checkDesign(ctx, d);
      s.belowEnvelope = designs.some((d) => d.fromEnvelope === "below-high-rise") ? computeEnvelope(ctx, { belowHighRise: true }) : null;
      s.designs = designs;
      s.checks = checks;
    } catch (err) {
      s.designs = [];
      s.checks = {};
      const msg = err instanceof Error ? err.message : String(err);
      s.designsNote = /not implemented/.test(msg) ? "Designs: not available yet" : `Designs could not be computed: ${msg}`;
    }
  }

  function recompute() {
    const t0 = performance.now();
    s.site = null;
    s.invalidReason = null;
    s.ctx = null;
    s.road = null;
    s.roadEdge = null;
    s.detectedEdge = null;
    s.rowSource = null;
    s.roadNote = null;
    s.station = null;
    s.envelope = null;
    s.rules = [];
    s.rulesNote = null;
    s.envelopeNote = null;
    s.designs = [];
    s.belowEnvelope = null;
    s.checks = {};
    s.designsNote = null;
    let origin: LngLat | null = null;
    if (s.plot && s.plot.length > 0) {
      let local: Ring;
      if (s.plot.length >= 3) ({ ring: local, origin } = localCcw(s.plot));
      else local = s.plot.map((p) => toLocal(s.plot![0], p));
      s.invalidReason = rejectReason(local);
      if (!s.invalidReason) s.site = lookupSite(s.plot, s.plan);
      const ctx: PartialContext = {
        plot: local,
        zoneCode: s.site?.kind === "one" ? s.site.code : null,
        plan: s.plan,
        type: s.type,
        roadEdge: null,
        roadRowM: null,
        stationDistanceM: null,
        disabledRules: [...s.disabledRules],
        ...(s.blankEdges.length ? { blankWallEdges: [...s.blankEdges] } : {}), // D-A10: none = the context as before
        assumptions: { efficiency: s.assumptions.efficiencyPct / 100, avgUnitM2: s.assumptions.avgUnitM2 },
      };
      s.ctx = ctx;
      // Invalid, outside or multi-zone: nothing is computed (envelope null, designs []).
      if (s.site?.kind === "one" && origin && s.roads && s.platforms) {
        const row = resolveRoad(local, origin);
        ctx.roadEdge = s.roadEdge;
        ctx.roadRowM = row;
        ctx.stationDistanceM = stationDistance(local, origin);
        if (row != null) ctx.frontageLink = frontageLink();
        const n = local.length;
        if (ctx.roadEdge != null && Number.isInteger(ctx.roadEdge) && ctx.roadEdge >= 0 && ctx.roadEdge < n
          && row != null && Number.isFinite(row) && row > 0 && ctx.zoneCode) {
          try {
            s.rules = listRules(ctx as SiteContext);
          } catch (err) {
            s.rules = [];
            s.rulesNote = `Rules could not be listed: ${err instanceof Error ? err.message : String(err)}`;
          }
          try {
            s.envelope = computeEnvelope(ctx as SiteContext);
            computeDesigns(ctx as SiteContext, s.envelope);
          } catch (err) {
            s.envelope = null;
            const msg = err instanceof Error ? err.message : String(err);
            s.envelopeNote = /not implemented/.test(msg)
              ? "Allowed envelope: not available yet (core pending)"
              : `Allowed envelope could not be computed: ${msg}`;
          }
          // Off-effects of the switchable rules run after this update (D-26): memo hit → now, else deferred.
          if (s.rules.some((r) => TOGGLEABLE_RULES.includes(r.id as never))) {
            const c = ctx as SiteContext;
            const hit = effects.request(c, s.envelope ?? undefined, (fx) => {
              if (s.ctx !== ctx) return;
              s.rules = withEffects(s.rules, fx);
              s.effectsPending = false;
              render();
            });
            if (hit) s.rules = withEffects(s.rules, hit);
            else s.effectsPending = true;
          }
        } else {
          s.rulesNote = "The plot is valid, but the road is missing: pick the edge that faces the road and type its right-of-way";
        }
      }
    }
    s.origin = origin;
    drawSite(origin);
    s.lastUpdateMs = performance.now() - t0;
    render();
    if (s.tilt && s.envelope && s.envelope.floors.length > 0) {
      if (map.getPitch() < 45) {
        if (s.tilt === "jump") map.jumpTo({ pitch: 50 });
        else { map.easeTo({ pitch: 50, duration: 700 }); map.once("moveend", () => frameView()); } // D-B27: a drawn plot too
      } else if (s.tilt === "ease") frameView();
      s.tilt = null;
    }
  }

  /**
   * A new or reshaped plot. A fresh plot (drawing closed, preset, setPlot, URL) or a changed vertex count drops the
   * edge pick and the typed width; only the URL restore re-applies edge and width after it.
   */
  function plotChanged(ring: LngLatRing | null, fresh: boolean) {
    const countChanged = (ring?.length ?? 0) !== (s.plot?.length ?? 0);
    if (fresh || countChanged) {
      s.edgeUserPicked = false;
      s.pickedEdge = null;
    }
    if (fresh || countChanged) s.rowOverrideM = null;
    if (fresh || countChanged) s.blankEdges = []; // blank walls belong to the edges they were ticked for (D-A10)
    if (fresh || countChanged) s.floorCaps = {}; // D-B28: a floor cap belongs to the plot it was set on
    if (!ring || ring.length === 0) s.disabledRules = []; // cleared plot: back to the legal envelope
    s.plot = ring;
  }

  const loadPlan = (plan: Plan) =>
    loadZones(plan).then(
      () => { if (s.dataError?.includes(plan)) s.dataError = null; },
      () => { s.dataError = `Could not load the ${plan === "draft" ? "draft" : "2556"} plan zones. Reload the page to try again.`; },
    );

  /** What-if toggle (R25, D-16): only the three toggleable envelope rules; anything else is ignored. */
  function setRuleEnabled(id: string, enabled: boolean) {
    if (!TOGGLEABLE_RULES.includes(id as never)) return;
    const has = s.disabledRules.includes(id);
    if (enabled === !has) return;
    s.disabledRules = enabled ? s.disabledRules.filter((x) => x !== id) : [...s.disabledRules, id];
    recompute();
  }
  /** Marks plot edge `i` (ctx.plot order) as a blank side wall or not (D-A10), and recomputes live. */
  function setBlankWall(i: number, blank: boolean) {
    if (!s.ctx || !Number.isInteger(i) || i < 0 || i >= s.ctx.plot.length) return;
    if (blank === s.blankEdges.includes(i)) return;
    s.blankEdges = blank ? [...s.blankEdges, i].sort((a, b) => a - b) : s.blankEdges.filter((e) => e !== i);
    recompute();
  }
  /** Row style only; the 3D highlight waits for R01. */
  function syncHighlight() {
    rightR.body.querySelectorAll<HTMLElement>(".rule.highlight").forEach((e) => e.classList.remove("highlight"));
    if (s.highlightRule) rightR.body.querySelector<HTMLElement>(`[data-testid="rule-${s.highlightRule}"]`)?.classList.add("highlight");
  }

  const panel = new Panel({ top: root.querySelector<HTMLElement>(".topbar")!, left: leftR.body, right: rightR.body, card, mapWrap }, {
    onUndo: () => drawer?.undo(),
    onDraw: () => { measure?.stop(); sheet.snap("peek"); if (drawer) drawer.start(); else drawPending = true; },
    onShare: shareLink,
    onType: (t) => { s.type = t; recompute(); },
    onEdge: (i) => {
      if (!s.ctx || !Number.isInteger(i) || i < 0 || i >= s.ctx.plot.length) return;
      // A typed width belongs to the edge it was typed for; picking another edge drops it, so no width is carried over.
      if (i !== s.roadEdge) s.rowOverrideM = null;
      s.blankEdges = s.blankEdges.filter((e) => e !== i); // the road edge has no neighbour wall (D-A10)
      s.edgeUserPicked = true;
      s.pickedEdge = i;
      recompute();
    },
    onWidth: (m) => { s.rowOverrideM = m; recompute(); },
    onBlankWall: (i, blank) => setBlankWall(i, blank),
    onPreset: (p) => { sheet.snap("peek"); void loadPlot(p.ring); },
    onRuleToggle: (id, enabled) => setRuleEnabled(id, enabled),
    onRuleHover: (id) => { if (s.highlightRule !== id) { s.highlightRule = id; syncHighlight(); } },
    onPlan: (p) => {
      s.plan = p;
      recompute();
      if (!zonesLoaded(p)) void loadPlan(p).then(recompute);
    },
  }, PRESETS);
  panel.legendEl.before(yieldPanel.el);
  dockR.body.append(designsPanel.el);

  const { map, loaded } = createMap(mapEl, (msg) => { s.mapNote = msg; render(); });
  map.once("idle", () => performance.mark("map:first-idle")); // timing only, read by perf checks
  // D-B22: backstop for panel collapse/expand. A heavy 3D frame can delay the CSS transition past the transitionend /
  // timeout callback, so also resize once the map box has stopped changing size for 120 ms.
  let sizeTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSize = "";
  new ResizeObserver(() => {
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => {
      const key = `${mapEl.clientWidth}x${mapEl.clientHeight}`;
      const c = map.getCanvas();
      if (key !== lastSize || Math.round(c.clientWidth) !== mapEl.clientWidth || Math.round(c.clientHeight) !== mapEl.clientHeight) { lastSize = key; map.resize(); }
    }, 120);
  }).observe(mapEl);
  let drawer: PlotDrawer | null = null;
  let measure: MeasureTool | null = null;
  let drawPending = false; // "Draw plot" pressed before the map and zones were ready: start drawing as soon as they are
  // D-B24: clicks on the map while drawing is pending are kept and placed once the drawer exists, so no corner is lost.
  const earlyClicks: LngLat[] = [];
  map.on("click", (e) => { if (drawPending && !drawer) earlyClicks.push([e.lngLat.lng, e.lngLat.lat]); });
  const zones2556 = loadPlan("2556");
  // Roads and platforms load in parallel with the 2556 zones. A failure is shown in the panel; nothing is guessed.
  const roadsReady = loadRoads().then(
    (set) => { s.roads = set; prepareRoadGraph(set.roads); layers?.setRoads(set.geojson); },
    () => { roadError = "Could not load the road data, so no road width or envelope can be computed. Reload the page to try again."; },
  );
  const platformsReady = loadPlatforms().then(
    (p) => { s.platforms = p; },
    () => { s.platforms = []; roadError = (roadError ? roadError + " " : "") + "Could not load the BTS/MRT platforms; station distance is unknown."; },
  );
  const ready = Promise.all([loaded, zones2556]).then(() => {
    layers = new SiteLayers(map); // before the plot layers, so roads sit under the plot
    if (s.roads) layers.setRoads(s.roads.geojson);
    drawer = new PlotDrawer(
      map,
      (ring, phase: ChangePhase) => {
        plotChanged(ring.length ? ring : null, phase === "drawn"); // [] = undo back to an open drawing (D-B21)
        if (phase === "drawn") s.tilt = "ease";
        s.dragging = phase === "drag";
        recompute();
        if (phase !== "drag") { updateHidden(); render(); }
      },
      (drawing) => { s.drawing = drawing; render(); },
    );
    drawer.onHistory = (can) => { if (can !== s.canUndo) { s.canUndo = can; render(); } };
    measure = new MeasureTool(map, mapEl, () => { sheet.snap("peek"); if (drawer?.isDrawing) drawer.cancel(); }, panel.measureSlot);
    drawer.blocked = () => measure?.isActive ?? false;
    if (s.plot) drawer.setRing(s.plot);
    if (drawPending) { drawPending = false; drawer.start(); drawer.replay(earlyClicks.splice(0)); }
    layers.placeMassing(); // the plot layers now exist: put the 3D massing under the vertices, above the outline
    map.on("style.load", () => layers?.placeMassing());
    recompute();
  });
  // Buildings (6.6 MB) load after the zones and the first map paint, so they never hold up either.
  void ready.then(() => new Promise<void>((resolve) => {
    if (map.loaded()) return resolve();
    map.once("idle", () => resolve());
    setTimeout(resolve, 1500); // a slow basemap tile must not hold the buildings back for long
  })).then(() => loadBuildings()).then(
    (set) => {
      s.buildings = set;
      buildingLayer = new BuildingLayer(map);
      buildingLayer.setData(set);
      map.once("idle", () => performance.mark("buildings:rendered"));
      updateHidden();
      render();
    },
    () => { s.buildingsFailed = true; render(); },
  );
  void zones2556.then(recompute);
  void Promise.all([roadsReady, platformsReady]).then(recompute);

  /** Frames a plot set from outside (preset, URL, test hook) so its corners are far enough apart to drag. */
  function reveal(ring: LngLatRing) {
    let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); }
    card.hidden = false; // D-B26: a plot is coming, so the card will show; frame the plot around it, not under it
    map.fitBounds([[w, so], [e, n]], { padding: revealPadding(), maxZoom: 18, duration: 0 });
  }

  /**
   * D-B23 / D-B27: screen point (map pixels) of a point `altM` metres above the ground, through the matrix the map draws
   * with (mercator 0..1 → clip space), so it matches the 3D layers. Null if MapLibre does not expose it.
   */
  function projectAlt(ll: LngLat, altM: number): [number, number] | null {
    type Cam = { projectedCamera?: { mercatorMatrix?: ArrayLike<number> } };
    const cam = ((map as unknown as { _camera?: Cam })._camera ?? (map as unknown as Cam)).projectedCamera; // MapLibre internal
    const m = cam?.mercatorMatrix;
    if (!m) return null;
    const c = MercatorCoordinate.fromLngLat({ lng: ll[0], lat: ll[1] }, altM);
    const x = m[0] * c.x + m[4] * c.y + m[8] * c.z + m[12], y = m[1] * c.x + m[5] * c.y + m[9] * c.z + m[13];
    const w = m[3] * c.x + m[7] * c.y + m[11] * c.z + m[15];
    if (!(w > 0)) return null; // behind the camera
    return [((x / w + 1) / 2) * mapEl.clientWidth, ((1 - y / w) / 2) * mapEl.clientHeight];
  }

  /** D-B27: corners closer than this on screen could not be told apart for a drag (R02 drags 25 px). */
  const MIN_EDGE_PX = 32;
  /**
   * D-B27: frames the plot AND what stands on it, up to the selected design's height and the drawn envelope's top, inside
   * the visible map (the same padding as reveal: card, sheet). Measures the corners at the ground and at that height
   * through projectAlt, then corrects with synchronous jumpTo steps (no animation, so a project() right after setPlot
   * stays exact, and one camera change on screen): zoom out (around the centre) while the content is larger than the
   * free area, never so far that two corners come closer than MIN_EDGE_PX (then the pitch is lowered instead), and
   * shift the centre (in clamped steps, so a point near the horizon is never used) until it sits in the free area.
   * Does nothing when everything already fits.
   */
  function frameView() {
    const ring = s.plot;
    if (!ring || ring.length < 3 || s.invalidReason || !s.envelope || s.envelope.floors.length === 0 || s.dragging || drawer?.isDrawing) return;
    const shownEnv = s.shownDesign?.fromEnvelope === "below-high-rise" && s.belowEnvelope ? s.belowEnvelope : s.envelope;
    const top = Math.max(shownEnv.maxHeightM, s.shownDesign && s.designs.includes(s.shownDesign) ? s.shownDesign.heightM : 0);
    if (!(top > 0)) return;
    const W = mapEl.clientWidth, H = mapEl.clientHeight;
    if (W < 50 || H < 50) return;
    const pad = revealPadding();
    const box = { l: pad.left, r: W - pad.right, t: pad.top, b: H - pad.bottom };
    if (box.r - box.l < 40 || box.b - box.t < 40) return;
    const measure = () => {
      const ground = ring.map((p) => map.project(p));
      const tops = ring.map((p) => projectAlt(p, top));
      if (tops.some((p) => !p)) return null;
      const xs = [...ground.map((p) => p.x), ...tops.map((p) => p![0])], ys = [...ground.map((p) => p.y), ...tops.map((p) => p![1])];
      let minEdge = Infinity;
      for (let i = 0; i < ground.length; i++) {
        const a = ground[i], c = ground[(i + 1) % ground.length];
        minEdge = Math.min(minEdge, Math.hypot(a.x - c.x, a.y - c.y));
      }
      return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys), minEdge };
    };
    // Start from the plot in the middle of the map (the view may have been panned far off, where perspective would
    // distort every measurement), unless it already fits.
    const m0 = measure();
    if (m0 && m0.l >= box.l - 1 && m0.r <= box.r + 1 && m0.t >= box.t - 1 && m0.b <= box.b + 1) return;
    map.jumpTo({ center: centroid(ring) });
    for (let k = 0; k < 12; k++) {
      const m = measure();
      if (!m) return;
      if (m.l >= box.l - 1 && m.r <= box.r + 1 && m.t >= box.t - 1 && m.b <= box.b + 1) return;
      const want = Math.min(((box.r - box.l) / Math.max(1, m.r - m.l)) * 0.95, ((box.b - box.t) / Math.max(1, m.b - m.t)) * 0.95);
      if (want < 1) {
        const floor = Math.min(1, MIN_EDGE_PX / Math.max(1, m.minEdge));
        const pitch = map.getPitch();
        if (want >= floor) { map.jumpTo({ zoom: map.getZoom() + Math.log2(want) }); continue; }
        if (pitch > 20) { map.jumpTo({ zoom: map.getZoom() + Math.log2(floor), pitch: Math.max(20, pitch - 10) }); continue; }
        if (floor < 1) { map.jumpTo({ zoom: map.getZoom() + Math.log2(floor) }); continue; }
        // As small and as flat as allowed: only centre it.
      }
      // Shift: the content's centre to the free area's centre, in steps the ground can take (never near the horizon).
      const dx = (box.l + box.r) / 2 - (m.l + m.r) / 2, dy = (box.t + box.b) / 2 - (m.t + m.b) / 2;
      const x = Math.min(W * 0.95, Math.max(W * 0.05, W / 2 - dx)), y = Math.min(H * 0.95, Math.max(H * 0.35, H / 2 - dy));
      if (Math.abs(x - W / 2) < 1 && Math.abs(y - H / 2) < 1) return;
      map.jumpTo({ center: map.unproject([x, y]) });
    }
  }

  /**
   * Padding that keeps a framed plot (and the design rising from it) clear of what covers the map (D-B22, D-B23).
   * Phones: the bottom sheet's peek covers the map's bottom. Desktop with the card floating over a map >= 700 px wide:
   * pad the LEFT by the card, so a tall design rises beside it, not into it. A narrower map with a floating card
   * (a side panel opened over a small screen) keeps the D-B22 top padding. The card in the inputs column: no cover.
   */
  function revealPadding() {
    const mw = mapEl.clientWidth || 600, mh = mapEl.clientHeight || 400;
    const side = Math.min(80, Math.round(mw * 0.1));
    if (PHONE.matches) {
      const peek = sheet.peekHeight();
      return { top: Math.min(40, Math.round(mh * 0.08)), bottom: Math.min(peek + 24, Math.round(mh * 0.6)), left: side, right: side };
    }
    const m = mapEl.getBoundingClientRect(), c = card.getBoundingClientRect();
    const covers = c.width > 0 && c.left < m.right && c.right > m.left && c.top < m.bottom && c.bottom > m.top;
    if (!covers) return { top: 80, bottom: Math.min(80, Math.round(mh * 0.12)), left: 80, right: 80 };
    if (mw >= 700) return { top: 80, bottom: Math.min(80, Math.round(mh * 0.12)), left: Math.round(c.right - m.left) + 40, right: 60 };
    const cardBottom = c.top - m.top + Math.max(c.height, card.classList.contains("min") ? 0 : 150);
    const top = Math.min(Math.max(80, cardBottom + 24), Math.round(mh * 0.45));
    return { top, bottom: Math.min(80, Math.round(mh * 0.12)), left: 80, right: 80 };
  }

  /**
   * The one path for a plot set from outside: test hook, preset and URL. Resets the picked edge, typed width and
   * carried-over road (B02 review note 2); `restore` (URL only) then re-applies edge and width. One recompute.
   */
  async function loadPlot(ring: LngLat[] | null, restore?: { edge: number | null; width: number | null; blank?: number[] | null }) {
    await ready;
    if (s.plan !== "2556") await loadPlan(s.plan);
    await Promise.all([roadsReady, platformsReady]);
    plotChanged(Array.isArray(ring) ? ring.map((p) => [Number(p?.[0]), Number(p?.[1])] as LngLat) : null, true);
    if (restore?.edge != null && s.plot && restore.edge < s.plot.length) { s.edgeUserPicked = true; s.pickedEdge = restore.edge; }
    if (restore?.width != null) s.rowOverrideM = restore.width;
    if (restore?.blank && s.plot) s.blankEdges = restore.blank.filter((e) => e < s.plot!.length);
    s.tilt = "jump"; // programmatic: no camera animation, so a following project() call is exact
    s.dragging = false;
    drawer?.setRing(s.plot);
    if (s.plot && s.plot.length && s.plot.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) reveal(s.plot);
    recompute();
    updateHidden();
    render();
    frameView(); // D-B27: after the tilt, so the tall design and the envelope top are in view
  }

  // Boot from the URL (R33): plan, then type, then the plot through loadPlot, then edge and width; one recompute.
  const fromUrl = decode(location.hash, location.search);
  // The opened link leaves a clean address bar (D-13).
  if (location.hash || location.search) history.replaceState(history.state, "", location.pathname);
  if (fromUrl.plan) s.plan = fromUrl.plan;
  if (s.plan !== "2556" && !fromUrl.plot) void loadPlan(s.plan).then(recompute);
  if (fromUrl.type) s.type = fromUrl.type;
  if (fromUrl.plot) {
    void loadPlot(fromUrl.plot, { edge: fromUrl.edge, width: fromUrl.width, blank: fromUrl.blank });
  }

  const app = {
    getState: () => ({
      plot: s.plot ? s.plot.map((p) => [p[0], p[1]]) : null,
      ctx: s.ctx,
      rules: s.rules,
      envelope: s.envelope,
      designs: s.designs,
      checks: s.checks,
      lastUpdateMs: s.lastUpdateMs,
      hiddenBuildingIds: [...s.hiddenIds], // existing buildings on the plot, hidden from the 3D view (D-23)
    }),
    setPlot: (ring: LngLat[]) => loadPlot(ring),
    setFloorCap: (id: string, n: number | null) => setFloorCap(id, n), // D-B28
    setRuleEnabled,
    setBlankWall, // D-A10: optional automation hook, same path as the panel checkboxes
    getView: () => {
      const c = map.getCenter();
      return { center: [c.lng, c.lat] as LngLat, zoom: map.getZoom() };
    },
    project: (ll: LngLat) => {
      const p = map.project(ll);
      return [p.x, p.y] as [number, number];
    },
    /**
     * D-B23 (optional, for layout checks): like project(), for a point `altM` metres above the ground, through the
     * matrix the map draws with (mercator 0..1 → clip space). Returns null if MapLibre does not expose it.
     */
    projectAlt,
    /** Orbits the camera and returns frame-time stats in ms (R34, D-27). Optional: not part of the core contract. */
    measureOrbit: (opts?: OrbitOptions) => measureOrbit(map, opts),
  };
  (window as unknown as { __app: typeof app }).__app = app;
  render();
}
