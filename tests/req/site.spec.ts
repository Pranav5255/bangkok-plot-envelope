import { test, expect } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, num } from "./_helpers";

for (const key of ["sukhumvit_p331_rect", "sukhumvit_p333_L", "pointC_sq30"]) {
  test(`[R05] ${key}: zone detected from the BMA polygons with code, name and colour`, async ({ page }) => {
    const f = PLOTS[key];
    await open(page);
    await setPlot(page, f.ring);
    const z = page.getByTestId("zone-code");
    await expect(z).toContainText(f.zone2556!);              // e.g. "พ.3-31" (Arabic digits, see SOURCES.md)
    await expect(z).toContainText(/พาณิชยกรรม|commercial/i); // พ. = commercial (zoning.md:74-78)
    const coloured = await z.evaluate((el) => [el, ...Array.from(el.querySelectorAll("*"))].some((n) => {
      const cs = getComputedStyle(n as Element);
      return [cs.backgroundColor, cs.borderLeftColor, cs.fill].some((c) => c && /rgb/.test(c) && !/rgba\(0, 0, 0, 0\)/.test(c) && !/rgb\((255, 255, 255|0, 0, 0)\)/.test(c));
    }));
    expect(coloured).toBe(true);
    await expect(page.getByTestId("zone-warning")).toBeHidden();
  });
}

test("[R06] a plot crossing a zone boundary lists every zone and computes nothing", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.adv_cross_zone.ring);
  const w = page.getByTestId("zone-warning");
  await expect(w).toBeVisible();
  for (const z of PLOTS.adv_cross_zone.zones2556!) await expect(w).toContainText(z); // ย.7-20, พ.3-33, ย.9-26 (GIS intersect query)
  const s = await state(page);
  expect(s.envelope).toBeNull();
  expect(s.designs ?? []).toEqual([]);
});

test("[R06] a plot outside the supported zone is flagged with the zone it is in", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.adv_outside_donmueang.ring);
  await expect(page.locator('[data-testid="zone-warning"], [data-testid="plot-error"]').filter({ hasText: /\S/ }).first()).toBeVisible();
  expect((await state(page)).envelope).toBeNull();
});

test("[R07] the frontage road is found automatically; picking another edge re-matches THAT edge's road (or asks for a width)", async ({ page }) => {
  // tests-06 (planner): the old assertion compared footprints, which never changed (the 6 m high-rise strip applies on
  // every edge), and it assumed the previous road carries over. Corrected per tasks/X01.testbug.md measurements.
  await open(page);
  const f = PLOTS.sukhumvit_p331_rect;
  await setPlot(page, f.ring);
  await settled(page);
  await expect(page.getByTestId("road-name")).toContainText(/สุขุมวิท|Sukhumvit/i);
  const s0 = await state(page);
  expect(s0.ctx.roadEdge).toBe(f.roadEdge); // edge 0 is parallel to Sukhumvit, 1 m from its boundary
  // Edge 3 faces Sukhumvit Soi 79 (10 m): the road, its width and the height plane all change.
  await page.getByTestId("road-edge-select").selectOption("3");
  await expect.poll(async () => (await state(page)).ctx.roadEdge, { timeout: 3_000 }).toBe(3);
  await expect(page.getByTestId("road-name")).toContainText(/79/);
  await expect.poll(async () => (await state(page)).ctx.roadRowM, { timeout: 3_000 }).toBe(10);
  const s1 = await state(page);
  expect(s1.envelope.maxHeightM).toBeLessThan(s0.envelope.maxHeightM); // plane now measured from a 10 m soi
  // Edge 2 is a back edge with no public road: nothing is carried over; a typed width brings the envelope back.
  await page.getByTestId("road-edge-select").selectOption("2");
  await expect(page.getByTestId("road-name")).toContainText(/No public road/i);
  await expect.poll(async () => (await state(page)).envelope, { timeout: 3_000 }).toBeNull();
  await page.getByTestId("road-width-input").fill("12");
  await page.getByTestId("road-width-input").press("Enter");
  await expect.poll(async () => (await state(page)).envelope !== null, { timeout: 5_000 }).toBe(true);
});

test("[R08] Sukhumvit's right-of-way comes from the BMA registry, and a typed override applies live", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  // BMA ROAD_BMA layer 0 has Sukhumvit at ROAD_WIDTH 30 and 31 (SOURCES.md; zoning.md:216 says 30.0).
  const w = num(await page.getByTestId("road-width").textContent());
  expect(w).toBeGreaterThanOrEqual(30);
  expect(w).toBeLessThanOrEqual(31);
  await expect(page.getByTestId("road-width-source")).toContainText(/BMA|กทม/i);
  const before = await state(page);
  const input = page.getByTestId("road-width-input");
  await input.fill("12");
  await input.press("Enter");
  await expect.poll(async () => (await state(page)).ctx.roadRowM, { timeout: 3_000 }).toBe(12);
  await expect(page.getByTestId("road-width")).toContainText("12");
  await expect(page.getByTestId("road-width-source")).toContainText(/user|override|manual|typed|ผู้ใช้/i);
  // A narrower road lowers the height plane (MR55 ข้อ 44), so the geometric envelope shrinks.
  expect((await state(page)).envelope.geomGfaM2).toBeLessThan(before.envelope.geomGfaM2);
});

test("[R19] distance to the BTS On Nut platform is computed for a plot beside the station", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  // The plot's corner is ~110 m from the On Nut station node (13.70563, 100.60100, zoning.md:221); the platform edge is closer.
  const d = (await state(page)).ctx.stationDistanceM;
  expect(d).not.toBeNull();
  expect(d).toBeGreaterThanOrEqual(0);
  expect(d).toBeLessThan(250);
});

test("[R30] real buildings are loaded and the legend gives the share of estimated heights", async ({ page }) => {
  const data: string[] = [];
  page.on("response", (r) => { if (r.ok() && /buildings\.(geojson|pmtiles)/.test(r.url())) data.push(r.url()); });
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await expect.poll(() => data.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const legend = page.getByTestId("legend-estimated-share");
  await expect(legend).toContainText(/\d+(\.\d+)?\s*%/);
  const pct = num(await legend.textContent());
  expect(pct).toBeGreaterThan(0);   // OSM/Overture heights are partly estimated (DECISIONS D-8)
  expect(pct).toBeLessThan(100);
  await expect(page.getByTestId("data-date")).toContainText(/20\d\d/);
});

test("[R31] real roads are loaded and the frontage road shows its width and source", async ({ page }) => {
  const roads: string[] = [];
  page.on("response", (r) => { if (r.ok() && /roads\.geojson/.test(r.url())) roads.push(r.url()); });
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p333_L.ring);
  await settled(page);
  await expect.poll(() => roads.length, { timeout: 10_000 }).toBeGreaterThan(0);
  await expect(page.getByTestId("road-name")).toContainText(/สุขุมวิท|Sukhumvit/i);
  await expect(page.getByTestId("road-width")).toContainText(/\d/);
  await expect(page.getByTestId("road-width-source")).toContainText(/BMA|OSM|default|กทม/i);
});
