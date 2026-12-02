// tests-03: client-facing outputs adopted in D-10 (app/DECISIONS.md; brief/research/competition.md G5, G6, G10).
// R47 one-page print report, R48 side-by-side comparison, R49 yield assumptions in the UI, R39 office rule shown.
// Every expected value is read back from window.__app.getState() and must match what the page shows.
import { test, expect, type Page } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, num } from "./_helpers";

const text = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).trim();
const first = async (page: Page, id: string) => num(await text(page, id));
const ringAreaLocal = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const checkOf = (s: any, designId: string, checkId: string) => (s.checks[designId] as any[]).find((c) => c.id === checkId);

async function applyNumber(page: Page, id: string, v: number) {
  const input = page.getByTestId(id);
  await input.fill(String(v));
  await input.press("Enter");
}

/** Every compare cell is visible at once (no tab switching) and shows the value from state for that design. */
async function expectCompareMatchesState(page: Page) {
  const s = await state(page);
  expect(s.designs.length).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId("design-compare")).toBeVisible();
  for (const d of s.designs) {
    for (const m of ["gfa", "far", "height", "floors", "units", "parking", "open-space", "passes"])
      await expect(page.getByTestId(`compare-${m}-${d.id}`), `${m} ${d.id}`).toBeVisible();
    expect(Math.abs((await first(page, `compare-gfa-${d.id}`)) - d.gfa), `gfa ${d.id}`).toBeLessThanOrEqual(1);
    expect(Math.abs((await first(page, `compare-far-${d.id}`)) - Number(checkOf(s, d.id, "far").actual)), `far ${d.id}`).toBeLessThanOrEqual(0.01);
    expect(Math.abs((await first(page, `compare-height-${d.id}`)) - d.heightM), `height ${d.id}`).toBeLessThanOrEqual(0.1);
    expect(await first(page, `compare-floors-${d.id}`), `floors ${d.id}`).toBe(d.floors.length);
    expect(await first(page, `compare-units-${d.id}`), `units ${d.id}`).toBe(d.units);
    expect(await first(page, `compare-parking-${d.id}`), `parking ${d.id}`).toBe(d.parking);
    expect(Math.abs((await first(page, `compare-open-space-${d.id}`)) - Number(checkOf(s, d.id, "osr").actual)), `open ${d.id}`).toBeLessThanOrEqual(1);
    const checks = s.checks[d.id] as any[];
    const m = (await text(page, `compare-passes-${d.id}`)).match(/(\d+)\s*\/\s*(\d+)/);
    expect(m, `passes ${d.id}`).not.toBeNull();
    expect(Number(m![1])).toBe(checks.filter((c) => c.pass === true).length);
    expect(Number(m![2])).toBe(checks.length);
  }
  return s;
}

test("[R48] one comparison table shows GFA, FAR, height, floors, units, parking, open space and passes for every design", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  const s1 = await expectCompareMatchesState(page);
  // Live: a smaller plot (30 × 30 m, 901 m², SOURCES.md) gives different designs, and the table follows.
  await setPlot(page, PLOTS.pointC_sq30.ring);
  await settled(page);
  await expect.poll(async () => (await state(page)).designs.map((d: any) => Math.round(d.gfa)).join()).not.toBe(s1.designs.map((d: any) => Math.round(d.gfa)).join());
  await expectCompareMatchesState(page);
});

test("[R49] efficiency and unit size are labelled assumptions; editing them changes units and sellable area", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  await expect(page.getByTestId("assumptions")).toBeVisible();
  await expect(page.getByTestId("assumptions")).toContainText(/assumption/i);
  for (const [eff, size] of [[80, 40], [60, 28]] as const) {
    await applyNumber(page, "assumption-efficiency", eff);
    await applyNumber(page, "assumption-unit-size", size);
    // NSA = GFA × eff/100; units = floor(NSA / size) (R49, CONTRACT.md "Additions (tests-03)").
    await expect.poll(async () => {
      const s = await state(page);
      return s.designs.every((d: any) => Math.abs(d.nsaM2 - d.gfa * eff / 100) < 0.5 && d.units === Math.floor((d.gfa * eff) / 100 / size + 1e-9));
    }, { timeout: 5_000 }).toBe(true);
    const s = await state(page);
    for (const d of s.designs) {
      expect(Math.abs((await first(page, `yield-nsa-${d.id}`)) - d.nsaM2), `nsa ${d.id}`).toBeLessThanOrEqual(1);
      expect(await first(page, `yield-units-${d.id}`), `units ${d.id}`).toBe(d.units);
    }
  }
});

