// App state, recompute() and the window.__app test/automation hook (CONTRACT.md).
import { signedArea, toLocal, validatePlot, type BuildingType, type Plan, type Ring, type SiteContext } from "../core";
import { loadZones, zonesLoaded, type LngLat, type LngLatRing } from "./data";
import { PlotDrawer } from "./draw";
import { createMap } from "./map";
import { Panel } from "./panel";
import { centroid, lookupSite, type SiteResult } from "./site";

/** What the UI knows so far. Road edge, width and station distance arrive with B02; never filled with guesses. */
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
}

function localCcw(ring: LngLatRing): Ring {
  const o = centroid(ring);
  const r: Ring = ring.map((p) => toLocal(o, p));
  return signedArea(r) < 0 ? r.reverse() : r;
}

export function boot() {
  const root = document.getElementById("app")!;
  const mapEl = root.querySelector<HTMLElement>("[data-testid=map]")!;
  const panelEl = root.querySelector<HTMLElement>(".panel")!;

  const s: State = {
    plot: null, ctx: null, plan: "2556", type: "condo", site: null, invalidReason: null,
    lastUpdateMs: 0, dataError: null, mapNote: null, drawing: false,
  };

  const render = () => panel.render({
    hasPlot: !!s.plot,
    localPlot: s.ctx?.plot ?? null,
    invalidReason: s.invalidReason,
    site: s.site,
    plan: s.plan,
    type: s.type,
    zonesPending: !!s.plot && !s.invalidReason && !zonesLoaded(s.plan) && !s.dataError,
    dataError: s.dataError,
    mapNote: s.mapNote,
    drawing: s.drawing,
  });

  function recompute() {
    const t0 = performance.now();
    s.site = null;
    s.invalidReason = null;
    s.ctx = null;
    if (s.plot && s.plot.length > 0) {
      const local = s.plot.length >= 3 ? localCcw(s.plot) : s.plot.map((p) => toLocal(s.plot![0], p));
      const v = validatePlot(local);
      if (!v.ok) s.invalidReason = v.reason;
      else s.site = lookupSite(s.plot, s.plan);
      s.ctx = {
        plot: local,
        zoneCode: s.site?.kind === "one" ? s.site.code : null,
        plan: s.plan,
        type: s.type,
        roadEdge: null,
        roadRowM: null,
        stationDistanceM: null,
      };
      // Invalid, outside or multi-zone: nothing is computed (envelope null, designs []).
      // Otherwise computeEnvelope(ctx) needs the road edge and its width, which arrive with B02.
    }
    s.lastUpdateMs = performance.now() - t0;
    render();
  }

  const loadPlan = (plan: Plan) =>
    loadZones(plan).then(
      () => { if (s.dataError?.includes(plan)) s.dataError = null; },
      () => { s.dataError = `Could not load the ${plan === "draft" ? "draft" : "2556"} plan zones. Reload the page to try again.`; },
    );

  const panel = new Panel(panelEl, {
    onDraw: () => drawer?.start(),
    onType: (t) => { s.type = t; recompute(); },
    onPlan: (p) => {
      s.plan = p;
      recompute();
      if (!zonesLoaded(p)) void loadPlan(p).then(recompute);
    },
  });

  const { map, loaded } = createMap(mapEl, (msg) => { s.mapNote = msg; render(); });
  let drawer: PlotDrawer | null = null;
  const zones2556 = loadPlan("2556");
  const ready = Promise.all([loaded, zones2556]).then(() => {
    drawer = new PlotDrawer(
      map,
      (ring) => { s.plot = ring; recompute(); },
      (drawing) => { s.drawing = drawing; render(); },
    );
    if (s.plot) drawer.setRing(s.plot);
  });
  void zones2556.then(recompute);

  /** Moves the map onto the plot if any corner is off screen. */
  function reveal(ring: LngLatRing) {
    const b = map.getBounds();
    if (ring.every((p) => b.contains(p))) return;
    map.jumpTo({ center: centroid(ring) });
  }

  const app = {
    getState: () => ({
      plot: s.plot ? s.plot.map((p) => [p[0], p[1]]) : null,
      ctx: s.ctx,
      rules: [],
      envelope: null,
      designs: [],
      checks: {},
      lastUpdateMs: s.lastUpdateMs,
    }),
    async setPlot(ring: LngLat[]) {
      await ready;
      if (s.plan !== "2556") await loadPlan(s.plan);
      s.plot = Array.isArray(ring) ? ring.map((p) => [Number(p[0]), Number(p[1])] as LngLat) : null;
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
