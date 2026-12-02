// Shared e2e helpers. Everything goes through CONTRACT.md: data-testids and window.__app.
import { expect, type Page } from "@playwright/test";
import fs from "fs";

type LngLat = [number, number];
export interface Fixture { ring: LngLat[]; zone2556?: string; zoneDraft?: string; areaM2?: number; roadEdge?: number; road?: string; bmaRowM?: [number, number]; zones2556?: string[] }
export const PLOTS: Record<string, Fixture> = JSON.parse(fs.readFileSync(new URL("../fixtures/plots.json", import.meta.url), "utf8"));
export const ON_NUT: LngLat = [100.601, 13.70563]; // BTS On Nut node, brief/research/zoning.md:221

export async function open(page: Page, path = "/") {
  await page.goto(path);
  await page.waitForFunction(() => typeof (window as any).__app?.getState === "function", null, { timeout: 10_000 });
}
export async function setPlot(page: Page, ring: LngLat[]) {
  await page.evaluate(async (r) => { await (window as any).__app.setPlot(r); }, ring);
}
export async function state(page: Page): Promise<any> {
  return page.evaluate(() => JSON.parse(JSON.stringify((window as any).__app.getState())));
}
/** Waits until the app has computed for the current plot (envelope present). */
export async function settled(page: Page) {
  await expect.poll(async () => (await state(page)).envelope != null, { timeout: 5_000 }).toBe(true);
}
export function metres(a: LngLat, b: LngLat) {
  const k = Math.PI / 180, x = (b[0] - a[0]) * k * 6378137 * Math.cos(((a[1] + b[1]) / 2) * k), y = (b[1] - a[1]) * k * 6356752;
  return Math.hypot(x, y);
}
export const num = (s: string | null) => {
  const m = (s ?? "").replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};
export const ringAreaLocal = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
export const multiAreaLocal = (m: [number, number][][]) => m.reduce((s, r) => s + ringAreaLocal(r), 0);
