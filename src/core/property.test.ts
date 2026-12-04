// Seeded property / fuzz suite over the core pipeline (A08, DECISIONS D-next): random convex and concave plots ×
// zones × building types × plans × road widths × station distances, run through
// computeEnvelope → generateDesigns → checkDesign. Untagged: the [Rnn] oracles stay the reference for the numbers;
// this file checks invariants that must hold on every input, not chosen values.
//   P1 (R23)       every envelope floor lies inside the plot (and inside the floor below), floor areas sum to geomGfaM2,
//                  floors obey the height plane at their top, and the allowed GFA never exceeds the floor area or FAR.
//   P2 (R28)       every design reconciles: GFA = Σ floor areas, FAR = GFA ÷ plot area, open space = plot − footprint,
//                  and every design floor lies inside the envelope floor at its level.
//   P3 (R27, R29)  no returned design has a failing check; when no design is returned the envelope names a binding rule.
//   P4             monotonic sanity where the rules guarantee it (see the comments on each sub-property).
//   P5 (D-B25)     with { all: true }: ids are unique, slab and tower are the two-argument call's designs, no design
//                  repeats another, the mid-rise is not a high-rise, the under-EIA design needs no EIA.
// P2 and P3 run on generateDesigns(ctx, env, { all: true }), so every id (slab, tower, midrise, no-eia, podium) is
// reconciled and checked; the mid-rise against its own below-23 m envelope (computeEnvelope belowHighRise).
// Fixed seeds (mulberry32), so a failure is reproducible; a failing case prints its seed and context.
import { describe, expect, test } from "vitest";
import * as c from "./index";
import { multiPaths, plotPaths, subtract, toMultiRing } from "./offset";

type Pt = [number, number];

/** mulberry32: a small, fast, well-mixed 32-bit PRNG. Same seed → same sequence. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const between = (r: Rng, lo: number, hi: number) => lo + r() * (hi - lo);
/** Log-uniform in [lo, hi]: small and large plots are equally likely. */
const logBetween = (r: Rng, lo: number, hi: number) => Math.exp(between(r, Math.log(lo), Math.log(hi)));

const CASES = 300;
const TOL = 1e-6;

const ROWS = [4, 6, 8, 10, 12, 16, 20, 30, 40] as const;
const STATIONS = [50, 300, 500, 501, 2000, null] as const;
const TYPES = ["condo", "office", "lowrise"] as const;
// Zones applicableRules / zoneRules support in each plan (zones.ts): พ.3-33 and ย.10 in the 2556 plan as the brief's
// own zone plus a low- and a mid-density one; the verified draft codes.
const ZONES: Record<c.Plan, string[]> = {
  "2556": ["พ.3-33", "ย.10-1", "ย.10-12", "ย.3-5", "พ.5-2", "พ.1-4"],
  draft: ["พ.5-42", "ย.15-6", "ย.8-3"],
};
const F2F = [undefined, undefined, undefined, 2.6, 3.0, 3.2, 3.6, 4.0] as const;

// --- Plot shapes, in local metres. Each is built at unit scale, then scaled to a target area. ---

const rect = (w: number, h: number): Ring => [[0, 0], [w, 0], [w, h], [0, h]];
type Ring = c.Ring;

function scaleTo(r: Ring, m2: number): Ring {
  const k = Math.sqrt(m2 / c.plotArea(r));
  return r.map(([x, y]) => [x * k, y * k] as Pt);
}

