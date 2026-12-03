import { describe, expect, it } from "vitest";
import { parseWidthInput } from "./panel";

describe("parseWidthInput (D-B12)", () => {
  it.each(["", "  "])("%j is empty", (raw) => expect(parseWidthInput(raw)).toEqual({ kind: "empty" }));
  it.each(["abc", "NaN", "Infinity", "0", "-5", "2.99", "100.01", "1000", "1000000"])("%j is an error naming the range", (raw) => {
    const r = parseWidthInput(raw);
    expect(r.kind).toBe("error");
    if (r.kind === "error") expect(r.message).toContain("between 3 and 100 m");
  });
  it.each([["3", 3], ["15.99", 15.99], ["100", 100]])("%j is ok", (raw, v) => expect(parseWidthInput(raw)).toEqual({ kind: "ok", value: v }));
});
