# Contract

These are the only interfaces between the core, the data, the UI and the tests. Change this file only on a `tests-*` branch or with the planner's approval.

## Changes made by the test author (branch tests-03)
Additive only; nothing above is removed or changed. Covers R39, R47, R48, R49, R50.
1. Core: two new pure helpers, `officeTier` (R39) and `designYield` (R49). `SiteContext` gains optional `assumptions`; `Design` gains `nsaM2`. New rule id `office-tier`.
2. UI: new test ids for the print report (`report*`), the comparison table (`design-compare`, `compare-*`), yield assumptions (`assumptions`, `assumption-*`, `yield-*`) and the GIS/gazette conflict note (`zone-conflict*`). See the section "Additions (tests-03)" at the end.
3. Data area: the 2556 zones layer must also cover fixture `p316_sq30` (พ.3-16, near Phaya Thai), so a plot there resolves to one zone.

## Changes made by the test author (branch tests-01)
Data schemas and the planner's test ids are unchanged. Added or made precise:
1. Geometry types `Ring` / `MultiRing` (below). Footprints and floor polygons are `MultiRing` (disjoint outer rings, no holes).
2. `ZoneRules` shape, fixed rule/check ids, and nine small pure helpers exported from `src/core/index.ts` (they are what the oracle tests hand-check): `roadSetbackM`, `sideSetbackM`, `highRiseGate`, `heightPlaneMaxM`, `openSpaceRequired`, `zoningOpenSpace`, `condoTier`, `setbackFootprint`, `distanceToNearestM`. `toLocal` is re-exported from `index.ts`.
3. `Envelope` gains `geomGfaM2`; floor numbering, the height-plane datum and envelope policy are fixed (section "Envelope semantics").
4. `Design` gains `permeableM2` and `floorToFloorM`.
5. UI: new test ids `road-edge-select` and `rule-toggle-<id>`; `window.__app` gains `getView()` and `project()`; drawing gesture and invalid-plot state are specified.

## Coordinates
- Data files use WGS84 lon/lat (EPSG:4326).
- The core works in **metres** in a local tangent plane centred on the plot centroid. `src/core/geo.ts` exports `toLocal(origin, [lon, lat]) → [x, y]` and `toLngLat(origin, [x, y])`, with x = east and y = north. Error must stay under 0.1% within 2 km of the origin (vs. WGS84 ellipsoid distances). `index.ts` re-exports both.
- `type Ring = [number, number][]` — outer ring, counter-clockwise, closing point **not** repeated. `type MultiRing = Ring[]`.
- Functions that take a plot accept either orientation; areas are always ≥ 0.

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
  plot: Ring;                      // local metres, CCW
  roadEdge: number;                // index i of the edge plot[i] -> plot[i+1] that faces the road
  roadRowM: number;                // right-of-way width, metres; the plot edge is the road boundary
  zoneCode: string;                // e.g. "พ.3-33" (normalised)
  plan: Plan;
  type: BuildingType;
  stationDistanceM: number | null; // distance from the plot to the nearest platform edge (null = no platform in data)
  floorToFloorM?: number;          // default: 3.0 condo/lowrise, 3.6 office
}
interface ZoneRules { zone: string; far: number; osrPct: number; permeablePctOfOpen: number; nameTh: string; nameEn: string; colour: string }

normalizeZoneCode(code: string): string;              // Thai digits → Arabic digits, trimmed
zoneRules(plan: Plan, zoneCode: string): ZoneRules | null;   // numbers from the gazette table, never from GIS attributes; null if unknown
plotArea(plot: Ring): number; thaiUnits(m2): { rai: number; ngan: number; wah: number };  // rai, ngan integers; wah may be fractional
validatePlot(plot: Ring): { ok: true } | { ok: false; reason: string };   // fails: < 3 distinct vertices, self-intersection, area < 20 m²
applicableRules(ctx: SiteContext): Rule[];             // each Rule: { id, title, value, unit, source: { instrument, article, url }, affects: "envelope" | "check" }
computeEnvelope(ctx: SiteContext): Envelope;           // { footprint: MultiRing, floors: { level, z, polygon: MultiRing, area }[], maxHeightM, maxGfaM2, geomGfaM2, binding: string[] }
generateDesigns(ctx: SiteContext, env: Envelope): Design[];   // >= 2 when feasible, [] when not; { id, name, floors: { level, z, h, polygon: MultiRing, area, use }[], gfa, footprintArea, heightM, units, parking, permeableM2, floorToFloorM }
checkDesign(ctx: SiteContext, d: Design): Check[];     // { id, label, required, actual, pass: boolean | "flag", source }

