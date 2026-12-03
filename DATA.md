# Site data

All site data is baked ahead of time into `public/data/` (D-7). Rebuild with `npm run bake` (Node 20, no keys). Run one step with `npm run bake -- zones|roads|buildings`. Check the output with `npm run bake:check`. Scripts: `scripts/bake/`.

Baked 2026-12-02 (UTC date; this is the `meta.fetched` value in every file). Every file has `meta {source, fetched, licence}`.

## Areas
| Box | Centre (lat, lon) | Size | lon / lat range |
|---|---|---|---|
| On Nut (พ.3-31, พ.3-33) | 13.7056, 100.6010 (BTS On Nut) | 2.5 km square | 100.58944–100.61256 / 13.69430–13.71690 |
| Phrom Phong (ย.10) | 13.7304, 100.5698 (BTS Phrom Phong) | 1.5 km square | 100.56286–100.57674 / 13.72362–13.73718 |
| Phaya Thai (พ.3-16), **zones only** | 13.7583, 100.5329 | 0.6 km square | 100.53013–100.53567 / 13.75559–13.76101 |

The Phaya Thai box exists for the R50 data-conflict test (D-5). The 2556 GIS gives พ.3-16 `gis_far` 8 and `gis_osr` 4, and the gazette table gives different numbers, so the UI needs a real site where the two disagree. The box holds both พ.3-16 polygons (OBJECTID 214 and 234 in `BMAGI_Planing/MapServer/1`) and the `p316_sq30` fixture plot. It is baked into `zones-2556.geojson` and `zones-draft.geojson` only (`ZONE_BOXES` in `scripts/bake/common.mjs`). Roads and platforms are also baked there (D04); buildings are not, so 3D context is absent at this site.

## Files
| File | Source | Licence | Features | Size |
|---|---|---|---|---|
| `zones-2556.geojson` | BMA GIS `GI_Platform/BMAGI_Planing/MapServer/1` (2556 plan, in force), every polygon that intersects a box | BMA open GIS service. No licence is stated; attribution to กรุงเทพมหานคร | 27 (20 in the two original boxes, 7 added by Phaya Thai) | 0.11 MB |
| `zones-draft.geojson` | BMA GIS `Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer/7` (draft 4th revision, not in force) | as above | 73 (64 in the two original boxes, 9 added by Phaya Thai; `code` null: roads, water, planned roads, FAR 0) | 0.66 MB |
| `roads.geojson` | OSM through Overpass (`maps.mail.ru` mirror, OSM base 2026-12-02T19:01Z). ROW from the BMA road registry `ROAD/ROAD_BMA/MapServer/0,1,2` | Geometry and tags: ODbL 1.0 © OpenStreetMap contributors. ROW values: BMA (as above) | 1,531 (1,404 + 127 Phaya Thai) | 0.64 MB |
| `platforms.geojson` | OSM through Overpass: `railway=platform` ways and `railway=station` nodes | ODbL 1.0 © OpenStreetMap contributors | 13 platforms + 6 stations (On Nut E9, Phra Khanong E8, Bang Chak E10, Phrom Phong E5, plus Phaya Thai BTS and ARL: 5 platforms + 2 stations) | 0.01 MB |
| `buildings.geojson` | Footprints: Overture Maps buildings, release 2026-11-18.0, read with DuckDB from the S3 GeoParquet. Heights: OSM through Overture, then Google Open Buildings 2.5D Temporal v1 (2023 layer) | Footprints: ODbL 1.0 for OSM-derived features; CDLA-Permissive 2.0 for the others. © OpenStreetMap contributors, Overture Maps Foundation. `gob25d` heights: CC BY 4.0 or ODbL 1.0, © Google | 17,999 | 6.61 MB |

Total: 7.84 MB, as GeoJSON (under the 15 MB limit, so no PMTiles).

## Zones
- `code` and `zone` use Arabic digits. The GIS stores Thai digits (`พ.๓-๓๓` becomes `พ.3-33`).
- The 2556 codes in the boxes are พ.3-31, พ.3-32, พ.3-33, ย.10-4, ย.10-7, ย.10-8, ย.10-10, ย.4-33, ย.6-30, ย.6-34, ย.6-36, ย.7-17, ย.7-20, ย.7-21, ย.9-23, ย.9-26, พ.5-3, พ.5-4, ส.-54 and ส.-62. The Phaya Thai box adds พ.3-16 (x2, `gis_far` 8, `gis_osr` 4, kept raw), พ.3-18, พ.4-2, พ.5-1, ส.-43 and ทหาร19.
- Checks: the point 100.6002, 13.7050 falls in พ.3-33. The draft point 100.5950, 13.7110 falls in พ.5-42, which matches the research.
- `gis_far` and `gis_osr` are the raw GIS values, kept for audit only. The rule numbers come from the gazette table (D-5).