test("[R47] the print report is one A4 page with plot, zone, sourced rules, envelope, both checklists and reconciliation, and no controls", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  const s = await state(page);
  expect(s.designs.length).toBeGreaterThanOrEqual(2);

  // The button opens the browser's print dialog (stubbed so the test does not block).
  await page.evaluate(() => { (window as any).__printed = 0; window.print = () => { (window as any).__printed++; }; });
  await page.getByTestId("report-print").click();
  expect(await page.evaluate(() => (window as any).__printed)).toBe(1);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("report")).toBeVisible();
  // No UI chrome in print.
  for (const id of ["draw-plot", "type-select", "plan-select", "road-width-input", "road-edge-select", "report-print", "preset-1", "assumption-efficiency"])
    await expect(page.getByTestId(id), id).toBeHidden();
  for (const d of s.designs) await expect(page.getByTestId(`design-tab-${d.id}`)).toBeHidden();

  // Plot area within 1 m² of the computed plot; zone code; max GFA within 1 m².
  expect(Math.abs((await first(page, "report-plot")) - ringAreaLocal(s.ctx.plot))).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("report-zone")).toContainText(s.ctx.zoneCode);
  expect(Math.abs((await first(page, "report-envelope")) - s.envelope.maxGfaM2)).toBeLessThanOrEqual(1);
  // Every rule with its article.
  const rulesText = await text(page, "report-rules");
  for (const r of s.rules) expect(rulesText, r.id).toContain(r.source.article);
  // Both designs, each with its full checklist and the right PASS / FAIL / FLAG mark.
  for (const d of s.designs.slice(0, 2)) {
    await expect(page.getByTestId(`report-design-${d.id}`)).toBeVisible();
    await expect(page.getByTestId(`report-design-${d.id}`)).toContainText(d.name);
    for (const c of s.checks[d.id] as any[]) {
      const mark = c.pass === true ? "PASS" : c.pass === "flag" ? "FLAG" : "FAIL";
      await expect(page.getByTestId(`report-check-${d.id}-${c.id}`), `${d.id} ${c.id}`).toContainText(mark);
    }
  }
  await expect(page.getByTestId("report-reconciliation")).toBeVisible();
  await expect(page.getByTestId("report-reconciliation")).toContainText(/\d/);

  // One page when printed to A4 (Chromium's print-to-PDF).
  const pdf = (await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true })).toString("latin1");
  const pages = pdf.match(/\/Type\s*\/Page(?![s\w])/g) ?? [];
  expect(pages.length).toBe(1);
});

test("[R39] the office size-by-road rule is listed for offices with its article; not for condos", async ({ page }) => {
  await open(page);
  await setPlot(page, PLOTS.sukhumvit_p331_rect.ring);
  await settled(page);
  await page.getByTestId("type-select").selectOption("condo");
  await expect.poll(async () => (await state(page)).ctx.type).toBe("condo");
  await expect(page.getByTestId("rule-office-tier")).toHaveCount(0);
  await page.getByTestId("type-select").selectOption("office");
  await expect.poll(async () => (await state(page)).rules.some((r: any) => r.id === "office-tier")).toBe(true);
  // G56 ข้อ 20 (พ.3), zoning.md:142.
  await expect(page.getByTestId("rule-office-tier")).toBeVisible();
  await expect(page.getByTestId("rule-office-tier")).toContainText(/ข้อ\s*(20|๒๐)/);
});
