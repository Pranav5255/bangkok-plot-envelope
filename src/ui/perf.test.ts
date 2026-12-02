import { expect, test } from "vitest";
import { frameStats, LONG_FRAME_MS } from "./perf";

test("frameStats: p50, p95 (nearest rank), max and long frames on a fixed list", () => {
  // 20 frames: 1..20 ms, then two long ones. Sorted: 1..20, 40, 100 (22 frames).
  const deltas = [...Array.from({ length: 20 }, (_, i) => 20 - i), 100, 40];
  const s = frameStats(deltas);
  expect(s.frames).toBe(22);
  expect(s.p50).toBe(11); // rank ceil(0.5 * 22) = 11
  expect(s.p95).toBe(40); // rank ceil(0.95 * 22) = 21
  expect(s.max).toBe(100);
  expect(s.longFrames).toBe(2);
});

test("frameStats: a steady 60 Hz list has no long frames", () => {
  const s = frameStats(Array(50).fill(16.7));
  expect(s).toEqual({ frames: 50, p50: 16.7, p95: 16.7, max: 16.7, longFrames: 0 });
  expect(frameStats([LONG_FRAME_MS]).longFrames).toBe(0); // the limit itself is not long
});

test("frameStats: an empty list gives zeros, not NaN", () => {
  expect(frameStats([])).toEqual({ frames: 0, p50: 0, p95: 0, max: 0, longFrames: 0 });
});

test("frameStats: non-finite and negative deltas are dropped", () => {
  const s = frameStats([NaN, Infinity, -5, 10, 20]);
  expect(s.frames).toBe(2);
  expect(Number.isFinite(s.p50) && Number.isFinite(s.p95) && Number.isFinite(s.max)).toBe(true);
  expect(s.max).toBe(20);
});
