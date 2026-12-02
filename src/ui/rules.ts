// "Rules for this plot": every rule from applicableRules with its value, instrument, article and link (D-16),
// plus the GIS-vs-gazette conflict box (R50, D-5).
import { zoneRules } from "../core";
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

export class RulesSection {
  readonly el: HTMLElement;
  private list = h("div", { "data-testid": "rules-list" });
  private conflict = h("div", { class: "conflict", "data-testid": "zone-conflict", hidden: "" });

  constructor() {
    this.el = h("section", { class: "card" }, h("h2", {}, "Rules for this plot"), this.conflict, this.list);
  }

  render(v: PanelView) {
    this.list.replaceChildren();
    this.renderConflict(v);
    if (v.rules.length === 0) {
      this.list.append(h("p", { class: "muted" }, v.rulesNote ?? EMPTY_MSG));
      return;
    }
    // Per-rule toggles (R25) wait for a Lane A change: SiteContext has no disabledRules option (D-16).
    const groups: [string, "envelope" | "check"][] = [["Shapes the envelope", "envelope"], ["Checked on each design", "check"]];
    for (const [title, key] of groups) {
      const rs = v.rules.filter((r) => r.affects === key);
      if (rs.length === 0) continue;
      this.list.append(h("h3", { class: "rgroup" }, title), ...rs.map((r) =>
        h("div", { class: "rule", "data-testid": `rule-${r.id}` },
          h("div", { class: "rtitle" }, r.title),
          h("div", { class: "rvalue" }, valueText(r.value, r.unit)),
          h("div", { class: "rsrc" }, `${r.source.instrument}, ${r.source.article} · `,
            h("a", { href: r.source.url, target: "_blank", rel: "noopener" }, "source")))));
    }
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
