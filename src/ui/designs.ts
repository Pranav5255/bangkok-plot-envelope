// "Concept designs" section: tabs, checklist, reconciliation and the comparison table (B05, D-17).
// Every number comes from the core's Design and Check values; nothing is recomputed here except the plot area
// shown in the reconciliation, which uses the core's own plotArea.
import { gloss } from "./gloss";
import { plotArea, type Check, type Design } from "../core";

export interface DesignsView {
  designs: Design[];
  checks: Record<string, Check[]>;
  plot: [number, number][] | null; // local metres
  note: string | null; // "Designs: not available yet" or an error message
  /** Valid plot with an envelope but no design: name the binding rule here. */
  emptyReason: string | null;
}

const fmt0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

const val = (v: unknown): string =>
  typeof v === "number" ? (Number.isFinite(v) ? fmt2.format(v).replace(/\.00$/, "") : v > 0 ? "no limit" : "—")
    : v == null ? "—" : String(v);

const BADGE: Record<string, string> = { true: "PASS", false: "FAIL", flag: "FLAG" };
const badgeOf = (p: boolean | "flag") => BADGE[String(p)];

export class DesignsPanel {
  readonly el: HTMLElement;
  private selected: string | null = null;
  private checksOpen = true; // open by default: the req suite reads check-<design>-<id> as visible (D-B20)
  private onSelect: (d: Design | null) => void;

  constructor(onSelect: (d: Design | null) => void) {
    this.onSelect = onSelect;
    this.el = h("section", { class: "card designs" });
  }

  /** The design currently shown, or null. */
  current(v: DesignsView): Design | null {
    return v.designs.find((d) => d.id === this.selected) ?? v.designs[0] ?? null;
  }

  render(v: DesignsView) {
    const root = this.el;
    root.replaceChildren(h("h2", {}, "Concept designs"));
    const sel = this.current(v);
    this.selected = sel?.id ?? null;
    this.onSelect(sel);
    if (v.note) { root.append(h("p", { class: "muted", "data-testid": "designs-note" }, v.note)); return; }
    if (v.emptyReason) {
      root.append(h("div", { class: "alert", "data-testid": "designs-empty" },
        h("strong", {}, "No design fits."), ` ${v.emptyReason}`));
      return;
    }
    if (!sel) { root.append(h("p", { class: "muted" }, "Draw a plot with a road to see concept designs.")); return; }

    const tabs = h("div", { class: "tabs", role: "tablist" });
    for (const d of v.designs) {
      const on = d.id === sel.id;
      const b = h("button", {
        type: "button", class: `tab${on ? " on" : ""}`, role: "tab", "aria-selected": String(on),
        "data-testid": `design-tab-${d.id}`,
      }, d.name);
      b.addEventListener("click", () => { this.selected = d.id; this.render(v); });
      tabs.append(b);
    }
    root.append(tabs, this.compare(v), this.checklist(sel, v.checks[sel.id] ?? []), this.reconciliation(sel, v));
  }

  private checklist(d: Design, checks: Check[]): HTMLElement {
    const box = h("div", { class: "checklist", "data-testid": `checklist-${d.id}` });
    const fold = h("details", { class: "fold" }, h("summary", {}, `All ${checks.length} checks`), box) as HTMLDetailsElement;
    fold.open = this.checksOpen;
    fold.addEventListener("toggle", () => { this.checksOpen = fold.open; });
    for (const c of checks) {
      const b = badgeOf(c.pass);
      box.append(h("div", { class: `check ${b.toLowerCase()}`, "data-testid": `check-${d.id}-${c.id}` },
        h("span", { class: `badge ${b.toLowerCase()}` }, b),
        h("span", { class: "clabel" }, c.label),
        h("span", { class: "cvals" }, `required ${val(c.required)} · actual ${val(c.actual)}`),
        h("span", { class: "csrc" }, `Source: ${c.source.instrument}, ${c.source.article}`)));
    }
    if (!checks.length) box.append(h("p", { class: "muted" }, "No checks returned for this design."));
    return fold;
  }

  private reconciliation(d: Design, v: DesignsView): HTMLElement {
    const plotM2 = v.plot ? plotArea(v.plot) : NaN;
    const checks = v.checks[d.id] ?? [];
    const far = checks.find((c) => c.id === "far")?.actual;
    const open = checks.find((c) => c.id === "osr")?.actual;
    const sum = d.floors.reduce((s, f) => s + f.area, 0);
    return h("div", { class: "recon", "data-testid": "reconciliation" },
      h("h3", {}, "Reconciliation"),
      h("p", {}, `GFA = sum of floor areas (${d.floors.length} floors) = ${fmt1.format(sum)} m² (design GFA ${fmt1.format(d.gfa)} m²)`),
      h("p", {}, `FAR = GFA ÷ plot area = ${fmt1.format(d.gfa)} ÷ ${fmt1.format(plotM2)} = ${typeof far === "number" ? fmt2.format(far) : "—"}`),
      h("p", {}, `Open space = plot area − footprint = ${fmt1.format(plotM2)} − ${fmt1.format(d.footprintArea)} = ${typeof open === "number" ? fmt1.format(open) : fmt1.format(plotM2 - d.footprintArea)} m²`));
  }

  private compare(v: DesignsView): HTMLElement {
    const rows: [string, string, (d: Design, c: Check[]) => string][] = [
      ["gfa", "GFA (m²)", (d) => fmt0.format(d.gfa)],
      ["far", "FAR", (_d, c) => { const a = c.find((x) => x.id === "far")?.actual; return typeof a === "number" ? fmt2.format(a) : "—"; }],
      ["height", "Height (m)", (d) => fmt1.format(d.heightM)],
      ["floors", "Floors", (d) => fmt0.format(d.floors.length)],
      ["units", "Units", (d) => fmt0.format(d.units)],
      ["parking", "Parking", (d) => fmt0.format(d.parking)],
      ["open-space", "Open space (m²)", (_d, c) => { const a = c.find((x) => x.id === "osr")?.actual; return typeof a === "number" ? fmt0.format(a) : "—"; }],
      ["passes", "Checks passed", (_d, c) => `${c.filter((x) => x.pass === true).length}/${c.length}`],
    ];
    const head = h("tr", {}, h("th", { scope: "col" }, "Metric"), ...v.designs.map((d) => h("th", { scope: "col" }, d.name)));
    const body = rows.map(([m, label, f]) => h("tr", {}, h("th", { scope: "row" }, label),
      ...v.designs.map((d) => h("td", { "data-testid": `compare-${m}-${d.id}` }, f(d, v.checks[d.id] ?? [])))));
    return h("div", { class: "compare-wrap" }, h("h3", {}, "Compare designs"),
      h("table", { class: "compare", "data-testid": "design-compare" }, h("thead", {}, head), h("tbody", {}, ...body)));
  }
}
