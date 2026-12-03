import { describe, expect, it } from "vitest";
import { distanceM } from "./measure";

describe("distanceM (D-B16)", () => {
  it("one arc-minute of latitude is about 1852 m", () => {
    expect(Math.abs(distanceM([100.6, 13.7], [100.6, 13.7 + 1 / 60]) / 1852 - 1)).toBeLessThan(0.005);
  });
  it("0.001 degree of longitude at 13.7 N is about 108 m", () => {
    const want = 111320 * Math.cos((13.7 * Math.PI) / 180) * 0.001;
    expect(Math.abs(distanceM([100.6, 13.7], [100.601, 13.7]) / want - 1)).toBeLessThan(0.005);
  });
});
