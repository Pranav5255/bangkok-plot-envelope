// "Rules for this plot": every rule from applicableRules with its value, instrument, article and link (D-16),
// as compact rows with a status dot; the full source and notes open inline on click (D-B22),
// plus the GIS-vs-gazette conflict box (R50, D-5).
import { TOGGLEABLE_RULES, zoneRules } from "../core";
import type { PanelView } from "./panel";
import { gloss } from "./gloss";

const EMPTY_MSG = "Draw a valid plot inside the supported zone to see the rules";
const fmtNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, useGrouping: false });

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

/** 7 → "7", 4.5 → "4.5", Infinity → "no limit". Never a trailing ".00". */
export function valueText(v: unknown, unit: string): string {
  if (typeof v === "number") {
    if (v === Infinity) return "no limit";
    if (!Number.isFinite(v)) return String(v);
    return `${fmtNum.format(Number(v.toFixed(2)))}${unit ? ` ${unit}` : ""}`;
  }
  return `${typeof v === "string" ? v : JSON.stringify(v)}${unit ? ` ${unit}` : ""}`;
}

/** Envelope rules the user may switch off; mirrors TOGGLEABLE_RULES in core/envelope.ts (D-16). */
export const TOGGLE_IDS: readonly string[] = TOGGLEABLE_RULES;
const m2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Short names for the limit that binds when a rule does not move the allowed floor area (core envelope binding ids). */
const LIMIT_NAME: Record<string, string> = {
  far: "FAR",
  "condo-tier": "the condo size limit for this road",
  "office-tier": "the office size limit for this road",
  "highrise-gate": "the high-rise gate (road width and frontage)",
  "highrise-setback": "the high-rise setback",
  "height-plane": "the height plane",
  "road-setback": "the road setback",
  "side-setback": "the side setback",
  "lowrise-height": "the low-rise height cap",
};
const signed = (n: number) => `${n > 0 ? "+" : "−"}${m2.format(Math.abs(n))} m²`;

/**
 * Effect text for a switchable envelope rule (D-25): the change in ALLOWED floor area first (what a developer can
 * build: min of FAR × plot, envelope floor area and the caps), then the change in the geometric envelope. Both are
 * "rule off − rule on", so a rule whose removal loses floor area reads as a loss, never as "+0 gained".
 */
export function effectText(e: NonNullable<PanelView["rules"][number]["offEffect"]>, isOff: boolean): [string, string] {
  const a = Math.round(e.allowedM2), g = Math.round(e.envelopeM2);
  const binds = e.limitedBy ? `${LIMIT_NAME[e.limitedBy] ?? e.limitedBy} binds` : "another limit binds";
  let lead: string;
  if (a === 0) lead = `${isOff ? "Off: no" : "No"} effect on allowed floor area here: ${binds}`;
  else if (isOff) lead = a > 0
    ? `Off: ${signed(a)} of allowed floor area, no longer legal`
    : `Off: ${signed(a)} of allowed floor area (the rule allows more)`;
  else lead = a > 0
    ? `Costs ${m2.format(a)} m² of allowed floor area`
    : `Adds ${m2.format(-a)} m² of allowed floor area (switching it off loses it)`;
  const env = g === 0
    ? `Geometric envelope: ${isOff ? "the same as with it on" : "unchanged if switched off"} (0 m²)`
    : `Geometric envelope ${isOff ? "with it off" : "if switched off"}: ${signed(g)}`;
  return [lead, env];
}

/** D-B22: a status dot per row. "binds" = names a limit the envelope stops at (Envelope.binding); "off" = switched off. */
type Dot = "binds" | "applies" | "off" | "checked";
const DOT_TEXT: Record<Dot, string> = {
  binds: "Limits the envelope on this plot", applies: "Applied", off: "Switched off (illustration only)", checked: "Checked on each design",
};

export class RulesSection {
  readonly el: HTMLElement;
  private onToggle: (id: string, enabled: boolean) => void;
  private onHover: (id: string | null) => void;
  private list = h("div", { "data-testid": "rules-list", class: "rules-list" });
  private conflict = h("div", { class: "conflict", "data-testid": "zone-conflict", hidden: "" });
  private count = h("p", { class: "rcount muted" });
  /** Rows whose legal detail is open; kept across re-renders (D-B22: inline expansion of that row only). */
  private open = new Set<string>();

  constructor(onToggle: (id: string, enabled: boolean) => void = () => {}, onHover: (id: string | null) => void = () => {}) {
    this.onToggle = onToggle;
    this.onHover = onHover;
    // D-B22: compact rows, always rendered (the req suite reads rules-list and rule-<id> as visible).
    this.el = h("section", { class: "card rules" }, h("h2", {}, "Rules for this plot"), this.count, this.conflict, this.list);
  }

  render(v: PanelView) {
    const focusedId = (document.activeElement as HTMLElement | null)?.closest?.("[data-testid^=rule-toggle-], .rname")?.getAttribute("data-focus-key") ?? null;
    this.list.replaceChildren();
    this.renderConflict(v);
    if (v.rules.length === 0) {
      this.count.textContent = "";
      this.list.append(h("p", { class: "muted" }, v.rulesNote ?? EMPTY_MSG));
      return;
    }
    const off = v.disabledRules ?? [];
    const binding = v.envelope?.binding ?? [];
    const nOff = v.rules.filter((r) => off.includes(r.id) || r.enabled === false).length;
    const nBind = v.rules.filter((r) => r.affects === "envelope" && binding.includes(r.id)).length;
    this.count.textContent = `${v.rules.length} rules${nBind ? ` · ${nBind} limit${nBind === 1 ? "s" : ""} the envelope` : ""}${nOff ? ` · ${nOff} off` : ""}. Click a rule for its source.`;
    const groups: [string, "envelope" | "check"][] = [["Shapes the envelope", "envelope"], ["Checked on each design", "check"]];
    for (const [title, key] of groups) {
      const rs = v.rules.filter((r) => r.affects === key);
      if (rs.length === 0) continue;
      this.list.append(h("h3", { class: "rgroup" }, ...gloss(title)), ...rs.map((r) => this.row(r, key, off, binding, v.highlightRule ?? null, !!v.effectsPending)));
    }
    if (focusedId) this.list.querySelector<HTMLElement>(`[data-focus-key="${focusedId}"]`)?.focus();
  }

