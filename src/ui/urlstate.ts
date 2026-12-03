// Shareable URL state (R33, D-13, D-15). The fragment is untrusted input: each value is checked on its own and dropped if bad.
import type { BuildingType, Plan } from "../core";
import type { LngLat } from "./data";

export interface UrlState {
  plot: LngLat[] | null;
  edge: number | null; // ctx.plot edge index, only when the user picked it
  width: number | null; // typed right-of-way, only when overridden
  type: BuildingType | null;
  plan: Plan | null;
  blank: number[] | null; // ctx.plot edges marked as blank side walls (D-A10), only when any is set
}

const TYPES: readonly BuildingType[] = ["condo", "office", "lowrise"];
const PLANS: readonly Plan[] = ["2556", "draft"];
export const MAX_VERTICES = 200;

const VERSION = 1;
const SCALE = 1e7;

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(tok: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(tok)) return null;
  try {
    const bin = atob(tok.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch { return null; }
}

/**
 * `#s=<base64url>`: one version byte, then JSON `{p:[lon0,lat0,dlon,dlat,…],e,w,t,n,bw}`; bw = blank-wall edges as
 * "1.3" (D-A10). A token without bw (older links) opens with no blank wall.
 * The plot is integers in 1e-7 degrees (about 1 cm): the first vertex absolute, each later one a delta.
 * The token hides the plot from a casual reader; it is not encryption (D-13).
 */
export function encode(st: UrlState): string {
  const o: Record<string, unknown> = {};
  if (st.plot && st.plot.length) {
    const flat: number[] = [];
    let px = 0, py = 0;
    for (const q of st.plot) {
      const x = Math.round(q[0] * SCALE), y = Math.round(q[1] * SCALE);
      flat.push(x - px, y - py);
      px = x; py = y;
    }
    o.p = flat;
  }
  if (st.edge != null) o.e = st.edge;
  if (st.width != null) o.w = st.width;
  if (st.type) o.t = st.type;
  if (st.plan) o.n = st.plan;
  if (st.blank && st.blank.length) o.bw = st.blank.join(".");
  const json = new TextEncoder().encode(JSON.stringify(o));
  const bytes = new Uint8Array(json.length + 1);
  bytes[0] = VERSION;
  bytes.set(json, 1);
  return `#s=${b64urlEncode(bytes)}`;
}

function decodePlotInts(raw: unknown): LngLat[] | null {
  if (!Array.isArray(raw) || raw.length % 2 !== 0) return null;
  const n = raw.length / 2;
  if (n < 3 || n > MAX_VERTICES) return null;
  const ring: LngLat[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    const dx = raw[2 * i], dy = raw[2 * i + 1];
    if (typeof dx !== "number" || typeof dy !== "number" || !Number.isInteger(dx) || !Number.isInteger(dy)) return null;
    x += dx; y += dy;
    const lng = x / SCALE, lat = y / SCALE;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < 90 || lng > 110 || lat < 0 || lat > 25) return null;
    ring.push([lng, lat]);
  }
  return ring;
}

/** "1.3" → [1, 3]: distinct edge indices < n, ascending; anything else → null (D-A10). */
function decodeBlank(raw: unknown, n: number): number[] | null {
  if (typeof raw !== "string" || !/^\d{1,3}(\.\d{1,3}){0,199}$/.test(raw)) return null;
  const out = [...new Set(raw.split(".").map(Number))].filter((e) => e < n).sort((a, b) => a - b);
  return out.length ? out : null;
}

const NONE: UrlState = { plot: null, edge: null, width: null, type: null, plan: null, blank: null };

function decodeToken(tok: string): UrlState {
  const none: UrlState = { ...NONE };
  try {
    const bytes = b64urlDecode(tok);
    if (!bytes || bytes.length < 2 || bytes[0] !== VERSION) return none;
    const o: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(1)));
    if (!o || typeof o !== "object" || Array.isArray(o)) return none;
    const r = o as Record<string, unknown>;
    const plot = decodePlotInts(r.p);
    const e = r.e, w = r.w;
    return {
      plot,
      edge: plot && typeof e === "number" && Number.isInteger(e) && e >= 0 && e < plot.length ? e : null,
      width: typeof w === "number" && Number.isFinite(w) && w > 0 ? w : null,
      type: TYPES.find((x) => x === r.t) ?? null,
      plan: PLANS.find((x) => x === r.n) ?? null,
      blank: plot ? decodeBlank(r.bw, plot.length) : null,
    };
  } catch { return none; }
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

/** Legacy `?p=lng,lat;…&e=&w=&t=&plan=` query: read on load only, never written. */
function decodeLegacy(search: string): UrlState {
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
    blank: plot ? decodeBlank(q.get("bw"), plot.length) : null,
  };
}

/** Reads `#s=…` from the hash, else the legacy query. Never throws; a bad field is dropped alone. */
export function decode(hash: string, search = ""): UrlState {
  try {
    if (hash.startsWith("#s=")) return decodeToken(hash.slice(3));
    return search ? decodeLegacy(search) : { ...NONE };
  } catch {
    return { ...NONE };
  }
}