// Small pure helpers (hand-checked by tests/oracle):
roadSetbackM(rowM: number, b: { storeys: number; heightM: number; floorAreaM2: number; isHouse: boolean }): number;
    // MR55 ข้อ 41 / BKK ข้อ 50, as a distance from the road boundary (= the plot's road edge); centreline rules give max(0, c - W/2)
sideSetbackM(heightM: number): number;                 // walls with openings: <= 9 → 2; 9 < H < 23 → 3 (MR55 ข้อ 50); >= 23 → 6 (MR33 ข้อ 4)
highRiseGate(a: { frontageM: number; rowM: number; gfaM2: number }): { allowed: boolean; reason: string };   // MR33 ข้อ 2
heightPlaneMaxM(distFromRoadEdgeM: number, rowM: number): number;   // MR55 ข้อ 44: 2 × (rowM + dist)
openSpaceRequired(type: BuildingType, plotAreaM2: number, largestFloorM2: number): { byFloorM2: number; byLandM2: number; requiredM2: number; binding: "MR55 ข้อ 33" | "BKK ข้อ 52" };
zoningOpenSpace(r: ZoneRules, gfaM2: number): { minOpenM2: number; minPermeableM2: number };   // OSR% × GFA; permeable = 50% of it
condoTier(gfaM2: number, rowM: number, stationDistanceM: number | null): { allowed: boolean; maxGfaM2: number };   // G56 ข้อ 20(9); maxGfaM2 = Infinity when unlimited
setbackFootprint(plot: Ring, distances: number[]): MultiRing;   // points at distance >= distances[i] from every edge i; [] when nothing is left
distanceToNearestM(plot: Ring, targets: Ring[]): number | null;  // min distance plot ↔ any target ring (a 1-point ring is a point); 0 if they overlap; null if no targets
```

### Fixed ids
Rule ids (`Rule.id`, `Check.id`, `Envelope.binding`, `rule-<id>`): `far`, `osr`, `permeable`, `open-space-bc`, `road-setback`, `side-setback`, `highrise-setback`, `highrise-gate`, `height-plane`, `condo-tier`, `floor-height`, `parking`, `eia`.
- `condo-tier` is present only when `type === "condo"`. `eia` passes `true` when not triggered and `"flag"` when triggered (≥ 80 units or ≥ 4,000 m², EIA ลำดับ 31).
- Check units: `far` actual/required are ratios (GFA ÷ plot area, zone max FAR); `osr`, `permeable` and `open-space-bc` are m² (actual open space or permeable area vs the minimum); `parking` is a count of spaces; `floor-height` is metres.
- `checkDesign` returns at least: `far`, `osr`, `permeable`, `open-space-bc`, `road-setback`, `side-setback`, `height-plane`, `highrise-gate`, `floor-height`, `parking`, `eia`, plus `condo-tier` for condos.

### Envelope semantics
- Floor `level` is 1-based; level n sits at `z = (n − 1) × floorToFloorM`; its top is `z + floorToFloorM`. The height plane is applied to the floor's **top** (MR55 ข้อ 44: every point of the floor polygon satisfies `top ≤ 2 × (roadRowM + distance to the road edge)`).
- `floors` lists every level whose slice area is > 0.5 m², bottom up. `geomGfaM2 = Σ floors.area`. `maxHeightM` = top of the highest floor.
- `maxGfaM2 = min(far × plotArea, geomGfaM2, condo-tier cap, 10 × plotArea if high-rise/extra-large (MR33 ข้อ 5), < 10,000 if the high-rise gate fails)`.
- Policy: if the high-rise gate passes, the envelope is the high-rise envelope (every edge ≥ 6 m, MR33 ข้อ 4, combined with the road setback by max). If it fails, the envelope is capped to floors whose top is < 23 m, side setbacks follow that height class (MR55 ข้อ 50), and `binding` includes `highrise-gate`.
- Façades are assumed to have openings (no blank-wall reductions).
- A plot where no footprint is left has `floors: []`, `maxGfaM2: 0`, and `binding` names the rule(s) that removed it.

## UI test ids (`data-testid`)
`map`, `draw-plot`, `plot-area`, `plot-error`, `zone-code`, `zone-warning`, `road-name`, `road-width`, `road-width-source`, `road-width-input`, `road-edge-select`, `type-select`, `plan-select`, `plan-draft-banner`, `rules-list`, `rule-<id>`, `rule-toggle-<id>`, `envelope-stats`, `design-tab-<id>`, `checklist-<designId>`, `check-<designId>-<checkId>`, `reconciliation`, `preset-<n>`, `data-date`, `legend-estimated-share`, `share-button`, `share-link` (tests-04: share state is an opaque `#s=` fragment token; the address bar never shows coordinates).
- `type-select` and `plan-select` are `<select>`s with option values `condo|office|lowrise` and `2556|draft`. `road-edge-select` is a `<select>` whose option values are edge indices. `road-width-input` is a number `<input>` (typing a value and pressing Enter or blurring applies it). `rule-toggle-<id>` is a checkbox (checked = rule applied) for rules that affect the envelope.
- Drawing: click `draw-plot`, click on the map once per vertex, and click the first vertex again to close. The plot's vertices can then be dragged.
- `preset-1` … `preset-3` (at least) load real plots in the zone; at least one is not a rectangle.

