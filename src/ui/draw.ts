// Plot drawing and vertex dragging on the map. Vertices are kept exactly as clicked: never hulled or reordered.
import type * as GeoJSON from "geojson"; // ships with maplibre-gl (its own types depend on it)
import type { GeoJSONSource, Map as MlMap, MapLayerMouseEvent, MapLayerTouchEvent, MapMouseEvent, MapTouchEvent } from "maplibre-gl";
import type { LngLat, LngLatRing } from "./data";
import { distanceM } from "./measure";
import { History } from "./drawhistory";
import { formatLength, isTypingTarget } from "./rulerfmt";

const CLOSE_PX = 12;
const ACCENT = "#0b6e99";

export type ChangePhase = "drawn" | "drag" | "dragend" | "undo" | "redo";

/** One undoable plot state: a closed ring, or an open drawing (D-B21). */
type Snap = { ring: LngLatRing } | { pending: LngLatRing };
const copyRing = (r: LngLatRing): LngLatRing => r.map((p) => [p[0], p[1]] as LngLat);

const empty = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

export class PlotDrawer {
  private ring: LngLatRing | null = null;
  private pending: LngLatRing = [];
  private drawing = false;
  private drag: { i: number; dx: number; dy: number } | null = null;
  private history = new History<Snap>();
  private dragBefore: LngLatRing | null = null;
  private pointer: { ll: LngLat; x: number; y: number } | null = null;
  private frame = 0;
  private overlay: HTMLElement;
  private rulerEl: HTMLElement;
  private edgeEls: HTMLElement[] = [];
  /** Set by the app: told whether Undo has anything to do, after every change. */
  onHistory: (canUndo: boolean) => void = () => {};
  /** Set by the app: true while the measure tool owns the map, so clicks and vertex drags are ignored (D-B16). */
  blocked: () => boolean = () => false;

  constructor(
    private map: MlMap,
    private onChange: (ring: LngLatRing, phase: ChangePhase) => void,
    private onModeChange: (drawing: boolean) => void,
  ) {
    this.overlay = document.createElement("div");
    this.overlay.className = "draw-overlay";
    this.rulerEl = document.createElement("div");
    this.rulerEl.className = "draw-ruler";
    this.rulerEl.setAttribute("data-testid", "draw-ruler");
    this.rulerEl.hidden = true;
    this.overlay.append(this.rulerEl);
    map.getContainer().append(this.overlay);
    this.ensureLayers();
    map.on("move", () => { if (this.drawing) this.schedule(); });
    map.getCanvas().addEventListener("mouseleave", () => { this.pointer = null; if (this.drawing) this.schedule(); });
    // A style swap (e.g. the basemap fallback) drops every source and layer; put the plot back on top of it.
    map.on("style.load", () => { this.ensureLayers(); this.render(); });

    map.on("click", (e) => this.onClick(e));
    map.on("mousedown", "plot-vertex", (e) => this.onVertexDown(e));
    map.on("mousemove", (e) => this.onMove(e));
    map.on("mouseup", () => this.endDrag());
    // D-B27: a one-finger touch on a corner drags it too (phones). The map's own touch pan is suppressed for the drag
    // (preventDefault on the touchstart, plus dragPan off), the same move/end path as the mouse.
    map.on("touchstart", "plot-vertex", (e) => { if (e.points.length === 1) this.onVertexDown(e); });
    map.on("touchmove", (e) => { if (this.drag) { e.preventDefault(); this.onMove(e); } });
    map.on("touchend", () => this.endDrag());
    map.on("touchcancel", () => this.endDrag());
    window.addEventListener("mouseup", () => this.endDrag());
    map.on("mouseenter", "plot-vertex", () => { if (!this.drawing && !this.blocked()) map.getCanvas().style.cursor = "move"; });
    map.on("mouseleave", "plot-vertex", () => { if (!this.drawing && !this.drag && !this.blocked()) map.getCanvas().style.cursor = ""; });
    window.addEventListener("keydown", (e) => this.onKey(e));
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
      if (!map.getSource("plot-ruler")) map.addSource("plot-ruler", { type: "geojson", data: empty() });
      if (!map.getLayer("plot-ruler-close")) map.addLayer({ id: "plot-ruler-close", type: "line", source: "plot-ruler", filter: ["==", ["get", "kind"], "close"], paint: { "line-color": ACCENT, "line-width": 1.5, "line-opacity": 0.4, "line-dasharray": [2, 2] } }, under);
      if (!map.getLayer("plot-ruler-line")) map.addLayer({ id: "plot-ruler-line", type: "line", source: "plot-ruler", filter: ["==", ["get", "kind"], "ruler"], paint: { "line-color": ACCENT, "line-width": 2.5, "line-dasharray": [2, 1.5] } }, under);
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
    this.history.reset();
    this.pointer = null;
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
    this.history.reset(); // a fresh plot (example, URL, test hook) starts a fresh history (D-B21)
    this.render();
  }

