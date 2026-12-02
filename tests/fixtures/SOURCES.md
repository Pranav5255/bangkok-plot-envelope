# Test fixtures: where they came from

## plots.json
Lng/lat rings (WGS84), closing point not repeated, counter-clockwise. Made on 2026-12-03 by the test author.

| Key | How it was made | Checked against |
|---|---|---|
| `sukhumvit_p331_rect` | 40 m (frontage) × 45 m rectangle on the north-east side of Sukhumvit Rd, ~90 m north-west of BTS On Nut. Edge 0 is parallel to the Sukhumvit centreline, 16 m from it (ROW 30 → road boundary at 15 m). Centreline from the BMA road registry, layer 0 (`ROAD/ROAD_BMA/MapServer/0`, ROAD_NAME "ถนนสุขุมวิท", ROAD_WIDTH 30 and 31 in two records). | BMA 2556 zoning GIS (`GI_Platform/BMAGI_Planing/MapServer/1`, polygon intersect query): only **พ.๓-๓๑** (OBJECTID 540). Draft GIS (`Plan4BKK/…_20260818/MapServer/7`): พ.5-37 plus a road polygon (FAR 0). |
| `sukhumvit_p333_L` | L-shaped plot (40 m frontage, 45 m deep, 20 × 20 m notch) on the south-west side of Sukhumvit, ~30 m south-east of the same point. Edge 0 is the Sukhumvit frontage. | 2556 GIS: only **พ.๓-๓๓** (OBJECTID 136). Draft: พ.5-42. |
| `pointC_sq30` | 30 × 30 m square centred on point C (13.7110, 100.5950, Phra Khanong), from brief/research/zoning.md:225. | 2556 GIS: only **พ.๓-๓๓**. Draft: **พ.5-42** (FAR 7, OSR 5.5), matching zoning.md:47. |
| `pointA_sq30` | 30 × 30 m square centred on point A (13.7050, 100.6002), zoning.md:223. | 2556 GIS: only **พ.๓-๓๓**. Draft: พ.5-42. |
| `adv_tiny15` | 3.873 × 3.873 m square at point A: 15.0 m² (below the 20 m² floor in R04). | Area from local WGS84 radii. |
| `adv_bowtie` | The corners of `pointA_sq30` in bow-tie order: self-intersecting. | — |
| `adv_cross_zone` | 150 × 265 m box spanning point C and 13.7090, 100.5960 (which zoning.md:231 places in ย.7-20). | 2556 GIS intersect query returns **ย.๗-๒๐, พ.๓-๓๓, ย.๙-๒๖**. |
| `adv_outside_donmueang` | 30 × 30 m square at 13.9126, 100.6068 (Don Mueang, ~23 km north of On Nut), outside the baked On Nut extract. | 2556 GIS: ส.-๑ (government land, no FAR). |
| `p316_sq30` | 30 × 30 m square centred on 13.7583, 100.5329 (Phaya Thai / Ratchathewi), the most interior point of 2556 GIS polygon OBJECTID 214 (≈110 m from its edge). Added by the test author on branch tests-03 (2026-12-03) for R50. | 2556 GIS intersect query: only **พ.๓-๑๖** (OBJECTID 214), attributes `LUP_FAR` 8.0, `LUP_OSR` 4.0; the gazette gives พ.3 = 7 / 4.5 (G56 ข้อ 20, zoning.md:76, 94-97). Draft: พ.5-21 (FAR 7, OSR 5.5) plus a road polygon. Polygon fetched with `where=OBJECTID IN (214,234)&outSR=4326&f=geojson` on the same layer. |

Areas (`areaM2`) use the WGS84 meridional and prime-vertical radii at the plot's latitude.

Queries used (no key needed):
- `https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1/query?geometry=<ring>&geometryType=esriGeometryPolygon&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=LUP_SUBZON&returnGeometry=false&f=json`
- `https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/0/query?geometry=100.6018,13.7062&geometryType=esriGeometryPoint&inSR=4326&distance=150&units=esriSRUnit_Meter&outFields=ROAD_NAME,ROAD_WIDTH&outSR=4326&f=geojson`
- Draft: `https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer/7/query` (same parameters, `outFields=*`).

## Oracle values
Unit-test oracles (tests/oracle/) are worked by hand in comments above each assertion, citing the instrument, article and the line in brief/research/sources/*.txt (MR55, MR33) or brief/research/zoning.md / building_control.md (G56, BKK, EIA), where the primary text was transcribed and checked (brief/research/VERIFIED.md).
