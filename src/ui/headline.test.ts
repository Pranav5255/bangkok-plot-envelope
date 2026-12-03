import { describe, expect, it } from "vitest";
import type { Check, Design, Envelope, ZoneRules } from "../core";
import { EMPTY_TEXT, formatHeadline } from "./headline";

const zone = { zone: "พ.3", far: 7, osrPct: 5, permeablePctOfOpen: 50, nameTh: "x", nameEn: "High-density residential", colour: "#000" } as ZoneRules;
const env = { footprint: [], floors: [{}, {}, {}], maxHeightM: 12.34, maxGfaM2: 12345.6, geomGfaM2: 1, binding: [] } as unknown as Envelope;
const d = (id: string) => ({ id }) as Design;
const c = (pass: boolean | "flag") => ({ pass }) as Check;
const base = { hasPlot: true, zoneCode: "พ.3-33", zone, envelope: env, designs: [d("a"), d("b")], checks: { a: [c(true)], b: [c(true), c(true)] }, designsNote: null, reason: null };

describe("formatHeadline (D-B13)", () => {
  it("normal case restates the core numbers", () => {
    const r = formatHeadline(base);
    expect(r.kind).toBe("ready");
    if (r.kind === "ready") {
      expect(r.zoneLine).toBe("พ.3-33 · High-density residential");
      expect(r.rows.map((x) => x.v)).toEqual(["12,346 m²", "7", "12.3 m · 3 floors"]);
      expect(r.designs).toBe("2 of 2 designs pass all checks");
    }
  });
  it("unavailable envelope shows the reason and no numbers", () => {
    expect(formatHeadline({ ...base, envelope: null, reason: "outside" })).toEqual({ kind: "unavailable", text: "outside" });
    expect(formatHeadline({ ...base, hasPlot: false })).toEqual({ kind: "empty", text: EMPTY_TEXT });
  });
  it("zero designs pass", () => {
    const r = formatHeadline({ ...base, checks: { a: [c(false)], b: [c(false), c("flag")] } });
    expect(r.kind === "ready" && r.designs).toBe("0 of 2 designs pass all checks (1 with a flag to review)");
  });
  it("a flag alone is not a failure", () => {
    const r = formatHeadline({ ...base, checks: { a: [c(true), c("flag")], b: [c(true)] } });
    expect(r.kind === "ready" && r.designs).toBe("2 of 2 designs pass all checks (1 with a flag to review)");
  });
});