  private row(r: PanelView["rules"][number], key: "envelope" | "check", off: string[], binding: string[], highlight: string | null, pending: boolean) {
    const toggleable = key === "envelope" && TOGGLE_IDS.includes(r.id);
    const isOff = toggleable && (off.includes(r.id) || r.enabled === false);
    const dot: Dot = isOff ? "off" : key === "check" ? "checked" : binding.includes(r.id) ? "binds" : "applies";
    const isOpen = this.open.has(r.id);
    const cls = ["rule", isOff ? "off" : "", highlight === r.id ? "highlight" : "", isOpen ? "open" : ""].filter(Boolean).join(" ");
    const detailId = `rule-detail-${r.id}`;
    // The name is a button: it opens this row's legal source and notes.
    const name = h("button", { type: "button", class: "rname", "aria-expanded": String(isOpen), "aria-controls": detailId, "data-focus-key": `name-${r.id}` },
      h("span", { class: `dot ${dot}`, title: DOT_TEXT[dot], "aria-label": DOT_TEXT[dot], role: "img" }),
      h("span", { class: "rtitle" }, ...gloss(r.title)));
    const top = h("div", { class: "rtop" }, name, h("span", { class: "rvalue" }, valueText(r.value, r.unit)));
    const meta = h("div", { class: "rmeta" },
      h("a", { class: "rlink", href: r.source.url, target: "_blank", rel: "noopener", title: `${r.source.instrument}, ${r.source.article}` }, r.source.article || "source"));
    const row = h("div", { class: cls, "data-testid": `rule-${r.id}`, tabindex: "-1" }, top, meta);
    if (isOff) top.append(h("span", { class: "badge-off" }, "OFF, illustration only"));
    const detail = h("div", { class: "rdetail", id: detailId, ...(isOpen ? {} : { hidden: "" }) },
      h("p", { class: "rsrc" }, `${r.source.instrument}, ${r.source.article} · `,
        h("a", { href: r.source.url, target: "_blank", rel: "noopener" }, "open the source")));
    if (key === "envelope" && r.offEffect) {
      const [lead, env] = effectText(r.offEffect, isOff);
      meta.append(h("span", { class: "reffect", "data-testid": `rule-effect-${r.id}` }, lead));
      detail.append(h("p", { class: "reffect muted", "data-testid": `rule-envelope-effect-${r.id}` }, env));
    } else if (toggleable && pending) {
      meta.append(h("span", { class: "reffect muted", "data-testid": `rule-effect-${r.id}` }, "Effect of switching it off: calculating…"));
    }
    if (key === "envelope") {
      if (toggleable) {
        const box = h("input", { type: "checkbox", "data-testid": `rule-toggle-${r.id}`, "data-focus-key": `toggle-${r.id}`, "aria-label": `Apply ${r.title}` }) as HTMLInputElement;
        box.checked = !isOff;
        box.addEventListener("change", () => this.onToggle(r.id, box.checked));
        meta.append(h("label", { class: "rtoggle", title: "Switch the rule off to see what it costs (not legal)" }, box, " Apply"));
      } else {
        detail.append(h("p", { class: "muted rfixed" }, "Always applied (cannot be switched off)."));
      }
    } else {
      detail.append(h("p", { class: "muted rfixed" }, "Checked against each concept design (see the checklists below the map)."));
    }
    row.append(detail);
    name.addEventListener("click", () => {
      const now = !this.open.has(r.id);
      if (now) this.open.add(r.id); else this.open.delete(r.id);
      name.setAttribute("aria-expanded", String(now));
      if (now) detail.removeAttribute("hidden"); else detail.setAttribute("hidden", "");
      row.classList.toggle("open", now);
    });
    row.addEventListener("mouseenter", () => this.onHover(r.id));
    row.addEventListener("mouseleave", () => this.onHover(null));
    row.addEventListener("focusin", () => this.onHover(r.id));
    row.addEventListener("focusout", () => this.onHover(null));
    return row;
  }

  private renderConflict(v: PanelView) {
    const code = v.site?.kind === "one" ? v.site.code : null;
    const g = code ? zoneRules(v.plan, code) : null;
    const differs = !!(v.gis && g && (v.gis.far !== g.far || v.gis.osr !== g.osrPct));
    this.conflict.hidden = !differs;
    this.conflict.replaceChildren();
    if (!differs || !v.gis || !g || !code) return;
    const num = (id: string, n: number) => h("strong", { "data-testid": id }, fmtNum.format(n));
    this.conflict.append(
      h("p", { class: "ctitle" }, `${code}: the city GIS and the gazette disagree`),
      h("p", {}, "City GIS: FAR ", num("zone-conflict-gis-far", v.gis.far), ", OSR ", num("zone-conflict-gis-osr", v.gis.osr), "%"),
      h("p", {}, "Gazette: FAR ", num("zone-conflict-gazette-far", g.far), ", OSR ", num("zone-conflict-gazette-osr", g.osrPct), "%"),
      h("p", { "data-testid": "zone-conflict-used" },
        "Used: the gazette table (ราชกิจจานุเบกษา, G56 ข้อ 20). The GIS attribute is a data-entry value, not law."));
  }
}
