// Plot drawing and vertex dragging on the map. Vertices are kept exactly as clicked: never hulled or reordered.
import type * as GeoJSON from "geojson"; // ships with maplibre-gl (its own types depend on it)
import type { GeoJSONSource, Map as MlMap, MapLayerMouseEvent, MapMouseEvent } from "maplibre-gl";
import type { LngLat, LngLatRing } from "./data";

const CLOSE_PX = 12;
const ACCENT = "#0b6e99";

export type ChangePhase = "drawn" | "drag" | "dragend";

const empty = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

export class PlotDrawer {
  private ring: LngLatRing | null = null;
  private pending: LngLatRing = [];
  private drawing = false;
  private drag: { i: number; dx: number; dy: number } | null = null;
  /** Set by the app: true while the measure tool owns the map, so clicks and vertex drags are ignored (D-B16). */
  blocked: () => boolean = () => false;

  constructor(
    private map: MlMap,
    private onChange: (ring: LngLatRing, phase: ChangePhase) => void,
    private onModeChange: (drawing: boolean) => void,
  ) {
    this.ensureLayers();
    // A style swap (e.g. the basemap fallback) drops every source and layer; put the plot back on top of it.
    map.on("style.load", () => { this.ensureLayers(); this.render(); });

    map.on("click", (e) => this.onClick(e));
    map.on("mousedown", "plot-vertex", (e) => this.onVertexDown(e));
    map.on("mousemove", (e) => this.onMove(e));
    map.on("mouseup", () => this.endDrag());
    window.addEventListener("mouseup", () => this.endDrag());
    map.on("mouseenter", "plot-vertex", () => { if (!this.drawing && !this.blocked()) map.getCanvas().style.cursor = "move"; });
    map.on("mouseleave", "plot-vertex", () => { if (!this.drawing && !this.drag && !this.blocked()) map.getCanvas().style.cursor = ""; });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.drawing) this.cancel(); });
  }

  /** Adds the plot sources and layers if the current style does not have them. Never throws. */
  private ensureLayers(): boolean {
    const map = this.map;
    try {
      if (!map.getSource("plot")) map.addSource("plot", { type: "geojson", data: empty() });
      if (!map.getSource("plot-vertices")) map.addSource("plot-vertices", { type: "geojson", data: empty() });
      // D-B17: the flat plot fill and outline always go under the 3D layers, whatever order layers get (re)added in.
      const under = ["buildings", "massing", "plot-vertex"].find((id) => map.getLayer(id));
      if (!map.getLayer("plot-fill")) map.addLayer({ id: "plot-fill", type: "fill", source: "plot", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ACCENT, "fill-opacity": 0.18 } }, under);
      if (!map.getLayer("plot-line")) map.addLayer({ id: "plot-line", type: "line", source: "plot", paint: { "line-color": ACCENT, "line-width": 2.5 } }, under);
      if (!map.getLayer("plot-vertex")) map.addLayer({
        id: "plot-vertex", type: "circle", source: "plot-vertices",
        paint: { "circle-radius": 6, "circle-color": "#ffffff", "circle-stroke-color": ACCENT, "circle-stroke-width": 2.5 },
      });
      return true;
    } catch {
      return false; // style mid-swap; the "style.load" handler adds them once it lands
    }
  }

  get isDrawing() { return this.drawing; }

  /** Enters draw mode: each map click adds a vertex; clicking the first vertex closes the ring. */
  start() {
    this.drawing = true;
    this.pending = [];
    this.map.doubleClickZoom.disable();
    this.map.getCanvas().style.cursor = "crosshair";
    this.render();
    this.onModeChange(true);
  }

  cancel() {
    this.finishMode();
    this.render();
  }

  /** Shows a ring (or nothing) without firing a change. */
  setRing(ring: LngLatRing | null) {
    if (this.drawing) this.finishMode();
    this.ring = ring ? ring.map((p) => [p[0], p[1]] as LngLat) : null;
    this.render();
  }

  private finishMode() {
    this.drawing = false;
    this.pending = [];
    this.map.doubleClickZoom.enable();
    this.map.getCanvas().style.cursor = "";
    this.onModeChange(false);
  }

  private onClick(e: MapMouseEvent) {
    if (!this.drawing || this.blocked()) return;
    const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (this.pending.length >= 3) {
      const first = this.map.project(this.pending[0]);
      if (Math.hypot(first.x - e.point.x, first.y - e.point.y) <= CLOSE_PX) {
        const ring = this.pending;
        this.finishMode();
        this.ring = ring;
        this.render();
        this.onChange(ring.map((q) => [q[0], q[1]] as LngLat), "drawn");
        return;
      }
    }
    this.pending.push(p);
    this.render();
  }

  private onVertexDown(e: MapLayerMouseEvent) {
    if (this.drawing || this.blocked() || !this.ring) return;
    const i = Number(e.features?.[0]?.properties?.i);
    if (!Number.isInteger(i) || i < 0 || i >= this.ring.length) return;
    e.preventDefault();
    const at = this.map.project(this.ring[i]);
    this.drag = { i, dx: at.x - e.point.x, dy: at.y - e.point.y };
    this.map.dragPan.disable();
    this.map.getCanvas().style.cursor = "grabbing";
  }

  private onMove(e: MapMouseEvent) {
    if (!this.drag || !this.ring) return;
    const ll = this.map.unproject([e.point.x + this.drag.dx, e.point.y + this.drag.dy]);
    this.ring[this.drag.i] = [ll.lng, ll.lat];
    this.render();
    this.onChange(this.ring.map((q) => [q[0], q[1]] as LngLat), "drag");
  }

  private endDrag() {
    if (!this.drag) return;
    this.drag = null;
    this.map.dragPan.enable();
    this.map.getCanvas().style.cursor = "";
    if (this.ring) this.onChange(this.ring.map((q) => [q[0], q[1]] as LngLat), "dragend");
  }

  private render() {
    const pts = this.drawing ? this.pending : this.ring ?? [];
    const shape: GeoJSON.Feature[] = [];
    if (this.drawing) {
      if (pts.length >= 2) shape.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
    } else if (pts.length >= 3) {
      shape.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...pts, pts[0]]] } });
    }
    const plot = this.map.getSource("plot") as GeoJSONSource | undefined;
    const verts = this.map.getSource("plot-vertices") as GeoJSONSource | undefined;
    if (!plot || !verts) {
      // Sources gone (style replaced): re-add them; if the style is not ready yet, "style.load" re-renders.
      if (this.ensureLayers()) this.render();
      return;
    }
    plot.setData({ type: "FeatureCollection", features: shape });
    verts.setData({
      type: "FeatureCollection",
      features: pts.map((p, i) => ({ type: "Feature", properties: { i }, geometry: { type: "Point", coordinates: p } })),
    });
  }
}