The page exposes `window.__app`:
- `getState()` → `{ plot, ctx, rules, envelope, designs, checks, lastUpdateMs }`. `plot` is the current lng/lat ring (or null); `checks` maps design id → `Check[]`; `lastUpdateMs` is the time the last recompute took.
- `setPlot(lngLatRing)` drives the plot without mouse-drawing (either orientation).
- `getView()` → `{ center: [lng, lat], zoom }`; `project([lng, lat])` → `[x, y]` CSS pixels relative to the `map` element.
- Invalid plot (fails `validatePlot`), a plot touching more than one zone, or a plot outside the data area: a message in `plot-error` or `zone-warning` (the zone warning lists every zone code touched), and `getState().envelope === null`, `designs` empty. Never a crash.
- The plot, road edge, road-width override, type and plan are encoded in the URL; opening that URL reproduces the same state.

## Additions (tests-03)

### Core (`src/core/index.ts`)
```ts
interface SiteContext { /* …as above… */ assumptions?: { efficiency: number; avgUnitM2: number } }  // R49; defaults are the app's own labelled assumptions
interface Design { /* …as above… */ nsaM2: number }   // sellable area = designYield(gfa, assumptions).nsaM2

officeTier(operatingAreaM2: number, rowM: number, stationDistanceM: number | null): { allowed: boolean; maxOperatingAreaM2: number };
    // G56 ข้อ 20 (พ.3), office use by operating area (พื้นที่ประกอบการ), zoning.md §3c: ≤ 5,000 any road;
    // 5,000–10,000 needs ROW ≥ 16 m or a platform within 500 m; > 10,000 needs ROW ≥ 30 m or a platform within 500 m.
    // maxOperatingAreaM2 = Infinity when unlimited. allowed === (operatingAreaM2 <= maxOperatingAreaM2).
designYield(gfaM2: number, a: { efficiency: number; avgUnitM2: number }): { nsaM2: number; units: number };
    // nsaM2 = gfaM2 × efficiency; units = floor(nsaM2 / avgUnitM2), robust to float error (5,700 / 30 is 190, not 189).
    // Throws RangeError if efficiency is outside [0, 1] or avgUnitM2 <= 0.
```
- Rule id `office-tier`: in `applicableRules` only when `type === "office"` (plan 2556, zone พ.3). `value` = `officeTier(…).maxOperatingAreaM2` for the plot's `roadRowM` and `stationDistanceM` (Infinity when unlimited); `source.article` names ข้อ 20; `source.instrument` names the 2556 plan.
- For condo designs, `units = designYield(gfa, ctx.assumptions ?? defaults).units` and `nsaM2` is its `nsaM2`.

