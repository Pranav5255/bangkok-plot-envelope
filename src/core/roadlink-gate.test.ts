// MR33 ข้อ 2 ¶1/¶2 road link in the high-rise gate (D-B14): not-connected fails it, unknown flags it, omitted is
// exactly the old behaviour.
import { describe, expect, it } from "vitest";
import { checkDesign, computeEnvelope, generateDesigns, highRiseGate, listRules, type LinkStatus, type SiteContext } from "./index";

const connected = (rowM: number): LinkStatus => ({ status: "connected", via: { name: "Main Rd", rowM }, reason: `joins Main Rd, ROW ${rowM} m` });
const notConnected: LinkStatus = { status: "not-connected", reason: "Soi A does not reach another public road with ROW ≥ 10 m in the road data" };
const unknown: LinkStatus = { status: "unknown", reason: "the width of Soi C (8 m, residential) is a class default, not a measurement; check it" };

// 40 × 50 m plot on a 12 m soi, พ.3-33 (FAR 7): 14,000 m² allowed, so the ≤ 30,000 m² tier (ROW ≥ 10 m).
const base: SiteContext = {
  plot: [[0, 0], [40, 0], [40, 50], [0, 50]], roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo",
  stationDistanceM: 300,
};

describe("highRiseGate with a road link", () => {
  it("omitted link: unchanged", () => {
    expect(highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000 })).toEqual(highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000, link: null }));
    expect(highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000 }).unverified).toBeUndefined();
  });
  it("connected names the road; not-connected fails with the reason; unknown is allowed but unverified", () => {
    const c = highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000, link: connected(30) });
    expect(c).toMatchObject({ allowed: true });
    expect(c.reason).toMatch(/joins Main Rd, ROW 30 m/);
    const n = highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000, link: notConnected });
    expect(n.allowed).toBe(false);
    expect(n.reason).toMatch(/does not run on at ≥ 10 m to another public road ≥ 10 m: Soi A does not reach/);
    const u = highRiseGate({ frontageM: 40, rowM: 12, gfaM2: 14_000, link: unknown });
    expect(u).toMatchObject({ allowed: true, unverified: true });
    expect(u.reason).toMatch(/not verified.*class default/);
  });
});

describe("computeEnvelope / checkDesign / listRules with ctx.frontageLink", () => {
  const legacy = computeEnvelope(base);
  it("the plot is a high-rise site without the link", () => {
    expect(legacy.maxHeightM).toBeGreaterThanOrEqual(23);
    expect(legacy.binding).not.toContain("highrise-gate");
  });

  it("connected or unknown at the tier used: the same envelope as without the link", () => {
    expect(computeEnvelope({ ...base, frontageLink: { row10: connected(30), row18: notConnected } })).toEqual(legacy);
    expect(computeEnvelope({ ...base, frontageLink: { row10: unknown, row18: unknown } })).toEqual(legacy);
  });

  it("not-connected: the envelope falls back as for any gate failure (CONTRACT: top < 23 m, < 10,000 m², binds)", () => {
    const env = computeEnvelope({ ...base, frontageLink: { row10: notConnected, row18: notConnected } });
    expect(env.maxHeightM).toBeLessThan(23);
    expect(env.binding).toContain("highrise-gate");
    expect(env.maxGfaM2).toBeLessThan(10_000);
    expect(env.floors.length).toBeGreaterThan(0);
  });

  it("malformed link objects are ignored", () => {
    const bad = { row10: { status: "maybe", reason: 3 }, row18: null } as unknown as SiteContext["frontageLink"];
    expect(computeEnvelope({ ...base, frontageLink: bad })).toEqual(legacy);
  });

  it("checklist: unknown is a flag, not-connected a fail, connected a pass that names the road", () => {
    const d = generateDesigns(base, legacy).find((x) => x.heightM >= 23);
    expect(d).toBeDefined();
    const gate = (link?: SiteContext["frontageLink"]) => checkDesign({ ...base, frontageLink: link }, d!).find((c) => c.id === "highrise-gate")!;
    expect(gate().pass).toBe(true);
    expect(gate({ row10: connected(30), row18: connected(30) })).toMatchObject({ pass: true });
    expect(gate({ row10: connected(30), row18: connected(30) }).label).toMatch(/joins Main Rd, ROW 30 m/);
    expect(gate({ row10: unknown, row18: unknown }).pass).toBe("flag");
    expect(gate({ row10: notConnected, row18: notConnected }).pass).toBe(false);
    expect(gate({ row10: notConnected, row18: notConnected }).source.article).toMatch(/ข้อ 2/);
  });

  it("rule list: the gate line states the link at the tier the plot uses", () => {
    const title = (link?: SiteContext["frontageLink"]) => listRules({ ...base, frontageLink: link }).find((r) => r.id === "highrise-gate")!.title;
    expect(title()).not.toMatch(/joins|runs on/);
    expect(title({ row10: connected(30), row18: notConnected })).toMatch(/joins Main Rd, ROW 30 m: allowed/);
    expect(title({ row10: notConnected, row18: notConnected })).toMatch(/not allowed/);
    expect(title({ row10: unknown, row18: unknown })).toMatch(/not verified.*allowed, check the road link/);
  });

  it("18 m tier: above 30,000 m² the row18 link decides; failing it holds the high-rise to 30,000 m²", () => {
    // 80 × 80 m on a 20 m road, พ.3-33: FAR 7 × 6,400 = 44,800 m² > 30,000 → needs the 18 m tier.
    const big: SiteContext = { ...base, plot: [[0, 0], [80, 0], [80, 80], [0, 80]], roadRowM: 20, stationDistanceM: 100 };
    const full = computeEnvelope({ ...big, frontageLink: { row10: connected(30), row18: connected(30) } });
    expect(full).toEqual(computeEnvelope(big));
    const held = computeEnvelope({ ...big, frontageLink: { row10: connected(12), row18: notConnected } });
    expect(held.maxHeightM).toBeGreaterThanOrEqual(23); // the ≤ 30,000 m² tier still passes
    expect(held.maxGfaM2).toBeLessThanOrEqual(30_000);
    expect(held.binding).toContain("highrise-gate");
    expect(full.maxGfaM2).toBeGreaterThan(30_000);
  });
});
