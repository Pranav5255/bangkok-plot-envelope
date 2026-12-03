// MR33 ข้อ 2 road link (D-B14): synthetic road sets for each outcome, and the three presets on the baked data.
import { describe, expect, it } from "vitest";
import roadsRaw from "../../public/data/roads.geojson?raw";
import platformsRaw from "../../public/data/platforms.geojson?raw";
import { computeEnvelope, distanceToNearestM, highRiseGate, signedArea, toLocal, type Ring, type SiteContext } from "../core";
import { parseRoads, type BakeBox, type LngLat, type Road, type RowSource } from "./data";
import { findFrontage } from "./frontage";
import { PRESETS } from "./presets";
import { roadLink } from "./roadlink";
import { centroid } from "./site";

// Synthetic ways in metres east/north of a point in On Nut.
const O: LngLat = [100.6, 13.7];
const KX = 111_320 * Math.cos((O[1] * Math.PI) / 180), KY = 110_574;
const ll = ([x, y]: [number, number]): LngLat => [O[0] + x / KX, O[1] + y / KY];
let nextId = 0;
function way(
  pts: [number, number][], p: { name?: string | null; nameTh?: string | null; cls?: string; row: number | null; src: RowSource },
): Road {
  const coords = pts.map(ll);
  const xs = coords.map((c) => c[0]), ys = coords.map((c) => c[1]);
  return {
    id: nextId++,
    props: { name: p.name ?? null, name_th: p.nameTh ?? null, class: p.cls ?? "residential", row_m: p.row, row_source: p.src, osm_id: nextId, bma_name: null },
    coords, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    feature: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } },
  };
}

// A 12 m soi (registry width) in two ways, from (0,0) north to (0,300).
const soi = () => [
  way([[0, 0], [0, 150]], { name: "Soi A", row: 12, src: "bma" }),
  way([[0, 150], [0, 300]], { name: "Soi A", row: 12, src: "bma" }),
];

