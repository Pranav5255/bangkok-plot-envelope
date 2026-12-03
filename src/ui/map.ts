// MapLibre map on a keyless OpenFreeMap Positron basemap (D-11).
import type * as GeoJSON from "geojson"; // ships with maplibre-gl (its own types depend on it)
import { Map as MlMap, AttributionControl, NavigationControl, ScaleControl, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre finds its worker next to its own module; once bundled it is not there, so point at the emitted file.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { LngLat } from "./data";
import { MassingLayer, type HeightPlane, type Slab } from "./massing3d";

setWorkerUrl(workerUrl);

export const ON_NUT: LngLat = [100.601, 13.70563]; // BTS On Nut

// OpenFreeMap's Positron style: keyless vector tiles from OpenStreetMap (D-11). CARTO's Positron raster tiles
// now return an "API KEY REQUIRED" image for every request, so they are not used.
const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export interface MapHandle { map: MlMap; loaded: Promise<void> }

export function createMap(container: HTMLElement, onError: (msg: string) => void): MapHandle {
  const map = new MlMap({
    container,
    style: STYLE_URL,
    // D-B19: the basemap's highway-shield layers (US and route-number shields) have filters that read a null
    // ref_length in Bangkok tiles, so MapLibre logs a type warning per layer in the console. No shield shows in our
    // areas anyway; drop them before the style is committed.
    transformStyle: (_prev, next) => ({ ...next, layers: next.layers.filter((l) => !/shield/i.test(l.id)) }),
    center: ON_NUT,
    zoom: 16,
    pitch: 0,
    maxPitch: 60,
    attributionControl: false,
  });
  // D-B23: compact on every size: an ⓘ button that opens the full attribution text. MapLibre opens it the first time
  // the text arrives (and closes it on the first drag); start it closed so it never wraps over the map.
  map.addControl(new AttributionControl({ compact: true }), "bottom-right");
  const attrib = container.querySelector<HTMLElement>(".maplibregl-ctrl-attrib");
  if (attrib) {
    const mo = new MutationObserver(() => {
      if (!attrib.classList.contains("maplibregl-compact")) return;
      mo.disconnect();
      attrib.classList.remove("maplibregl-compact-show");
      attrib.removeAttribute("open");
    });
    mo.observe(attrib, { attributes: true, attributeFilter: ["class"] });
  }
  // D-B22: the result card floats at the top-left, so the zoom/compass and the scale sit at the top-right.
  map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new ScaleControl({ unit: "metric" }), "top-right"); // bottom-left would sit under the long attribution line
  // A listener here replaces MapLibre's default console logging; tile errors are shown in the panel instead.
  // Only a failure of the style document itself (an error before the first "style.load" that is not about a
  // source or tile) swaps in a plain background, so drawing still works. Tile errors never replace the style.
  let styleReady = false, reported = false, fellBack = false;
  map.on("style.load", () => { styleReady = true; });
  map.on("error", (ev) => {
    const e = ev as unknown as { sourceId?: string; tile?: unknown };
    if (!styleReady && !fellBack && e.sourceId === undefined && e.tile === undefined) {
      fellBack = true;
      map.setStyle({ version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#f2f2f0" } }] }, { diff: false });
      onError("The basemap could not be loaded. The plot tools still work.");
      return;
    }
    if (!reported) { reported = true; onError("Some basemap tiles could not be loaded. The plot tools still work."); }
  });
  // The style is enough to add our own sources; there is no need to wait for basemap tiles ("load").
  const loaded = new Promise<void>((resolve) => {
    if (map.isStyleLoaded()) return resolve();
    map.once("style.load", () => resolve());
    map.once("load", () => resolve());
  });
  return { map, loaded };
}

// --- Site layers (B02): roads, the frontage road and edge, and the 3D envelope and design (three.js, D-22). ---

const ROAD_ACCENT = "#e0761b"; // frontage road and edge: warm accent, distinct from the plot blue
const emptyFc = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

/**
 * Our own sources and layers. Added before the plot layers, so roads sit under the plot. A style swap drops every
 * source and layer; they are re-added on "style.load" with their last data, the same way the plot layers are.
 */
export class SiteLayers {
  private data: Record<string, GeoJSON.FeatureCollection> = {
    roads: emptyFc(), "road-frontage": emptyFc(), "plot-frontage-edge": emptyFc(),
  };
  /** The envelope and the selected design: one three.js custom layer, not fill-extrusion (D-23). */
  private massing: MassingLayer;

  constructor(private map: MlMap) {
    this.massing = new MassingLayer(map);
    this.ensure();
    map.on("style.load", () => this.ensure());
  }

  private ensure(): boolean {
    const map = this.map;
    try {
      for (const id of Object.keys(this.data)) if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: this.data[id] });
      const before = map.getLayer("plot-fill") ? "plot-fill" : undefined;
      if (!map.getLayer("roads")) map.addLayer({
        id: "roads", type: "line", source: "roads",
        paint: {
          "line-color": "#8a8f96", "line-opacity": 0.55,
          "line-width": ["match", ["get", "class"], ["motorway", "primary", "trunk"], 2.2, ["secondary", "tertiary", "primary_link", "motorway_link"], 1.6, ["residential", "unclassified"], 1.1, 0.7],
        },
      }, before);
      if (!map.getLayer("road-frontage")) map.addLayer({
        id: "road-frontage", type: "line", source: "road-frontage",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ROAD_ACCENT, "line-width": 6, "line-opacity": 0.85 },
      }, before);
      if (!map.getLayer("plot-frontage-edge")) map.addLayer({
        id: "plot-frontage-edge", type: "line", source: "plot-frontage-edge",
        layout: { "line-cap": "round" },
        paint: { "line-color": ROAD_ACCENT, "line-width": 7 },
      }, before);
      if (!map.getLayer(this.massing.id)) map.addLayer(this.massing);
      this.placeMassing();
      return true;
    } catch {
      return false; // style mid-swap; "style.load" adds them once it lands
    }
  }

  /**
   * Layer order, bottom up: roads and frontage, plot fill and outline, context buildings, massing, plot vertices.
   * Flat layers ignore depth, so they go under every 3D layer; the vertices stay on top so they can be dragged.
   * Called again once the plot layers exist (they are added after this class) and after a style swap.
   */
  placeMassing() {
    const map = this.map;
    try {
      if (map.getLayer(this.massing.id) && map.getLayer("plot-vertex")) {
        map.moveLayer(this.massing.id, "plot-vertex");
        // D-B17: the flat plot fill and outline sit under the 3D layers even if they were (re)added later
        const under = map.getLayer("buildings") ? "buildings" : this.massing.id;
        for (const id of ["plot-fill", "plot-line"]) if (map.getLayer(id)) map.moveLayer(id, under);
      }
    } catch { /* style mid-swap */ }
  }

  private set(id: string, fc: GeoJSON.FeatureCollection) {
    this.data[id] = fc;
    const src = this.map.getSource(id) as GeoJSONSource | undefined;
    if (src) src.setData(fc);
    else if (this.ensure()) (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(fc);
  }

  setRoads(fc: GeoJSON.FeatureCollection) { this.set("roads", fc); }

  /** The selected road feature (or none) and the plot edge that faces it, both lng/lat. */
  setFrontage(road: GeoJSON.Feature | null, edge: [LngLat, LngLat] | null) {
    this.set("road-frontage", { type: "FeatureCollection", features: road ? [road] : [] });
    this.set("plot-frontage-edge", {
      type: "FeatureCollection",
      features: edge ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: edge } }] : [],
    });
  }

  /** Envelope levels in local metres around `origin` (the plot centroid) and their height plane; [] clears it. */
  setEnvelope(origin: LngLat | null, floors: Slab[], plane: HeightPlane | null = null) { this.massing.setEnvelope(origin, floors, plane); }

  /** The selected design's levels in local metres around `origin`; [] clears it. */
  setDesign(origin: LngLat | null, floors: Slab[]) { this.massing.setDesign(origin, floors); }
}
