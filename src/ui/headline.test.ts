import { describe, expect, it } from "vitest";
import type { Check, Design, Envelope, ZoneRules } from "../core";
import { EMPTY_TEXT, formatHeadline, type Headline } from "./headline";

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

describe("plain-English sentence and verdict (D-B20)", () => {
  const e46 = { ...env, floors: new Array(46).fill({}), maxHeightM: 138, maxGfaM2: 9806 } as unknown as Envelope;
  const du = (id: string, units: number) => ({ id, units }) as Design;
  const lab = (label: string, pass: boolean | "flag") => ({ label, pass }) as Check;
  const ready = (r: Headline) => { if (r.kind !== "ready") throw new Error(r.kind); return r; };
  const withUnits = { ...base, envelope: e46, type: "condo" as const, designs: [du("a", 191), du("b", 153)] };

  it("condo: floors, height, rounded area and rounded units", () => {
    expect(ready(formatHeadline(withUnits)).sentence).toBe(
      "You can build up to 46 floors (138 m) and about 9,800 m² of floor area — roughly 190 condo units with the default assumptions.");
  });
  it("office: floor area only, no units", () => {
    expect(ready(formatHeadline({ ...withUnits, type: "office" })).sentence).toBe("You can build up to 46 floors (138 m) and about 9,800 m² of office floor area.");
  });
  it("lowrise: units (a block, not houses; D-B27) only when the yield gives them", () => {
    expect(ready(formatHeadline({ ...withUnits, type: "lowrise", designs: [du("a", 7)] })).sentence).toContain("roughly 7 units with");
    expect(ready(formatHeadline({ ...withUnits, type: "lowrise", designs: [du("a", 0)] })).sentence).toBe("You can build up to 46 floors (138 m) and about 9,800 m² of floor area.");
  });
  it("unavailable envelope keeps the reason and has no sentence", () => {
    expect(formatHeadline({ ...withUnits, envelope: null, reason: "road needed" })).toEqual({ kind: "unavailable", text: "road needed" });
  });
  it("verdict: 2, 1 and 0 designs pass", () => {
    const v = (checks: Record<string, Check[]>) => ready(formatHeadline({ ...base, checks })).verdict;
    expect(v({ a: [c(true)], b: [c(true)] })).toBe("Both designs pass.");
    expect(v({ a: [c(true)], b: [lab("Height", false)] })).toBe("1 of 2 designs passes.");
    expect(v({ a: [lab("Height", false)], b: [lab("Height", false), lab("Parking", false)] })).toBe("No design passes: Height.");
  });
  it("verdict: one flag is named, several are listed", () => {
    const v = (checks: Record<string, Check[]>) => ready(formatHeadline({ ...base, checks }));
    expect(v({ a: [lab("EIA threshold", "flag")], b: [lab("EIA threshold", "flag")] }).verdict).toBe("Both designs pass. 1 item to check: EIA threshold");
    const many = v({ a: [lab("EIA threshold", "flag")], b: [lab("Fire access", "flag")] });
    expect(many.verdict).toBe("Both designs pass. 2 items to check: EIA threshold; Fire access");
    expect(many.flags).toEqual(["EIA threshold", "Fire access"]);
  });
});

describe("more designs (D-B25)", () => {
  const ready = (r: Headline) => { if (r.kind !== "ready") throw new Error(r.kind); return r; };
  const dg = (id: string, gfa: number, units = 0) => ({ id, gfa, units }) as Design;
  const ok = [c(true)];
  it("counts every design and names the regulation designs with what they give up against the slab", () => {
    const designs = [dg("slab", 12025), dg("tower", 12487), dg("midrise", 8827, 176), dg("no-eia", 3999.6, 79)];
    const checks = { slab: ok, tower: ok, midrise: ok, "no-eia": ok };
    expect(ready(formatHeadline({ ...base, designs, checks })).verdict).toBe(
      "4 of 4 designs pass. A mid-rise below 23 m avoids the high-rise rules (−3,200 m²); keeping to 79 units avoids the EIA (−8,000 m²).");
  });
  it("a regulation design that fails is not offered as a way out; two designs read as before", () => {
    const designs = [dg("slab", 9000), dg("tower", 9000), dg("midrise", 5000)];
    expect(ready(formatHeadline({ ...base, designs, checks: { slab: ok, tower: ok, midrise: [c(false)] } })).verdict).toBe("2 of 3 designs pass.");
    expect(ready(formatHeadline({ ...base, checks: { a: ok, b: ok } })).verdict).toBe("Both designs pass.");
  });
});

describe("what-if view and edited assumptions (D-B27)", () => {
  const ready = (r: Headline) => { if (r.kind !== "ready") throw new Error(r.kind); return r; };
  const e46 = { ...env, floors: new Array(46).fill({}), maxHeightM: 138, maxGfaM2: 9806 } as unknown as Envelope;
  const withUnits = { ...base, envelope: e46, type: "condo" as const, designs: [{ id: "a", units: 191 } as Design] , checks: { a: [c(true)] } };
  it("a switched-off rule makes the card say it is not legal; none leaves it null", () => {
    expect(ready(formatHeadline(base)).whatIf).toBeNull();
    expect(ready(formatHeadline({ ...base, offRules: [] })).whatIf).toBeNull();
    expect(ready(formatHeadline({ ...base, offRules: ["road setback"] })).whatIf).toBe("What-if view: road setback switched off. Not a legal envelope.");
    expect(ready(formatHeadline({ ...base, offRules: ["road setback", "height plane"] })).whatIf)
      .toBe("What-if view: road setback and height plane switched off. Not a legal envelope.");
  });
  it("says 'your assumptions' with the values once they differ from the defaults", () => {
    expect(ready(formatHeadline({ ...withUnits, assumptions: { efficiencyPct: 70, avgUnitM2: 35 } })).sentence).toContain("with the default assumptions");
    expect(ready(formatHeadline({ ...withUnits, assumptions: { efficiencyPct: 90, avgUnitM2: 25 } })).sentence)
      .toBe("You can build up to 46 floors (138 m) and about 9,800 m² of floor area — roughly 190 condo units with your assumptions (90% sellable, 25 m² units).");
  });
  it("a max floor area just under the EIA line is floored", () => {
    expect(ready(formatHeadline({ ...base, envelope: { ...env, maxGfaM2: 3999.96 } as Envelope })).rows[0].v).toBe("3,999 m²");
  });
});
