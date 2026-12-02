// MapLibre map on a keyless OpenFreeMap Positron basemap (D-11).
import { Map as MlMap, AttributionControl, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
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
  map.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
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