### UI test ids
- **Report (R47).** `report-print`: a button that calls `window.print()`. `report`: the printable one-page report; it may be hidden on screen, and it must be visible under `@media print` while all controls are hidden: `draw-plot`, `type-select`, `plan-select`, `road-width-input`, `road-edge-select`, `report-print`, `preset-<n>`, `design-tab-<id>`, `assumption-*`. Printed to A4 it is exactly one page. Inside `report`:
  - `report-plot`: its first number is the plot area in m². `report-zone`: contains the zone code (e.g. `พ.3-31`).
  - `report-rules`: every rule in `getState().rules` with its `source.article`.
  - `report-envelope`: its first number is the envelope's max GFA (`envelope.maxGfaM2`) in m².
  - `report-design-<designId>` for every design: contains the design name; holds `report-check-<designId>-<checkId>` for each of its checks, whose text contains `PASS`, `FAIL` or `FLAG` (for `pass` = true / false / "flag").
  - `report-reconciliation`: the reconciliation, with its numbers.
- **Comparison (R48).** `design-compare`: one table, visible without switching design tabs, with a column per design. Cell `compare-<metric>-<designId>` for metric in `gfa | far | height | floors | units | parking | open-space | passes`. The first number in each cell is: `gfa` = `design.gfa` m²; `far` = the `far` check's `actual`; `height` = `design.heightM` m; `floors` = `design.floors.length`; `units` = `design.units`; `parking` = `design.parking`; `open-space` = the `osr` check's `actual` m². `passes` reads `<n>/<total>`: n = checks with `pass === true`, total = number of checks.
- **Yield (R49).** `assumptions`: a block whose visible text labels the values as assumptions (contains "assumption"). Inside it, `assumption-efficiency` (number input, **percent**, e.g. 75) and `assumption-unit-size` (number input, m²); typing a value and pressing Enter or blurring applies it and recomputes. Per design, `yield-nsa-<designId>` (first number = `nsaM2`) and `yield-units-<designId>` (first number = `units`).
- **GIS vs gazette (R50).** `zone-conflict`: shown only when the 2556 GIS attributes (`gis_far` / `gis_osr`) differ from the gazette table for the plot's zone; absent or hidden otherwise. Inside: `zone-conflict-gis-far`, `zone-conflict-gis-osr`, `zone-conflict-gazette-far`, `zone-conflict-gazette-osr` (first number = that value), and `zone-conflict-used`: names which source is used ("gazette") and why.
- **Office rule (R39).** `rule-office-tier` is listed for `type = office` and shows its article (ข้อ 20).


## Additions (B14): MR33 ข้อ 2 road link (DECISIONS D-B14)
Additive only; nothing above changes, and with the new field omitted every result is the same as before.
```ts
interface LinkStatus { status: "connected" | "not-connected" | "unknown"; via?: { name: string; rowM: number }; reason: string }
interface SiteContext { /* …as above… */ frontageLink?: { row10: LinkStatus; row18: LinkStatus } }
highRiseGate(a: { frontageM: number; rowM: number; gfaM2: number; link?: LinkStatus | null }): { allowed: boolean; reason: string; unverified?: boolean };
frontageLinkAt(link: SiteContext["frontageLink"] | undefined, needRow: number): LinkStatus | null;   // row18 when needRow ≥ 18, else row10; null if omitted or malformed
```
- `frontageLink` is computed by the UI (`src/ui/roadlink.ts`, `roadLink(frontage, roads, minRowM, frontageRowOverride?, boxes?)`) for both ROW tiers. The gate reads the tier it uses: `"not-connected"` fails it (`allowed: false`, envelope fallback as for any gate failure); `"unknown"` keeps `allowed: true` with `unverified: true`, and the `highrise-gate` check's `pass` is `"flag"`; `"connected"` passes and the check label names the road joined.
- `getState().ctx.frontageLink` holds the two results the app used.

