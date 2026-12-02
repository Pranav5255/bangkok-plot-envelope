# Decisions

Only choices a reviewer would question. Each one has the reason, what was rejected, and what would change it.

## D-1: One zone done properly, with the engine built to take any zone
- Context: the brief asks for "one zone in Bangkok, done properly". Two candidates were researched and checked on the city's zoning map: พ.3 near BTS On Nut, and ย.10 Phrom Phong–Thong Lo.
- Chosen: zone rules are a data table and the engine is zone-agnostic. Develop on พ.3. Load ย.10 at about T+12 and compare the two on screen, then pick the headline zone from real output.
- Rejected: two full parallel builds, which would halve the depth of each. Committing to one zone blind.
- Would change if: ย.10 shows the rules better on screen.

## D-2: Building types are condo, office and low-rise residential
- Their rules differ visibly: open space is 30% for residential and 10% for other uses; high-rise rules start at 23 m; only condos have the size-vs-road tiers.

## D-3: Road width is the right-of-way from the BMA road registry, with a fallback and an override
- Context: none of the 344 OSM vehicle roads near Asok has a `width` tag, and only 40% have `lanes`. The rules use right-of-way (เขตทาง), not carriageway width.
- Chosen: the BMA registry `ROAD_WIDTH` value; else OSM lanes × 3.5 m; else a default by road class. The user can always type a value, and the UI shows where the width came from.
- Caveat: the registry contradicts itself in places (Soi 50 is 15.0 m in one layer and 11.5 m in another), so it is not a legal survey. The UI says so.

## D-4: The B.E. 2556 plan by default, with the draft 4th revision as a labelled toggle
- The 2556 plan is in force. The 4th revision finished its 90-day public display on 9 Nov 2026 and is expected to take effect in 2027.
- The draft renumbers zones, so the two rule tables are never mixed. If the draft's use rules cannot be sourced reliably, the toggle shows only the verified draft values (zone code, FAR, OSR) and says so.

## D-5: Zone numbers come from the gazette table; the zone code comes from the GIS
- Context: the city's GIS has wrong values on 2 of 44 พ.3 polygons (พ.3-16 shows FAR 8 / OSR 4; the gazette says 7 / 4.5).
- Chosen: take the zone code from the polygon, and FAR, OSR and use rules from our table transcribed from the gazette.
- Draft plan: the table holds only the codes whose numbers were verified (พ.5 = 7 / 5.5%, ย.15 = 8 / 5%, ย.8 = 4.5 / 8.5%). Every other draft code returns null, so the tool shows no draft rules there rather than guessed ones. Open question: the draft's full zone table and its permeable-ground share were not transcribed; 50% is carried over from the 2556 plan. ส. (2556) sets no FAR or OSR and also returns null.

## D-6: Open space is checked both ways, and the stricter result binds
- MR55 ข้อ 33 measures against the largest floor. The BMA ordinance and the high-rise rule measure against land area. Each design's checklist shows both.

## D-7: All site data is baked at build time, not fetched live
- Context: the public Overpass servers returned "at capacity" or took 117–137 s. Government ArcGIS services can go down.
- Chosen: bake a dated extract into the app (zones, roads with ROW, stations, buildings), and show the data date in the UI.
- What the UI shows (`data-date`, in the buildings legend): the Overture release (2026-11-18.0), the fetch date (2026-12-02) and the year of the Google Open Buildings 2.5D layer (2023), all read from `meta` of `buildings.geojson`, never typed in.

## D-8: Surrounding buildings come from Overture, with estimated heights shown honestly
- Context: Overture has 969 buildings near Asok, against 656 in OSM. 41.6% of OSM buildings have any height tag.
- Chosen: height precedence is recorded (Overture/OSM `height`) > `num_floors` × 3 m > Google Open Buildings 2.5D (2023 layer, p90 of the height pixels inside the footprint) > class default. The first three count as measured; only the class default counts as estimated. Estimated buildings are drawn in a lighter tint, and the legend shows their share of the extract, computed live from the file (11.7% of 17,999 in the current bake).
- Buildings that stand on the plot (a footprint vertex inside the plot, or the footprint containing the plot centroid) are hidden, because the plot is assumed to be cleared for the new project.

