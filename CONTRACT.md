# Contract

These are the only interfaces between the core, the data, the UI and the tests. Change this file only on a `tests-*` branch or with the planner's approval.

## Coordinates
- Data files use WGS84 lon/lat (EPSG:4326).
- The core works in **metres** in a local tangent plane centred on the plot centroid. `src/core/geo.ts` exports `toLocal(origin, [lon, lat]) → [x, y]` and `toLngLat(origin, [x, y])`, with x = east and y = north. Error must stay under 0.1% within 2 km of the origin.
- Polygons are arrays of `[x, y]` rings, outer ring counter-clockwise, without the closing point repeated.

## Data files (`public/data/`, baked by `scripts/bake/*`; each file carries `"meta": {"source", "fetched", "licence"}`)
| File | Content | Feature properties |
|---|---|---|
| `zones-2556.geojson` | BMA 2556 plan polygons for the covered area | `code` (Arabic digits, e.g. "พ.3-33"), `zone` ("พ.3"), `gis_far`, `gis_osr` (raw, for audit only) |
| `zones-draft.geojson` | Draft 4th-revision polygons for the same area | `code`, `zone`, `gis_far`, `gis_osr` |
| `roads.geojson` | LineStrings for public roads | `name`, `name_th`, `class`, `row_m` (number or null), `row_source` ("bma" \| "osm_lanes" \| "class_default"), `osm_id` |
| `platforms.geojson` | BTS/MRT platform polygons or points | `name`, `line` |
| `buildings.geojson` (or `.pmtiles`) | Footprints | `height_m`, `height_source` ("recorded" \| "levels" \| "gob25d" \| "estimate"; precedence in that order, see DATA.md), `id`; optional `gob_m`, `gob_capped` |

## Core API (`src/core/index.ts`, pure TypeScript, no DOM)
```ts
type Plan = "2556" | "draft";
type BuildingType = "condo" | "office" | "lowrise";
interface SiteContext {
  plot: [number, number][];        // local metres, CCW
  roadEdge: number;                // index i of the edge plot[i] -> plot[i+1] that faces the road
  roadRowM: number;                // right-of-way width, metres
  zoneCode: string;                // e.g. "พ.3-33" (normalised)
  plan: Plan;
  type: BuildingType;
  stationDistanceM: number | null; // distance from the plot to the nearest platform edge
  floorToFloorM?: number;          // default: 3.0 condo/lowrise, 3.6 office
}
normalizeZoneCode(code: string): string;              // Thai digits → Arabic digits, trimmed
zoneRules(plan: Plan, zoneCode: string): ZoneRules | null;
plotArea(plot): number; thaiUnits(m2): { rai: number; ngan: number; wah: number };
validatePlot(plot): { ok: true } | { ok: false; reason: string };
applicableRules(ctx: SiteContext): Rule[];             // each Rule: { id, title, value, unit, source: { instrument, article, url }, affects: "envelope" | "check" }
computeEnvelope(ctx: SiteContext): Envelope;           // { footprint, floors: { level, z, polygon, area }[], maxHeightM, maxGfaM2, binding: string[] }
generateDesigns(ctx: SiteContext, env: Envelope): Design[];   // >= 2 when feasible; { id, name, floors: { level, z, h, polygon, area, use }[], gfa, footprintArea, heightM, units, parking }
checkDesign(ctx: SiteContext, d: Design): Check[];     // { id, label, required, actual, pass: boolean | "flag", source }
```

## UI test ids (`data-testid`)
`map`, `draw-plot`, `plot-area`, `plot-error`, `zone-code`, `zone-warning`, `road-name`, `road-width`, `road-width-source`, `road-width-input`, `type-select`, `plan-select`, `plan-draft-banner`, `rules-list`, `rule-<id>`, `envelope-stats`, `design-tab-<id>`, `checklist-<designId>`, `check-<designId>-<checkId>`, `reconciliation`, `preset-<n>`, `data-date`, `legend-estimated-share`.
The page exposes `window.__app.getState()` → `{ plot, ctx, rules, envelope, designs, checks, lastUpdateMs }` so e2e tests can assert numbers without reading pixels, and `window.__app.setPlot(lngLatRing)` to drive the plot without mouse-drawing.
