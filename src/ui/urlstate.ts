// Shareable URL state (R33, D-15). The query is untrusted input: each value is checked on its own and dropped if bad.
import type { BuildingType, Plan } from "../core";
import type { LngLat } from "./data";

export interface UrlState {
  plot: LngLat[] | null;
  edge: number | null; // ctx.plot edge index, only when the user picked it
  width: number | null; // typed right-of-way, only when overridden
  type: BuildingType | null;
  plan: Plan | null;
}

const TYPES: readonly BuildingType[] = ["condo", "office", "lowrise"];
const PLANS: readonly Plan[] = ["2556", "draft"];
export const MAX_VERTICES = 200;

/** `?p=lng,lat;lng,lat…&e=0&w=20&t=office&plan=2556`. Coordinates at 7 decimals (about 1 cm). */
export function encode(st: UrlState): string {
  const parts: string[] = [];
  if (st.plot && st.plot.length) parts.push("p=" + st.plot.map((q) => `${q[0].toFixed(7)},${q[1].toFixed(7)}`).join(";"));
  if (st.edge != null) parts.push(`e=${st.edge}`);
  if (st.width != null) parts.push(`w=${st.width}`);
  if (st.type) parts.push(`t=${st.type}`);
  if (st.plan) parts.push(`plan=${st.plan}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

function decodePlot(raw: string | null): LngLat[] | null {
  if (!raw) return null;
  const pts = raw.split(";");
  if (pts.length < 3 || pts.length > MAX_VERTICES) return null;
  const ring: LngLat[] = [];
  for (const s of pts) {
    const xy = s.split(",");
    if (xy.length !== 2 || xy[0].trim() === "" || xy[1].trim() === "") return null;
    const lng = Number(xy[0]), lat = Number(xy[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    if (lng < 90 || lng > 110 || lat < 0 || lat > 25) return null;
    ring.push([lng, lat]);
  }
  return ring;
}

/** Parses `location.search`. Never throws; a bad value becomes null and the rest still loads. */
export function decode(search: string): UrlState {
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { q = new URLSearchParams(); }
  const plot = decodePlot(q.get("p"));
  const t = q.get("t"), plan = q.get("plan");
  const type = TYPES.find((x) => x === t) ?? null;
  const pl = PLANS.find((x) => x === plan) ?? null;
  const wRaw = q.get("w");
  const w = wRaw != null && wRaw.trim() !== "" ? Number(wRaw) : NaN;
  const eRaw = q.get("e");
  const e = eRaw != null && eRaw.trim() !== "" ? Number(eRaw) : NaN;
  return {
    plot,
    edge: plot && Number.isInteger(e) && e >= 0 && e < plot.length ? e : null,
    width: Number.isFinite(w) && w > 0 ? w : null,
    type,
    plan: pl,
  };
}