## Roads and right-of-way (D-3)
Only vehicle classes are kept: motorway to residential, plus living_street, service and the link roads. Parking aisles, driveways and roads tagged `access=private|no` are dropped.

`row_source` counts (1,531 ways: 1,404 in the On Nut and Phrom Phong boxes, 127 in the Phaya Thai box):
| row_source | Ways | Share |
|---|---|---|
| `bma` | 231 | 15.1% |
| `osm_lanes` (lanes × 3.5 m) | 61 | 4.0% |
| `class_default` | 1,239 | 80.9% |

Phaya Thai box alone (127 ways): `bma` 38 (29.9%), `osm_lanes` 6 (4.7%), `class_default` 83 (65.4%). It is added with `BAKE_BOX=phayathai npm run bake -- roads`, which fetches only that box and appends to the existing files, so the On Nut and Phrom Phong features stay as they were (a full re-run re-reads OSM and would drift). Nearest public road to the `p316_sq30` plot: ถนนศรีอยุธยา (Si Ayutthaya Road), secondary, row_m 30.6, `row_source` bma, about 3.5 m from the plot edge. Two Si Ayutthaya registry records do not chain by ROAD_START/ROAD_END and were left unsplit.

- **BMA join.** A way gets a registry value when a name key matches and the registry record lies within 150 m of the way. Name keys are Thai digits converted, the ถนน/ซอย prefix removed, and any name in brackets treated as an alias.
- **Class defaults** (metres): motorway/trunk 40, primary 30, secondary 20, tertiary 16, residential/unclassified 8, service/living_street 6, links 8–10. These are rough Bangkok values, not measurements. Most class_default ways are `service` and unnamed sois. The table is also in `roads.geojson` `meta.class_default_row_m`.
- **Sukhumvit (ถนนสุขุมวิท).** Registry layer 0 holds three records that share one polyline. They are split only by their `ROAD_START`/`ROAD_END` text: คลองเตย, railway to Soi 52, **31.0 m**; พระโขนง, Soi 52 to Soi 101/1, **30.0 m**; บางนา, Soi 101/1 to the BMA boundary, 30.0 m. The bake finds the boundary cross-roads and splits the road along its main axis. Result in the On Nut box: 22 ways at 31 m, west of Soi 52, which includes the BTS On Nut frontage; 8 ways at 30 m, east of Soi 52. Both values pass the "≥ 30 m" threshold.
- **On Nut Rd (ถนนสุขุมวิท 77 ซอยอ่อนนุช).** It has the same shared-geometry problem: 23.0 m (วัฒนา), 25.0 m (สวนหลวง) and 30.0 m (ประเวศ). The bake could not find the boundary roads, so these 10 ways (14 `bma_ambiguous` ways in total) take the **narrowest** value, 23 m, and carry `bma_ambiguous: true`.

### Known registry conflicts (also in `roads.geojson` `meta.registry_conflicts`)
- Soi Sukhumvit 50: **15.0 m** in layer 0 (สำนักการโยธา) but **11.5 m** in layer 1 (district office). Both values appear in the output, on different OSM ways, depending on which record is nearer.
- Sukhumvit: 31.0 m in Khlong Toei and 30.0 m in Phra Khanong/Bang Na (see above).
- On Nut Rd: 23 / 25 / 30 m by district (see above).
- ซอยแยกซอยพร้อมมิตร: 6.0 m and 6.5 m.
- Carriageway wider than the right-of-way: ซอยอ่อนนุช 7 (ROW 6, surface 40, which is clearly a data error) and สุขุมวิท 25 (ROW 5, surface 7).
- ROW missing, with only a surface width: สุขุมวิท 62, ซอยสุขุมวิท 48, ซอยเศรษฐีทวีทรัพย์, สุขุมวิท 47, ซอยเมธีนิเวศน์ and สุขุมวิท 27. These fall back to lanes or the class default.

The registry is not a legal survey. The UI should keep the source visible and allow a manual override.

## Platforms
- OSM platform ways carry no name. Each one takes its name and `ref` from the nearest station node within 400 m.
- `line` is "BTS" on platforms (the OSM `network` tag) and "BTS Sukhumvit Line" on the Phra Khanong station. The other station nodes have no network tag, so their `line` is null.
- `kind` is "platform" or "station". The legal 500 m distance runs from the platform edge (ข้อ 37), so use the platform polygons, not the station points.

