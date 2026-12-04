// B25 (DECISIONS D-B25): the designs that are a regulatory choice: "Mid-rise, below 23 m", "Under the EIA line", and
// "Podium + tower", from generateDesigns(ctx, env, { all: true }). Sites are the app's three examples as the app builds
// them (local metres from getState().ctx), plus a 30 m square on a 12 m soi where the MR33 ข้อ 2 gate passes.
import { describe, expect, test } from "vitest";
import * as c from "./index";

type Ctx = c.SiteContext;
const base = { plan: "2556" as const, floorToFloorM: undefined };
/** Preset 1: the corner L plot on Sukhumvit Road (ROW 31 m), พ.3-33, 2 m from the On Nut platform. */
const L_PLOT: Ctx = {
  ...base, type: "condo", zoneCode: "พ.3-33", roadEdge: 0, roadRowM: 31, stationDistanceM: 2.34,
  plot: [[26.932, -12.477], [9.701, 23.635], [-30.917, 4.241], [-22.307, -13.815], [-4.253, -5.197], [4.368, -23.253]],
};
/** Preset 2: the rectangle on Sukhumvit Road near Soi 79, พ.3-31. */
const RECT_SUK: Ctx = {
  ...base, type: "condo", zoneCode: "พ.3-31", roadEdge: 0, roadRowM: 31, stationDistanceM: 16.9,
  plot: [[-28.925, 8.364], [-11.693, -27.759], [28.925, -8.364], [11.693, 27.759]],
};
/** Preset 3: the 30 m square on an 8 m soi: the high-rise gate fails (ROW < 10 m). */
const SQ_NARROW: Ctx = {
  ...base, type: "condo", zoneCode: "พ.3-33", roadEdge: 1, roadRowM: 8, stationDistanceM: 518.8,
  plot: [[-15.003, -15.013], [15.003, -15.013], [15.003, 15.013], [-15.003, 15.013]],
};
/** The same square on a 12 m soi: the gate passes (frontage 30 m ≥ 12 m, ROW ≥ 10 m). */
const SQ_SOI12: Ctx = { ...SQ_NARROW, roadRowM: 12 };

const SITES: [string, Ctx][] = [["L plot, Sukhumvit 31 m", L_PLOT], ["rectangle, Sukhumvit 31 m", RECT_SUK], ["30 m square, 8 m soi", SQ_NARROW], ["30 m square, 12 m soi", SQ_SOI12]];
const TYPES = ["condo", "office", "lowrise"] as const;

function run(ctx: Ctx) {
  const env = c.computeEnvelope(ctx);
  const designs = c.generateDesigns(ctx, env, { all: true });
  const checks = Object.fromEntries(designs.map((d) => [d.id, c.checkDesign(ctx, d)]));
  return { env, designs, checks, byId: Object.fromEntries(designs.map((d) => [d.id, d])) as Record<string, c.Design | undefined> };
}
const check = (cs: c.Check[], id: string) => cs.find((x) => x.id === id)!;
const ids = (ds: c.Design[]) => ds.map((d) => d.id);
const withoutNote = ({ note: _n, ...d }: c.Design) => d;

describe("which designs appear", () => {
  // Measured on this branch; each line follows from the rule in designs.ts (see the comments).
  const expected: Record<string, Record<(typeof TYPES)[number], string[]>> = {
    // Gate passes, slab a high-rise → mid-rise; condo needs an EIA → under-EIA design; office: never an under-EIA
    // design (ลำดับ 31 is residential); low-rise is already below 23 m → no mid-rise.
    "L plot, Sukhumvit 31 m": { condo: ["slab", "tower", "midrise", "no-eia", "podium"], office: ["slab", "tower", "midrise", "podium"], lowrise: ["slab", "tower", "no-eia", "podium"] },
    "rectangle, Sukhumvit 31 m": { condo: ["slab", "tower", "midrise", "no-eia", "podium"], office: ["slab", "tower", "midrise", "podium"], lowrise: ["slab", "tower", "no-eia", "podium"] },
    // Gate fails: every design is already below 23 m, so there is no mid-rise choice to make.
    "30 m square, 8 m soi": { condo: ["slab", "tower", "no-eia", "podium"], office: ["slab", "tower", "podium"], lowrise: ["slab", "tower", "no-eia", "podium"] },
    "30 m square, 12 m soi": { condo: ["slab", "tower", "midrise", "no-eia", "podium"], office: ["slab", "tower", "midrise", "podium"], lowrise: ["slab", "tower", "no-eia", "podium"] },
  };
  for (const [name, site] of SITES) for (const type of TYPES) {
    test(`${name}, ${type}`, () => {
      const { designs } = run({ ...site, type });
      expect(ids(designs)).toEqual(expected[name][type]);
      expect(new Set(ids(designs)).size).toBe(designs.length);
      expect(designs.length).toBeLessThanOrEqual(5);
    });
  }
});