function lShape(r: Rng): Ring {
  const w = between(r, 0.5, 2), h = between(r, 0.5, 2), a = between(r, 0.2, 0.8) * w, b = between(r, 0.2, 0.8) * h;
  return [[0, 0], [w, 0], [w, b], [a, b], [a, h], [0, h]];
}
function uShape(r: Rng): Ring {
  const w = between(r, 0.8, 2), h = between(r, 0.5, 1.5);
  const nx0 = between(r, 0.15, 0.45) * w, nx1 = nx0 + between(r, 0.1, 0.4) * w, nd = between(r, 0.2, 0.8) * h;
  return [[0, 0], [w, 0], [w, h], [nx1, h], [nx1, h - nd], [nx0, h - nd], [nx0, h], [0, h]];
}
function tShape(r: Rng): Ring {
  const w = between(r, 0.8, 2), bar = between(r, 0.15, 0.5), stemW = between(r, 0.15, 0.6) * w, stemH = between(r, 0.3, 1.5);
  const x0 = between(r, 0.05, 0.95) * (w - stemW);
  return [[x0, 0], [x0 + stemW, 0], [x0 + stemW, stemH], [w, stemH], [w, stemH + bar], [0, stemH + bar], [0, stemH], [x0, stemH]];
}
/** Star-shaped around the origin: 5-12 vertices at sorted angles, radii 0.3-1 (concave when radii vary). */
function star(r: Rng): Ring {
  const n = 5 + Math.floor(r() * 8);
  const base = Array.from({ length: n }, (_, i) => ((i + between(r, -0.35, 0.35)) * 2 * Math.PI) / n);
  return base.map((t) => { const rad = between(r, 0.3, 1); return [rad * Math.cos(t), rad * Math.sin(t)] as Pt; });
}
/** Thin sliver 3-8 m wide: a strip, a parallelogram or a bent (L) strip; area follows from width × length. */
function sliver(r: Rng): Ring {
  const w = between(r, 3, 8), len = between(r, Math.max(12, 50 / w), 400);
  const kind = Math.floor(r() * 3);
  if (kind === 0) return rect(len, w);
  if (kind === 1) { const s = between(r, -0.5, 0.5) * w; return [[0, 0], [len, 0], [len + s, w], [s, w]]; }
  const leg = between(r, 10, 150);
  return [[0, 0], [len, 0], [len, w], [w, w], [w, w + leg], [0, w + leg]];
}

const SHAPES = ["rect", "L", "U", "T", "star", "sliver"] as const;
type ShapeKind = (typeof SHAPES)[number];

function shape(r: Rng, kind: ShapeKind): Ring {
  if (kind === "sliver") return sliver(r);
  const m2 = logBetween(r, 50, 20_000);
  if (kind === "rect") { const asp = logBetween(r, 0.2, 5); return scaleTo(rect(asp, 1), m2); }
  if (kind === "L") return scaleTo(lShape(r), m2);
  if (kind === "U") return scaleTo(uShape(r), m2);
  if (kind === "T") return scaleTo(tShape(r), m2);
  return scaleTo(star(r), m2);
}

/** Rotate by a random angle, shift a little, start the ring at a random vertex, and (one time in five) make it CW. */
function place(r: Rng, ring: Ring): Ring {
  const th = r() * 2 * Math.PI, cs = Math.cos(th), sn = Math.sin(th), dx = between(r, -50, 50), dy = between(r, -50, 50);
  let out = ring.map(([x, y]) => [x * cs - y * sn + dx, x * sn + y * cs + dy] as Pt);
  const k = Math.floor(r() * out.length);
  out = [...out.slice(k), ...out.slice(0, k)];
  if (r() < 0.2) out.reverse();
  return out;
}

const edgeLen = (p: Ring, i: number) => Math.hypot(p[(i + 1) % p.length][0] - p[i][0], p[(i + 1) % p.length][1] - p[i][1]);

interface Case { seed: number; shape: ShapeKind; ctx: c.SiteContext }

function makeCase(seed: number): Case {
  const r = mulberry32(seed);
  const kind = SHAPES[seed % SHAPES.length];
  const plot = place(r, shape(r, kind));
  const plan: c.Plan = r() < 0.75 ? "2556" : "draft";
  const ctx: c.SiteContext = {
    plot, roadEdge: Math.floor(r() * plot.length), roadRowM: pick(r, ROWS), zoneCode: pick(r, ZONES[plan]), plan,
    type: pick(r, TYPES), stationDistanceM: pick(r, STATIONS),
  };
  const f2f = pick(r, F2F);
  if (f2f !== undefined) ctx.floorToFloorM = f2f;
  // One case in eight switches some toggleable rules off: designs may then carry "flag" checks, never failures.
  if (r() < 0.125) ctx.disabledRules = c.TOGGLEABLE_RULES.filter(() => r() < 0.5);
  return { seed, shape: kind, ctx };
}

