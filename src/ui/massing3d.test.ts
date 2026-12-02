// The envelope solid against the core's own levels: closed, the levels inside it, no per-floor lines (D-20).
import { expect, test } from "vitest";
import * as THREE from "three";
import { computeEnvelope, type SiteContext } from "../core";
import { envelopeGeometry, type HeightPlane } from "./massing3d";

const ctx = (o: Partial<SiteContext>): SiteContext => ({
  plot: [[0, 0], [40, 0], [40, 20], [20, 20], [20, 40], [0, 40]], roadEdge: 0, roadRowM: 8, zoneCode: "พ.3-33",
  plan: "2556", type: "condo", stationDistanceM: null, ...o,
});

const CASES: [string, SiteContext][] = [
  ["L on an 8 m road", ctx({})],
  ["L on a 30 m road", ctx({ roadRowM: 30 })],
  // Obtuse corners at both road-edge ends: part of the plot lies beyond the edge's ends (the cone of the plane).
  ["trapezoid wider at the back", ctx({ plot: [[0, 0], [30, 0], [50, 45], [-20, 45]], roadRowM: 10 })],
  ["L with the road on the short leg", ctx({ roadEdge: 1, roadRowM: 6 })],
  ["plane switched off", ctx({ disabledRules: ["height-plane"] })],
];

function build(c: SiteContext) {
  const env = computeEnvelope(c);
  const f2f = c.floorToFloorM ?? 3;
  const plane: HeightPlane | null = (c.disabledRules ?? []).includes("height-plane")
    ? null : { a: c.plot[c.roadEdge], b: c.plot[(c.roadEdge + 1) % c.plot.length], rowM: c.roadRowM };
  const cap = env.floors[env.floors.length - 1].z + f2f;
  return { env, cap, g: envelopeGeometry(env.floors[0].polygon, cap, plane, 0x7b4fc9) };
}

const k = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;

for (const [name, c] of CASES) {
  test(`envelope solid: ${name}`, () => {
    const { env, cap, g } = build(c);
    expect(env.floors.length).toBeGreaterThan(1);
    const pos = g.getAttribute("position");
    const P = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)];

    // Closed and consistently wound: every directed edge is matched by exactly one reversed edge.
    const directed = new Map<string, number>();
    for (let t = 0; t < pos.count; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = P(t + e), b = P(t + ((e + 1) % 3));
        const key = `${k(a[0], a[1], a[2])}>${k(b[0], b[1], b[2])}`;
        directed.set(key, (directed.get(key) ?? 0) + 1);
      }
    }
    const open = [...directed].filter(([key, n]) => {
      const [a, b] = key.split(">");
      return n !== 1 || directed.get(`${b}>${a}`) !== 1;
    });
    expect(open.map(([e]) => e).slice(0, 8)).toEqual([]);

    // Nothing above the cap or below the ground.
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getZ(i)).toBeLessThanOrEqual(cap + 1e-6);
      expect(pos.getZ(i)).toBeGreaterThanOrEqual(-1e-6);
    }

    // Every corner of every core level lies under the roof (the roof is the highest face over that point).
    const roof = (x: number, y: number) => {
      let best = -Infinity;
      for (let t = 0; t < pos.count; t += 3) {
        const [a, b, d] = [P(t), P(t + 1), P(t + 2)];
        const det = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1]);
        if (Math.abs(det) < 1e-9) continue; // a wall
        const l1 = ((b[1] - d[1]) * (x - d[0]) + (d[0] - b[0]) * (y - d[1])) / det;
        const l2 = ((d[1] - a[1]) * (x - d[0]) + (a[0] - d[0]) * (y - d[1])) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
        best = Math.max(best, l1 * a[2] + l2 * b[2] + l3 * d[2]);
      }
      return best;
    };
    for (const fl of env.floors) {
      for (const r of fl.polygon) for (const [x, y] of r) expect(roof(x, y)).toBeGreaterThanOrEqual(fl.z + 3 - 0.02);
    }

    // Edge lines: a horizontal line is on the ground or on the roof (a wall top where the plane is level along the
    // wall), never a per-floor line below the roof.
    const edges = new THREE.EdgesGeometry(g, 20).getAttribute("position");
    let horizontal = 0;
    for (let i = 0; i < edges.count; i += 2) {
      const z0 = edges.getZ(i), z1 = edges.getZ(i + 1);
      if (Math.abs(z0 - z1) > 1e-6 || z0 < 1e-6) continue;
      horizontal++;
      const mx = (edges.getX(i) + edges.getX(i + 1)) / 2, my = (edges.getY(i) + edges.getY(i + 1)) / 2;
      expect(z0).toBeGreaterThanOrEqual(roof(mx, my) - 0.01);
    }
    expect(horizontal).toBeGreaterThan(0);
  });
}