## D-9: We never look at other candidates' public repos for this brief
- The research found several on GitHub. None were opened.

## D-10: Competitor features adopted, and one rejected
- Context: we benchmarked 15 commercial and Thai products, using public pages only and no candidate submissions (`brief/research/competition.md`).
- Adopted, as requirements: rule citations beside each value; Thai units; share link; parking count; a one-page client report; side-by-side design comparison; unit and sellable-area yield with labelled, editable assumptions.
- Rejected: a cost or revenue estimate. We have no sourced Bangkok cost or price data, and an unsourced number would undermine the sourced rules.
- Differentiators we keep: rules from the Thai gazette cited by article; the draft-plan toggle; the height-plane view; condo tiers by road and station distance; BMA right-of-way data.

## D-11: Basemap is OpenFreeMap Positron; a plot on a zone boundary counts as crossing it
- Planned: CARTO Positron raster tiles, keyless and OSM-based. Checked 2026-12-03: every CARTO host and variant (`{a-d}.basemaps.cartocdn.com/light_all`, `rastertiles/light_all`, `rastertiles/voyager`, with and without `@2x`) returns the same 2,049-byte "API KEY REQUIRED" image (etag `wm-…-light`). So CARTO now needs a key and is not used.
- Chosen: OpenFreeMap's Positron style (`tiles.openfreemap.org/styles/positron`): keyless vector tiles from OpenStreetMap, the same quiet Positron design, so the zone colours and the envelope stand out. It also carries Thai labels. Attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". If the style cannot be fetched, the map falls back to a plain background and the plot tools still work.
- Rejected: Mapbox and MapTiler (need a key); OSM's own tile server (its usage policy discourages app traffic); CARTO (now needs a key, see above).
- A plot counts as touching a zone if it shares any point with the zone polygon, so a plot drawn exactly on a boundary is flagged as crossing it. That is deliberate: the tool never silently picks one zone's rules (R06).

## D-12: How the envelope is built
- Setbacks are distances from each plot edge segment (a buffer around every edge, rounded at inside corners), so irregular and concave plots come out right; a mitred polygon offset would cut away legal floor area at reflex corners.
- The height plane (MR55 ข้อ 44) is applied at each floor's top: a floor is the footprint minus a road-edge buffer of max(road setback, top ÷ 2 − road width).
- If the high-rise gate (MR33 ข้อ 2) passes, the envelope is a high-rise with 6 m on every edge (MR33 ข้อ 4); if it fails, floors stop below 23 m, side setbacks follow that height class (3 m), allowed floor area stays under 10,000 m², and `highrise-gate` is shown as binding. A class that leaves no footprint falls back to the next lower one (≤ 9 m, 2 m sides).
- The condo size tier (G56 ข้อ 19(9) and 20(9)) is applied only in zones whose clause has it, 2556 พ.2 and พ.3; the other zones' condo clauses and the draft plan's are not modelled.
- Not modelled: MR33 ข้อ 2's condition that the frontage road runs on to another public road at least 10 m wide, and setback reductions for blank walls (every façade is assumed to have openings).
- Boolean geometry uses Clipper (integer arithmetic on a 0.1 µm grid) because a floating-point sweep-line library crashed on the near-collinear edges of a 12-vertex plot.

## D-13: Frontage road = the plot edge with the smallest gap to the boundary of a roughly parallel public road
- Chosen: the frontage road is the plot edge with the smallest gap to the boundary of a roughly parallel (≤ 25°) public road, within 30 m. The gap is the distance from the edge midpoint to the road centreline, minus half the right-of-way. The user can pick another edge. A picked edge with no road found keeps the previous width, labelled 'carried over', until the user types one. A plot with no road anywhere computes nothing. Right-of-way comes from the BMA registry, then OSM lanes × 3.5 m, then a class default (D-3). The panel always shows which source was used, and a typed width overrides it, labelled as the user's.
- For a picked edge with no parallel road, the nearest road segment within 60 m at any angle is used. A new plot (a closed drawing, a preset, `setPlot` or a URL load) or a plot with a different number of corners clears the picked edge, the typed width and the carried-over road; a URL load then re-applies the edge and width it carries.
- Motorways and their ramps (`motorway`, `motorway_link`, and `trunk_link` if present) are never a frontage road, because a plot cannot take access from an expressway.
- Rejected: snapping to the nearest road at any angle. On corner plots it picks the side soi.