describe("roadLink: synthetic road sets", () => {
  it("connected: the soi joins a 30 m main road at its end", () => {
    const [a, b] = soi();
    const main = way([[-400, 300], [0, 300], [400, 300]], { name: "Main Rd", cls: "primary", row: 30, src: "bma" });
    const r = roadLink(a, [a, b, main], 10);
    expect(r.status).toBe("connected");
    expect(r.via).toEqual({ name: "Main Rd", rowM: 30 });
    expect(r.reason).toMatch(/joins Main Rd, ROW 30 m/);
  });

  it("not-connected: the only roads on are a measured 8 m soi and a 7 m lanes-based way", () => {
    const [a, b] = soi();
    const narrow = way([[0, 300], [200, 300]], { name: "Soi B", row: 8, src: "bma" });
    const lanes = way([[0, 300], [-200, 300]], { row: 7, src: "osm_lanes" });
    const r = roadLink(a, [a, b, narrow, lanes], 10);
    expect(r.status).toBe("not-connected");
    expect(r.via).toBeUndefined();
    expect(r.reason).toMatch(/does not reach another public road with ROW ≥ 10 m/);
  });

  it("unknown: the only road on is a class-default 8 m soi (its real width is not known)", () => {
    const [a, b] = soi();
    const guess = way([[0, 300], [200, 300]], { name: "Soi C", row: 8, src: "class_default" });
    const r = roadLink(a, [a, b, guess], 10);
    expect(r.status).toBe("unknown");
    expect(r.reason).toMatch(/Soi C.*class default/);
  });

  it("unknown: an unnamed class-default way leads to a 30 m road; a definite path elsewhere wins over it", () => {
    const [a, b] = soi();
    const link = way([[0, 300], [0, 400]], { row: 8, src: "class_default" });
    const main = way([[-400, 400], [0, 400], [400, 400]], { name: "Main Rd", cls: "primary", row: 30, src: "bma" });
    expect(roadLink(a, [a, b, link, main], 10).status).toBe("unknown");
    // A measured 12 m road from the other end of the soi to a 20 m road: a definite path, so connected.
    const other = way([[0, 0], [0, -200]], { name: "Soi D", row: 12, src: "bma" });
    const r = roadLink(a, [a, b, link, main, other], 10);
    expect(r.status).toBe("connected");
    expect(r.via?.name).toBe("Soi D");
  });

  it("unknown: the soi runs out of the baked data box; with no box given the data counts as complete", () => {
    const [a, b] = soi();
    const box: BakeBox = { name: "t", west: ll([-1000, -1000])[0], south: ll([-1000, -1000])[1], east: ll([1000, 200])[0], north: ll([1000, 200])[1] };
    const r = roadLink(a, [a, b], 10, null, [box]);
    expect(r.status).toBe("unknown");
    expect(r.reason).toMatch(/mapped area/);
    expect(roadLink(a, [a, b], 10).status).toBe("not-connected");
  });

  it("18 m tier: a 20 m road joining only a 16 m road is connected at 10 m but not at 18 m; a 25 m road fixes it", () => {
    const a = way([[0, 0], [0, 300]], { name: "Wide Soi", cls: "tertiary", row: 20, src: "bma" });
    const mid = way([[0, 300], [300, 300]], { name: "Road X", cls: "tertiary", row: 16, src: "bma" });
    expect(roadLink(a, [a, mid], 10)).toMatchObject({ status: "connected", via: { name: "Road X", rowM: 16 } });
    expect(roadLink(a, [a, mid], 18).status).toBe("not-connected");
    const wide = way([[0, 0], [-300, 0]], { name: "Road Y", cls: "secondary", row: 25, src: "bma" });
    expect(roadLink(a, [a, mid, wide], 18)).toMatchObject({ status: "connected", via: { name: "Road Y", rowM: 25 } });
  });

  it("the typed width replaces the frontage way's own; a frontage under the tier is not connected", () => {
    const a = way([[0, 0], [0, 300]], { name: "Soi E", row: 8, src: "class_default" });
    const main = way([[-400, 300], [0, 300], [400, 300]], { name: "Main Rd", cls: "primary", row: 30, src: "bma" });
    expect(roadLink(a, [a, main], 10).status).toBe("not-connected");
    expect(roadLink(a, [a, main], 10, 12).status).toBe("connected");
  });

  it("never walks through a motorway, and an unregistered service way is not a public road", () => {
    const [a, b] = soi();
    const mw = way([[0, 300], [500, 300]], { name: "Expressway", cls: "motorway", row: 40, src: "osm_lanes" });
    const svc = way([[0, 300], [-50, 300]], { name: "Car park", cls: "service", row: 6, src: "class_default" });
    expect(roadLink(a, [a, b, mw, svc], 10).status).toBe("not-connected");
  });

  it("unknown: the other road is wide only by its class default (16 m tertiary); a measured road elsewhere wins", () => {
    const [a, b] = soi();
    const guessed = way([[-400, 300], [0, 300], [400, 300]], { name: "Road G", cls: "tertiary", row: 16, src: "class_default" });
    const r = roadLink(a, [a, b, guessed], 10);
    expect(r.status).toBe("unknown");
    expect(r.via).toBeUndefined();
    expect(r.reason).toMatch(/Road G.*class default/);
    const measured = way([[0, 0], [300, 0]], { name: "Road M", cls: "tertiary", row: 14, src: "bma" });
    expect(roadLink(a, [a, b, guessed, measured], 10)).toMatchObject({ status: "connected", via: { name: "Road M", rowM: 14 } });
  });

  it("a class-default way of the same road is not walked as a definite width either", () => {
    const [a] = soi();
    const sameGuess = way([[0, 150], [0, 300]], { name: "Soi A", cls: "tertiary", row: 16, src: "class_default" });
    const main = way([[-400, 300], [0, 300], [400, 300]], { name: "Main Rd", cls: "primary", row: 30, src: "bma" });
    expect(roadLink(a, [a, sameGuess, main], 10).status).toBe("unknown");
  });

  it("unclear names: an English-only way meeting a Thai-only way may be one road, so the link is unknown, not connected", () => {
    const a = way([[0, 0], [0, 150]], { name: "Soi K", row: 12, src: "bma" });
    const th = way([[0, 150], [0, 300]], { nameTh: "ซอยเค", row: 12, src: "bma" });
    const r = roadLink(a, [a, th], 10);
    expect(r.status).toBe("unknown");
    expect(r.reason).toMatch(/ซอยเค may be Soi K under another name/);
    // It is also walked on as the same road: past it, a measured 30 m road with a comparable name is a definite join.
    const main = way([[-400, 300], [0, 300], [400, 300]], { name: "Main Rd", nameTh: "ถนนเมน", cls: "primary", row: 30, src: "bma" });
    expect(roadLink(a, [a, th, main], 10)).toMatchObject({ status: "connected", via: { name: "Main Rd" } });
    // A Thai name on both sides that differs is a different road.
    const both = way([[0, 0], [0, 150]], { name: "Soi K", nameTh: "ซอยเค", row: 12, src: "bma" });
    const other = way([[0, 150], [0, 300]], { nameTh: "ซอยแอล", row: 12, src: "bma" });
    expect(roadLink(both, [both, other], 10)).toMatchObject({ status: "connected", via: { name: "ซอยแอล" } });
  });

  it("an unnamed way counts as the road it is reached from, so it is walked, not taken as the other road", () => {
    const [a, b] = soi();
    const unnamed = way([[0, 300], [0, 450]], { row: 12, src: "bma" });
    expect(roadLink(a, [a, b, unnamed], 10).status).toBe("not-connected");
    const main = way([[-400, 450], [0, 450], [400, 450]], { name: "Main Rd", cls: "primary", row: 30, src: "bma" });
    expect(roadLink(a, [a, b, unnamed, main], 10)).toMatchObject({ status: "connected", via: { name: "Main Rd" } });
  });
});