## Additions (A10, blank side walls; additive, DECISIONS D-A10)
- `SiteContext.blankWallEdges?: number[]`: plot edges (same index as `roadEdge`) whose wall facing the neighbour is blank. Road edges, repeats and bad indices are ignored; omitted or `[]` gives exactly the results above. Below 23 m such an edge takes `blankSideSetbackM(H)` (1 m for H ≤ 15, 2 m for 15 < H < 23; BKK ข้อ 55, MR55 ข้อ 50 ¶2) instead of `sideSetbackM(H)`; a high-rise keeps 6 m. The "Envelope semantics" line "Façades are assumed to have openings" still holds for every edge not listed.
- New helpers in `index.ts`: `blankSideSetbackM(heightM)`, `blankEdges(ctx, n)`. New rule id `blank-side-setback` (listed only when a blank edge is set; also an `Envelope.binding` id when the ≤ 15 m class wins and stops at 15 m). With blank edges below 23 m, the `side-setback` check reports every side edge in its label and passes only if each meets its own value.
- UI: `blank-wall-<edge>` checkboxes (one per non-road edge, in the Road card), `report-blank-walls` (in `report-zone`, only when set). The share token carries `bw` ("1.3"). `window.__app.setBlankWall(edge, blank)` (optional hook).

- B21 (additive): `draw-ruler` (live distance label while drawing, hidden otherwise), `draw-undo` (Undo button beside `draw-plot`). Drawing: Backspace/Ctrl+Z removes the last corner; after closing, Ctrl+Z undoes and Ctrl+Shift+Z redoes a plot edit.
- B22 (additive, DECISIONS D-B22): `toggle-left`, `toggle-right`, `toggle-dock`, `toggle-headline`: buttons with `aria-expanded` that collapse the inputs panel, the rules panel, the designs dock and the Result card (to its sentence). All start expanded on every load; nothing is persisted. Every test id above is unchanged; `checklist-<designId>` is now rendered for every design at once (`design-tab-<id>` still picks the design shown in 3D). `headline-card` floats over the map's top-left corner, outside the `map` element.
- B23 (additive, DECISIONS D-B23): `type-seg-condo`, `type-seg-office`, `type-seg-lowrise`: a radio group (buttons with `role="radio"` and `aria-checked`) at the top of `headline-card`; it sets the same state as `type-select`, which stays a visible `<select>` in the inputs. Both are hidden in print. Optional hook `window.__app.projectAlt([lng, lat], altM)` → `[x, y]` like `project()`, for a point `altM` metres above the ground (or null). On screens under 900 px `headline-card` is the peek of a bottom sheet instead of floating over the map; at 900–1279 px it heads the inputs column.
- B25 (additive, DECISIONS D-B25): `generateDesigns(ctx, env, opts?: { all?: boolean })`. Without `opts.all` the result is exactly as before. With it, after `slab` and `tower` (unchanged) come, when they apply, `midrise` ("Mid-rise, below 23 m"), `no-eia` ("Under the EIA line", residential only) and `podium` ("Podium + tower"), and every design gets `note?: string`; a design cut from the below-23 m envelope has `fromEnvelope?: "below-high-rise"`. `computeEnvelope(ctx, opts?: { belowHighRise?: boolean })`: with it the high class is not offered; omitted, the result is byte-identical. New exports: `isHighRiseDesign(d)`, `EIA_UNITS`, `EIA_AREA_M2`, types `GenerateOptions`, `EnvelopeOptions`. UI: `getState().designs` has up to five designs; each has `design-tab-<id>` (a card), `checklist-<id>` (in the DOM; visible when its design is selected), `design-note-<id>` (the selected design's note) and its `compare-<metric>-<id>` cells. Report: `report-designs` (a summary row `report-summary-<id>` per design, only with more than two designs); `report-design-<id>` for the first two designs and the selected one.
