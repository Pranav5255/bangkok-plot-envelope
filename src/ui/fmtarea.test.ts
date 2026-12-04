import { describe, expect, it } from "vitest";
import { fmtArea, underLine } from "./fmtarea";

describe("areas just under a legal line (D-B27)", () => {
  it("floors a value that would round up onto 4,000 / 10,000 m²", () => {
    expect(fmtArea(3999.96)).toBe("3,999");
    expect(fmtArea(3999.96, 1)).toBe("3,999.9");
    expect(fmtArea(9999.7)).toBe("9,999");
    expect(underLine(29999.999, 2)).toBe(29999.99);
  });
  it("leaves every other number as normal rounding", () => {
    expect(fmtArea(3998.6)).toBe("3,999");
    expect(fmtArea(4000.4)).toBe("4,000");
    expect(fmtArea(12345.6)).toBe("12,346");
    expect(fmtArea(3999.94, 1)).toBe("3,999.9");
    expect(fmtArea(1999.7)).toBe("2,000");
  });
});