## D-14: How designs are generated and checked
- Two designs are cut from the envelope: a "Full-plate slab" uses the largest ground plate that still leaves the required open space (the stricter of the building-control and city-plan minimums), and a "Slender tower" uses about half that plate and climbs higher; when a size tier or the 9,999 m² cap allows less floor area than one such plate, the slab plate shrinks to the allowed GFA so both designs still fit; each floor is the plate intersected with that envelope floor, stacked until the allowed floor area, and a design that fails any check after its top floors are dropped is not shown.
- Permeable ground is checked against 50% of the open space the design actually leaves (G56 "ร้อยละห้าสิบของพื้นที่ว่าง"), and the generator lays out 60% of it.
- Parking is 1 space per 120 m² of floor area for a large building (BKK ข้อ 84(16)), or 1 per unit when units are 60 m² or more (BKK ข้อ 83(3), 84(3)), whichever is greater; offices need 1 per 60 m² once the floor area reaches 300 m² (BKK ข้อ 83(6), 84(6)); fractions round up.
- Units and sellable area use 70% efficiency and a 35 m² average unit by default; these are the app's labelled assumptions, not sourced facts, and the user can change them.
- The office size tier (G56 ข้อ 20) is written in operating area, which we do not know, so GFA stands in for it; operating area is never larger than GFA, so this can only be stricter than the law.
- No floor plate may be thinner than 3 m (2 × area ÷ perimeter), so a plot whose envelope is a 2 m sliver gets no design rather than an unbuildable one.
- Not modelled: summed parking for mixed uses, the EIA's "usable area" (we use GFA, which is larger, so the flag errs early; a private office is flagged under ลำดับ 27 only when high-rise or extra-large, not by the residential 80-unit / 4,000 m² rule), and condo or office size clauses in zones other than 2556 พ.2/พ.3 (the checklist flags those for a manual look).

## D-15: URL state
- State lives only in a share link's fragment, `#s=<base64url token>` (see the second D-13). The token is a version byte (1) plus JSON: the ring as integers in 1e-7 degrees (about 1 cm; first vertex absolute, later ones deltas), the road edge and width only when the user set them, the building type and the plan.
- The address bar is never written while editing. On load the app reads `#s=` (or a legacy `?p=lng,lat;…&e=&w=&t=&plan=` query, read-only so old links still open), applies it, then `replaceState`s the address to the bare path.
- Bad or hostile values are dropped one by one, never trusted: numbers go through `Number()`, the plot is ignored if any coordinate is not finite or outside lon 90–110 / lat 0–25 or it has more than 200 corners, the type and plan come from allow-lists, the width must be finite and > 0, the edge an integer in range. The rest of the URL still loads, and no value is ever put into HTML.
- Rejected: a hash route or `/plot/<id>` deep links. Those need a server rewrite, and plain queries work on Vercel static hosting as is.

