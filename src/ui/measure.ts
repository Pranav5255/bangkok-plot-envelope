// Map measure tool (D-B16): two clicks give a distance in metres, using MapLibre's own geodesic LngLat.distanceTo.
import type * as GeoJSON from "geojson";
import { LngLat as MlLngLat, type GeoJSONSource, type Map as MlMap } from "maplibre-gl";
import type { LngLat } from "./data";

/** Great-circle distance in metres between two lng/lat points (MapLibre's own implementation). */
export function distanceM(a: LngLat, b: LngLat): number {
  return new MlLngLat(a[0], a[1]).distanceTo(new MlLngLat(b[0], b[1]));
}

const HINT = "Tip: measure across the road, from plot line to plot line, to check its reserve width.";

export class MeasureTool {
  private active = false;
  private pts: LngLat[] = [];
  private btn: HTMLButtonElement;
  private result: HTMLElement;
  private hint: HTMLElement;

  /** `onStart` runs when measuring begins, so the app can leave drawing mode first. */
  /** `buttonHost` (D-B22): where the Measure button goes (the top bar); the result and hint stay on the map. */
  constructor(private map: MlMap, container: HTMLElement, private onStart: () => void = () => {}, buttonHost?: HTMLElement) {
    const box = document.createElement("div");
    box.className = "measure-box";
    this.btn = document.createElement("button");
    this.btn.type = "button";
    this.btn.className = "btn tool";
    this.btn.textContent = "Measure";
    this.btn.setAttribute("data-testid", "measure-btn");
    this.btn.setAttribute("aria-pressed", "false");
    this.result = document.createElement("div");
    this.result.className = "measure-result";
    this.result.setAttribute("data-testid", "measure-result");
    this.result.hidden = true;
    this.hint = document.createElement("div");
    this.hint.className = "measure-hint";
    this.hint.textContent = HINT;
    this.hint.hidden = true;
    if (buttonHost) { buttonHost.append(this.btn); box.append(this.result, this.hint); }
    else box.append(this.btn, this.result, this.hint);
    container.append(box);
    this.btn.addEventListener("click", () => { this.active ? this.stop() : this.start(); });
    this.ensure();
    map.on("style.load", () => { this.ensure(); this.render(); });
    map.on("click", (e) => this.onClick([e.lngLat.lng, e.lngLat.lat]));
    window.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.active) this.stop(); });
  }

  get isActive() { return this.active; }

  start() {
    this.onStart();
    this.active = true;
    this.pts = [];
    this.btn.setAttribute("aria-pressed", "true");
    this.hint.hidden = false;
    this.result.hidden = true;
    this.map.getCanvas().style.cursor = "crosshair";
    this.map.doubleClickZoom.disable();
    this.render();
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.pts = [];
    this.btn.setAttribute("aria-pressed", "false");
    this.hint.hidden = true;
    this.result.hidden = true;
    this.map.getCanvas().style.cursor = "";
    this.map.doubleClickZoom.enable();
    this.render();
  }

  private onClick(p: LngLat) {
    if (!this.active) return;
    if (this.pts.length >= 2) this.pts = [];
    this.pts.push(p);
    if (this.pts.length === 2) {
      this.result.textContent = `${distanceM(this.pts[0], this.pts[1]).toFixed(1)} m`;
      this.result.hidden = false;
    } else this.result.hidden = true;
    this.render();
  }

  private ensure() {
    const m = this.map;
    try {
      if (!m.getSource("measure")) m.addSource("measure", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      if (!m.getLayer("measure-line")) m.addLayer({ id: "measure-line", type: "line", source: "measure", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#c2185b", "line-width": 3, "line-dasharray": [2, 1] } });
      if (!m.getLayer("measure-pt")) m.addLayer({ id: "measure-pt", type: "circle", source: "measure", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#c2185b", "circle-stroke-width": 2.5 } });
    } catch { /* style mid-swap; style.load retries */ }
  }

  private render() {
    const src = this.map.getSource("measure") as GeoJSONSource | undefined;
    if (!src) return;
    const features: GeoJSON.Feature[] = this.pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (this.pts.length === 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: this.pts } });
    src.setData({ type: "FeatureCollection", features });
  }
}