// --- Geometry helpers for the assertions (the same Clipper grid as the pipeline, so containment is exact). ---

/** Clipper's integer grid in metres (offset.ts SCALE = 1e7). */
const GRID_M = 1e-7;
const perimeter = (m: c.MultiRing) => m.reduce((s, ring) => s + ring.reduce((t, _, i) => t + edgeLen(ring, i), 0), 0);
const multiArea = (m: c.MultiRing) => m.reduce((s, ring) => s + c.plotArea(ring), 0);
/** Area of a minus b, m². */
const outside = (a: c.MultiRing, b: c.MultiRing) => multiArea(toMultiRing(subtract(multiPaths(a), multiPaths(b))));
const outsidePlot = (a: c.MultiRing, plot: Ring) => multiArea(toMultiRing(subtract(multiPaths(a), plotPaths(plot))));
const f2fOf = (ctx: c.SiteContext) => ctx.floorToFloorM ?? (ctx.type === "office" ? 3.6 : 3.0);

interface Run { env: c.Envelope; designs: c.Design[]; checks: c.Check[][] }
const memo = new Map<number, Run>();
function run(k: Case): Run {
  let hit = memo.get(k.seed);
  if (!hit) {
    const env = c.computeEnvelope(k.ctx);
    const designs = c.generateDesigns(k.ctx, env, { all: true });
    hit = { env, designs, checks: designs.map((d) => c.checkDesign(k.ctx, d)) };
    memo.set(k.seed, hit);
  }
  return hit;
}

const label = (k: Case, extra = "") => {
  const { plot, ...rest } = k.ctx;
  return `seed ${k.seed} (${k.shape}, ${plot.length} vertices, ${c.plotArea(plot).toFixed(1)} m²) ${JSON.stringify(rest)}${extra}`;
};

// --- The invariants, as functions, so the random cases and the named regressions share them. ---

function checkEnvelope(k: Case, env: c.Envelope): void {
  const { ctx } = k, plot = ctx.plot, n = plot.length, f2f = f2fOf(ctx);
  const zr = c.zoneRules(ctx.plan, ctx.zoneCode)!;
  const plotM2 = c.plotArea(plot);
  const at = label(k);
  let sum = 0;
  for (let i = 0; i < env.floors.length; i++) {
    const f = env.floors[i];
    expect(f.level, at).toBe(i + 1);
    expect(f.z, at).toBeCloseTo((f.level - 1) * f2f, 9);
    expect(Math.abs(f.area - multiArea(f.polygon)), `${at} floor ${f.level} area vs its polygon`).toBeLessThanOrEqual(TOL);
    expect(f.area, at).toBeGreaterThan(0.5);
    expect(outsidePlot(f.polygon, plot), `${at} floor ${f.level} outside the plot (m²)`).toBeLessThanOrEqual(TOL);
    // Nesting (each floor inside the one below) is exact up to Clipper's 1e-7 m grid: each subtraction rounds its new
    // corners to the grid, which can move an outline by ~1e-7 m, so the tolerance is that times the outline length.
    if (i > 0) {
      expect(outside(f.polygon, env.floors[i - 1].polygon), `${at} floor ${f.level} overhangs the floor below`)
        .toBeLessThanOrEqual(Math.max(TOL, GRID_M * perimeter(f.polygon)));
    }
    // MR55 ข้อ 44 at the floor's top, every vertex (the farthest-out points of a polygon are its vertices).
    if (!ctx.disabledRules?.includes("height-plane")) {
      const a = plot[ctx.roadEdge], b = plot[(ctx.roadEdge + 1) % n];
      for (const v of f.polygon.flat()) {
        expect(f.z + f2f, `${at} floor ${f.level} height plane`).toBeLessThanOrEqual(2 * (ctx.roadRowM + c.pointSegDist(v, a, b)) + TOL);
      }
    }
    sum += f.area;
  }
  // R23: the floors add up to the envelope's floor area.
  expect(Math.abs(sum - env.geomGfaM2), `${at} Σ floors vs geomGfaM2`).toBeLessThanOrEqual(TOL);
  expect(outsidePlot(env.footprint, plot), `${at} footprint outside the plot`).toBeLessThanOrEqual(TOL);
  if (env.floors.length) {
    expect(Math.abs(multiArea(env.footprint) - env.floors[0].area), at).toBeLessThanOrEqual(TOL);
    expect(env.maxHeightM, at).toBeCloseTo(env.floors[env.floors.length - 1].z + f2f, 9);
  } else {
    expect(env.maxGfaM2, at).toBe(0);
    expect(env.binding.length, `${at} empty envelope names no rule`).toBeGreaterThan(0);
  }
  expect(env.maxGfaM2, at).toBeGreaterThanOrEqual(0);
  expect(env.maxGfaM2, `${at} allowed GFA above the envelope's floor area`).toBeLessThanOrEqual(env.geomGfaM2 + TOL);
  expect(env.maxGfaM2, `${at} allowed GFA above FAR × plot`).toBeLessThanOrEqual(zr.far * plotM2 + TOL);
  for (const x of [env.maxGfaM2, env.geomGfaM2, env.maxHeightM]) expect(Number.isFinite(x), at).toBe(true);
}