// The three presets on the baked data: the link is computed as the app does, and no envelope changes.
describe("roadLink: presets on the baked roads", () => {
  const set = parseRoads(JSON.parse(roadsRaw));
  const platforms: Ring[] = [];
  for (const f of JSON.parse(platformsRaw).features as { geometry: { type: string; coordinates: unknown } }[]) {
    if (f.geometry.type === "Polygon") platforms.push((f.geometry.coordinates as LngLat[][])[0]);
    else if (f.geometry.type === "Point") platforms.push([f.geometry.coordinates as LngLat]);
  }
  const zone: Record<string, string> = { sukhumvit_p333_L: "พ.3-33", sukhumvit_p331_rect: "พ.3-31", pointC_sq30: "พ.3-33" };
  for (const p of PRESETS) {
    it(`${p.id}: omitted frontageLink and the computed one give the same envelope, for condo and office`, () => {
      const o = centroid(p.ring);
      let plot: Ring = p.ring.map((q) => toLocal(o, q));
      if (signedArea(plot) < 0) plot = plot.reverse();
      const m = findFrontage(plot, set.roads, o);
      expect(m).not.toBeNull();
      const link = { row10: roadLink(m!.road, set.roads, 10, null, set.boxes), row18: roadLink(m!.road, set.roads, 18, null, set.boxes) };
      const stationDistanceM = distanceToNearestM(plot, platforms.map((r) => r.map((q) => toLocal(o, q))));
      for (const type of ["condo", "office"] as const) {
        const ctx: SiteContext = {
          plot, roadEdge: m!.edge, roadRowM: m!.road.props.row_m!, zoneCode: zone[p.id], plan: "2556", type, stationDistanceM,
        };
        expect(computeEnvelope({ ...ctx, frontageLink: link })).toEqual(computeEnvelope(ctx));
      }
      // Sukhumvit (31 m) joins other roads at both tiers; the 8 m class-default soi is under 10 m itself.
      if (p.id === "pointC_sq30") expect(link.row10.status).toBe("not-connected");
      else expect([link.row10.status, link.row18.status]).toEqual(["connected", "connected"]);
    });
  }
});

// D-B14's real case: Soi Sawali (On Nut) is mapped with a class-default 8 m; even typed as 12 m it only meets roads
// measured narrower than 10 m, so the link is "not-connected" and a high-rise there fails the gate.
describe("roadLink: Soi Sawali on the baked roads", () => {
  const set = parseRoads(JSON.parse(roadsRaw));
  const sawali = set.roads.filter((r) => r.props.name === "Soi Sawali");
  it("typed 12 m: not connected at 10 m, and the gate fails with that reason", () => {
    expect(sawali.length).toBeGreaterThan(0);
    for (const r of sawali) {
      const link = roadLink(r, set.roads, 10, 12, set.boxes);
      expect(link.status).toBe("not-connected");
      const g = highRiseGate({ frontageM: 20, rowM: 12, gfaM2: 20_000, link });
      expect(g.allowed).toBe(false);
      expect(g.reason).toMatch(/does not run on at ≥ 10 m to another public road/);
      // Without the link the same site passes, as it did before D-B14.
      expect(highRiseGate({ frontageM: 20, rowM: 12, gfaM2: 20_000 }).allowed).toBe(true);
    }
  });
});