describe("mid-rise, below 23 m (MR33 ข้อ 1)", () => {
  for (const [name, site] of SITES) for (const type of ["condo", "office"] as const) {
    test(`${name}, ${type}: below 23 m and 10,000 m²; the checklist shows the high-rise rules as not applying`, () => {
      const { designs, checks, byId } = run({ ...site, type });
      const mid = byId.midrise;
      if (!mid) {
        // Only when no other design is a high-rise.
        expect(designs.some(c.isHighRiseDesign), name).toBe(false);
        return;
      }
      expect(designs.some((d) => d.id !== "midrise" && c.isHighRiseDesign(d))).toBe(true);
      expect(mid.heightM).toBeLessThan(23);
      expect(mid.gfa).toBeLessThan(10_000);
      const cs = checks.midrise;
      expect(cs.filter((x) => x.pass === false)).toEqual([]);
      expect(check(cs, "highrise-gate").pass).toBe(true);
      expect(check(cs, "highrise-gate").label).toMatch(/does not apply/);
      // MR55 ข้อ 50 (3 m), not MR33 ข้อ 4 (6 m).
      expect(check(cs, "side-setback").required).toBe(3);
      expect(check(cs, "side-setback").source.article).toBe("ข้อ 50");
      expect(Number(check(cs, "road-setback").required)).toBeLessThan(6);
      // An office below 23 m and 10,000 m² needs no EIA (ลำดับ 27.3).
      if (type === "office") expect(check(cs, "eia").pass).toBe(true);
      // Its floors lie in the below-23 m envelope.
      const midEnv = c.computeEnvelope({ ...site, type }, { belowHighRise: true });
      expect(mid.floors.length).toBeLessThanOrEqual(midEnv.floors.length);
      expect(mid.note).toMatch(/below 23 m/);
    });
  }
});

describe("under the EIA line (EIA ลำดับ 31)", () => {
  for (const [name, site] of SITES) for (const type of ["condo", "lowrise"] as const) {
    test(`${name}, ${type}: under 80 units and 4,000 m², and its eia check passes`, () => {
      const { designs, checks, byId } = run({ ...site, type });
      const d = byId["no-eia"];
      expect(d, name).toBeDefined();
      expect(d!.units).toBeLessThan(c.EIA_UNITS);
      expect(d!.gfa).toBeLessThan(c.EIA_AREA_M2);
      expect(d!.units).toBe(c.designYield(d!.gfa, c.DEFAULT_ASSUMPTIONS).units);
      expect(check(checks["no-eia"], "eia").pass).toBe(true);
      expect(checks["no-eia"].filter((x) => x.pass === false)).toEqual([]);
      // Offered only because another design needs an EIA, and it beats every design already under the line.
      expect(designs.some((o) => check(checks[o.id], "eia").pass === "flag")).toBe(true);
      for (const o of designs) if (o.id !== "no-eia" && check(checks[o.id], "eia").pass === true) expect(d!.gfa).toBeGreaterThan(o.gfa);
      expect(d!.note).toMatch(new RegExp(`${d!.units} units at the current yield assumptions`));
    });
  }

  test("it moves with the yield assumptions: smaller units lower the floor area that stays under 80 units", () => {
    const small = run({ ...RECT_SUK, assumptions: { efficiency: 0.7, avgUnitM2: 25 } }).byId["no-eia"]!;
    // 80 units of 25 m² at 70% = 2,857 m² of GFA.
    expect(small.units).toBeLessThan(80);
    expect(small.gfa).toBeLessThan((80 * 25) / 0.7);
    const big = run({ ...RECT_SUK, assumptions: { efficiency: 0.7, avgUnitM2: 60 } }).byId["no-eia"]!;
    // 80 units of 60 m² would be 6,857 m²: the 4,000 m² line binds instead.
    expect(big.gfa).toBeLessThan(4_000);
    expect(big.gfa).toBeGreaterThan(small.gfa);
  });

  test("never for an office (the residential line does not apply)", () => {
    for (const [, site] of SITES) expect(run({ ...site, type: "office" }).byId["no-eia"]).toBeUndefined();
  });
});

