// "Concept designs" dock: a card per design, the selected design's checklist, the comparison table and the
// reconciliation (B05, D-17, D-B22, D-B25).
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

/** D-B22: short checklist labels for the compact grid; the full core label is in the item's detail and tooltip. */
const SHORT: Record<string, string> = {
  far: "FAR", osr: "Open space", permeable: "Permeable", "open-space-bc": "BCA open space",
  "road-setback": "Road setback", "side-setback": "Side setbacks", "highrise-setback": "High-rise setback",
  "highrise-gate": "High-rise gate", "height-plane": "Height plane", "condo-tier": "Condo tier",
  "office-tier": "Office tier", "floor-height": "Floor height", parking: "Parking", eia: "EIA",
  "blank-side-setback": "Blank side walls",
};
/** D-B23: the last word of a design name, capitalised ("Full-plate slab" → "Slab"); the whole name if it is short. */
export const shortName = (name: string) => {
  if (name.length <= 8) return name;
  const w = name.trim().split(/\s+/).pop() ?? name;
  return w.charAt(0).toUpperCase() + w.slice(1);
};
/** D-B25: compare-table heads and the collapsed-dock summary by design id; other ids fall back to shortName. */
const SHORT_BY_ID: Record<string, string> = { slab: "Slab", midrise: "Mid-rise", "no-eia": "No EIA", podium: "Podium" };
export const shortOf = (d: Pick<Design, "id" | "name">) => SHORT_BY_ID[d.id] ?? shortName(d.name);
const ICON: Record<string, string> = { PASS: "✓", FAIL: "✗", FLAG: "!" };
export const shortLabel = (c: Check) => SHORT[c.id] ?? (c.label.length > 22 ? `${c.label.slice(0, 21)}…` : c.label);
const detailText = (c: Check) => `${c.label}. Required ${val(c.required)} · actual ${val(c.actual)}. Source: ${c.source.instrument}, ${c.source.article}`;

export class DesignsPanel {
  readonly el: HTMLElement;
  private selected: string | null = null;
  /** The checklist item whose detail is shown, per design (click or focus; for touch, where there is no hover). */
  private shown: Record<string, string | null> = {};
  private last: DesignsView | null = null;
  private onSelect: (d: Design | null) => void;
  /** One-line pass summary for the collapsed dock header. */
  summary = "";

  constructor(onSelect: (d: Design | null) => void) {
    this.onSelect = onSelect;
    this.el = h("div", { class: "designs" });
  }

  /** The design currently shown, or null. */
  current(v: DesignsView): Design | null {
    return v.designs.find((d) => d.id === this.selected) ?? v.designs[0] ?? null;
  }

  render(v: DesignsView) {
    // D-B22: the app calls render() on every state change (map notes, buildings, drawing state). Rebuilding the dock
    // each time replaced the checklist buttons under the user's pointer; skip the rebuild when the inputs are the same.
    const last = this.last;
    if (last && last.designs === v.designs && last.checks === v.checks && last.plot === v.plot
      && last.note === v.note && last.emptyReason === v.emptyReason) {
      this.onSelect(this.current(v));
      return;
    }
    this.last = v;
    const root = this.el;
    root.replaceChildren();
    const sel = this.current(v);
    this.selected = sel?.id ?? null;
    this.onSelect(sel);
    this.summary = "";
    if (v.note) { root.append(h("p", { class: "muted dock-msg", "data-testid": "designs-note" }, v.note)); return; }
    if (v.emptyReason) {
      root.append(h("div", { class: "alert dock-msg", "data-testid": "designs-empty" },
        h("strong", {}, "No design fits."), ` ${v.emptyReason}`));
      return;
    }
    if (!sel) { root.append(h("p", { class: "muted dock-msg" }, "Draw a plot with a road to see the concept designs, their checklists and a comparison.")); return; }

    // D-B25: up to five designs. A row of design cards (design-tab-<id>: name, GFA, height, floors, units, passes; the
    // note in the tooltip) picks the design shown in 3D and the checklist under the row; every design's checklist
    // (checklist-<id>) is in the DOM, the selected one visible. The comparison table keeps one column per design.
    const cards = h("div", { class: "dcards", role: "group", "aria-label": "Concept designs: pick one to show in 3D" });
    const sums: string[] = [];
    for (const d of v.designs) {
      const cs = v.checks[d.id] ?? [];
      const passed = cs.filter((c) => c.pass === true).length;
      sums.push(`${shortOf(d)} ${passed}/${cs.length}`);
      const on = d.id === sel.id;
      const nums = `${fmt0.format(d.gfa)} m² · ${fmt1.format(d.heightM)} m · ${d.floors.length} fl`;
      const tab = h("button", {
        type: "button", class: `tab dcard${on ? " on" : ""}`, "aria-pressed": String(on),
        "data-testid": `design-tab-${d.id}`, title: `${d.name}${on ? " (shown in 3D)" : ""}${d.note ? `. ${d.note}` : ""}`,
      }, h("span", { class: "tname" }, d.name), h("span", { class: "tnums" }, nums),
      h("span", { class: "tsum" }, `${d.units > 0 ? `${fmt0.format(d.units)} units · ` : ""}${passed}/${cs.length} pass`));
      tab.addEventListener("click", () => { this.selected = d.id; this.last = null; this.render(v); });
      cards.append(tab);
    }
    this.summary = sums.join(" · ");
    // The note is clamped to two lines; a tap or click (or Enter) opens it whole. The card's tooltip has it too.
    const note = h("p", { class: "dnote", "data-testid": `design-note-${sel.id}`, tabindex: "0", title: "Show the whole note" },
      h("strong", {}, `${sel.name}. `), sel.note ?? "",
      sel.fromEnvelope === "below-high-rise" ? h("span", { class: "muted" }, " The 3D view shows the envelope below 23 m for this design.") : "");
    const toggle = () => note.classList.toggle("open");
    note.addEventListener("click", toggle);
    note.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    const lists = h("div", { class: "dcol on dlists" }, note);
    for (const d of v.designs) {
      const list = this.checklist(d, v.checks[d.id] ?? []);
      if (d.id !== sel.id) list.hidden = true;
      lists.append(list);
    }
    const grid = h("div", { class: "dock-grid" },
      cards, lists, h("div", { class: "dcol compare-col", id: "sec-compare" }, this.compare(v), this.reconciliation(sel, v)));
    grid.style.setProperty("--ncols", String(v.designs.length));
    root.append(grid);
    // D-B25: on a narrow dock the card row scrolls sideways; keep the selected card in view.
    requestAnimationFrame(() => {
      const t = cards.querySelector<HTMLElement>(".dcard.on");
      if (!t || cards.scrollWidth <= cards.clientWidth) return;
      const x = t.offsetLeft - cards.offsetLeft;
      if (x < cards.scrollLeft || x + t.offsetWidth > cards.scrollLeft + cards.clientWidth) cards.scrollLeft = x - 8;
    });
  }

