import { test, expect } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, num, multiAreaLocal } from "./_helpers";

test("[R09] switching condo → office changes the rules (open space 30% → 10%, condo tier disappears)", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  await expect(page.getByTestId("type-select")).toHaveValue("condo");
  await expect(page.getByTestId("rule-condo-tier")).toBeVisible();
  await expect(page.getByTestId("rule-open-space-bc")).toContainText("30"); // MR55 ข้อ 33(1) / BKK ข้อ 52(1)
  await page.getByTestId("type-select").selectOption("office");
  await expect(page.getByTestId("rule-condo-tier")).toHaveCount(0);
  await expect(page.getByTestId("rule-open-space-bc")).toContainText("10"); // MR55 ข้อ 33(2) / BKK ข้อ 52(2)
  expect((await state(page)).ctx.type).toBe("office");
  await expect(page.getByTestId("type-select").locator("option[value=lowrise]")).toHaveCount(1);
});

test("[R10] the 2556 plan is the default; the draft is labelled DRAFT, not in force, with its display dates", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.pointC_sq30.ring);
  await expect(page.getByTestId("plan-select")).toHaveValue("2556");
  await expect(page.getByTestId("plan-draft-banner")).toBeHidden();
  await expect(page.getByTestId("zone-code")).toContainText("พ.3-33");
  await page.getByTestId("plan-select").selectOption("draft");
  const b = page.getByTestId("plan-draft-banner");
  await expect(b).toBeVisible();
  await expect(b).toContainText(/DRAFT/);
  await expect(b).toContainText(/not in force|ยังไม่มีผล/i);
  await expect(b).toContainText(/2026|2569/); // public display 10 Aug – 9 Nov 2569 (2026), zoning.md:40
  // The draft renumbers zones: point C is พ.5-42 in the draft (zoning.md:47; draft GIS query in SOURCES.md).
  await expect(page.getByTestId("zone-code")).toContainText("พ.5-42");
  await page.getByTestId("plan-select").selectOption("2556");
  await expect(b).toBeHidden();
  await expect(page.getByTestId("zone-code")).toContainText("พ.3-33");
});

test("[R21] every rule on screen cites instrument, article and a link, with its value for this plot", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  await expect(page.getByTestId("rules-list")).toBeVisible();
  const rules = (await state(page)).rules as any[];
  expect(rules.length).toBeGreaterThanOrEqual(8);
  for (const id of ["far", "osr", "open-space-bc", "height-plane", "condo-tier"]) expect(rules.map((r) => r.id)).toContain(id);
  for (const r of rules) {
    const el = page.getByTestId(`rule-${r.id}`);
    await expect(el, r.id).toBeVisible();
    await expect(el, r.id).toContainText(/ข้อ|MR\s?\d|BKK|G56|กฎกระทรวง|ข้อบัญญัติ|Regulation|Ordinance|Act/);
    expect(await el.locator("a[href^='http']").count(), r.id).toBeGreaterThan(0);
    if (typeof r.value === "number") expect(((await el.textContent()) ?? "").replace(/,/g, ""), r.id).toContain(String(Number(r.value.toFixed(2))));
  }
  await expect(page.getByTestId("rule-far")).toContainText("7"); // พ.3 FAR 7:1 (G56 ข้อ 20)
});

test("[R25] toggling a rule changes the envelope, and turning it back restores it", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  const s0 = await state(page);
  const fp0 = multiAreaLocal(s0.envelope.footprint);
  // High-rise 6 m strip off → bigger footprint.
  await page.getByTestId("rule-toggle-highrise-setback").uncheck();
  await expect.poll(async () => multiAreaLocal((await state(page)).envelope.footprint), { timeout: 3_000 }).toBeGreaterThan(fp0 + 1);
  await page.getByTestId("rule-toggle-highrise-setback").check();
  await expect.poll(async () => multiAreaLocal((await state(page)).envelope.footprint), { timeout: 3_000 }).toBeCloseTo(fp0, 0);
  // Height plane off → taller or larger geometric envelope.
  await page.getByTestId("rule-toggle-height-plane").uncheck();
  await expect.poll(async () => { const e = (await state(page)).envelope; return e.maxHeightM > s0.envelope.maxHeightM || e.geomGfaM2 > s0.envelope.geomGfaM2 + 1; }, { timeout: 3_000 }).toBe(true);
  await page.getByTestId("rule-toggle-height-plane").check();
  // Each envelope rule states its numeric effect on allowed GFA.
  await expect(page.getByTestId("rule-height-plane")).toContainText(/m²|m2|ตร\.ม/);
  await expect(page.getByTestId("rule-highrise-setback")).toContainText(/m²|m2|ตร\.ม/);
  expect(num(await page.getByTestId("envelope-stats").textContent())).not.toBeNaN();
});
