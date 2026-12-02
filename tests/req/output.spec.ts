import { test, expect, type Page } from "@playwright/test";
import { open, setPlot, state, settled, PLOTS, metres } from "./_helpers";

async function clipAround(page: Page, ll: [number, number]) {
  const [x, y] = await page.evaluate((p) => (window as any).__app.project(p), ll);
  const box = (await page.getByTestId("map").boundingBox())!;
  return page.screenshot({ clip: { x: box.x + x - 40, y: box.y + y - 40, width: 80, height: 80 } });
}
const centroid = (r: [number, number][]) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length] as [number, number];

test("[R24] the envelope follows the L-shaped outline and is drawn on the map", async ({ page }) => {
  await open(page);
  const f = PLOTS.sukhumvit_p333_L;
  const before = await clipAround(page, centroid(f.ring));
  await setPlot(page, f.ring);
  await settled(page);
  const s = await state(page);
  expect(s.envelope.floors.length).toBeGreaterThan(0);
  // Concave plot → the footprint keeps the notch (≥ 6 vertices), not a hull or a box.
  expect(s.envelope.footprint.flat().length).toBeGreaterThanOrEqual(6);
  await page.waitForTimeout(500);
  const after = await clipAround(page, centroid(f.ring));
  expect(Buffer.compare(before, after)).not.toBe(0);
  await expect(page.getByTestId("envelope-stats")).toContainText(/\d/);
});

test("[R26] at least two designs, each selectable, with its own checklist", async ({ page }) => {
  await open(page);
  const f = PLOTS.sukhumvit_p331_rect;
  await setPlot(page, f.ring);
  await settled(page);
  const s = await state(page);
  expect(s.designs.length).toBeGreaterThanOrEqual(2);
  const shots: Buffer[] = [];
  for (const d of s.designs.slice(0, 2)) {
    await page.getByTestId(`design-tab-${d.id}`).click();
    await expect(page.getByTestId(`checklist-${d.id}`)).toBeVisible();
    await expect(page.getByTestId(`check-${d.id}-far`)).toBeVisible();
    await page.waitForTimeout(400);
    shots.push(await clipAround(page, centroid(f.ring)));
  }
  expect(Buffer.compare(shots[0], shots[1])).not.toBe(0); // the 3D view changes with the selected design
  await expect(page.getByTestId("reconciliation")).toContainText(/\d/);
});

test("[R32] plot, road width, type and plan changes recompute without reload; p95 < 300 ms", async ({ page }) => {
  await open(page);
  const f = PLOTS.pointC_sq30; // wholly in พ.3-33 (2556) and พ.5-42 (draft), see SOURCES.md
  await setPlot(page, f.ring);
  await settled(page);
  await page.evaluate(() => { (window as any).__noReload = 1; });
  const sig = async () => { const s = await state(page); return JSON.stringify([s.ctx, s.rules, s.envelope, s.designs]); };
  let navs = 0;
  page.on("framenavigated", (fr) => { if (fr === page.mainFrame()) navs++; });
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const prev = await sig();
    if (i % 4 === 0) {
      const ring = f.ring.map((p, k) => (k === 2 ? [p[0] + 0.00002 * ((i % 8) ? -1 : 1), p[1]] : p)) as [number, number][];
      await setPlot(page, ring);
    } else if (i % 4 === 1) {
      await page.getByTestId("type-select").selectOption(i % 8 === 1 ? "office" : "condo");
    } else if (i % 4 === 2) {
      await page.getByTestId("road-width-input").fill(String(20 + (i % 5)));
      await page.getByTestId("road-width-input").press("Enter");
    } else {
      await page.getByTestId("plan-select").selectOption(i % 8 === 3 ? "draft" : "2556");
    }
    await expect.poll(sig, { timeout: 3_000 }).not.toBe(prev);
    expect((await state(page)).envelope, `step ${i}`).not.toBeNull();
    const t = (await state(page)).lastUpdateMs;
    expect(typeof t).toBe("number");
    times.push(t);
  }
  times.sort((a, b) => a - b);
  expect(times[Math.ceil(0.95 * times.length) - 1]).toBeLessThan(300);
  expect(await page.evaluate(() => (window as any).__noReload)).toBe(1);
  expect(navs).toBe(0);
});