## Buildings (D-8, heights extended in D02)
17,999 Overture footprints intersect the two boxes. 11,007 come from OSM; 6,992 come from other sources (mostly ML footprints).

Height precedence per building: `recorded` > `levels` > `overture_part` > `gob25d` > `estimate`. `overture_part` (D-B15) only ever replaces a `gob25d` or `estimate` height, never an OSM one.

| height_source | Rule | Count | Share |
|---|---|---|---|
| `recorded` | Overture `height` (OSM `height` tag) | 36 | 0.2% |
| `levels` | `num_floors` × 3.0 m (OSM `building:levels`) | 297 | 1.7% |
| `gob25d` | Google Open Buildings 2.5D Temporal, 2023 layer: 90th percentile of the `building_height` pixels inside the footprint | 15,550 | 86.4% |
| `overture_part` | Overture `building_part` (same release, 2026-11-18.0): the tallest part whose centroid is inside the footprint or that lies at least 50% inside it; the part's `height`, else `num_floors` × 3.0 m. Not applied when it is more than 2× the footprint's GOB p90 (1 case) | 6 | <0.1% |
| `estimate` | class default: house/commercial 12 m, apartments/residential/hotel 24 m, office 36 m, carport/roof/shed 3 m, unknown 9 m | 2,110 | 11.7% |

Extra properties: `gob_m` is the GOB sample for every building that has one, including those whose height comes from OSM, so the two can be compared. `gob_capped: true` marks samples of 95 m or more. The model clips at 100 m (see "Limits").

### Height sources tested (2026-12-03)
| Source | Covers the boxes? | Result | Licence | Used |
|---|---|---|---|---|
| **Google Open Buildings 2.5D Temporal v1** (`gs://open-buildings-temporal-data/v1/`, also Earth Engine `GOOGLE/Research/open-buildings-temporal/v1`) | Yes. Coverage includes South-East Asia. 0.5 m GeoTIFF grid in UTM 47N (EPSG:32647), ~4 m effective resolution, yearly 2016–2023. Both boxes sit inside two tiles listed in the public manifest `manifests/31_EPSG_32647_2023_06_30.json` | A per-footprint sample covers 97% of the footprint area of buildings > 200 m² (table below). The bake reads only the two box windows with HTTP range requests (`geotiff` npm package, ~20 s, no account or key) | CC BY 4.0 or ODbL 1.0, at the user's choice. © Google | **Yes** (`gob25d`) |
| **Microsoft Global ML Building Footprints** (release 2026-02-03, `dataset-links.csv`, Thailand quadkey 132203311, which holds Bangkok) | Footprints yes; heights no | **0 of 1,318,422** footprints in the quadkey have a height (all `height: -1`). Overture already carries these footprints | ODbL 1.0 | No (no heights) |
| **GHSL GHS-BUILT-H ANBH R2023A**, epoch 2018, 100 m (tile R8_C28, Mollweide) | Yes, every building | It covers all 2,084 remaining `estimate` buildings, but it is a 100 m cell average. Against the OSM heights its error is no better than the class default (table below): it reads −14 m (On Nut) and −30 m (Phrom Phong) low on average. Using it as a fallback would add a source without adding accuracy | CC BY 4.0, © European Union | No (no gain over class default) |
| OSM `building:levels` / `height` (through Overture `num_floors` / `height`) | Partly | 333 buildings. These are kept first in the order | ODbL 1.0 | Yes (`levels`, `recorded`) |

### Coverage before / after (per box)
A building belongs to a box when its bbox centre lies in the box. This is why the counts (14,383 and 3,383) are a little lower than the 17,999 that touch the boxes. "Non-estimate" means `height_source` is not `estimate`. Area is footprint area. Print this table with `node scripts/bake/coverage.mjs <old buildings.geojson>`.

| box | file | buildings | non-estimate count | non-estimate area | > 200 m2: count | > 200 m2: area | by source (count / area share) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| onnut | before | 14383 | 1.4% | 9.6% | 5.1% of 2335 | 16.3% | estimate 14180 / 90.4%; levels 192 / 8.8%; recorded 11 / 0.8% |
| onnut | after | 14383 | 88.2% | 94.7% | 95.8% of 2335 | 96.9% | gob25d 12489 / 85.0%; estimate 1691 / 5.3%; levels 192 / 8.8%; recorded 11 / 0.8% |
| phromphong | before | 3383 | 3.7% | 20.3% | 10.8% of 1132 | 25.7% | estimate 3257 / 79.7%; levels 102 / 14.0%; recorded 24 / 6.3% |
| phromphong | after | 3383 | 88.4% | 95.7% | 96.8% of 1132 | 97.1% | gob25d 2864 / 75.4%; estimate 393 / 4.3%; levels 102 / 14.0%; recorded 24 / 6.3% |