## D-16: Rules list with sources, and the GIS vs gazette conflict box
- Every rule from `applicableRules` is one element (`rule-<id>`) showing its title, its value with unit (`Number(value.toFixed(2))`, no trailing `.00`, "no limit" for `Infinity`), `source.instrument`, `source.article` and a link to `source.url`. Rules are grouped "Shapes the envelope" and "Checked on each design". Invalid plot, outside or several zones: one line, no numbers.
- Where the city GIS `gis_far`/`gis_osr` differ from the gazette table (`zoneRules`), a box shows both and says the gazette (ราชกิจจานุเบกษา, G56 ข้อ 20) is used: the GIS attribute is a data-entry value, not law (D-5). It is hidden when they agree.
- R25 toggles wait for a Lane A change: a `disabledRules` option on the context plus a per-rule GFA effect.
- Lane A / data items found, not patched here (B04 may not touch `src/core/` or `public/data/`): (1) the `eia` source wording failed R21's citation pattern; Lane A fixed it on main (ff6a001) and the UI shows the core's wording unchanged, so R21 passes. (2) The พ.3-16 zones are now baked (D03, main 25fff5d). Remaining gap: the Phaya Thai box has no roads or platforms, so no road, envelope or rules are computed there and the two [R50] tests time out at `settled()`. This is tracked as data task D04. The conflict box itself is built, and its hidden-when-equal half is verified.
- A failure inside `applicableRules` is shown in the rules list as "Rules could not be listed: …", not swallowed.

## D-13: No coordinates in the address bar; share links carry an opaque token
- The candidate decided this on 3 Dec 2026, after seeing raw lon/lat in the URL.
- Chosen: the address bar stays clean while you edit. "Copy share link" builds a link whose state is a compact token in the URL fragment (`#s=…`), so it is never sent to the server and is not readable as coordinates.
- Built: `src/ui/urlstate.ts` encodes `#s=` + base64url (no padding) of a version byte and a JSON payload with integer-offset vertices; `decode` never throws and drops each bad field alone, a garbage or truncated token gives the empty state. The legacy `?p=` query is still read on load, never written. After a load the address bar is reset to `location.pathname` with `history.replaceState`. The panel's "Copy share link" button (`share-button`, disabled until a plot exists) fills a read-only box (`share-link`) and tries the clipboard, silently falling back to select-and-copy.
- Limit, stated plainly: the token hides the plot but does not encrypt it, so anyone can decode it. Fully private links would need short IDs stored on a server, which we did not build.