  private finishMode() {
    this.drawing = false;
    this.pending = [];
    this.pointer = null;
    this.map.doubleClickZoom.enable();
    this.map.getCanvas().style.cursor = "";
    this.onModeChange(false);
  }

  private onClick(e: MapMouseEvent) {
    this.place([e.lngLat.lng, e.lngLat.lat], e.point);
  }

  /** D-B24: clicks made after "Draw plot" but before the drawer existed (map or zones still loading), placed in order. */
  replay(clicks: LngLat[]) {
    for (const ll of clicks) this.place(ll, this.map.project(ll));
  }

  private place(p: LngLat, at: { x: number; y: number }) {
    if (!this.drawing || this.blocked()) return;
    if (this.pending.length >= 3) {
      const first = this.map.project(this.pending[0]);
      if (Math.hypot(first.x - at.x, first.y - at.y) <= CLOSE_PX) {
        const ring = this.pending;
        this.history.push({ pending: copyRing(ring.slice(0, -1)) }); // undoing the close returns to drawing, minus the last corner
        this.finishMode();
        this.ring = ring;
        this.render();
        this.onChange(ring.map((q) => [q[0], q[1]] as LngLat), "drawn");
        return;
      }
    }
    this.pending.push(p);
    this.history.reset(); // the open drawing moved on: edits of an earlier ring no longer apply
    this.pointer = { ll: p, x: at.x, y: at.y };
    this.render();
  }

  get canUndo() { return this.drawing ? this.pending.length > 0 : this.history.canUndo; }

  private snap(): Snap | null {
    return this.drawing ? { pending: copyRing(this.pending) } : this.ring ? { ring: copyRing(this.ring) } : null;
  }

  /** Drawing: removes the last corner. Closed: steps back one plot edit (a drag, or the close itself). */
  undo() {
    if (this.drag || this.blocked()) return;
    if (this.drawing) {
      if (!this.pending.length) return;
      this.pending.pop();
      this.history.reset();
      this.render();
      return;
    }
    const cur = this.snap();
    const prev = cur && this.history.undo(cur);
    if (prev) this.apply(prev, "undo");
  }

  redo() {
    if (this.drag || this.blocked()) return;
    const cur = this.snap();
    const next = cur && this.history.redo(cur);
    if (next) this.apply(next, "redo");
  }

  private apply(s: Snap, phase: ChangePhase) {
    if ("ring" in s) {
      if (this.drawing) this.finishMode();
      this.ring = copyRing(s.ring);
      this.render();
      this.onChange(copyRing(s.ring), phase);
    } else {
      this.ring = null;
      this.pending = copyRing(s.pending);
      this.pointer = null;
      if (!this.drawing) {
        this.drawing = true;
        this.map.doubleClickZoom.disable();
        this.map.getCanvas().style.cursor = "crosshair";
        this.onModeChange(true);
      }
      this.render();
      this.onChange([], phase); // no closed plot while drawing
    }
  }

