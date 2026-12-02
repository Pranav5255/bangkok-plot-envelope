// No DOM library is installed (package.json is fixed), so this uses a tiny stand-in for the parts rules.ts touches.
import { beforeAll, expect, test, vi } from "vitest";
import { RulesSection } from "./rules";
import type { PanelView } from "./panel";
import type { Rule } from "../core";


class FakeNode {
  children: (FakeNode | string)[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, (() => void)[]> = {};
  checked = false;
  hidden = false;
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  append(...k: (FakeNode | string)[]) { this.children.push(...k); }
  replaceChildren(...k: (FakeNode | string)[]) { this.children = k; }
  addEventListener(e: string, f: () => void) { (this.listeners[e] ??= []).push(f); }
  dispatchEvent(e: { type: string }) { for (const f of this.listeners[e.type] ?? []) f(); }
  get textContent(): string { return this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
  set textContent(v: string) { this.children = [v]; }
  all(): FakeNode[] { return this.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...c.all()])); }
  testid(id: string) { return this.all().find((n) => n.attrs["data-testid"] === id) ?? null; }
  testidPrefix(p: string) { return this.all().filter((n) => (n.attrs["data-testid"] ?? "").startsWith(p)); }
  focus() {}
}
const root = (s: RulesSection) => s.el as unknown as FakeNode;
const q = (el: FakeNode, id: string) => el.testid(id);
beforeAll(() => {
  (globalThis as any).document = { createElement: (t: string) => new FakeNode(t), activeElement: null };
  (globalThis as any).Event = class { constructor(public type: string) {} };
});

const rule = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id, title: id, value: 7, unit: "", affects: "envelope",
  source: { instrument: "X", article: "1", url: "https://example.org" }, ...extra,
} as Rule);

const view = (rules: Rule[], disabledRules: string[] = []) =>
  ({ rules, rulesNote: null, disabledRules, highlightRule: null, site: null, gis: null, plan: "2556" }) as unknown as PanelView;

test("checkbox only for the three toggleable ids; toggle calls the handler", () => {
  const fn = vi.fn();
  const sec = new RulesSection(fn);
  sec.render(view(["far", "osr", "highrise-setback", "height-plane", "road-setback"].map((id) => rule(id, { gfaEffectM2: 1240 }))));
  const ids = (sec.el as unknown as FakeNode).testidPrefix("rule-toggle-").map((e) => e.getAttribute("data-testid"));
  expect(ids.sort()).toEqual(["rule-toggle-height-plane", "rule-toggle-highrise-setback", "rule-toggle-road-setback"]);
  expect(q(root(sec), "rule-toggle-far")).toBeNull();
  const box = q(root(sec), "rule-toggle-height-plane")!;
  expect(box.checked).toBe(true);
  box.checked = false;
  box.dispatchEvent({ type: "change" });
  expect(fn).toHaveBeenCalledWith("height-plane", false);
});

test("off rule shows badge and gained text; missing gfaEffectM2 shows no number", () => {
  const sec = new RulesSection();
  sec.render(view([rule("height-plane", { gfaEffectM2: 1240 }), rule("road-setback")], ["height-plane"]));
  const hp = q(root(sec), "rule-height-plane")!;
  expect(hp.textContent).toContain("OFF, illustration only");
  expect(hp.textContent).toContain("+1,240 m²");
  expect(q(root(sec), "rule-toggle-height-plane")!.checked).toBe(false);
  const rs = q(root(sec), "rule-road-setback")!;
  expect(rs.textContent).not.toMatch(/m²/);
});