const checkOf = (cs: c.Check[], id: string) => cs.find((x) => x.id === id);

/**
 * The envelope a design was cut from: a design marked fromEnvelope "below-high-rise" (the mid-rise, and the under-EIA
 * design when that plate held more) comes from the below-23 m classes (D-B25), held under 10,000 m²; every other
 * design from the envelope passed to generateDesigns.
 */
function envelopeOf(k: Case, env: c.Envelope, d: c.Design): c.Envelope {
  if (d.fromEnvelope !== "below-high-rise") return env;
  const mid = c.computeEnvelope(k.ctx, { belowHighRise: true });
  return { ...mid, maxGfaM2: Math.min(mid.maxGfaM2, 9_999) };
}

function checkReconciliation(k: Case, mainEnv: c.Envelope, d: c.Design, cs: c.Check[]): void {
  const { ctx } = k, plot = ctx.plot, plotM2 = c.plotArea(plot);
  const env = envelopeOf(k, mainEnv, d);
  const at = label(k, ` design ${d.id}`);
  expect(d.floors.length, at).toBeGreaterThan(0);
  let sum = 0;
  for (const f of d.floors) {
    expect(Math.abs(f.area - multiArea(f.polygon)), `${at} floor ${f.level} area vs its polygon`).toBeLessThanOrEqual(TOL);
    const ef = env.floors.find((e) => e.level === f.level);
    expect(ef, `${at} floor ${f.level} has no envelope floor`).toBeDefined();
    expect(f.z, at).toBeCloseTo(ef!.z, 9);
    expect(outside(f.polygon, ef!.polygon), `${at} floor ${f.level} outside the envelope (m²)`).toBeLessThanOrEqual(TOL);
    expect(outsidePlot(f.polygon, plot), `${at} floor ${f.level} outside the plot (m²)`).toBeLessThanOrEqual(TOL);
    sum += f.area;
  }
  // R28: GFA = Σ floor areas; FAR = GFA ÷ plot area; open space = plot area − footprint.
  expect(Math.abs(d.gfa - sum), `${at} GFA vs Σ floors`).toBeLessThanOrEqual(TOL);
  expect(Math.abs(d.footprintArea - d.floors[0].area), `${at} footprint vs floor 1`).toBeLessThanOrEqual(TOL);
  const far = checkOf(cs, "far")!, osr = checkOf(cs, "osr")!, bc = checkOf(cs, "open-space-bc")!;
  expect(Math.abs((far.actual as number) - d.gfa / plotM2), `${at} FAR`).toBeLessThanOrEqual(TOL);
  expect(Math.abs((osr.actual as number) - (plotM2 - d.footprintArea)), `${at} open space`).toBeLessThanOrEqual(TOL);
  expect(Math.abs((bc.actual as number) - (plotM2 - d.footprintArea)), `${at} BC open space`).toBeLessThanOrEqual(TOL);
  expect(d.gfa, `${at} GFA above the allowed GFA`).toBeLessThanOrEqual(env.maxGfaM2 + TOL);
  expect(d.heightM, at).toBeLessThanOrEqual(env.maxHeightM + 1e-9);
  expect(d.heightM, at).toBeCloseTo(d.floors[d.floors.length - 1].z + d.floors[d.floors.length - 1].h, 9);
}