## D-16: Three envelope rules can be switched off to show what each costs; the zone limits cannot
- Switchable (`TOGGLEABLE_RULES` in `src/core/envelope.ts`): `highrise-setback` (MR33 ข้อ 4, 6 m all round; off leaves the MR55 ข้อ 50 3 m side setback and the ข้อ 41 road setback), `height-plane` (MR55 ข้อ 44; off leaves height to the other rules), `road-setback` (MR55 ข้อ 41; off puts the side setback on the road edge, so on a wide road where ข้อ 41 asks for less than 3 m the road edge gets stricter and the rule's effect is 0).
- Not switchable: FAR and OSR are the city plan's own limits for the zone, and seeing them applied is the point of the tool; the high-rise gate, the size tiers and MR33 ข้อ 5's FAR ≤ 10 stay on too. `disabledRules: ["far"]` or an unknown id changes nothing.
- With the height plane off nothing in the geometry ends the levels, so the column is drawn up to the higher of (a) the plane's height at the far side of the plot, 2 × (road width + farthest plot point from the road edge), so every plane-on level is still there, and (b) the level at which the full plates hold the allowed GFA. This is a drawing cut, not a rule.
- `Rule.gfaEffectM2` (envelope rules that can be switched off): allowed GFA with the rule off minus allowed GFA with it on, in m², never negative, so it is the floor area the rule takes away. When the allowed GFA does not move (FAR usually binds both ways) it is the envelope floor area the rule takes away; for `height-plane` that is counted only up to the plane-on envelope's top level, because of the drawing cut above.
- New optional fields: `SiteContext.disabledRules?: string[]`, `Rule.gfaEffectM2?: number`, `Rule.enabled?: boolean` (false only for a switched-off toggleable rule; `applicableRules` still lists it so it can be turned back on), and the exported constant `TOGGLEABLE_RULES`. With every rule back on the envelope is identical to one with no `disabledRules`. `applicableRules` computes one extra envelope per toggleable rule (about 15 ms on a 62-floor plot), so it is not memoized.
- The EIA rule cites its annex item as "ลำดับ" (item), not "ข้อ", because the notification numbers project types that way; the instrument names the parent National Environmental Quality Act.
- The design checklist follows the same toggles: a design that meets only the relaxed setback or breaks the switched-off height plane gets `pass: "flag"` with "rule switched off" and the legal value in the label, never a green pass, so it is still shown but never looks legal.
- Lane B must add these fields to CONTRACT.md or read this entry.

## D-17: Concept designs in the panel and on the map
- After each successful `computeEnvelope`, `recompute` calls `generateDesigns` and then `checkDesign` for each design, inside try/catch. A "not implemented" error shows "Designs: not available yet"; any other error shows its message. With no envelope, `designs` is `[]` and `checks` is `{}`. Both are returned by `window.__app.getState()`.
- Only the selected design is drawn: an opaque orange solid with a thin line at each floor, inside the translucent violet envelope, which stays visible. Both are drawn by the three.js layer of D-22, above the context buildings and below the plot vertices. Switching tab redraws it, and removing the plot clears it. The first design is selected by default; the selection is kept by design id across recomputes and falls back to the first design if the id is gone.
- PASS, FAIL and FLAG are shown as the word plus colour (badge and a coloured left edge), never colour alone. Each row shows label, required, actual and the check's source (instrument, article).
- The reconciliation writes the three formulas with the design's own numbers: GFA = sum of floor areas (n floors), FAR = GFA ÷ plot area (the `far` check's actual), open space = plot area − footprint (the `osr` check's actual). The comparison table is always visible with one column per design; `passes` counts `pass === true`.
- When `generateDesigns` returns `[]` for a valid plot, a "No design fits" box (`designs-empty`) names the binding rule from the envelope, and nothing is drawn (R29).
- Still to come: rule toggles (R25), yield assumptions (R49) and the print report (R47).

## D-18: Hostile plots: what was fuzzed, what broke, what changed
- Fuzzed (`src/core/robust.test.ts`): 46 hostile contexts through `applicableRules`, `computeEnvelope`, `generateDesigns` and `checkDesign`. They are a 3.0001 m strip, a 14 m plot, 25 m², 20 m² and 19 m² squares, a 5 ha square, a 200-vertex near-circle, collinear and duplicate vertices, a zero-length road edge, the same L clockwise and counter-clockwise, a 0.5 m notch, a bow-tie, a spike, NaN and ±Infinity coordinates, a non-array plot, 1e12 m coordinates, `roadEdge` −1, n, 1.5 and NaN, `roadRowM` NaN, −5, Infinity, 0 and 500, floor-to-floor NaN, 0 and 0.01, every type under both plans, and a plot at lon/lat 0,0. Every case must not throw. All numbers must be finite; the one exception is CONTRACT's "no limit" Infinity on a size tier. Invalid input must give an empty envelope with a binding reason and no design. No plate may be under 3 m thick. Clockwise and counter-clockwise plots must give the same GFA within 0.01 m². Each invalid context is also paired with a valid envelope and designs (a stale envelope).
- What broke, and the fix:
  - A bow-tie and a spike got a full envelope; `computeEnvelope` never ran `validatePlot`. Coordinates of 1e12 m made Clipper throw (beyond its integer range). A design checked against a NaN or collinear plot reported NaN and Infinity.
    - Fix: `usablePlot` (`validatePlot` plus coordinates within 1e8 m, cached per ring) now guards all three functions. An invalid plot gives the empty envelope with binding `input`, no designs, and `checkDesign` returns `[]`, which the generator never treats as a pass.
  - R32 time: the full pipeline on the 200-vertex plot took a median of 415 ms. It is now 50 ms; the demo L takes 15 ms.
    - The envelope no longer adds a disc buffer at a convex vertex when every edge within 2r has a setback ≥ r. Such a disc removes no plot point that the other buffers keep (proof in `offset.ts` `discRedundant`), so the footprint is the same set of points. The two oracle L-shape values are unchanged.
    - The design plate search insets a copy of level 1 simplified to 5 cm, on a 0.1 mm grid. Floors are still cut from the exact envelope floors, so a design never leaves the envelope.
- Already right, now tested: when the high-rise gate passes and only the lower class fits, the 9,999 m² cap is labelled `highrise-setback`, not `highrise-gate`. When the gate fails, `highrise-gate` stays in the binding.
  - Left as is: when only MR33 ข้อ 2's ≤ 30,000 m² tier passes, the 30,000 m² cap is still labelled `highrise-gate`, because that cap is the gate's own.
- R14: MR55 ข้อ 41 (mr55.txt:361-370) has no house exemption. The code applies BKK ข้อ 50's exemption only through `isHouse`, which no designed building sets. Code and source agree, so only the `rules.ts` comment changed.
- Skipped: nothing.

## D-19: Low-rise residential means below 23 m
- Why 23 m: Thai law has one height line that changes the rules, the high-rise definition, "height 23 m or more" (Building Control Act s.4, MR33 ข้อ 1, BKK ข้อ 5(110)). At or above it MR33 adds 6 m from every boundary, the frontage-and-road gate and FAR ≤ 10. "Low-rise" therefore means below that line, and before this entry it did not: on a 40 × 60 m พ.3-33 plot on a 12–30 m road, `lowrise` returned the same 36 m slab and 75–84 m tower as `condo`.
- Chosen: one envelope rule, `lowrise-height`, listed and checked only for type `lowrise`. Its value is the top of the tallest whole floor strictly below 23 m at the type's floor-to-floor height (21 m at 3.0 m, 22.5 m at 3.75 m). It cites MR33 ข้อ 1, the same instrument the high-rise gate (R16) cites. The envelope for a low-rise never takes the high class, so its floors stop at that top with the 3 m side setback of MR55 ข้อ 50, and `lowrise-height` is in the binding whenever it stopped the floors. `checkDesign` adds a `lowrise-height` check (required 23 m, actual the design's height, pass when below).
- Extra-large still applies: a building of 10,000 m² or more is extra-large whatever its height, and MR33 then asks for 6 m all round and the gate. The low-rise envelope keeps the existing 9,999 m² cap for that reason, labelled `highrise-setback` when the gate passes and `highrise-gate` when it fails (D-18), so a low-rise result meets none of the MR33 rules.
- Designs: the same two strategies. The half-size plate can no longer climb past the slab's floor area, so for a low-rise it is named "Compact block" instead of "Slender tower" (less floor area, more open ground). On the 40 × 60 m plot both designs pass every check at 8, 12, 20 and 30 m roads: the slab is 8,399 m² at 15 m, the compact block 5,880 m² at 21 m. The slab stops at 5 floors because a sixth whole floor would pass 9,999 m² and the generator never splits a floor (D-14); this is the same as a condo on an 8 m road today.
- When nothing fits: a plot too narrow for any low-rise plate gets no design, and the envelope's binding names the rule (for a plot with no low-rise footprint, the setback that empties it), which the "No design fits" box shows (D-17, R29).
- Toggle: `lowrise-height` is in `TOGGLEABLE_RULES`. Switched off, a low-rise gets the condo envelope (a high-rise where the gate passes), and a design at or above 23 m gets `pass: "flag"` with "rule switched off", never a green pass. `gfaEffectM2` shows the floor area the cap takes away.
- Unchanged: condo and office results are byte-identical to before (rules, envelope, designs and checks on 5 plots × 6 road widths × 4 toggle sets). The condo size tier still applies only to `condo`; a low-rise has no size tier.
- Rejected: an extra "low-rise" design archetype (the two existing ones fit under the cap), and dropping the second design (it still fits and gives a real choice between floor area and open ground).
- Would change if: the product needs low-rise to mean a smaller class (for example ≤ 15 m to stay out of MR55 ข้อ 1's "large building" or ≤ 9 m for 2 m side setbacks); the cap value is one function, `lowRiseTopM` in `rules.ts`.

## D-20: Rule toggles are a what-if view; a switched-off envelope is labelled not legal
- The rules list has an "Apply" checkbox on the switchable envelope rules (`TOGGLEABLE_RULES` in core: `highrise-setback`, `height-plane`, `road-setback`, and `lowrise-height` from D-19; D-16). FAR, OSR and the other envelope rules show "always applied". Each envelope rule states its effect from `Rule.gfaEffectM2` ("Costs N m² of allowed GFA", or "Off: +N m² gained, no longer legal"); with no `gfaEffectM2` no number is shown.
- The switched-off ids live in UI state (`disabledRules`) and go into the same context as the envelope, rules and designs. They reset when the plot is cleared and survive plot edits and road, type or plan changes.
- A switched-off rule gets an "OFF, illustration only" badge, and the envelope stats add "Not legal: N rule(s) switched off", so that envelope is never read as the legal one.
- Designs are still checked against every rule: `checkDesign` (core/checks.ts) reads `disabledRules` and grades the setback checks as a pass against the legal value, "flag" if it only meets the relaxed value (label states the legal value), or fail. It never gives a green pass to a design that breaks a switched-off rule. Designs are generated against the relaxed envelope, so with a rule off they can be flags.
- Hover or focus on a rule row sets `highlightRule` and a row style only; the 3D highlight waits for R01.

## D-21: Client report is a hidden DOM section fed from getState and shown only under @media print
- Client report is a hidden DOM section fed from getState and shown only under @media print (browser print-to-PDF), so it cannot disagree with the screen; chosen over a PDF library to keep the bundle small and the report one source of truth.
- `src/ui/report.ts` builds it from the same state `getState()` returns (plot, rules, envelope, designs, checks); the reconciliation text mirrors designs.ts. The "Print report" button is in the panel header and is disabled with no valid plot, where the report reads "No valid plot".
- Print CSS: A4, 10 mm margin, 8.5 pt text (7.5 pt for rule and check rows), two columns; the preset-1 plot with two designs prints on one page (checked by PDF render).
- For the test author: R07's footprint assertion is blocked by the 6 m high-rise strip (R16), which applies on every edge and beats the 2 m road setback at ROW 30, so the footprint is identical for edge 0 and edge 2. Not a UI bug; not touched here.

## D-22: Yield assumptions are editable in the UI and always labelled as assumptions
- Defaults come from core `DEFAULT_ASSUMPTIONS` (70% efficiency, 35 m² unit); the UI invents no numbers of its own.
- Convention: the UI works in percent (1 to 100), core in a fraction (0 to 1). `app.ts` divides by 100 when building `SiteContext.assumptions`.
- Sellable area and units shown are `Design.nsaM2` and `Design.units` from state, never recomputed in the UI, so cards, compare table and report agree.
- Input is validated in the UI (efficiency in [1, 100], unit size finite and > 0). A bad value shows a message, keeps the last valid value and never reaches core, which would throw RangeError.
- Every figure is labelled "(assumed)" and the report states the assumptions used. The yield cells sit in their own block because designs.ts belongs to the envelope/design lane.

## D-23: The envelope and the design are drawn with three.js, not fill-extrusion
- Why: with one translucent fill-extrusion box per floor, the inner faces and the alpha stacked into bands; the design floors sat in the same planes as the envelope floors and z-fought into hatched stripes; and a per-floor design read as thin plates. MapLibre's fill-extrusion cannot draw a translucent solid cleanly (opacity is per layer and "only the surface closest to the camera is drawn"). The research already split the renderers this way (brief/research/stack.md, the renderer table): fill-extrusion for the context buildings only.
- What: one MapLibre custom layer (`src/ui/massing3d.ts`, `renderingMode: "3d"`, three.js 0.187 on MapLibre's own WebGL2 context). Geometry is in local metres around the plot centroid, the core's frame; the camera matrix is MapLibre's projection times one translate-and-scale to that centroid.
  - Envelope: one continuous solid, not one box per level. The core's levels differ only where MR55 ข้อ 44's height plane cuts them (`slice` in `envelope.ts`; the side setback class is fixed for the whole building), so above the height where the plane starts to bind every level has its own footprint, and merging equal levels still left one thin slab per floor (the visual gate failed on it). The solid is the lowest level's footprint up to min(top, H(x, y)), where top is the top of the highest level and H = 2 × (road width + distance to the road edge). Distance is to the edge segment, as the core's buffers measure it (a strip plus discs at the ends), so the roof is one plane beside the edge and a cone beyond each end, drawn as 6° planar wedges. The footprint is split along the contour H = top (a stadium round the edge, its arcs drawn just outside the circle so both sides agree on the height). Where H < top the roof is the sloped plane; elsewhere it is flat at the top. Walls run up the footprint boundary to the roof edge, and the floor and the roof share their vertices with the walls, so the solid is closed (`src/ui/massing3d.test.ts` checks that, and that every core level lies under the roof). Faces are triangulated with three's `ShapeUtils` (earcut), which handles concave footprints. With the height plane switched off every level is the same, and the solid is a prism.
  - One consistent opacity (0.2), depthWrite off. EdgesGeometry at 20° draws only the silhouette and real creases (walls meeting, the roof meeting the walls, the plane meeting the flat top), never a per-floor line.
  - Selected design: consecutive floors with the same polygon merge into one prism (a band); at each step only the part of a band's roof that the band above does not cover is drawn (a Clipper difference), so there are no inner faces. Opaque, orange (brighter than D-17's burnt orange, which read dark red under the violet), with a thin line at each floor. It is drawn 0.25 m inside its real outline and its roof 0.1 m lower, so no design face lies in an envelope face. The other designs are not drawn.
- Draw order and depth: inside the layer, (1) the opaque design (writes depth, pushed back with polygonOffset so its floor lines sit on it) and its floor lines; (2) the envelope into the depth buffer only, pushed back a little less than the design; (3) the envelope's colour, translucent, depth test LEQUAL against (2), so only its nearest surface is tinted (where an L's two arms overlap on screen the tint does not double); (4) the envelope's edges, which pass on visible faces and fail behind them, so no back edge shows through the solid. The design stands 0.25 m inside the envelope and is pushed back further, so the envelope always wins over it. Floor lines take the shade of the wall they lie on, 10% darker, so the many one-pixel lines do not alias into hatching. The layer shares MapLibre's depth buffer, so context buildings in front hide it and it hides buildings behind its opaque design.
  - Map layer order, bottom up: roads and frontage, plot fill and outline, context buildings, the 3D layer, plot vertices. Flat layers do not use depth, so drawn after a 3D layer they showed through it (the frontage line ran across buildings). The vertices stay on top so they can still be dragged.
