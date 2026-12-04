// D-B27: a draft polygon with no zone code (roads, water, planned roads) is not a second zone; D-11 holds for real zones.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import z2556 from "../../public/data/zones-2556.geojson?raw";
import zDraft from "../../public/data/zones-draft.geojson?raw";
import plotsRaw from "../../tests/fixtures/plots.json?raw";
import { loadZones } from "./data";
import { PRESETS } from "./presets";
import { lookupSite, siteFromCodes, UNNAMED_DRAFT } from "./site";

describe("siteFromCodes", () => {
  it("an unnamed polygon next to a real zone does not make the plot multi-zone", () => {
    expect(siteFromCodes(["พ.5-37", null])).toEqual({ kind: "one", code: "พ.5-37" });
    expect(siteFromCodes(["", "พ.5-37", undefined])).toEqual({ kind: "one", code: "พ.5-37" });
  });
  it("two real zones still count as crossing (D-11)", () => {
    expect(siteFromCodes(["พ.3-33", "ย.8-1", null])).toEqual({ kind: "multi", codes: ["พ.3-33", "ย.8-1"] });
  });
  it("only an unnamed polygon: named as such; nothing: outside", () => {
    expect(siteFromCodes([null])).toEqual({ kind: "one", code: UNNAMED_DRAFT });
    expect(siteFromCodes([])).toEqual({ kind: "outside" });
  });
});

describe("the example plots under both plans (baked zone files)", () => {
  beforeAll(async () => {
    const files: Record<string, string> = { "zones-2556.geojson": z2556, "zones-draft.geojson": zDraft };
    vi.stubGlobal("fetch", async (url: string) => {
      const body = files[String(url).split("/").pop()!];
      return { ok: !!body, status: body ? 200 : 404, json: async () => JSON.parse(body) };
    });
    await loadZones("2556");
    await loadZones("draft");
  });
  afterAll(() => vi.unstubAllGlobals());
  const plots = JSON.parse(plotsRaw) as Record<string, { zone2556?: string; zoneDraft?: string }>;

  for (const p of PRESETS) {
    it(`${p.id}: the fixture's one zone in each plan`, () => {
      const f = plots[p.id];
      expect(f?.zone2556 && f.zoneDraft).toBeTruthy();
      expect(lookupSite(p.ring, "2556")).toEqual({ kind: "one", code: f.zone2556 });
      expect(lookupSite(p.ring, "draft")).toEqual({ kind: "one", code: f.zoneDraft });
    });
  }
});
