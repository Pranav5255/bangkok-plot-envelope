// MapLibre map on a keyless OpenFreeMap Positron basemap (D-11).
import type * as GeoJSON from "geojson"; // ships with maplibre-gl (its own types depend on it)
import { Map as MlMap, AttributionControl, NavigationControl, ScaleControl, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre finds its worker next to its own module; once bundled it is not there, so point at the emitted file.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { LngLat } from "./data";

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
    center: ON_NUT,
    zoom: 16,
    pitch: 0,
    maxPitch: 60,
    attributionControl: false,
  });
  map.addControl(new AttributionControl({ compact: false }), "bottom-right");
  map.addControl(new NavigationControl({ visualizePitch: true }), "top-left");
  map.addControl(new ScaleControl({ unit: "metric" }), "top-left"); // bottom-left would sit under the long attribution line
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

// --- Site layers (B02): roads, the frontage road and edge, and the 3D envelope. ---

const ROAD_ACCENT = "#e0761b"; // frontage road and edge: warm accent, distinct from the plot blue
const ENVELOPE_COLOUR = "#7b4fc9"; // allowed envelope: violet, distinct from zone, road and plot colours
const DESIGN_COLOUR = "#d9480f"; // selected concept design: solid burnt orange, clearly apart from the translucent violet envelope
const emptyFc = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

/**
 * Our own sources and layers. Added before the plot layers, so roads sit under the plot. A style swap drops every
 * source and layer; they are re-added on "style.load" with their last data, the same way the plot layers are.
 */
export class SiteLayers {
  private data: Record<string, GeoJSON.FeatureCollection> = {
    roads: emptyFc(), "road-frontage": emptyFc(), "plot-frontage-edge": emptyFc(), envelope: emptyFc(), design: emptyFc(),
  };

  constructor(private map: MlMap) {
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
      if (!map.getLayer("envelope")) map.addLayer({
        id: "envelope", type: "fill-extrusion", source: "envelope",
        paint: {
          "fill-extrusion-color": ENVELOPE_COLOUR, "fill-extrusion-opacity": 0.45,
          "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"],
        },
      });
      if (!map.getLayer("design")) map.addLayer({
        id: "design", type: "fill-extrusion", source: "design",
        paint: {
          "fill-extrusion-color": DESIGN_COLOUR, "fill-extrusion-opacity": 1,
          "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"],
        },
      }, map.getLayer("plot-fill") ? "plot-fill" : undefined);
      return true;
    } catch {
      return false; // style mid-swap; "style.load" adds them once it lands
    }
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

  /** One extruded feature per floor ring: base = z, top = z + floor-to-floor. Empty clears it. */
  setEnvelope(floors: { base: number; top: number; ring: LngLat[] }[]) {
    this.set("envelope", {
      type: "FeatureCollection",
      features: floors.map((f) => ({
        type: "Feature", properties: { base: f.base, top: f.top },
        geometry: { type: "Polygon", coordinates: [[...f.ring, f.ring[0]]] },
      })),
    });
  }

  /** The selected design: one solid extruded feature per floor ring (base = z, top = z + h). Empty clears it. */
  setDesign(floors: { base: number; top: number; ring: LngLat[] }[]) {
    this.set("design", {
      type: "FeatureCollection",
      features: floors.map((f) => ({
        type: "Feature", properties: { base: f.base, top: f.top },
        geometry: { type: "Polygon", coordinates: [[...f.ring, f.ring[0]]] },
      })),
    });
  }
}
