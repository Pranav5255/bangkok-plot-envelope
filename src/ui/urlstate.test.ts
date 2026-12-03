import { describe, expect, it } from "vitest";
import { decode, encode, MAX_VERTICES, type UrlState } from "./urlstate";

const L: [number, number][] = [
  [100.5712345, 13.7123456], [100.5719876, 13.7123456], [100.5719876, 13.7129001],
  [100.5715432, 13.7129001], [100.5715432, 13.7133333], [100.5712345, 13.7133333],
];
const full: UrlState = { plot: L, edge: 2, width: 20, type: "office", plan: "draft", blank: [1, 3] };
const empty: UrlState = { plot: null, edge: null, width: null, type: null, plan: null, blank: null };

function tokenOf(o: unknown, version = 1): string {
  const json = new TextEncoder().encode(JSON.stringify(o));
  const b = new Uint8Array(json.length + 1);
  b[0] = version; b.set(json, 1);
  return "#s=" + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("urlstate", () => {
  it("round-trips plot, edge, width, type and plan", () => {
    const r = decode(encode(full));
    expect(r.plot).toHaveLength(L.length);
    r.plot!.forEach((p, i) => {
      expect(Math.abs(p[0] - L[i][0])).toBeLessThan(1e-7);
      expect(Math.abs(p[1] - L[i][1])).toBeLessThan(1e-7);
    });
    expect([r.edge, r.width, r.type, r.plan, r.blank]).toEqual([2, 20, "office", "draft", [1, 3]]);
  });

  it("blank-wall edges (D-A10): compact bw=\"1.3\", bad or out-of-range entries dropped, absent = null", () => {
    const ok = [1005000000, 137000000, 1000, 0, 0, 1000, -1000, 0];
    expect(decode(tokenOf({ p: ok, bw: "1.3" })).blank).toEqual([1, 3]);
    expect(decode(tokenOf({ p: ok, bw: "3.1.3.9" })).blank).toEqual([1, 3]);
    expect(decode(tokenOf({ p: ok, bw: "9" })).blank).toBeNull();
    expect(decode(tokenOf({ p: ok, bw: "1,3" })).blank).toBeNull();
    expect(decode(tokenOf({ p: ok, bw: [1, 3] })).blank).toBeNull();
    expect(decode(tokenOf({ p: ok })).blank).toBeNull();
    expect(decode(tokenOf({ bw: "1" })).blank).toBeNull(); // no plot, no edges
    expect(encode({ ...full, blank: [] })).toBe(encode({ ...full, blank: null }));
  });

  it("is an opaque fragment token with no readable coordinates", () => {
    const t = encode(full);
    expect(t).toMatch(/^#s=[A-Za-z0-9_-]{8,}$/);
    expect(t).not.toMatch(/\d{2,3}\.\d{4,}/);
  });

  it("garbage and truncated tokens give the empty state", () => {
    expect(decode("#s=!!!not-base64!!!")).toEqual(empty);
    expect(decode("#s=")).toEqual(empty);
    expect(decode("#s=AAAA")).toEqual(empty);
    const t = encode(full);
    expect(decode(t.slice(0, t.length - 15)).plot).toBeNull();
    expect(decode("#s=" + "A".repeat(5000))).toEqual(empty);
  });

  it("rejects too many vertices and out-of-range coordinates", () => {
    const many: number[] = [1005000000, 137000000];
    for (let i = 1; i < 500; i++) many.push(i % 2 ? 10 : -10, i % 3 ? 10 : -10);
    expect(MAX_VERTICES).toBeLessThan(500);
    expect(decode(tokenOf({ p: many, t: "condo" }))).toMatchObject({ plot: null, type: "condo" });
    const far = [1200000000, 137000000, 100, 0, 0, 100];
    expect(decode(tokenOf({ p: far })).plot).toBeNull();
    const lat = [1005000000, 300000000, 100, 0, 0, 100];
    expect(decode(tokenOf({ p: lat })).plot).toBeNull();
  });

  it("drops a bad field on its own", () => {
    const ok = [1005000000, 137000000, 1000, 0, 0, 1000];
    const r = decode(tokenOf({ p: ok, e: 99, w: -5, t: "castle", n: "2556" }));
    expect(r.plot).toHaveLength(3);
    expect([r.edge, r.width, r.type, r.plan]).toEqual([null, null, null, "2556"]);
    expect(decode(tokenOf({ p: ok }, 9))).toEqual(empty);
  });

  it("still reads the legacy ?p= query", () => {
    const r = decode("", "?p=100.5712345,13.7123456;100.5719876,13.7123456;100.5719876,13.7129001&e=1&w=20&t=condo&plan=2556");
    expect(r.plot).toHaveLength(3);
    expect([r.edge, r.width, r.type, r.plan]).toEqual([1, 20, "condo", "2556"]);
    expect(decode("", "?p=junk")).toEqual(empty);
  });
});
