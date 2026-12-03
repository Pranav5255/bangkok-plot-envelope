// The envelope solid against the core's own levels: closed, the levels inside it, no per-floor lines (D-22).
import { expect, test } from "vitest";
import * as THREE from "three";
import { computeEnvelope, type SiteContext } from "../core";
import type { Map as MlMap } from "maplibre-gl";
import { DESIGN_COLOUR, envelopeGeometry, localToMercator, MassingLayer, mergeBands, solidGeometry, type HeightPlane } from "./massing3d";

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

// D-B18: three culls by winding (FrontSide). A face is drawn only if it is wound CCW seen from outside, so every roof
// must face up and every wall outward in local metres, and nothing between the geometry and the camera may mirror it.
type V = [number, number, number];
function insideAny(x: number, y: number, rings: [number, number][][]): boolean {
  let inside = false; // even-odd over all rings, so holes count as outside
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Checks every triangle's facing; returns how many roof triangles are sloped. */
function expectOutward(g: THREE.BufferGeometry, footprint: [number, number][][], base: number): number {
  const pos = g.getAttribute("position");
  const P = (i: number): V => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  let sloped = 0, roofs = 0, walls = 0;
  const bad: string[] = [];
  for (let t = 0; t < pos.count; t += 3) {
    const [a, b, c] = [P(t), P(t + 1), P(t + 2)];
    const n = new THREE.Vector3().crossVectors(
      new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3, mz = (a[2] + b[2] + c[2]) / 3;
    if (Math.abs(n.z) < 1e-6) {
      walls++; // a wall: just outside it along the normal is outside the footprint, just behind it is inside
      if (insideAny(mx + n.x * 0.01, my + n.y * 0.01, footprint) || !insideAny(mx - n.x * 0.01, my - n.y * 0.01, footprint)) bad.push(`wall ${t / 3}`);
    } else if (a[2] === base && b[2] === base && c[2] === base) {
      if (!(n.z < -0.999)) bad.push(`floor ${t / 3} nz=${n.z}`);
    } else {
      roofs++;
      if (!(n.z > 0)) bad.push(`roof ${t / 3} nz=${n.z.toFixed(3)} at z=${mz.toFixed(2)}`);
      if (n.z < 0.999) sloped++;
    }
  }
  expect(bad.slice(0, 8)).toEqual([]);
  expect(roofs).toBeGreaterThan(0);
  expect(walls).toBeGreaterThan(0);
  return sloped;
}

test("envelope faces: flat cap roof up, walls outward, floor down", () => {
  const { env, g } = build(ctx({ disabledRules: ["height-plane"] }));
  expect(expectOutward(g, env.floors[0].polygon, 0)).toBe(0);
});

test("envelope faces: sloped height plane roof up, walls outward, floor down", () => {
  for (const c of [ctx({}), ctx({ plot: [[0, 0], [30, 0], [50, 45], [-20, 45]], roadRowM: 10 })]) {
    const { env, g } = build(c);
    expect(expectOutward(g, env.floors[0].polygon, 0)).toBeGreaterThan(0);
  }
});

test("design solid faces: roofs up (including a setback step), walls outward", () => {
  const low: [number, number][] = [[0, 0], [20, 0], [20, 10], [0, 10]], high: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const bands = mergeBands([{ z: 0, top: 3, polygon: [low] }, { z: 3, top: 6, polygon: [high] }]);
  const g = solidGeometry(bands, DESIGN_COLOUR);
  const pos = g.getAttribute("position");
  // The upper band's walls are checked against its own outline, the lower band's against the wider one.
  const upper = new THREE.BufferGeometry(), lower = new THREE.BufferGeometry();
  const split = (keep: (z: number) => boolean) => {
    const out: number[] = [];
    for (let t = 0; t < pos.count; t += 3) {
      const zs = [pos.getZ(t), pos.getZ(t + 1), pos.getZ(t + 2)];
      if (keep(Math.max(...zs))) for (let i = 0; i < 3; i++) out.push(pos.getX(t + i), pos.getY(t + i), pos.getZ(t + i));
    }
    return new THREE.Float32BufferAttribute(out, 3);
  };
  lower.setAttribute("position", split((z) => z <= 3 + 1e-6)); // its walls, the floor, the exposed step roof at 3 m
  upper.setAttribute("position", split((z) => z > 3 + 1e-6));
  expectOutward(lower, [low], 0);
  expectOutward(upper, [high], 3);
});

test("the layer's scene graph has no mirror; the y flip to mercator is in the camera matrix", () => {
  const layer = new MassingLayer({ triggerRepaint() {} } as unknown as MlMap);
  layer.setEnvelope([100.6, 13.72], [{ z: 0, top: 21, polygon: [[[-10, -10], [10, -10], [10, 10], [-10, 10]]] }]);
  layer.setDesign([100.6, 13.72], [{ z: 0, top: 3, polygon: [[[-8, -8], [8, -8], [8, 8], [-8, 8]]] }]);
  const scene = (layer as unknown as { scene: THREE.Scene }).scene;
  scene.updateMatrixWorld(true);
  let meshes = 0;
  scene.traverse((o) => {
    // three sets gl.frontFace(CW) for an object whose world matrix has a negative determinant: that inverted culling.
    if ((o as THREE.Mesh).isMesh) { meshes++; expect(o.matrixWorld.determinant()).toBeGreaterThan(0); }
  });
  expect(meshes).toBe(3); // envelope depth pass, envelope colour, design
  const m = localToMercator([100.6, 13.72]);
  expect(m.determinant()).toBeLessThan(0);
  const o = new THREE.Vector3(0, 0, 0).applyMatrix4(m), north = new THREE.Vector3(0, 10, 0).applyMatrix4(m);
  const east = new THREE.Vector3(10, 0, 0).applyMatrix4(m), up = new THREE.Vector3(0, 0, 10).applyMatrix4(m);
  expect(north.y).toBeLessThan(o.y); // mercator y grows southward
  expect(east.x).toBeGreaterThan(o.x);
  expect(up.z).toBeGreaterThan(o.z);
});
