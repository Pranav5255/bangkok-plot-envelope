// R50: where the city GIS disagrees with the gazette, show both and say which is used and why.
// Fixture p316_sq30 (tests/fixtures/SOURCES.md): wholly in 2556 GIS polygon OBJECTID 214, พ.๓-๑๖,
// LUP_FAR 8 / LUP_OSR 4. The gazette G56 ข้อ 20 gives พ.3 = FAR 7 / OSR 4.5 with no sub-zone override
// (brief/research/zoning.md:76 and 94-97; https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf).
// pointC_sq30 is in พ.3-33, where the GIS says 7 / 4.5 and agrees with the gazette.
import { test, expect } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, num } from "./_helpers";

test("[R50] พ.3-16: shows GIS 8 / 4 and gazette 7 / 4.5, and says the gazette value is used", async ({ page }) => {
  await open(page);
  await page.getByTestId("plan-select").selectOption("2556");
  await setPlot(page, PLOTS.p316_sq30.ring);
  await settled(page);
  const s = await state(page);
  expect(s.ctx.zoneCode).toBe("พ.3-16");
  // The rule in force is the gazette's.
  expect(Number(s.rules.find((r: any) => r.id === "far").value)).toBe(7);
  const box = page.getByTestId("zone-conflict");
  await expect(box).toBeVisible();
  const n = async (id: string) => num(await page.getByTestId(id).innerText());
  expect(await n("zone-conflict-gis-far")).toBe(8);
  expect(await n("zone-conflict-gis-osr")).toBe(4);
  expect(await n("zone-conflict-gazette-far")).toBe(7);
  expect(await n("zone-conflict-gazette-osr")).toBe(4.5);
  const used = page.getByTestId("zone-conflict-used");
  await expect(used).toBeVisible();
  await expect(used).toContainText(/gazette|ราชกิจจา|กฎกระทรวง/i);
  // "and why": more than a label.
  expect((await used.innerText()).trim().length).toBeGreaterThanOrEqual(30);
});

test("[R50] no conflict note where GIS and gazette agree (พ.3-33)", async ({ page }) => {
  await open(page);
  await page.getByTestId("plan-select").selectOption("2556");
  await setPlot(page, PLOTS.pointC_sq30.ring);
  await settled(page);
  expect((await state(page)).ctx.zoneCode).toBe("พ.3-33");
  await expect(page.getByTestId("zone-conflict")).toBeHidden();
  // And it comes back when the plot moves into พ.3-16 (live, not fixed at load).
  await setPlot(page, PLOTS.p316_sq30.ring);
  await settled(page);
  await expect(page.getByTestId("zone-conflict")).toBeVisible();
});
