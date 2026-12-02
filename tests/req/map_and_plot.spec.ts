import { test, expect } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, ON_NUT, metres, num } from "./_helpers";

test("[R01] the map opens on the On Nut demo area with a basemap and no sign-in or key", async ({ page }) => {
  const tiles: string[] = [], keyed: string[] = [];
  page.on("response", (r) => { const ct = r.headers()["content-type"] || ""; if (r.ok() && /image\/|protobuf|mapbox-vector-tile|octet-stream/.test(ct)) tiles.push(r.url()); });
  page.on("request", (r) => { if (/[?&](key|api_key|apikey|access_token|token)=/i.test(r.url())) keyed.push(r.url()); });
  await open(page);
  const map = page.getByTestId("map");
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  expect(box.width).toBeGreaterThan(400);
  expect(box.height).toBeGreaterThan(300);
  await expect(map.locator("canvas").first()).toBeVisible();
  await expect.poll(() => tiles.length, { timeout: 20_000 }).toBeGreaterThan(0);
  const v = await page.evaluate(() => (window as any).__app.getView());
  expect(metres(v.center, ON_NUT)).toBeLessThan(2000);
  expect(v.zoom).toBeGreaterThanOrEqual(14);
  expect(keyed).toEqual([]);
  await expect(page.locator("input[type=password]")).toHaveCount(0);
});

test("[R02] a concave plot is drawn by clicking on the map and closing on the first vertex", async ({ page }) => {
  await open(page);
  const box = (await page.getByTestId("map").boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  // Arrow shape: vertex 4 (0, +10) is reflex → concave.
  const pts = [[-90, -70], [90, -70], [90, 70], [0, 10], [-90, 70]];
  await page.getByTestId("draw-plot").click();
  for (const [dx, dy] of pts) { await page.mouse.click(cx + dx, cy + dy); await page.waitForTimeout(150); }
  await page.mouse.click(cx + pts[0][0], cy + pts[0][1]);
  await expect.poll(async () => (await state(page)).plot?.length ?? 0, { timeout: 5_000 }).toBe(5);
  const s = await state(page);
  const p: [number, number][] = s.ctx.plot;
  const cross = p.map((a, i) => { const b = p[(i + 1) % p.length], c = p[(i + 2) % p.length]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); });
  expect(cross.some((x) => x > 0) && cross.some((x) => x < 0)).toBe(true); // concave kept, not hulled
  await expect(page.getByTestId("plot-area")).toContainText(/\d/);
});

test("[R02] dragging a vertex moves only that vertex and changes the area", async ({ page }) => {
  await open(page);
  const f = PLOTS.sukhumvit_p333_L;
  await setPlot(page, f.ring);
  await settled(page);
  const before = await state(page);
  const [x, y] = await page.evaluate((ll) => (window as any).__app.project(ll), before.plot[2]);
  const box = (await page.getByTestId("map").boundingBox())!;
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 25, box.y + y + 10, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => metres((await state(page)).plot[2], before.plot[2]), { timeout: 5_000 }).toBeGreaterThan(2);
  const after = await state(page);
  expect(after.plot.length).toBe(6);
  for (const i of [0, 1, 3, 4, 5]) expect(metres(after.plot[i], before.plot[i])).toBeLessThan(0.05);
  expect(Math.abs(num(await page.getByTestId("plot-area").textContent()) - f.areaM2!)).toBeGreaterThan(5);
});

test("[R03] the plot area shows m2 and rai-ngan-wah for the Sukhumvit plot", async ({ page }) => {
  await open(page);
  const f = PLOTS.sukhumvit_p331_rect; // 1,801.4 m2 → 1 rai 0 ngan 50.35 wah
  await setPlot(page, f.ring);
  const el = page.getByTestId("plot-area");
  await expect(el).toContainText(/ไร่|rai/i);
  await expect(el).toContainText(/งาน|ngan/i);
  await expect(el).toContainText(/วา|wah/i);
  const m2 = num(await el.textContent());
  expect(Math.abs(m2 - f.areaM2!) / f.areaM2!).toBeLessThan(0.005);
});

for (const [key, pat] of [["adv_bowtie", /intersect|cross|ตัดกัน/i], ["adv_tiny15", /20|small|area|เล็ก/i]] as const) {
  test(`[R04] ${key} gets a clear message, no envelope and no crash`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await open(page);
    await setPlot(page, PLOTS[key].ring);
    await expect(page.getByTestId("plot-error")).toBeVisible();
    await expect(page.getByTestId("plot-error")).toContainText(pat);
    const s = await state(page);
    expect(s.envelope).toBeNull();
    expect(s.designs ?? []).toEqual([]);
    // The app recovers: a valid plot computes again.
    await setPlot(page, PLOTS.pointC_sq30.ring);
    await settled(page);
    await expect(page.getByTestId("plot-error")).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test("[R04] a plot outside the data area is reported, not computed", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await open(page);
  await setPlot(page, PLOTS.adv_outside_donmueang.ring);
  const msg = page.locator('[data-testid="plot-error"], [data-testid="zone-warning"]').filter({ hasText: /outside|not covered|no data|coverage|นอก/i });
  await expect(msg.first()).toBeVisible();
  expect((await state(page)).envelope).toBeNull();
  expect(errors).toEqual([]);
});