- Existing buildings on the plot: the site is taken as cleared for the project (as in D-8), so every building whose footprint overlaps the plot is hidden with a layer filter on its id. Overlap now also counts a plot corner inside a footprint and a footprint edge crossing the plot line (a building straddling the boundary); a neighbour that only touches the plot line stays. The ids are in `window.__app.getState().hiddenBuildingIds`, and the panel already counts them.
- Cost: the meshes are rebuilt only when the envelope or the selected design changes (keyed on their data), never per frame, and old geometries are disposed. When a style swap removes the layer, `onRemove` disposes the geometries and materials while the renderer that uploaded them still exists (that frees their GPU buffers, VAOs and programs), then disposes the renderer; the CPU-side geometry is uploaded again when the layer comes back. The continuous envelope solid for the 46-level L-shaped preset builds in about 2 ms (4 ms at most over its six possible road edges, Node, measured once); a frame only sets one matrix and draws.
- Not done: other designs as ghosts (hidden instead), and a WebGL context-loss handler for the layer.

## D-24: Plot compute re-runs when data finishes loading
- Cause found: the plot drawer is only created once the map has loaded and the 2556 zones have arrived. A press on "Draw plot" before that went to `drawer?.start()` and did nothing, so the clicks that followed drew nothing and `[R02]` "closing on the first vertex" failed about 1 run in 20 (plot never reaches 5 vertices). It was not a missed first compute after `setPlot`: `loadPlot` already awaits the map, zones, roads and platforms before it computes, and the zone, road and platform loaders each re-run `recompute` when they land.
- Fix: the press is remembered (`drawPending`) and drawing starts as soon as the drawer exists.