test("[R33] the address bar shows no coordinates; the share link (opaque #s= token) reproduces plot, road width, type and plan", async ({ page, context }) => {
  await open(page);
  const f = PLOTS.sukhumvit_p333_L;
  await setPlot(page, f.ring);
  await settled(page);
  await page.getByTestId("type-select").selectOption("office");
  await page.getByTestId("road-width-input").fill("20");
  await page.getByTestId("road-width-input").press("Enter");
  await expect.poll(async () => (await state(page)).ctx.roadRowM).toBe(20);
  const a = await state(page);
  // Candidate decision D-13: no raw coordinates in the address bar, ever.
  const COORD = /\d{2,3}\.\d{4,}/;
  expect(page.url(), "address bar").not.toMatch(COORD);
  expect(new URL(page.url()).searchParams.has("p"), "no p= query").toBe(false);
  await page.getByTestId("share-button").click();
  const link = await page.getByTestId("share-link").evaluate((el: any) => (el.value ?? el.textContent ?? "").trim());
  expect(link, "share link uses a fragment token").toMatch(/#s=[A-Za-z0-9_-]{8,}/);
  expect(link, "share link hides coordinates").not.toMatch(COORD);
  const p2 = await context.newPage();
  await open(p2, link.replace(/^https?:\/\/[^/]+/, ""));
  await settled(p2);
  const b = await state(p2);
  expect(b.plot.length).toBe(a.plot.length);
  a.plot.forEach((p: [number, number], i: number) => expect(metres(p, b.plot[i])).toBeLessThan(0.05));
  expect(b.ctx.type).toBe("office");
  expect(b.ctx.roadRowM).toBe(20);
  expect(b.ctx.plan).toBe(a.ctx.plan);
  expect(b.ctx.roadEdge).toBe(a.ctx.roadEdge);
  expect(p2.url(), "opened link: address bar clean after load").not.toMatch(COORD);
});

test("[R36] no console errors, failed requests or leaked keys through a full session", async ({ page }) => {
  const problems: string[] = [];
  const bodies: Promise<string>[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e}`));
  // A tile the map cancels itself (net::ERR_ABORTED) is not a failure.
  page.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
    const ct = r.headers()["content-type"] || "";
    if (/javascript|html|json/.test(ct) && !/geojson|buildings|zones|roads/.test(r.url())) bodies.push(r.text().catch(() => ""));
  });
  await open(page);
  await expect(page.getByTestId("map")).toBeVisible();
  for (const k of ["sukhumvit_p331_rect", "sukhumvit_p333_L", "adv_bowtie", "pointC_sq30"]) { await setPlot(page, PLOTS[k].ring); await page.waitForTimeout(300); }
  await page.getByTestId("type-select").selectOption("office");
  await page.getByTestId("plan-select").selectOption("draft");
  await page.waitForTimeout(1000);
  const text = (await Promise.all(bodies)).join("\n");
  const leaks = text.match(/sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|pk\.eyJ[0-9A-Za-z._-]{20,}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY/g) ?? [];
  expect(leaks).toEqual([]);
  expect(problems).toEqual([]);
});

test("[R37] three preset plots load in one click, in the zone, one of them irregular", async ({ page }) => {
  await open(page);
  let irregular = false;
  for (const n of [1, 2, 3]) {
    await page.getByTestId(`preset-${n}`).click();
    await settled(page);
    await expect(page.getByTestId("zone-code")).toContainText(/พ\.3-\d+/);
    const p: [number, number][] = (await state(page)).ctx.plot;
    const rightAngles = p.every((a, i) => {
      const b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
      return Math.abs(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)) < 0.05;
    });
    if (p.length !== 4 || !rightAngles) irregular = true;
  }
  expect(irregular).toBe(true);
});