describe("podium + tower", () => {
  for (const [name, site] of SITES) for (const type of TYPES) {
    test(`${name}, ${type}: floors 1..k on the slab plate (k ≤ 4), the tower plate above`, () => {
      const { byId } = run({ ...site, type });
      const p = byId.podium, slab = byId.slab!, tower = byId.tower!;
      if (!p) return;
      const k = p.floors.findIndex((f, i) => Math.abs(f.area - (slab.floors[i]?.area ?? -1)) > 1e-6);
      expect(k).toBeGreaterThanOrEqual(1);
      expect(k).toBeLessThanOrEqual(4);
      for (let i = 0; i < k; i++) expect(p.floors[i].area).toBeCloseTo(slab.floors[i].area, 6);
      for (let i = k; i < p.floors.length; i++) {
        const t = tower.floors[i];
        if (t) expect(p.floors[i].area).toBeCloseTo(t.area, 6);
      }
      expect(p.footprintArea).toBeCloseTo(slab.footprintArea, 6);
      const differs = (o: c.Design) => Math.abs(p.gfa - o.gfa) >= 0.05 * Math.max(p.gfa, o.gfa) || Math.abs(p.floors.length - o.floors.length) >= 2;
      expect(differs(slab) && differs(tower)).toBe(true);
    });
  }
});

describe("slab and tower are unchanged; no design repeats another", () => {
  test("the two-argument call is exactly as before B25 (two designs, no notes)", () => {
    for (const [, site] of SITES) for (const type of TYPES) {
      const ctx = { ...site, type };
      const env = c.computeEnvelope(ctx);
      const plain = c.generateDesigns(ctx, env);
      expect(ids(plain).every((id) => id === "slab" || id === "tower")).toBe(true);
      expect(plain.every((d) => d.note === undefined)).toBe(true);
      const all = c.generateDesigns(ctx, env, { all: true });
      expect(JSON.stringify(all.slice(0, plain.length).map(withoutNote))).toBe(JSON.stringify(plain));
      expect(all.every((d) => typeof d.note === "string" && d.note.length > 0)).toBe(true);
    }
  });

  test("slab and tower GFA and floors match main on the 40 × 60 m plot (values measured on main a79d474)", () => {
    const RECT: c.Ring = [[0, 0], [40, 0], [40, 60], [0, 60]];
    const k = (o: Partial<Ctx>): Ctx => ({ plot: RECT, roadEdge: 0, roadRowM: 10, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, floorToFloorM: 3.0, ...o });
    const cases: [Partial<Ctx>, [number, number], [number, number]][] = [
      [{ roadRowM: 10 }, [16058, 12], [16781, 31]],
      [{ roadRowM: 30 }, [16128, 12], [16798, 25]],
      [{ roadRowM: 8 }, [8399, 5], [5880, 7]],
      [{ type: "office", floorToFloorM: 3.6, roadRowM: 10 }, [15803, 12], [14518, 30]],
      [{ type: "lowrise", roadRowM: 16 }, [8400, 5], [5880, 7]],
    ];
    for (const [o, s, t] of cases) {
      const { byId } = run(k(o));
      expect([Math.round(byId.slab!.gfa), byId.slab!.floors.length], JSON.stringify(o)).toEqual(s);
      expect([Math.round(byId.tower!.gfa), byId.tower!.floors.length], JSON.stringify(o)).toEqual(t);
    }
  });

  test("no returned design has the same floors as another (within 1%)", () => {
    for (const [, site] of SITES) for (const type of TYPES) {
      const { designs } = run({ ...site, type });
      for (let i = 0; i < designs.length; i++) for (let j = i + 1; j < designs.length; j++) {
        const a = designs[i], b = designs[j];
        const same = a.floors.length === b.floors.length
          && a.floors.every((f, n) => Math.abs(f.area - b.floors[n].area) <= 0.01 * Math.max(f.area, b.floors[n].area));
        expect(same, `${a.id} vs ${b.id}`).toBe(false);
      }
    }
  });

  test("notes give the trade-off with numbers from the designs", () => {
    const { byId } = run(RECT_SUK);
    const diff = Math.round((byId.slab!.gfa - byId.midrise!.gfa) / 10) * 10;
    expect(byId.midrise!.note).toContain(`Gives up ${diff.toLocaleString("en-US")} m² against the slab`);
    expect(byId.midrise!.note).toContain(`${Math.floor(byId.midrise!.gfa).toLocaleString("en-US")} m² on ${byId.midrise!.floors.length} floors`);
  });
});