/** Checks a design may "flag" without failing: EIA, an unmodelled size clause, or a rule the user switched off. */
function checkChecklist(k: Case, d: c.Design, cs: c.Check[]): void {
  const at = label(k, ` design ${d.id}`);
  expect(cs.length, `${at} empty checklist`).toBeGreaterThan(0);
  const failing = cs.filter((x) => x.pass === false).map((x) => `${x.id} (required ${String(x.required)}, actual ${String(x.actual)})`);
  expect(failing, `${at} returned with failing checks`).toEqual([]);
  const off = new Set(k.ctx.disabledRules ?? []);
  for (const x of cs) {
    if (x.pass !== "flag") continue;
    const ok = x.id === "eia" || x.id === "condo-tier" || x.id === "office-tier"
      || (x.id === "road-setback" && (off.has("road-setback") || off.has("highrise-setback")))
      || (x.id === "side-setback" && off.has("highrise-setback"))
      || (x.id === "height-plane" && off.has("height-plane"))
      || (x.id === "lowrise-height" && off.has("lowrise-height"));
    expect(ok, `${at} unexpected flag on ${x.id}`).toBe(true);
  }
  // D-B25: the designs that exist to stay under a line must stay under it.
  if (d.id === "no-eia") {
    expect(checkOf(cs, "eia")?.pass, `${at} no-eia needs an EIA`).toBe(true);
    expect(d.units, at).toBeLessThan(c.EIA_UNITS);
    expect(d.gfa, at).toBeLessThan(c.EIA_AREA_M2);
  }
  if (d.id === "midrise") {
    expect(d.fromEnvelope, at).toBe("below-high-rise");
    expect(c.isHighRiseDesign(d), `${at} mid-rise is a high-rise`).toBe(false);
    expect(checkOf(cs, "highrise-gate")?.label, at).toMatch(/does not apply/);
  }
}

const cases = Array.from({ length: CASES }, (_, i) => makeCase(1000 + i));

