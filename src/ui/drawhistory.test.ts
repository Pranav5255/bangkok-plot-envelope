import { describe, expect, it } from "vitest";
import { History } from "./drawhistory";
import { formatLength, isTypingTarget } from "./rulerfmt";

describe("History", () => {
  it("undoes and redoes in order", () => {
    const h = new History<number>();
    h.push(1); h.push(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeUndefined();
    expect(h.redo(1)).toBe(2);
    expect(h.redo(2)).toBe(3);
    expect(h.redo(3)).toBeUndefined();
  });
  it("a new edit drops the redo branch", () => {
    const h = new History<number>();
    h.push(1);
    h.undo(2);
    expect(h.canRedo).toBe(true);
    h.push(5);
    expect(h.canRedo).toBe(false);
  });
  it("caps the stack, dropping the oldest", () => {
    const h = new History<number>(3);
    for (let i = 0; i < 10; i++) h.push(i);
    const got: number[] = [];
    let cur = 10;
    for (let v = h.undo(cur); v !== undefined; v = h.undo(cur)) { got.push(v); cur = v; }
    expect(got).toEqual([9, 8, 7]);
  });
  it("keeps at least 20 steps by default", () => {
    const h = new History<number>();
    for (let i = 0; i < 25; i++) h.push(i);
    let n = 0, cur = 25;
    for (let v = h.undo(cur); v !== undefined; v = h.undo(cur)) { n++; cur = v; }
    expect(n).toBeGreaterThanOrEqual(20);
  });
  it("reset clears both stacks", () => {
    const h = new History<number>();
    h.push(1); h.undo(2); h.push(3);
    h.reset();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
  });
});

describe("formatLength", () => {
  it("rounds to 0.1 m", () => {
    expect(formatLength(12.34)).toBe("12.3 m");
    expect(formatLength(0)).toBe("0.0 m");
    expect(formatLength(1234.56)).toBe("1234.6 m");
    expect(formatLength(NaN)).toBe("–");
  });
  it("knows typing targets", () => {
    expect(isTypingTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: "select" } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
