<div align="center">

# 🏗️ Bangkok Plot Envelope

**Draw a plot in Bangkok and see what the law lets you build on it: before you pay an architect.**

Every rule is cited to its article · the allowed 3D envelope sits among the real neighbouring buildings · up to five concept designs, each with a PASS / FAIL / FLAG checklist · all of it updates live.

**[▶ Open the live tool](https://bangkok-plot-envelope-alpha.vercel.app)** · [Decisions](DECISIONS.md) · [Contract](CONTRACT.md)

![Vite](https://img.shields.io/badge/Vite-TypeScript-1E293B) ![MapLibre](https://img.shields.io/badge/MapLibre-6.20-1E293B) ![three.js](https://img.shields.io/badge/three.js-0.187-1E293B) ![Clipper](https://img.shields.io/badge/geometry-Clipper-1E293B) ![Hosted](https://img.shields.io/badge/hosted-Vercel-1E293B)

</div>

<p align="center">
  <img src="docs/screenshot-desktop.png" alt="Desktop: the L-shaped example plot on Sukhumvit Road, its allowed envelope in 3D, the Result card, the rules list and five concept designs" width="78%">
  &nbsp;
  <img src="docs/screenshot-phone.png" alt="Phone: the same plot with the answer in a bottom sheet" width="18%">
</p>

---

## Contents

- [Try it in 30 seconds](#try-it-in-30-seconds)
- [What it does](#what-it-does)
- [Run it locally](#run-it-locally)
- [How it works](#how-it-works)
- [Rules applied](#rules-applied)
- [Concept designs](#concept-designs)
- [Interface](#interface)
- [Tests](#tests)
- [Performance](#performance)
- [Limits](#limits)

## Try it in 30 seconds

1. Open the [live tool](https://bangkok-plot-envelope-alpha.vercel.app) and click the **L-shaped, Sukhumvit** example.
2. Read the Result card: how many floors and how much floor area, and whether every design passes.
3. Switch **Condo → Office → Low-rise** and watch the rules, the envelope and the designs change.
4. Pick a design card, then use **Floors − / +** to try fewer floors. Click **Print report** for a one-page client sheet.

## What it does

| | |
|---|---|
| 📍 **Site** | Zone (พ.3, 2556 city plan), frontage road and its right-of-way, distance to the BTS platform, all detected from the plot. |
| 📜 **Rules** | Every rule that applies, with its value for this plot and its source: instrument, article and a link. |
| 🧊 **Envelope** | The 3D space the law allows, drawn among ~18,000 real surrounding buildings. |
| 🏢 **Designs** | Up to five concept designs (slab, tower, mid-rise below 23 m, under the EIA line, podium + tower), each with a sourced checklist and a GFA / FAR / open-space reconciliation, compared side by side. |
| 🔀 **What-if** | Switch a rule off to see what it costs you; the view is labelled "not legal" while you do. |
| 🔢 **Floors** | Set the number of floors of any design and see its area, units, parking and checks update. |
| 🖨️ **Outputs** | A one-page A4 client report and a share link that reopens the same plot. |

- **Print report:** one A4 page for a client (plot, zone, sourced rules, envelope, a summary of every design, full PASS/FAIL/FLAG checklists for at most two designs side by side: the first and the selected one, else the first two (D-B27), reconciliation; it says which checklists were left out).
- **Yield assumptions:** editable efficiency and average unit size give sellable area and units per design, labelled as assumptions.
- **Share links:** "Copy share link" gives a `#s=` link that reopens the same plot, road edge, width, type and plan; the address bar itself never shows coordinates, and the token hides the plot but does not encrypt it.

## Run it locally

```bash
npm ci
npm run dev        # http://localhost:5173
```

| Command | What it runs |
|---|---|
| `npm test` | unit and oracle tests (vitest) |
| `npm run test:req` | the requirement tests in a browser (Playwright), JUnit in `test-results/` |
| `npm run test:perf` | the recompute-time checks |
| `npm run build` | the static site in `dist/` |

## How it works

```
plot ──► site lookup ──► rules ──► envelope ──► designs ──► checks ──► UI
         zone, road,     sourced    Clipper      plate       PASS /     map, 3D,
         station         values     offsets      search      FAIL /     cards,
                                    per floor    + stack     FLAG       report
```

- **`src/core/`**: pure TypeScript, no DOM. Zones and rules as data (`zones.ts`, `rules.ts`, `sources.ts`), the envelope (`envelope.ts`, `offset.ts`), the designs (`designs.ts`), the checklist (`checks.ts`) and the yield (`yield.ts`). The UI never recomputes a rule.
- **`src/ui/`**: MapLibre map, three.js massing in a custom layer (`massing3d.ts`), the panels, the report and the share link.
- **`public/data/`**: the dated data snapshot (zones, roads, platforms, buildings).
- **Why these tools:** Clipper's integer geometry, because a floating-point library crashed on a 12-corner plot; three.js for the envelope, because stacked map extrusions gave stripes and could not draw sloped roofs. Every decision and its reason is in [DECISIONS.md](DECISIONS.md).

## Rules applied

Every rule on screen cites its source: instrument, article and a link.

Values are for zone พ.3 (2556 plan). Where a value depends on the site, the example is the 40 × 60 m test plot on a 10 m road, 200 m from a platform.

| Rule id | What it limits | พ.3 value | Source |
|---|---|---|---|
| `far` | Total floor area ÷ plot area | 7 (≤ 10 for high-rise, MR33 ข้อ 5) | G56 ข้อ 20 |
| `osr` | Open land as a share of the floor area built | ≥ 4.5% of GFA | G56 ข้อ 4, ข้อ 20 |
| `permeable` | Permeable planting ground | ≥ 50% of the open space left | G56 ข้อ 20 |
| `open-space-bc` | Building-control open space, the stricter of land and largest floor | ≥ 30% (condo, low-rise), ≥ 10% (office) | MR55 ข้อ 33; BKK ข้อ 52 |
| `road-setback` | Distance from the road boundary | 1 m on a 10 m road (W < 10: 6 − W/2; 10–20: W/10; > 20: 2 m) | MR55 ข้อ 41; BKK ข้อ 50 |
| `side-setback` | Side and rear walls with openings | 2 m up to 9 m tall, 3 m below 23 m | MR55 ข้อ 50 |
| `highrise-setback` | High-rise or extra-large: every boundary | 6 m | MR33 ข้อ 4 |
| `highrise-gate` | Who may build ≥ 23 m or ≥ 10,000 m² | ≥ 12 m frontage on a road with ROW ≥ 10 m (≥ 18 m above 30,000 m²) | MR33 ข้อ 2 |
| `height-plane` | Height at any point | ≤ 2 × (road width + distance from the road) | MR55 ข้อ 44 |
| `condo-tier` | Condo floor area by road width and station distance | ≤ 5,000 m²; ≤ 10,000 m² on ROW ≥ 16 m; unlimited on ROW ≥ 30 m or within 500 m of a platform | G56 ข้อ 20(9) |
| `office-tier` | Office operating area by road width and station distance (GFA used as a stand-in) | same steps as the condo tier | G56 ข้อ 20 |
| `floor-height` | Floor-to-floor height | ≥ 2.60 m (dwelling), ≥ 3.00 m (office) | MR55 ข้อ 22 |
| `parking` | Parking spaces | max(1 per 120 m² for a large building, 1 per unit when units are ≥ 60 m²); office 1 per 60 m² | BKK ข้อ 83-85 |
| `eia` | Flag, not a ban: an environmental impact report is needed | ≥ 80 units or ≥ 4,000 m² (residential); high-rise or extra-large private office | MNRE EIA notification 2566, ลำดับ 31 and 27 |

Notes on the table: `highrise-setback`, `highrise-gate` and MR33 ข้อ 5's FAR ≤ 10 apply only to a design that is 23 m or taller or has 10,000 m² or more (decided from each design's own height and floor area), so the "Mid-rise, below 23 m" design shows them as not applying. The `eia` check must pass (not flag) on the "Under the EIA line" design; on every other design it may flag (D-B25).

`highrise-setback`, `height-plane` and `road-setback` can be switched off (`SiteContext.disabledRules`). Each one reports `offEffect`: what switching it off does to the allowed floor area (the smallest of FAR × plot, the envelope's floor area and the size caps) and, separately, to the geometric envelope, both signed. When the allowed floor area does not move, the limit that binds instead is named, for example "no effect on allowed floor area here: FAR binds" (DECISIONS D-25).
FAR, open space and the other zone limits cannot be switched off (DECISIONS D-16).

Low-rise residential (`lowrise-height`, type `lowrise` only) stays below the 23 m high-rise line (MR33 ข้อ 1; Building Control Act s.4): its floors stop at the tallest whole floor below 23 m (21 m at 3.0 m floor-to-floor), and its floor area stays under 10,000 m², so none of the high-rise or extra-large rules (6 m all round, the frontage gate, FAR ≤ 10) applies. Each low-rise design gets a `lowrise-height` check. The rule can be switched off like the three above; a design at or above 23 m is then flagged, never passed (DECISIONS D-19).

Corner plots (`SiteContext.extraRoads`, core only for now): every extra plot edge that faces a public road gets its own road setback (MR55 ข้อ 41, from that road's width) and its own height plane (MR55 ข้อ 44, 2 × (its width + distance)). The envelope keeps the lowest plane at every point. Each such edge is listed and checked as `road-setback-edge-<i>` and `height-plane-edge-<i>`. Up to 3 extra roads are used. Bad entries are ignored. Without extra roads the result is exactly as before, so a side street counts as a plain side. The high-rise gate and the size tiers still use the main road. MR55 ข้อ 45/46, under which a corner of two unequal roads may measure to the wider road, is not modelled, so the corner envelope is on the strict side (DECISIONS D-A07).

Road width: a road right-of-way above 100 m (or not a number) gets an empty envelope marked `input` and no design; the core bounds are `MIN_ROW_M` = 3 and `MAX_ROW_M` = 100, and only the upper one is enforced in the core (DECISIONS D-A09).

Input limits: a plot must have at least 3 distinct corners, must not cross itself, and must be at least 20 m² (`validatePlot`); anything else gets an empty envelope marked `input` and no design.
No design floor plate is thinner than 3 m (2 × area ÷ perimeter, `MIN_PLATE_THICKNESS_M`), so a plot whose envelope is only a sliver gets no design.

## Concept designs

Up to five, each with a one-line note giving the threshold it stays under and what it gives up against the slab:
- **Full-plate slab**: the largest ground plate the open-space rules allow, stacked to the allowed floor area.
- **Slender tower** (low-rise: **Compact block**): about half that plate, taller, more open ground.
- **Mid-rise, below 23 m**: below 23 m and under 10,000 m², so MR33's high-rise rules (6 m all round, the 12 m frontage gate, FAR ≤ 10) do not apply; side setbacks follow MR55 ข้อ 50 (3 m). Shown when the slab or the tower is a high-rise. Drawn in 3D inside its own below-23 m envelope.
- **Under the EIA line** (condo and low-rise): under 80 units and 4,000 m² (EIA ลำดับ 31), so no EIA report. Units come from the yield assumptions in the panel, so this design moves when you edit them. Shown when another design needs an EIA and this one holds more floor area than any design already under the line.
- **Podium + tower**: the slab's plate for up to 4 lower floors, the tower's plate above. Shown when it differs from both by ≥ 5% floor area or ≥ 2 floors.
In code: `generateDesigns(ctx, env, { all: true })`; without the option the core returns the slab and the tower only, exactly as before (the reason is in D-B25).

Every design carries a checklist with the same ids, each with the required value, the design's actual value, the source, and PASS, FAIL or FLAG. The generator never returns a design with a FAIL row: it drops the top floor until no check fails, and if nothing fits it shows "No design fits" with the binding rule. A design with FLAG rows is shown. A FLAG means "look at this, it is not a pass": the EIA report threshold is reached; a size clause is not modelled for this zone or plan (for example `condo-tier` under the draft plan); or a rule is switched off in the what-if view and the design meets only the relaxed value (the row states the legal value).

**Not modelled:**
- summed parking for buildings that mix uses;
- the EIA's "usable area" (GFA is used, which is larger, so the flag errs early);
- the office tier's operating area (GFA is used, which is stricter);
- condo and office size clauses in zones other than 2556 พ.2/พ.3 (the checklist flags them for a manual look);
- a blank wall on the boundary (0 m with the neighbour's consent; blank walls at 1 m / 2 m are modelled, see Limits).

### Rule toggles

Each envelope rule that can be switched off (high-rise 6 m strip, height plane, road setback, and the low-rise height cap for low-rise) has an "Apply" checkbox in the rules list. This is a what-if view: the row leads with the change in allowed floor area, then the change in the geometric envelope, and the envelope is labelled "not legal" while any rule is off; the Result card then leads with an amber "What-if view: … switched off. Not a legal envelope." (D-B27). Switching a rule off can also lower the allowed floor area: on a narrow road the road setback is less than the 3 m side setback that replaces it.

## Interface

- **Drawing aids.** While drawing, a live ruler shows the edge length at the pointer; Backspace or Ctrl/Cmd+Z undoes a corner, and after closing Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo and redo corner drags (Undo button beside Draw plot).

- **Layout (D-B22).** Top bar: Draw/Redraw, Undo, three example plots, Measure, Print report, Share. Left: plot, building type, town plan, road and the yield assumptions. Centre: the 3D map, with the Result card floating at its top-left (a plain-English sentence, a pass/flag verdict, and max floor area, FAR and max height). Right: the allowed envelope and the rules for this plot, one compact row each; click a rule for its source and notes. Under the map: a card per design (up to five, D-B25), the selected design's note and checklist, and the comparison table with a column per design; click a card to show that design in 3D (the camera frames the plot up to that design's height and the envelope top, D-B27), hover or tap a check for its required and actual values; failed and flagged checks are listed first.
- **Floors per design (D-B28).** Under the design cards, − / + sets the selected design's number of floors, from 1 up to the most that design allows. Floor area, height, units, parking, its checklist, the comparison table, the 3D view and the print report update live; Reset removes the cap. A cap is cleared when you load or draw a new plot, and it is not part of the share link.
- **Every panel collapses.** The ⟨ ⟩ ▾ buttons on the left panel, the right panel and the designs dock, and the – on the Result card, give the space to the map. Everything starts open on every visit.
- **Building type up front (D-B23).** Condo | Office | Low-rise is a segmented control at the top of the Result card (arrow keys move between them); the Building type list in the inputs stays and follows it.
- **Desktop sizes (D-B23).** From 1280 px the Result card floats at the map's top-left and a framed plot is placed to the right of it, so a tall design never rises behind the card. From 900 to 1279 px the card heads the inputs column instead, and the example plots fold into an "Examples ▾" menu when they do not fit the top bar. Map credits are an ⓘ button at the bottom-right that opens the full text.
- **Phones (under 900 px, D-B23).** One-row top bar (Draw/Redraw, Undo, and a ⋯ menu with Measure, Print report and Share), the example plots as one scrolling row, and the map on the rest of the screen. Everything else is a bottom sheet: collapsed it shows the answer, the verdict, the three figures and the building type; drag or tap its handle for half or full height, where the inputs, rules, designs and comparison scroll with a jump bar. Drawing, corner drags (one finger on a corner, D-B27) and Measure work with the sheet collapsed; tapping a check shows its values right under it.

The Result card only restates the core's result for the current plot; jargon has hover glosses (D-B20).

## Tests

Three layers, and the first two are locked: the builders that wrote the app could not edit them.

| Layer | Where | What |
|---|---|---|
| Requirement tests | `tests/req/` | 33 browser tests written from the brief before any code, run in Chrome at 1280×720 (`playwright.req.config.ts`) |
| Oracle tests | `tests/oracle/`, `tests/fixtures/` | the core's numbers against answers worked out independently by hand |
| Unit tests | `src/**/*.test.ts` | the core and the UI logic, next to the code |

`src/core/property.test.ts` runs 300 seeded random plots (rectangles, L, U, T, star shapes, 3-8 m slivers, 50-20,000 m²) per property through the whole core. It checks that every envelope floor lies inside the plot and the floors add up to the envelope GFA, that every design reconciles (GFA = sum of floors, FAR = GFA ÷ plot, open space = plot − footprint) and passes its own checklist, and that a wider road or a deeper plot never lowers the allowed GFA where the law guarantees that (DECISIONS D-25).

## Performance

Frame time while orbiting the 3D scene is measured by `window.__app.measureOrbit({ pitch: 60 })` (D-27). On preset 1 (the L plot, envelope and first design, zoom 18, pitch 60, 1440×900, pixel ratio 1) in headless Chromium with SwiftShader software GL the median of three runs is p50 33 ms, p95 50 ms, max 67 ms on a quiet laptop, and p50 50 ms, p95 83 ms, max 150 ms while other test runs load it. Both are over the 33 ms target. SwiftShader is software rendering, so these numbers are an upper bound for a real GPU. A headed browser on a real GPU has not been measured yet, so no number for it is claimed here. The profile puts the cost in the software rasteriser, not in our code: about 5 ms of main-thread work per frame, 0.2 ms of it the three.js pass, and nothing repaints while the scene is still. Below zoom 14 the ~18,000 context buildings are not drawn, since they are 1 to 2 px wide there.

## Limits

- **Road width input.** A typed right-of-way is accepted from 3 to 100 m; anything else is refused with a message and not applied.
- **One zone, three areas.** Rules are transcribed for zone พ.3 of the 2556 Bangkok city plan. Site data covers three boxes only: On Nut (2.5 km), Phrom Phong (1.5 km) and Phaya Thai (0.6 km, zones, roads and platforms only, no buildings). A plot elsewhere, or across a zone boundary, gets no envelope.
- **Data is a dated snapshot, not live.** Everything was baked on 2026-12-02 (UTC): zones from the BMA GIS, roads from OpenStreetMap (base 2026-12-02), building footprints from Overture Maps release 2026-11-18.0. Changes after that date are not in the app.
- **Surrounding building heights are mostly derived, some estimated.** 86.4% of the 17,999 buildings take their height from Google Open Buildings 2.5D (6 more from Overture building parts) (2023 satellite layer), which reads tall towers low: mean absolute error against OSM heights is 7.8 m in On Nut and 15.4 m in Phrom Phong, and towers over 100 m read tens of metres low, because the model clips at 100 m. 11.7% have no measured height and use a class default (12–36 m); they are drawn in a lighter tint. They are context, not survey data.
- **Road widths are not a legal survey.** Right-of-way comes from the BMA road registry for 15% of road ways, from OSM lanes × 3.5 m for 4%, and from a class default (for example 8 m for an unnamed residential soi) for the remaining 81%. The registry contradicts itself in places: Sukhumvit is 31 m west of Soi 52 and 30 m east of it; On Nut Road is 23, 25 or 30 m by district (the app takes the narrowest, 23 m); Soi Sukhumvit 50 is 15 m in one layer and 11.5 m in another. The panel shows the source and any conflicting values, and a typed width overrides them. The road width drives the height plane and the size caps, so check it. A class-default width shows a yellow "Width is a guess" badge (and a "road width estimated" line in the Result card); the Measure button on the map gives the distance between two clicks in metres, to check a width before typing it.
- **Frontage road.** The road is matched to the plot edge that runs roughly parallel to it (within 25°), on the outside of the plot, within 30 m. A picked edge with no such road gets no road and nothing is computed until its width is typed. For a high-rise or extra-large building the app also checks that the frontage road runs on at ≥ 10 m (≥ 18 m above 30,000 m²) to another public road of that width (MR33 ข้อ 2), by walking the OpenStreetMap road ways that share a node. A road whose width is a class default, or one that runs out of the mapped area, gives a FLAG to verify, not a fail; only measured widths (registry, lanes, typed) can fail it. A typed width applies to the frontage way only. Private or public status comes from the OSM road class alone (service ways count only if the BMA registry lists them).
- **Draft plan.** The 4th-revision draft is not in force. Its toggle uses only the draft zone codes whose FAR and OSR were verified (พ.5, ย.15, ย.8); other draft zones show no rules rather than guessed ones. The draft's permeable-ground share was not found, so the 2556 value (50%) is carried over, and the draft's condo and office size clauses are not modelled (flagged in the checklist).
- **Zone numbers.** FAR and OSR come from the gazette table, not the city GIS, which has wrong values on some polygons (พ.3-16 shows FAR 8 / OSR 4; the gazette says 7 / 4.5). The app shows both when they differ.
- **Blank side walls.** You can mark a neighbour edge as a blank wall (no windows, doors or vents). That edge then needs 1 m up to 15 m tall and 2 m below 23 m (BKK ข้อ 55, stricter than MR55 ข้อ 50 ¶2's 0.5 m), instead of 2 m / 3 m; a high-rise keeps 6 m on every side. This lets a narrow shophouse plot (about 4–8 m wide) get a design. Not modelled: a wall on the boundary (0 m, with the neighbour's written consent, MR55 ข้อ 50 ¶2), BKK ข้อ 56's smaller distances for houses ≤ 300 m², and BKK ข้อ 54's per-storey opening rule. Every edge you do not tick is assumed to have openings.
- **Rules not modelled:** summed parking for mixed uses; the EIA's "usable area" (GFA is used, so the flag comes early); the office tier's operating area (GFA is used, which is stricter); size clauses in zones other than 2556 พ.2/พ.3; fire-code, structural, airport-height and heritage controls; land-use permissions beyond the three building types.
- **Concept designs are massing studies.** Five simple strategies (full-plate slab, a smaller plate, a mid-rise below 23 m, a building under the EIA line, a podium with a tower), whole floors only, a fixed floor-to-floor height, and yield assumptions (default 70% sellable, 35 m² average unit) that you can edit in the panel; every yield figure is labelled as an assumption. They are not architectural designs or a permit check.
