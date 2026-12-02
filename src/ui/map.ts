// MapLibre map on a keyless CARTO Positron raster basemap (D-11).
import { Map as MlMap, AttributionControl, NavigationControl, ScaleControl, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre finds its worker next to its own module; once bundled it is not there, so point at the emitted file.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { LngLat } from "./data";

setWorkerUrl(workerUrl);

export const ON_NUT: LngLat = [100.601, 13.70563]; // BTS On Nut

const style: StyleSpecification = {
  version: 8,
  sources: {
    basemap: {
      type: "raster",
      tiles: ["a", "b", "c", "d"].map((s) => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`),
      tileSize: 256,
      maxzoom: 20,
      attribution: "© OpenStreetMap contributors © CARTO",
    },
  },
  layers: [{ id: "basemap", type: "raster", source: "basemap" }],
};

export interface MapHandle { map: MlMap; loaded: Promise<void> }

export function createMap(container: HTMLElement, onError: (msg: string) => void): MapHandle {
  const map = new MlMap({
    container,
    style,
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
  let reported = false;
  map.on("error", () => {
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