**Pass bar (≥ 60% of the footprint area of buildings > 200 m² has a non-estimate height, per box): met in both boxes** (96.9% On Nut, 97.1% Phrom Phong). `npm run bake:check` asserts it.

### Accuracy against OSM heights
These are the buildings that have both an OSM height (`recorded`, or `levels` × 3 m) and a GOB sample (`node scripts/bake/coverage.mjs --validate`). OSM levels × 3 m is itself approximate, so read this as agreement, not ground truth.

| box | buildings with OSM height and a GOB sample | mean error (GOB - OSM) | mean abs error | median abs error | truth <= 60 m: MAE | truth > 100 m |
| --- | --- | --- | --- | --- | --- | --- |
| phromphong | 125 | -2.3 m | 15.4 m | 10.5 m | 12.2 m (n 60) | 28 towers: GOB 94, 97.5, 79.5, 94, 83, 83.5, 87, 86.5, 96, 90.5, 85, 87, 96, 94, 97.5, 97.5, 95.5, 96, 91.5, 88.5, 86.5, 95, 90, 90.5, 94, 91.5, 94.5, 93 vs OSM 132, 153, 111, 117, 108, 113, 106, 108, 102, 105, 121, 102, 102, 113, 153, 128, 136, 136, 102, 106, 102, 222, 111, 117, 140, 138, 106, 102 |
| onnut | 202 | 1.6 m | 7.8 m | 4.5 m | 5.9 m (n 168) | 12 towers: GOB 92, 89.5, 91.5, 98, 82.4, 88.5, 88, 83.5, 95.5, 91.5, 90, 69 vs OSM 111, 117, 109, 141, 141, 117, 102, 106, 141, 106, 121, 102 |

Mean absolute error by height band, on the same buildings (computed with the GOB statistics script used when choosing the statistic):
| Box | OSM height | n | class default | GHSL ANBH | GOB p90 |
|---|---|---|---|---|---|
| On Nut | ≤ 20 m | 115 | 3.1 m | 3.7 m | 6.1 m |
| On Nut | 20–60 m | 54 | 8.8 m | 10.1 m | 5.5 m |
| On Nut | > 60 m | 34 | 73.2 m | 75.0 m | 17.1 m |
| On Nut | all | 203 | 16.4 m | 17.3 m | **7.8 m** |
| Phrom Phong | ≤ 20 m | 19 | 5.7 m | 19.3 m | 10.6 m |
| Phrom Phong | 20–60 m | 42 | 15.2 m | 13.2 m | 13.0 m |
| Phrom Phong | > 60 m | 65 | 77.8 m | 65.2 m | 18.3 m |
| Phrom Phong | all | 126 | 46.1 m | 41.0 m | **15.4 m** |

Why the 90th percentile: the median reads tall towers far too low (bias −24 m in Phrom Phong). Towers lean in the satellite view, so part of the roof falls outside the footprint and the footprint picks up ground pixels. p75 and p90 are close, and p90 had the smallest bias in On Nut (+1.9 m with the Python check; +1.6 m in the bake). A two-regime rule (median when p90 < 20 m) improved the On Nut MAE by only 0.1 m, so the bake keeps one statistic. A sample counts only if it has ≥ 8 pixels (2 m²), a mean `building_presence` ≥ 0.2 and p90 ≥ 2 m. Otherwise the building falls through to `estimate`.

### Spot check: towers near BTS On Nut
Floor counts come from public condo listings (one link per row; a second listing agreed for every tower except Knightsbridge Prime). The points are OSM way centres. "Expected" is floors × 3.0 m, the bake's `levels` rule. The range in brackets uses 2.9–3.4 m per floor. `gob_m` is the raw GOB sample, whatever `height_source` the building ended up with. Reproduce with `node scripts/bake/spotcheck.mjs`.