  private checklist(d: Design, checks: Check[]): HTMLElement {
    const wrap = h("div", { class: "checkwrap" });
    const box = h("ul", { class: "checklist", "data-testid": `checklist-${d.id}` });
    const detail = h("p", { class: "check-detail", "aria-live": "polite" });
    const show = (c: Check | null) => {
      this.shown[d.id] = c?.id ?? null;
      detail.textContent = c ? detailText(c) : "Tap, hover or tab to a check for its values.";
      detail.classList.toggle("on", !!c);
      box.querySelectorAll<HTMLElement>(".check").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.cid === c?.id)));
    };
    let pressed: string | null = null;
    for (const c of checks) {
      const b = badgeOf(c.pass);
      const item = h("button", {
        type: "button", class: `check ${b.toLowerCase()}`, "data-testid": `check-${d.id}-${c.id}`, "data-cid": c.id,
        title: detailText(c), "aria-pressed": "false",
      },
        h("span", { class: `ci ${b.toLowerCase()}`, "aria-hidden": "true" }, ICON[b]),
        h("span", { class: "sr-only" }, `${b}: `),
        h("span", { class: "clabel" }, shortLabel(c)),
        h("span", { class: "sr-only" }, ` (required ${val(c.required)}, actual ${val(c.actual)})`));
      // D-B22: a mouse click or touch tap focuses the button before the click fires. If focus showed the detail and
      // the click then toggled, one gesture would show and hide it. So focus that comes from a pointer press is left
      // to the click, which toggles against the state before the gesture; keyboard focus (Tab) shows it directly.
      item.addEventListener("pointerdown", () => { pressed = c.id; });
      item.addEventListener("focus", () => { if (pressed !== c.id) show(c); });
      item.addEventListener("blur", () => { if (pressed === c.id) pressed = null; });
      item.addEventListener("click", () => {
        pressed = null;
        show(this.shown[d.id] === c.id ? null : c);
      });
      box.append(h("li", {}, item));
    }
    if (!checks.length) box.append(h("li", { class: "muted" }, "No checks returned for this design."));
    wrap.append(box, detail);
    show(checks.find((c) => c.id === this.shown[d.id]) ?? null);
    return wrap;
  }

  private reconciliation(d: Design, v: DesignsView): HTMLElement {
    const plotM2 = v.plot ? plotArea(v.plot) : NaN;
    const checks = v.checks[d.id] ?? [];
    const far = checks.find((c) => c.id === "far")?.actual;
    const open = checks.find((c) => c.id === "osr")?.actual;
    const sum = d.floors.reduce((s, f) => s + f.area, 0);
    return h("div", { class: "recon", "data-testid": "reconciliation" },
      h("h3", {}, `How ${d.name}'s numbers add up`),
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
    // D-B23: short column heads ("Slab", "Tower"); the full name is the title and the screen-reader text.
    // D-B25: the selected design's column is marked; with five designs the table scrolls sideways in its column.
    const sel = this.current(v)?.id;
    const head = h("tr", {}, h("th", { scope: "col" }, "Metric"), ...v.designs.map((d) => h("th", { scope: "col", title: d.name, "aria-label": d.name, class: d.id === sel ? "on" : "" }, shortOf(d))));
    const body = rows.map(([m, label, f]) => h("tr", {}, h("th", { scope: "row" }, label),
      ...v.designs.map((d) => h("td", { "data-testid": `compare-${m}-${d.id}`, class: d.id === sel ? "on" : "" }, f(d, v.checks[d.id] ?? [])))));
    return h("div", { class: "compare-wrap" },
      h("table", { class: "compare", "data-testid": "design-compare" }, h("thead", {}, head), h("tbody", {}, ...body)));
  }
}
