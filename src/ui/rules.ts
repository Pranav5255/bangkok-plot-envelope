// "Rules for this plot": every rule from applicableRules with its value, instrument, article and link (D-16),
// plus the GIS-vs-gazette conflict box (R50, D-5).
import { TOGGLEABLE_RULES, zoneRules } from "../core";
import type { PanelView } from "./panel";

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

export class RulesSection {
  readonly el: HTMLElement;
  private onToggle: (id: string, enabled: boolean) => void;
  private onHover: (id: string | null) => void;
  private list = h("div", { "data-testid": "rules-list" });
  private conflict = h("div", { class: "conflict", "data-testid": "zone-conflict", hidden: "" });

  constructor(onToggle: (id: string, enabled: boolean) => void = () => {}, onHover: (id: string | null) => void = () => {}) {
    this.onToggle = onToggle;
    this.onHover = onHover;
    this.el = h("section", { class: "card" }, h("h2", {}, "Rules for this plot"), this.conflict, this.list);
  }

  render(v: PanelView) {
    const focusedId = (document.activeElement as HTMLElement | null)?.closest?.("[data-testid^=rule-toggle-]")?.getAttribute("data-testid") ?? null;
    this.list.replaceChildren();
    this.renderConflict(v);
    if (v.rules.length === 0) {
      this.list.append(h("p", { class: "muted" }, v.rulesNote ?? EMPTY_MSG));
      return;
    }
    const off = v.disabledRules ?? [];
    const groups: [string, "envelope" | "check"][] = [["Shapes the envelope", "envelope"], ["Checked on each design", "check"]];
    for (const [title, key] of groups) {
      const rs = v.rules.filter((r) => r.affects === key);
      if (rs.length === 0) continue;
      this.list.append(h("h3", { class: "rgroup" }, title), ...rs.map((r) => this.row(r, key, off, v.highlightRule ?? null)));
    }
    if (focusedId) this.list.querySelector<HTMLElement>(`[data-testid="${focusedId}"]`)?.focus();
  }

  private row(r: PanelView["rules"][number], key: "envelope" | "check", off: string[], highlight: string | null) {
    const toggleable = key === "envelope" && TOGGLE_IDS.includes(r.id);
    const isOff = toggleable && (off.includes(r.id) || r.enabled === false);
    const cls = ["rule", isOff ? "off" : "", highlight === r.id ? "highlight" : ""].filter(Boolean).join(" ");
    const row = h("div", { class: cls, "data-testid": `rule-${r.id}`, tabindex: "-1" },
      h("div", { class: "rtitle" }, r.title,
        isOff ? h("span", { class: "badge-off" }, "OFF, illustration only") : ""),
      h("div", { class: "rvalue" }, valueText(r.value, r.unit)),
      h("div", { class: "rsrc" }, `${r.source.instrument}, ${r.source.article} · `,
        h("a", { href: r.source.url, target: "_blank", rel: "noopener" }, "source")));
    if (key === "envelope") {
      const n = r.gfaEffectM2;
      if (typeof n === "number" && Number.isFinite(n)) {
        row.append(h("div", { class: "reffect" }, isOff
          ? `Off: +${m2.format(n)} m² gained, no longer legal`
          : `Costs ${m2.format(n)} m² of allowed GFA`));
      }
      if (toggleable) {
        const box = h("input", { type: "checkbox", "data-testid": `rule-toggle-${r.id}` }) as HTMLInputElement;
        box.checked = !isOff;
        box.addEventListener("change", () => this.onToggle(r.id, box.checked));
        row.append(h("label", { class: "rtoggle" }, box, " Apply"));
      } else {
        row.append(h("div", { class: "muted rfixed" }, "always applied"));
      }
    }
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
