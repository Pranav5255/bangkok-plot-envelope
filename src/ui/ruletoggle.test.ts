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
  sec.render(view(["far", "osr", "highrise-setback", "height-plane", "road-setback"].map((id) => rule(id, { offEffect: { allowedM2: 1240, envelopeM2: 1240, limitedBy: null } }))));
  const ids = (sec.el as unknown as FakeNode).testidPrefix("rule-toggle-").map((e) => e.getAttribute("data-testid"));
  expect(ids.sort()).toEqual(["rule-toggle-height-plane", "rule-toggle-highrise-setback", "rule-toggle-road-setback"]);
  expect(q(root(sec), "rule-toggle-far")).toBeNull();
  const box = q(root(sec), "rule-toggle-height-plane")!;
  expect(box.checked).toBe(true);
  box.checked = false;
  box.dispatchEvent({ type: "change" });
  expect(fn).toHaveBeenCalledWith("height-plane", false);
});

test("off rule shows badge and gained text; missing offEffect shows no number", () => {
  const sec = new RulesSection();
  sec.render(view([rule("height-plane", { offEffect: { allowedM2: 1240, envelopeM2: 2000, limitedBy: null } }), rule("road-setback")], ["height-plane"]));
  const hp = q(root(sec), "rule-height-plane")!;
  expect(hp.textContent).toContain("OFF, illustration only");
  expect(hp.textContent).toContain("+1,240 m² of allowed floor area");
  expect(hp.textContent).toContain("+2,000 m²");
  expect(q(root(sec), "rule-toggle-height-plane")!.checked).toBe(false);
  const rs = q(root(sec), "rule-road-setback")!;
  expect(rs.textContent).not.toMatch(/m²/);
});

// AUDIT-4 critical 3: the label leads with the change in ALLOWED floor area, names the binding limit when that is
// 0, and keeps the sign when switching a rule off loses floor area.
test("FAR binds: the label says no effect on allowed floor area and names FAR; the envelope change is separate", () => {
  const sec = new RulesSection();
  sec.render(view([rule("highrise-setback", { offEffect: { allowedM2: 0, envelopeM2: 13900, limitedBy: "far" } })]));
  expect(q(root(sec), "rule-effect-highrise-setback")!.textContent).toBe("No effect on allowed floor area here: FAR binds");
  expect(q(root(sec), "rule-envelope-effect-highrise-setback")!.textContent).toContain("+13,900 m²");
  expect(q(root(sec), "rule-highrise-setback")!.textContent).not.toMatch(/Costs/);
});

test("switching off loses floor area: the on label says the rule adds it, the off label shows a minus", () => {
  const e = { allowedM2: -156, envelopeM2: -156, limitedBy: null };
  const on = new RulesSection();
  on.render(view([rule("road-setback", { offEffect: e })]));
  expect(q(root(on), "rule-effect-road-setback")!.textContent).toBe("Adds 156 m² of allowed floor area (switching it off loses it)");
  const off = new RulesSection();
  off.render(view([rule("road-setback", { offEffect: e })], ["road-setback"]));
  const t = q(root(off), "rule-effect-road-setback")!.textContent;
  expect(t).toContain("−156 m²");
  expect(t).not.toMatch(/\+0|gained/);
});

test("a rule that costs floor area says how much", () => {
  const sec = new RulesSection();
  sec.render(view([rule("height-plane", { offEffect: { allowedM2: 36, envelopeM2: 36, limitedBy: null } })]));
  expect(q(root(sec), "rule-effect-height-plane")!.textContent).toBe("Costs 36 m² of allowed floor area");
});

test("while the off-effects are pending, switchable rows say calculating… and show no number", () => {
  const sec = new RulesSection();
  const v = view([rule("height-plane"), rule("far")]);
  sec.render({ ...v, effectsPending: true });
  expect(q(root(sec), "rule-effect-height-plane")!.textContent).toContain("calculating…");
  expect(q(root(sec), "rule-height-plane")!.textContent).not.toMatch(/m²/);
  expect(q(root(sec), "rule-effect-far")).toBeNull();
});