describe("computeEnvelope belowHighRise option", () => {
  test("omitted or false: byte-identical to the one-argument call", () => {
    for (const [, site] of SITES) for (const type of TYPES) {
      const ctx = { ...site, type };
      const a = JSON.stringify(c.computeEnvelope(ctx));
      expect(JSON.stringify(c.computeEnvelope(ctx, {}))).toBe(a);
      expect(JSON.stringify(c.computeEnvelope(ctx, { belowHighRise: false }))).toBe(a);
    }
  });
  test("true: every floor tops out below 23 m and the allowed GFA stays under 10,000 m²", () => {
    for (const [, site] of SITES) for (const type of ["condo", "office"] as const) {
      const env = c.computeEnvelope({ ...site, type }, { belowHighRise: true });
      expect(env.maxHeightM).toBeLessThan(23);
      expect(env.maxGfaM2).toBeLessThan(10_000);
    }
  });
});

// R32 with all five designs: timing asserted only in the quiet dedicated run (PERF=1, `npm run test:perf`), as in
// core.test.ts and robust.test.ts; otherwise the numbers are only printed.
const PERF = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF === "1";
describe("R32 timing with { all: true } (rules, envelope, five designs, checks)", () => {
  const CIRCLE200: c.Ring = Array.from({ length: 200 }, (_, i) => {
    const t = (2 * Math.PI * i) / 200;
    return [40 * Math.cos(t), 40 * Math.sin(t)] as [number, number];
  });
  const pipeline = (ctx: Ctx) => {
    c.listRules(ctx);
    const env = c.computeEnvelope(ctx);
    return c.generateDesigns(ctx, env, { all: true }).map((d) => c.checkDesign(ctx, d));
  };
  const time = (ctx: Ctx, runs: number) => {
    for (let i = 0; i < 3; i++) pipeline(ctx);
    const ms: number[] = [];
    for (let i = 0; i < runs; i++) { const t0 = performance.now(); pipeline(ctx); ms.push(performance.now() - t0); }
    ms.sort((a, b) => a - b);
    return { p95: ms[Math.ceil(0.95 * runs) - 1], max: ms[runs - 1], median: ms[Math.floor(runs / 2)] };
  };
  test("preset 1 (L plot, five designs): p95 < 150 ms", () => {
    expect(pipeline(L_PLOT).length).toBe(5);
    const t = time(L_PLOT, PERF ? 30 : 3);
    console.info(`all designs, L plot: median ${t.median.toFixed(1)} ms, p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(1)} ms`);
    if (PERF) expect(t.p95).toBeLessThan(150); else expect(Number.isFinite(t.p95)).toBe(true);
  }, 60_000);
  test("200-vertex plot: p95 < 300 ms", () => {
    const ctx: Ctx = { ...L_PLOT, plot: CIRCLE200, roadEdge: 0, roadRowM: 20 };
    const t = time(ctx, PERF ? 30 : 3);
    console.info(`all designs, 200-vertex plot (${pipeline(ctx).length} designs): median ${t.median.toFixed(1)} ms, p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(1)} ms`);
    if (PERF) expect(t.p95).toBeLessThan(300); else expect(Number.isFinite(t.p95)).toBe(true);
  }, 60_000);
});