describe("core pipeline properties (seeded fuzz, 300 cases each)", () => {
  test("P1 (R23): envelope floors lie inside the plot and add up to the envelope GFA", () => {
    let floors = 0, empty = 0;
    for (const k of cases) {
      expect(c.validatePlot(k.ctx.plot).ok, label(k)).toBe(true);
      const { env } = run(k);
      checkEnvelope(k, env);
      floors += env.floors.length;
      if (!env.floors.length) empty++;
    }
    console.info(`P1: ${cases.length} cases, ${floors} envelope floors, ${empty} plots with nothing buildable`);
  }, 60_000);

  test("P2 (R28): every design reconciles (GFA = Σ floors, FAR, open space) and lies inside the envelope", () => {
    let designs = 0;
    for (const k of cases) {
      const { env, designs: ds, checks } = run(k);
      ds.forEach((d, i) => checkReconciliation(k, env, d, checks[i]));
      designs += ds.length;
    }
    console.info(`P2: ${cases.length} cases, ${designs} designs reconciled`);
    expect(designs).toBeGreaterThan(cases.length / 2);
  }, 60_000);

  test("P3 (R27, R29): no returned design fails its own checklist; no design ⇒ a binding rule is named", () => {
    let designs = 0, noFit = 0;
    for (const k of cases) {
      const { env, designs: ds, checks } = run(k);
      ds.forEach((d, i) => checkChecklist(k, d, checks[i]));
      designs += ds.length;
      if (f2fOf(k.ctx) < (k.ctx.type === "office" ? 3.0 : 2.6)) {
        expect(ds, `${label(k)} floors below MR55 ข้อ 22`).toEqual([]);
        expect(env.binding, label(k)).toContain("floor-height");
      }
      if (!ds.length) {
        noFit++;
        expect(env.binding.length, `${label(k)} no design and no binding rule`).toBeGreaterThan(0);
      }
    }
    console.info(`P3: ${cases.length} cases, ${designs} designs checked, ${noFit} reported as not fitting`);
  }, 60_000);

  test("P5 (D-B25): unique ids, slab and tower as in the two-argument call, no design repeats another", () => {
    const seen: Record<string, number> = {};
    for (const k of cases) {
      const { env, designs: ds } = run(k);
      const at = label(k);
      const idList = ds.map((d) => d.id);
      expect(new Set(idList).size, at).toBe(ds.length);
      const plain = c.generateDesigns(k.ctx, env);
      expect(JSON.stringify(ds.slice(0, plain.length).map(({ note: _n, ...d }) => d)), `${at} slab/tower moved`).toBe(JSON.stringify(plain));
      expect(idList.slice(0, plain.length), at).toEqual(plain.map((d) => d.id));
      for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
        const a = ds[i], b = ds[j];
        const same = a.floors.length === b.floors.length
          && a.floors.every((f, n) => Math.abs(f.area - b.floors[n].area) <= 0.01 * Math.max(f.area, b.floors[n].area));
        expect(same, `${at} ${a.id} repeats ${b.id}`).toBe(false);
      }
      for (const d of ds) { seen[d.id] = (seen[d.id] ?? 0) + 1; expect(d.note, `${at} ${d.id} note`).toBeTruthy(); }
    }
    console.info(`P5: designs by id ${JSON.stringify(seen)}`);
    // The new designs must actually occur in the random cases, or P2/P3 prove nothing about them.
    for (const id of ["midrise", "no-eia", "podium"]) expect(seen[id] ?? 0, id).toBeGreaterThan(10);
  }, 60_000);

  // P4a. A wider road. The law does NOT make every rule relax with the road: MR55 ข้อ 41 asks W/10 from the road
  // boundary for 10 ≤ W ≤ 20 and 2 m above 20, so the setback grows from 1 m (W = 10) to 2 m (W = 30), and a
  // mid- or low-rise on a shallow plot really loses floor area (seed 50003: a 4.6 m deep low-rise sliver drops from
  // 3,105 to 2,129 m²). So only two things are asserted, both guaranteed:
  //  (1) ROW 20 → 30, any plot and type: ข้อ 41 is 2 m at both, the ข้อ 44 plane 2(W + d) only rises, the MR33 ข้อ 2
  //      gate passes at both for ≥ 12 m frontage (and at 30 m for the > 30,000 m² tier too), and the condo/office size
  //      tiers only grow with W. Nothing else depends on W, so no class's allowed GFA shrinks.
  //  (2) ROW 10 → 30 when the 10 m envelope is a high-rise (its top ≥ 23 m) on ≥ 12 m frontage: the high-rise road
  //      edge is max(6, ข้อ 41) = 6 m at both widths, so the high class at 30 m contains the one at 10 m, and the
  //      envelope at 30 m is at least as large as its high class.
  test("P4a: a wider road never lowers the allowed GFA where the law guarantees it (frontage ≥ 12 m)", () => {
    let n = 0, high = 0;
    for (let i = 0; n < CASES; i++) {
      const k = makeCase(50_000 + i);
      const plot = k.ctx.plot;
      // Road on the longest edge, so most cases are high-rise eligible.
      let road = 0;
      for (let e = 1; e < plot.length; e++) if (edgeLen(plot, e) > edgeLen(plot, road)) road = e;
      if (edgeLen(plot, road) < 12) continue;
      const base = { ...k.ctx, roadEdge: road, disabledRules: undefined };
      const at = label({ ...k, ctx: base });
      const [w10, w20, w30] = [10, 20, 30].map((W) => c.computeEnvelope({ ...base, roadRowM: W }));
      expect(w30.maxGfaM2, `${at} ROW 20 → ${w20.maxGfaM2}, ROW 30 → ${w30.maxGfaM2}`).toBeGreaterThanOrEqual(w20.maxGfaM2 - TOL);
      if (base.type !== "lowrise" && w10.maxHeightM >= c.HIGH_RISE_M) {
        expect(w30.maxGfaM2, `${at} ROW 10 → ${w10.maxGfaM2}, ROW 30 → ${w30.maxGfaM2}`).toBeGreaterThanOrEqual(w10.maxGfaM2 - TOL);
        high++;
      }
      n++;
    }
    console.info(`P4a: ${n} cases (20 → 30 m), ${high} of them high-rise at 10 m (10 → 30 m)`);
    expect(high).toBeGreaterThan(50);
  }, 60_000);

  // P4b. A deeper plot (the same road edge, extended away from the road) never lowers the FAR cap (FAR × plot area
  // grows with the area, and MR33 ข้อ 5's 10 × plot area too). The allowed GFA itself is asserted only for rectangles:
  // there every setback footprint and every height-plane slice of the deeper plot contains the shallower one's, and
  // no cap shrinks with the area. On a general concave plot it is not guaranteed by the rules, so it is not asserted.
  test("P4b: extending a plot away from its road never lowers the FAR cap (and, on rectangles, the allowed GFA)", () => {
    let n = 0;
    for (let i = 0; n < CASES; i++) {
      const r = mulberry32(90_000 + i);
      const w = logBetween(r, 6, 150), d = logBetween(r, 6, 150), ext = logBetween(r, 0.5, 100);
      if (w * d < 50 || w * (d + ext) > 40_000) continue;
      const plan: c.Plan = r() < 0.75 ? "2556" : "draft";
      const base: c.SiteContext = {
        plot: rect(w, d), roadEdge: 0, roadRowM: pick(r, ROWS), zoneCode: pick(r, ZONES[plan]), plan,
        type: pick(r, TYPES), stationDistanceM: pick(r, STATIONS),
      };
      const deeper = { ...base, plot: rect(w, d + ext) };
      const zr = c.zoneRules(plan, base.zoneCode)!;
      expect(zr.far * c.plotArea(deeper.plot)).toBeGreaterThan(zr.far * c.plotArea(base.plot));
      const small = c.computeEnvelope(base), big = c.computeEnvelope(deeper);
      const at = `seed ${90_000 + i}: ${w.toFixed(3)} × ${d.toFixed(3)} → ${(d + ext).toFixed(3)} ${JSON.stringify({ ...base, plot: undefined })}`;
      expect(big.maxGfaM2, `${at}: ${small.maxGfaM2} → ${big.maxGfaM2}`).toBeGreaterThanOrEqual(small.maxGfaM2 - TOL);
      n++;
    }
    console.info(`P4b: ${n} cases`);
  }, 60_000);
});