| Tower | Floors (source) | Expected (x 3.0 m; 2.9-3.4 m range) | Baked height_m | height_source | GOB sample gob_m | GOB - expected |
| --- | --- | --- | --- | --- | --- | --- |
| The Base Park West Sukhumvit 77 | 39 ([src](https://www.thailand-property.com/condo/2247/the-base-park-west-sukhumvit-77)) | 117 m (113-133 m) | 147 m | overture_part | 88 m | -29.0 m |
| Rhythm Sukhumvit 50 | 37 ([src](https://www.thailand-property.com/condo/2012/rhythm-sukhumvit-50)) | 111 m (107-126 m) | 111 m | levels | 92 m | -19.0 m |
| Ideo Verve Sukhumvit | 30 ([src](https://www.thailand-property.com/condo/1543/ideo-verve-sukhumvit)) | 90 m (87-102 m) | 90 m | levels | 93.5 m | +3.5 m |
| Q House Condo Sukhumvit 79 | 27 ([src](https://www.ddproperty.com/en/project/5027-q-house-sukhumvit-79)) | 81 m (78-92 m) | 81 m | levels | 86.5 m | +5.5 m |
| Siamese Sukhumvit 48 | 39 ([src](https://propertyscout.co.th/en/bangkok/condo/siamese-sukhumvit-48/)) | 117 m (113-133 m) | 117 m | levels | 89.5 m | -27.5 m |
| Knightsbridge Prime Onnut | 47 ([src](https://www.propertyscout.co.th/en/bangkok/condo/knightsbridge-prime-onnut)) | 141 m (136-160 m) | 141 m | levels | 95.5 m (capped) | -45.5 m |
| Aspire Onnut Station (finished 2025) | 37 ([src](https://www.fazwaz.com/projects/thailand/bangkok/khlong-toei/phra-khanong/aspire-onnut-station)) | 111 m (107-126 m) | no footprint at 13.7076, 100.5994 | - | - | - |

What this shows:
- **Towers up to ~30 floors (≤ 100 m): GOB agrees within about 6 m** (Ideo Verve +3.5 m, Q House +5.5 m).
- **Towers above 100 m: GOB reads 19–46 m low** because of the 100 m ceiling. Five of these six towers have OSM `building:levels`, so the baked height is still right. The Base Park West outline has no levels, but its Overture `building_part` has `height` 147 m and `num_floors` 39, so since D-B15 the bake reads building parts and the tower is baked at 147 m (`overture_part`; it was 88 m from GOB). That is above the 117 m expected from 39 × 3.0 m (and above the 113-133 m range): the part's recorded height is about 3.8 m per floor, so it is the OSM tag's value, not a check against a survey. Treat it as 14-34 m above the listing-based estimate. Five other buildings rose to 90-190 m, one fell from 82 to 78 m, and one footprint with a 167 m part (GOB 82.5 m) was left on GOB (part more than 2× GOB).
- **Aspire Onnut Station** (37 floors, finished in 2025, about 280 m from BTS On Nut) has **no footprint** in Overture 2026-11-18 or in OSM. The site holds only low ML/OSM footprints from before construction, baked at 7–10 m, so the tower is absent from the 3D context. GOB 2023 predates it too. No source in this bake fixes that. The gap is next to the station, so a reviewer may notice it.

### Limits (read before trusting a height)
- **100 m ceiling.** GOB heights stop at 100 m. 41 buildings have an OSM height above 100 m. GOB reads them at 69–98 m, which is 6–127 m too low. Those 41 keep their OSM value, because OSM comes first in the order. Only 2 buildings take a clipped GOB value as their height (`gob_capped: true`).
- **Low buildings.** At or below about 20 m, GOB reads about 2–7 m high on average because of the ~4 m effective resolution and spill from taller neighbours. It is less accurate there than the class default (On Nut MAE 6.1 m against 3.1 m). The class default only does well when OSM tags the class (house, commercial). Most `gob25d` buildings are untagged (`yes`) or ML footprints with no class.
- **Date.** The layer is from 2023 (imagery 2023-01 to 2023-12). Buildings finished after 2023 read as low or empty and fall to `estimate`. Buildings demolished since then may keep a stale height.
- `gob25d` is a model estimate from satellite imagery, not a survey. It is better than a class guess for mid-rise and tall buildings, which are the ones that matter for the 3D context. The UI's estimated share (`legend-estimated-share`) counts only `estimate`. If the UI wants to separate measured from modelled heights, `gob25d` should be shown as its own category.

## How the bake handles failure
- **Overpass.** `overpass-api.de` returned 502 "at capacity" (and 406 without a User-Agent); `kumi.systems` and `private.coffee` timed out at 100 s. The bake tries `maps.mail.ru` first (10–13 s, fresh data), then the others, with retries and backoff. Set `OVERPASS_URLS` to change the list.
- **Overture.** A DuckDB glob over the whole S3 `type=building/*` prefix was stopped after about 15 minutes without finishing. The bake now reads the STAC collection, keeps only the parquet files whose bbox meets the boxes (1 of 512 files), and finishes in about 90 s. Set `OVERTURE_RELEASE` to pin a release. Releases stay online for about 60 days.
- If one step fails, `npm run bake` reports it and leaves the committed files alone.
