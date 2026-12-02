// Surrounding buildings in 3D (D-8). The source data is added once and never changed; only the filter changes.
import type { ExpressionSpecification, FilterSpecification, Map as MlMap } from "maplibre-gl";
import { pointInRing } from "../core";
import type { BuildingIndex, BuildingSet, LngLat, LngLatRing } from "./data";
import { centroid } from "./site";

export const MEASURED_COLOUR = "#8f959d"; // recorded, levels × 3 m and Google Open Buildings 2.5D
export const ESTIMATED_COLOUR = "#d7dbe0"; // class default: a lighter tint (fill-extrusion-opacity is not data-driven)
export const BUILDINGS_CREDIT = "© OpenStreetMap contributors, Overture Maps Foundation, © Google Open Buildings 2.5D (CC BY 4.0)";

const COLOUR: ExpressionSpecification = ["match", ["get", "height_source"], "estimate", ESTIMATED_COLOUR, MEASURED_COLOUR];

/**
 * Our layers the buildings must sit under, bottom first. The flat layers (roads, frontage, plot fill and outline)
 * go under the buildings: they do not use the depth buffer, so drawn later they would show through every building.
 */
const ABOVE = ["massing", "plot-vertex"];

/**
 * Below this zoom the context buildings are not drawn (D-27). Zoomed out at pitch 60 all ~18,000 extrusions are in
 * view at once (two passes each, opacity < 1) and the frame time grows with them, while a building is a few pixels
 * wide. Every demo view (preset framing at zoom ~18, the start view at 16) stays above it.
 */
export const BUILDINGS_MIN_ZOOM = 14;

export class BuildingLayer {
  private data: BuildingSet | null = null;
  private filter: FilterSpecification | null = null;

  constructor(private map: MlMap) {
    map.on("style.load", () => this.ensure());
  }

  /** Adds the source once. Later calls are ignored: the data never changes after the first add. */
  setData(set: BuildingSet) {
    if (this.data) return;
    this.data = set;
    this.ensure();
  }

  /** Hides the given building ids (the ones standing on the plot). */
  hide(ids: string[]) {
    this.filter = ids.length ? ["!", ["in", ["get", "id"], ["literal", ids]]] : null;
    if (this.map.getLayer("buildings")) this.map.setFilter("buildings", this.filter);
  }

  private ensure() {
    const map = this.map;
    if (!this.data) return;
    try {
      if (!map.getSource("buildings")) {
        map.addSource("buildings", { type: "geojson", data: this.data.geojson, attribution: BUILDINGS_CREDIT });
      }
      if (!map.getLayer("buildings")) {
        const before = ABOVE.find((id) => map.getLayer(id));
        map.addLayer({
          id: "buildings", type: "fill-extrusion", source: "buildings", minzoom: BUILDINGS_MIN_ZOOM,
          ...(this.filter ? { filter: this.filter } : {}),
          paint: {
            "fill-extrusion-color": COLOUR,
            "fill-extrusion-opacity": 0.85,
            "fill-extrusion-height": ["coalesce", ["to-number", ["get", "height_m"]], 0],
            "fill-extrusion-base": 0,
          },
        }, before);
      }
    } catch {
      // style mid-swap; "style.load" adds it once the new style lands
    }
  }
}

/** True when segments ab and cd cross at a single interior point. Touching or sharing a boundary line does not count. */
function properCross(a: LngLat, b: LngLat, c: LngLat, d: LngLat): boolean {
  const o = (p: LngLat, q: LngLat, r: LngLat) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * Ids of the buildings whose footprint overlaps the plot: footprint bbox overlaps the plot bbox, and a footprint
 * vertex lies inside the plot, a plot vertex or the plot centroid lies inside the footprint, or an edge of one
 * crosses an edge of the other (a building straddling the plot line). A neighbour that only touches the plot line
 * is kept. Planar test in lng/lat, which is fine at plot scale. The plot is assumed to be cleared for the new
 * project, so these are hidden from the 3D view (D-8, D-23).
 */
export function buildingsOnPlot(index: BuildingIndex, plot: LngLatRing | null): string[] {
  if (!plot || plot.length < 3 || !plot.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return [];
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of plot) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const c: LngLat = centroid(plot);
  const out: string[] = [];
  const b = index.bbox;
  const crosses = (r: LngLatRing) => {
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      for (let j = 0; j < plot.length; j++) if (properCross(p, q, plot[j], plot[(j + 1) % plot.length])) return true;
    }
    return false;
  };
  for (let i = 0, k = 0; i < index.ids.length; i++, k += 4) {
    if (b[k] > e || b[k + 2] < w || b[k + 1] > n || b[k + 3] < s) continue;
    const rings = index.rings[i];
    let hit = false;
    for (const r of rings) {
      if (r.some((p) => pointInRing(p, plot)) || pointInRing(c, r) || plot.some((p) => pointInRing(p, r)) || crosses(r)) { hit = true; break; }
    }
    if (hit) out.push(index.ids[i]);
  }
  return out;
}