  private onKey(e: KeyboardEvent) {
    if (isTypingTarget(e.target)) return;
    if (e.key === "Escape" && this.drawing) { this.cancel(); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.redo(); else this.undo();
    } else if (e.key === "Backspace" && this.drawing && !mod) {
      e.preventDefault();
      this.undo();
    }
  }

  /** At most one overlay and ruler update per animation frame, however fast the pointer moves. */
  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.paintRuler(); });
  }

  private paintRuler() {
    const verts = this.pending;
    const live = this.drawing && verts.length > 0;
    const ptr = live ? this.pointer : null;
    const features: GeoJSON.Feature[] = [];
    if (live && ptr) {
      const last = verts[verts.length - 1];
      features.push({ type: "Feature", properties: { kind: "ruler" }, geometry: { type: "LineString", coordinates: [last, ptr.ll] } });
      if (verts.length >= 2) features.push({ type: "Feature", properties: { kind: "close" }, geometry: { type: "LineString", coordinates: [ptr.ll, verts[0]] } });
    }
    (this.map.getSource("plot-ruler") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    if (ptr) {
      const first = verts.length >= 3 ? this.map.project(verts[0]) : null;
      const closing = !!first && Math.hypot(first.x - ptr.x, first.y - ptr.y) <= CLOSE_PX;
      this.rulerEl.textContent = closing ? "Close plot" : formatLength(distanceM(verts[verts.length - 1], ptr.ll));
      this.rulerEl.style.transform = `translate(${Math.round(ptr.x + 14)}px, ${Math.round(ptr.y + 14)}px)`;
      this.rulerEl.hidden = false;
    } else {
      this.rulerEl.hidden = true;
    }
    // Placed edge lengths at edge midpoints.
    const n = live ? verts.length - 1 : 0;
    while (this.edgeEls.length < n) {
      const el = document.createElement("div");
      el.className = "draw-edge-label";
      this.overlay.append(el);
      this.edgeEls.push(el);
    }
    this.edgeEls.forEach((el, i) => {
      if (i >= n) { el.hidden = true; return; }
      const a = verts[i], b = verts[i + 1];
      const m = this.map.project([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      el.textContent = formatLength(distanceM(a, b));
      el.style.transform = `translate(${Math.round(m.x)}px, ${Math.round(m.y)}px) translate(-50%, -50%)`;
      el.hidden = false;
    });
  }

  private onVertexDown(e: MapLayerMouseEvent | MapLayerTouchEvent) {
    if (this.drawing || this.blocked() || !this.ring) return;
    const i = Number(e.features?.[0]?.properties?.i);
    if (!Number.isInteger(i) || i < 0 || i >= this.ring.length) return;
    e.preventDefault();
    const at = this.map.project(this.ring[i]);
    this.drag = { i, dx: at.x - e.point.x, dy: at.y - e.point.y };
    this.dragBefore = copyRing(this.ring);
    this.map.dragPan.disable();
    this.map.getCanvas().style.cursor = "grabbing";
  }

  private onMove(e: MapMouseEvent | MapTouchEvent) {
    if (this.drawing) {
      this.pointer = { ll: [e.lngLat.lng, e.lngLat.lat], x: e.point.x, y: e.point.y };
      this.schedule();
      return;
    }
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
    const before = this.dragBefore;
    this.dragBefore = null;
    if (before && this.ring && before.some((p, i) => p[0] !== this.ring![i][0] || p[1] !== this.ring![i][1])) this.history.push({ ring: before });
    this.onHistory(this.canUndo);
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
    this.schedule();
    this.onHistory(this.canUndo);
    verts.setData({
      type: "FeatureCollection",
      features: pts.map((p, i) => ({ type: "Feature", properties: { i }, geometry: { type: "Point", coordinates: p } })),
    });
  }
}
