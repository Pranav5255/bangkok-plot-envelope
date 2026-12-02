# App

## Run

```
npm ci
npm run dev
```

## Tests

```
npm test          # unit and oracle tests
npm run test:req  # requirement tests, JUnit in test-results/
```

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

`highrise-setback`, `height-plane` and `road-setback` can be switched off (`SiteContext.disabledRules`) to see how much floor area each one takes away (`gfaEffectM2`, in m²).
FAR, open space and the other zone limits cannot be switched off (DECISIONS D-16).

Low-rise residential (`lowrise-height`, type `lowrise` only) stays below the 23 m high-rise line (MR33 ข้อ 1; Building Control Act s.4): its floors stop at the tallest whole floor below 23 m (21 m at 3.0 m floor-to-floor), and its floor area stays under 10,000 m², so none of the high-rise or extra-large rules (6 m all round, the frontage gate, FAR ≤ 10) applies. Each low-rise design gets a `lowrise-height` check. The rule can be switched off like the three above; a design at or above 23 m is then flagged, never passed (DECISIONS D-19).

Corner plots (`SiteContext.extraRoads`, core only for now): every extra plot edge that faces a public road gets its own road setback (MR55 ข้อ 41, from that road's width) and its own height plane (MR55 ข้อ 44, 2 × (its width + distance)). The envelope keeps the lowest plane at every point. Each such edge is listed and checked as `road-setback-edge-<i>` and `height-plane-edge-<i>`. Up to 3 extra roads are used. Bad entries are ignored. Without extra roads the result is exactly as before, so a side street counts as a plain side. The high-rise gate and the size tiers still use the main road. MR55 ข้อ 45/46, under which a corner of two unequal roads may measure to the wider road, is not modelled, so the corner envelope is on the strict side (DECISIONS D-23).

Input limits: a plot must have at least 3 distinct corners, must not cross itself, and must be at least 20 m² (`validatePlot`); anything else gets an empty envelope marked `input` and no design.
No design floor plate is thinner than 3 m (2 × area ÷ perimeter, `MIN_PLATE_THICKNESS_M`), so a plot whose envelope is only a sliver gets no design.

Every design carries a pass/fail checklist with the same ids, each with the required value, the design's actual value and the source. A design is only shown if it passes every check; the EIA is shown as a flag.

In the app, each design carries a sourced checklist and a GFA / FAR / open-space reconciliation, and a side-by-side table compares them.

Not modelled:
- summed parking for buildings that mix uses;
- the EIA's "usable area" (GFA is used, which is larger, so the flag errs early);
- the office tier's operating area (GFA is used, which is stricter);
- condo and office size clauses in zones other than 2556 พ.2/พ.3 (the checklist flags them for a manual look);
- MR33 ข้อ 2's condition that the frontage road joins another public road ≥ 10 m wide, and setback reductions for blank walls.

## Decisions

See DECISIONS.md.

- Print report: one A4 page for a client (plot, zone, sourced rules, envelope, both designs with PASS/FAIL/FLAG, reconciliation).
- Yield assumptions: editable efficiency and average unit size give sellable area and units per design, labelled as assumptions.

## Share links

"Copy share link" gives a `#s=` link that reopens the same plot, road edge, width, type and plan; the address bar itself never shows coordinates, and the token hides the plot but does not encrypt it.

## Limits

To be written.

Each envelope rule that can be switched off (high-rise 6 m strip, height plane, road setback) has an "Apply" checkbox in the rules list, a what-if view that shows what the rule costs in GFA and is labelled "not legal" while off.
