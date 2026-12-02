// App state, recompute() and the window.__app test/automation hook (CONTRACT.md).
import {
  cleanRing, computeEnvelope, distanceToNearestM, segmentsIntersect, signedArea, toLngLat, toLocal, validatePlot,
  type BuildingType, type Envelope, type Plan, type Ring, type SiteContext,
} from "../core";
import { loadPlatforms, loadRoads, loadZones, zonesLoaded, type LngLat, type LngLatRing, type Platform, type Road, type RoadSet } from "./data";
import { PlotDrawer, type ChangePhase } from "./draw";
import { findFrontage, roadForEdge } from "./frontage";
import { createMap, SiteLayers } from "./map";
import { Panel, roadLabel, type RoadView } from "./panel";
import { centroid, lookupSite, type SiteResult } from "./site";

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
  // Road and envelope (B02, D-13)
  roads: RoadSet | null;
  platforms: Platform[] | null;
  roadEdge: number | null; // edge of ctx.plot (local CCW ring)
  edgeUserPicked: boolean;
  pickedEdge: number | null;
  detectedEdge: number | null; // what findFrontage chose, for the "faces" label
  road: Road | null;
  lastRoad: { name: string; rowM: number } | null; // the last road found for this plot, for "carried over"
  rowOverrideM: number | null;
  rowSource: string | null;
  roadNote: string | null;
  station: { name: string; distanceM: number } | null;
  envelope: Envelope | null;
  envelopeNote: string | null;
  tilt: "jump" | "ease" | null; // tilt once after the first envelope of a newly set plot
}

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
  const panelEl = root.querySelector<HTMLElement>(".panel")!;

  const s: State = {
    plot: null, ctx: null, plan: "2556", type: "condo", site: null, invalidReason: null,
    lastUpdateMs: 0, dataError: null, mapNote: null, drawing: false,
    roads: null, platforms: null, roadEdge: null, edgeUserPicked: false, pickedEdge: null, detectedEdge: null, road: null,
    lastRoad: null, rowOverrideM: null, rowSource: null, roadNote: null, station: null, envelope: null, envelopeNote: null,
    tilt: null,
  };
  let roadError: string | null = null;
  let layers: SiteLayers | null = null;

  function roadView(): RoadView | null {
    const plot = s.ctx?.plot;
    if (!plot || s.site?.kind !== "one" || s.invalidReason) return null;
    const conflict = s.road?.props.bma_name ? s.roads?.conflicts.get(s.road.props.bma_name) ?? null : null;
    return {
      pending: !s.roads || !s.platforms,
      name: s.road ? roadLabel(s.road.props) : s.lastRoad && s.roadEdge != null ? "No public road found for this edge" : null,
      rowM: s.ctx?.roadRowM ?? null,
      source: s.rowSource,
      override: s.rowOverrideM,
      edges: plot.map((p, i) => Math.hypot(plot[(i + 1) % plot.length][0] - p[0], plot[(i + 1) % plot.length][1] - p[1])),
      roadEdge: s.roadEdge,
      detectedEdge: s.detectedEdge,
      detectedName: s.detectedEdge != null && s.road && s.detectedEdge === s.roadEdge ? roadLabel(s.road.props) : null,
      note: s.roadNote,
      conflictRows: conflict && conflict.length > 1 ? conflict : null,
      station: s.station,
      stationMissing: !!s.platforms && s.platforms.length === 0,
    };
  }

  const render = () => panel.render({
    hasPlot: !!s.plot,
    localPlot: s.ctx?.plot ?? null,
    invalidReason: s.invalidReason,
    site: s.site,
    plan: s.plan,
    type: s.type,
    zonesPending: !!s.plot && !s.invalidReason && !zonesLoaded(s.plan) && !s.dataError,
    dataError: [s.dataError, roadError].filter(Boolean).join(" ") || null,
    mapNote: s.mapNote,
    drawing: s.drawing,
    road: roadView(),
    envelope: s.envelope,
    envelopeNote: s.envelopeNote,
  });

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
      if (!auto) s.lastRoad = null; // nothing next to this plot: nothing to carry over either
    }
    s.roadEdge = edge;
    let baseRow: number | null = null;
    if (match && match.road.props.row_m != null) {
      s.road = match.road;
      baseRow = match.road.props.row_m;
      s.rowSource = rowSourceText(match.road);
      s.lastRoad = { name: roadLabel(match.road.props), rowM: baseRow };
    } else if (edge != null && s.lastRoad) {
      baseRow = s.lastRoad.rowM;
      s.rowSource = `carried over from ${s.lastRoad.name}; type this road's width`;
    } else {
      s.rowSource = null;
      if (s.rowOverrideM == null || edge == null) s.roadNote = NO_ROAD_MSG;
    }
    if (s.rowOverrideM != null) s.rowSource = "typed by user (override)";
    return s.rowOverrideM ?? baseRow;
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
    const f2f = s.ctx?.floorToFloorM ?? (s.type === "office" ? 3.6 : 3.0);
    const floors: { base: number; top: number; ring: LngLat[] }[] = [];
    if (s.envelope && origin) {
      for (const fl of s.envelope.floors) {
        for (const r of fl.polygon) if (r.length >= 3) floors.push({ base: fl.z, top: fl.z + f2f, ring: r.map((p) => toLngLat(origin, p)) });
      }
    }
    layers.setEnvelope(floors);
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
    s.envelopeNote = null;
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
      };
      s.ctx = ctx;
      // Invalid, outside or multi-zone: nothing is computed (envelope null, designs []).
      if (s.site?.kind === "one" && origin && s.roads && s.platforms) {
        const row = resolveRoad(local, origin);
        ctx.roadEdge = s.roadEdge;
        ctx.roadRowM = row;
        ctx.stationDistanceM = stationDistance(local, origin);
        const n = local.length;
        if (ctx.roadEdge != null && Number.isInteger(ctx.roadEdge) && ctx.roadEdge >= 0 && ctx.roadEdge < n
          && row != null && Number.isFinite(row) && row > 0 && ctx.zoneCode) {
          try {
            s.envelope = computeEnvelope(ctx as SiteContext);
          } catch (err) {
            s.envelope = null;
            const msg = err instanceof Error ? err.message : String(err);
            s.envelopeNote = /not implemented/.test(msg)
              ? "Allowed envelope: not available yet (core pending)"
              : `Allowed envelope could not be computed: ${msg}`;
          }
        }
      }
    }
    drawSite(origin);
    s.lastUpdateMs = performance.now() - t0;
    render();
    if (s.tilt && s.envelope && s.envelope.floors.length > 0) {
      if (map.getPitch() < 45) {
        if (s.tilt === "jump") map.jumpTo({ pitch: 50 });
        else map.easeTo({ pitch: 50, duration: 700 });
      }
      s.tilt = null;
    }
  }

  /** A new or reshaped plot. A changed vertex count or a fresh drawing drops the edge pick and the typed width. */
  function plotChanged(ring: LngLatRing | null, fresh: boolean) {
    const countChanged = (ring?.length ?? 0) !== (s.plot?.length ?? 0);
    if (fresh || countChanged) {
      s.edgeUserPicked = false;
      s.pickedEdge = null;
      s.lastRoad = null;
    }
    if (fresh || countChanged) s.rowOverrideM = null;
    s.plot = ring;
  }

  const loadPlan = (plan: Plan) =>
    loadZones(plan).then(
      () => { if (s.dataError?.includes(plan)) s.dataError = null; },
      () => { s.dataError = `Could not load the ${plan === "draft" ? "draft" : "2556"} plan zones. Reload the page to try again.`; },
    );

  const panel = new Panel(panelEl, {
    onDraw: () => drawer?.start(),
    onType: (t) => { s.type = t; recompute(); },
    onEdge: (i) => {
      if (!s.ctx || !Number.isInteger(i) || i < 0 || i >= s.ctx.plot.length) return;
      s.edgeUserPicked = true;
      s.pickedEdge = i;
      recompute();
    },
    onWidth: (m) => { s.rowOverrideM = m; recompute(); },
    onPlan: (p) => {
      s.plan = p;
      recompute();
      if (!zonesLoaded(p)) void loadPlan(p).then(recompute);
    },
  });

  const { map, loaded } = createMap(mapEl, (msg) => { s.mapNote = msg; render(); });
  let drawer: PlotDrawer | null = null;
  const zones2556 = loadPlan("2556");
  // Roads and platforms load in parallel with the 2556 zones. A failure is shown in the panel; nothing is guessed.
  const roadsReady = loadRoads().then(
    (set) => { s.roads = set; layers?.setRoads(set.geojson); },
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
        plotChanged(ring, phase === "drawn");
        if (phase === "drawn") s.tilt = "ease";
        recompute();
      },
      (drawing) => { s.drawing = drawing; render(); },
    );
    if (s.plot) drawer.setRing(s.plot);
    recompute();
  });
  void zones2556.then(recompute);
  void Promise.all([roadsReady, platformsReady]).then(recompute);

  /** Frames a plot set from outside (preset, URL, test hook) so its corners are far enough apart to drag. */
  function reveal(ring: LngLatRing) {
    let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); }
    map.fitBounds([[w, so], [e, n]], { padding: 80, maxZoom: 18, duration: 0 });
  }

  const app = {
    getState: () => ({
      plot: s.plot ? s.plot.map((p) => [p[0], p[1]]) : null,
      ctx: s.ctx,
      rules: [],
      envelope: s.envelope,
      designs: [],
      checks: {},
      lastUpdateMs: s.lastUpdateMs,
    }),
    async setPlot(ring: LngLat[]) {
      await ready;
      if (s.plan !== "2556") await loadPlan(s.plan);
      await Promise.all([roadsReady, platformsReady]);
      plotChanged(Array.isArray(ring) ? ring.map((p) => [Number(p[0]), Number(p[1])] as LngLat) : null, false);
      s.tilt = "jump"; // programmatic: no camera animation, so a following project() call is exact
      drawer?.setRing(s.plot);
      if (s.plot && s.plot.length && s.plot.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) reveal(s.plot);
      recompute();
    },
    getView: () => {
      const c = map.getCenter();
      return { center: [c.lng, c.lat] as LngLat, zoom: map.getZoom() };
    },
    project: (ll: LngLat) => {
      const p = map.project(ll);
      return [p.x, p.y] as [number, number];
    },
  };
  (window as unknown as { __app: typeof app }).__app = app;
  render();
}