// --- Named regressions: minimal plots shrunk by hand from failing random cases (DECISIONS D-A08). ---
describe("property regressions", () => {
  const plain = (o: Partial<c.SiteContext>): Case => ({
    seed: -1, shape: "rect",
    ctx: { plot: rect(40, 60), roadEdge: 0, roadRowM: 12, zoneCode: "พ.3-33", plan: "2556", type: "condo", stationDistanceM: 200, ...o },
  });
  const pipeline = (k: Case) => {
    const env = c.computeEnvelope(k.ctx);
    const designs = c.generateDesigns(k.ctx, env, { all: true });
    checkEnvelope(k, env);
    designs.forEach((d) => { const cs = c.checkDesign(k.ctx, d); checkReconciliation(k, env, d, cs); checkChecklist(k, d, cs); });
    return { env, designs };
  };

  // P4b seed 90119 (109.45 × 11.42 → 12.31 m, ย.3, condo, 12 m road): the deeper plot's allowed GFA fell from 3,125 to
  // 356 m², because the envelope took the first class with any footprint and a 0.3 m strip survives the 6 m high-rise
  // setbacks. Fix: the class with the largest allowed GFA (envelope.ts).
  test("a plot just deep enough for a sliver of high-rise keeps the mid-rise allowed GFA", () => {
    const at = (depth: number) => pipeline(plain({ plot: rect(100, depth), zoneCode: "ย.3-5", stationDistanceM: null }));
    const shallow = at(11.4), deeper = at(12.3), deeper2 = at(14);
    expect(shallow.env.maxGfaM2).toBeCloseTo(2850, 6);   // FAR 2.5 × 1,140 m², a 7-floor mid-rise
    expect(deeper.env.maxGfaM2).toBeCloseTo(3075, 6);    // was 316.8 (a 0.3 m-wide high-rise strip)
    expect(deeper2.env.maxGfaM2).toBeCloseTo(3500, 6);   // was 2,156
    expect(deeper.env.maxHeightM).toBeLessThan(c.HIGH_RISE_M);
    expect(deeper.designs.length).toBeGreaterThan(0);
  });

  // P1/P3 seed 1297 (L, office, ย.10, 16 m road, highrise-setback off): with the class fix a 7-floor mid-rise of
  // 63,894 m² beat the high-rise, but ≥ 10,000 m² is extra-large and > 30,000 m² needs an 18 m road (MR33 ข้อ 2), so
  // no design passed. The low-rise type had the same hole before any change here (62,773 m² on main).
  test("an extra-large mid- or low-rise on a 16 m road is held to 30,000 m² with highrise-setback off", () => {
    for (const type of ["condo", "office", "lowrise"] as const) {
      const { env, designs } = pipeline(plain({ plot: rect(100, 100), roadRowM: 16, zoneCode: "ย.10-1", type, disabledRules: ["highrise-setback"] }));
      expect(env.maxGfaM2, type).toBeCloseTo(30_000, 6);
      expect(env.binding, type).toContain("highrise-gate");
      expect(designs.length, type).toBeGreaterThan(0);
    }
  });

  // P3 seeds 1105, 1173, 1190, 1275 (office, 2.6 m floor-to-floor): no design can pass MR55 ข้อ 22 (3.00 m for
  // offices), which is the right outcome, but the envelope's binding named only the setbacks or FAR, so the
  // "no design fits" message blamed the wrong rule (R29).
  test("an office with 2.6 m floors gets no design, and the envelope names floor-height", () => {
    const { env, designs } = pipeline(plain({ type: "office", floorToFloorM: 2.6 }));
    expect(env.floors.length).toBeGreaterThan(0);
    expect(designs).toEqual([]);
    expect(env.binding).toContain("floor-height");
    const ok = pipeline(plain({ type: "office", floorToFloorM: 3.0 }));
    expect(ok.env.binding).not.toContain("floor-height");
    expect(ok.designs.length).toBeGreaterThan(0);
  });

  // P2 seed 1023 (T, office, draft ย.15): the open space was plot − (union of all floors), and Clipper's 1e-7 m grid
  // put the union 1.3e-6 m² above the footprint, so open space ≠ plot − footprint (R28). Kept as the generated case:
  // the defect is rounding, and a hand-rounded plot does not reproduce it.
  test("open space is exactly plot − footprint despite Clipper rounding (seed 1023)", () => {
    const k = makeCase(1023);
    const { designs } = pipeline(k);
    expect(designs.length).toBeGreaterThan(0);
  });

  // Legal edge, deliberately left: a 6 m deep sliver on its long side has a 2 m deep mid-rise envelope (1 m road
  // setback on a 10 m road, 3 m rear), thinner than MIN_PLATE_THICKNESS_M, so the honest outcome is "cannot fit".
  test("a 6 m sliver is reported as not fitting, with the binding setback named", () => {
    const { env, designs } = pipeline(plain({ plot: rect(200, 6), roadRowM: 10 }));
    expect(env.floors.length).toBeGreaterThan(0);
    expect(designs).toEqual([]);
    expect(env.binding).toContain("side-setback");
  });
});
