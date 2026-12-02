# Site data

All site data is baked ahead of time into `public/data/` (D-7). Rebuild with `npm run bake` (Node 20, no keys). Run one step with `npm run bake -- zones|roads|buildings`. Check the output with `npm run bake:check`. Scripts: `scripts/bake/`.

Baked 2026-12-02 (UTC date; this is the `meta.fetched` value in every file). Every file has `meta {source, fetched, licence}`.

## Areas
| Box | Centre (lat, lon) | Size | lon / lat range |
|---|---|---|---|
| On Nut (พ.3-31, พ.3-33) | 13.7056, 100.6010 (BTS On Nut) | 2.5 km square | 100.58944–100.61256 / 13.69430–13.71690 |
| Phrom Phong (ย.10) | 13.7304, 100.5698 (BTS Phrom Phong) | 1.5 km square | 100.56286–100.57674 / 13.72362–13.73718 |

## Files
| File | Source | Licence | Features | Size |
|---|---|---|---|---|
| `zones-2556.geojson` | BMA GIS `GI_Platform/BMAGI_Planing/MapServer/1` (2556 plan, in force), every polygon that intersects a box | BMA open GIS service. No licence is stated; attribution to กรุงเทพมหานคร | 20 | 0.11 MB |
| `zones-draft.geojson` | BMA GIS `Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer/7` (draft 4th revision, not in force) | as above | 64 (42 have `code` null: roads, water, planned roads, FAR 0) | 0.51 MB |
| `roads.geojson` | OSM through Overpass (`maps.mail.ru` mirror, OSM base 2026-12-02T19:01Z). ROW from the BMA road registry `ROAD/ROAD_BMA/MapServer/0,1,2` | Geometry and tags: ODbL 1.0 © OpenStreetMap contributors. ROW values: BMA (as above) | 1,404 | 0.60 MB |
| `platforms.geojson` | OSM through Overpass: `railway=platform` ways and `railway=station` nodes | ODbL 1.0 © OpenStreetMap contributors | 8 platforms + 4 stations (On Nut E9, Phra Khanong E8, Bang Chak E10, Phrom Phong E5) | 0.004 MB |
| `buildings.geojson` | Overture Maps buildings, release 2026-11-18.0, read with DuckDB from the S3 GeoParquet | ODbL 1.0 for OSM-derived features; CDLA-Permissive 2.0 for the others. © OpenStreetMap contributors, Overture Maps Foundation | 17,999 | 6.41 MB |

Total: 7.64 MB, as GeoJSON (under the 15 MB limit, so no PMTiles).

## Zones
- `code` and `zone` use Arabic digits. The GIS stores Thai digits (`พ.๓-๓๓` becomes `พ.3-33`).
- The 2556 codes in the boxes are พ.3-31, พ.3-32, พ.3-33, ย.10-4, ย.10-7, ย.10-8, ย.10-10, ย.4-33, ย.6-30, ย.6-34, ย.6-36, ย.7-17, ย.7-20, ย.7-21, ย.9-23, ย.9-26, พ.5-3, พ.5-4, ส.-54 and ส.-62.
- Checks: the point 100.6002, 13.7050 falls in พ.3-33. The draft point 100.5950, 13.7110 falls in พ.5-42, which matches the research.
- `gis_far` and `gis_osr` are the raw GIS values, kept for audit only. The rule numbers come from the gazette table (D-5).

## Roads and right-of-way (D-3)
Only vehicle classes are kept: motorway to residential, plus living_street, service and the link roads. Parking aisles, driveways and roads tagged `access=private|no` are dropped.

`row_source` counts (1,404 ways):
| row_source | Ways | Share |
|---|---|---|
| `bma` | 193 | 13.7% |
| `osm_lanes` (lanes × 3.5 m) | 55 | 3.9% |
| `class_default` | 1,156 | 82.3% |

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

## Buildings (D-8)
17,999 Overture footprints intersect the two boxes. 11,007 come from OSM; 6,992 come from other sources (mostly ML footprints).

| height_source | Rule | Count | Share |
|---|---|---|---|
| `recorded` | Overture `height` | 36 | 0.2% |
| `levels` | `num_floors` × 3.0 m | 297 | 1.7% |
| `estimate` | class default: house/commercial 12 m, apartments/residential/hotel 24 m, office 36 m, carport/roof/shed 3 m, unknown 9 m | 17,666 | **98.1%** |

**98.1% of heights are estimated.** That is far more than the 58% the research measured near Asok, because On Nut OSM has very few height or level tags. The 3D context here is mostly indicative. The legend must say so (`legend-estimated-share`).

## How the bake handles failure
- **Overpass.** `overpass-api.de` returned 502 "at capacity" (and 406 without a User-Agent); `kumi.systems` and `private.coffee` timed out at 100 s. The bake tries `maps.mail.ru` first (10–13 s, fresh data), then the others, with retries and backoff. Set `OVERPASS_URLS` to change the list.
- **Overture.** A DuckDB glob over the whole S3 `type=building/*` prefix was stopped after about 15 minutes without finishing. The bake now reads the STAC collection, keeps only the parquet files whose bbox meets the boxes (1 of 512 files), and finishes in about 90 s. Set `OVERTURE_RELEASE` to pin a release. Releases stay online for about 60 days.
- If one step fails, `npm run bake` reports it and leaves the committed files alone.
