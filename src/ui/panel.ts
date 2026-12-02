// Right-hand panel. Every value shown comes from the core or the baked data; nothing is typed in by hand.
import { plotArea, thaiUnits, zoneRules, type BuildingType, type Plan } from "../core";
import type { SiteResult } from "./site";

export const OUTSIDE_MSG = "This plot is outside the data area (On Nut and Phrom Phong). No rules are computed.";

export interface PanelView {
  hasPlot: boolean;
  localPlot: [number, number][] | null; // metres, for the area
  invalidReason: string | null;
  site: SiteResult | null;
  plan: Plan;
  type: BuildingType;
  zonesPending: boolean; // the selected plan's zones are still loading
  dataError: string | null;
  mapNote: string | null;
  drawing: boolean;
}

export interface PanelHandlers {
  onDraw: () => void;
  onType: (t: BuildingType) => void;
  onPlan: (p: Plan) => void;
}

const fmt1 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtWah = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

export function areaText(m2: number): string {
  const t = thaiUnits(m2);
  const wah = fmtWah.format(t.wah);
  return `${fmt1.format(m2)} m² · ${t.rai} ไร่ ${t.ngan} งาน ${wah} ตร.วา (${t.rai} rai ${t.ngan} ngan ${wah} sq wah)`;
}

export class Panel {
  private drawBtn: HTMLButtonElement;
  private status: HTMLElement;
  private area: HTMLElement;
  private error: HTMLElement;
  private zone: HTMLElement;
  private warning: HTMLElement;
  private typeSel: HTMLSelectElement;
  private planSel: HTMLSelectElement;
  private banner: HTMLElement;
  private envelope: HTMLElement;

  constructor(root: HTMLElement, handlers: PanelHandlers) {
    this.drawBtn = h("button", { type: "button", class: "btn primary", "data-testid": "draw-plot" }, "Draw plot") as HTMLButtonElement;
    this.drawBtn.addEventListener("click", handlers.onDraw);
    this.status = h("p", { class: "status", role: "status", hidden: "" });

    this.typeSel = h("select", { "data-testid": "type-select", id: "type-select" },
      h("option", { value: "condo" }, "Condominium"),
      h("option", { value: "office" }, "Office"),
      h("option", { value: "lowrise" }, "Low-rise residential")) as HTMLSelectElement;
    this.typeSel.value = "condo";
    this.typeSel.addEventListener("change", () => handlers.onType(this.typeSel.value as BuildingType));

    this.planSel = h("select", { "data-testid": "plan-select", id: "plan-select" },
      h("option", { value: "2556" }, "2556 plan (in force)"),
      h("option", { value: "draft" }, "Draft 4th revision")) as HTMLSelectElement;
    this.planSel.value = "2556";
    this.planSel.addEventListener("change", () => handlers.onPlan(this.planSel.value as Plan));

    this.banner = h("div", { class: "banner", "data-testid": "plan-draft-banner", hidden: "" },
      h("strong", {}, "DRAFT 4th revision, not in force."),
      " Public display 10 Aug – 9 Nov 2026 (2569); expected to take effect in 2027.",
      h("span", { class: "cite" }, " Source: BMA Plan4Bangkok, ",
        h("a", { href: "https://plan4bangkok.com/process/", target: "_blank", rel: "noopener" }, "plan4bangkok.com/process"), "."));

    this.area = h("p", { class: "value", "data-testid": "plot-area" }, "No plot yet");
    this.error = h("p", { class: "alert", role: "alert", "data-testid": "plot-error", hidden: "" });
    this.zone = h("div", { class: "zone", "data-testid": "zone-code" });
    this.warning = h("p", { class: "alert", role: "alert", "data-testid": "zone-warning", hidden: "" });
    this.envelope = h("p", { class: "muted", "data-testid": "envelope-stats" }, "Allowed envelope: not available yet");

    root.append(
      h("header", { class: "head" },
        h("h1", {}, "What can I build here?"),
        h("p", { class: "muted" }, "Draw a plot in On Nut or Phrom Phong, Bangkok, to see its zone and the rules that apply.")),
      h("section", { class: "card" }, this.drawBtn,
        h("p", { class: "hint" }, "Click the map once per corner, then click the first corner to close. Drag a corner to move it."),
        this.status),
      h("section", { class: "card" },
        h("div", { class: "field" }, h("label", { for: "type-select" }, "Building type"), this.typeSel),
        h("div", { class: "field" }, h("label", { for: "plan-select" }, "Town plan"), this.planSel),
        this.banner),
      h("section", { class: "card" }, h("h2", {}, "Plot area"), this.area, this.error),
      h("section", { class: "card" }, h("h2", {}, "Zone"), this.zone, this.warning),
      h("section", { class: "card" }, h("h2", {}, "Envelope"), this.envelope),
    );
  }

  render(v: PanelView) {
    this.drawBtn.textContent = v.drawing ? "Drawing… (Esc to cancel)" : v.hasPlot ? "Redraw plot" : "Draw plot";
    this.drawBtn.disabled = v.drawing;
    this.planSel.value = v.plan;
    this.typeSel.value = v.type;
    this.banner.hidden = v.plan !== "draft";

    const notes = [v.dataError, v.mapNote].filter((s): s is string => !!s);
    this.status.hidden = notes.length === 0;
    this.status.textContent = notes.join(" ");

    // Area
    this.area.textContent = !v.hasPlot ? "No plot yet" : v.localPlot && !v.invalidReason ? areaText(plotArea(v.localPlot)) : "—";

    // Errors: an invalid outline first, then the data-area check.
    const err = v.invalidReason ?? (v.hasPlot && v.site?.kind === "outside" && !v.zonesPending && !v.dataError ? OUTSIDE_MSG : null);
    this.error.hidden = !err;
    this.error.textContent = err ?? "";

    // Zone
    this.zone.replaceChildren();
    this.warning.hidden = true;
    this.warning.textContent = "";
    if (!v.hasPlot || v.invalidReason) {
      this.zone.append(h("span", { class: "muted" }, "—"));
    } else if (v.zonesPending) {
      this.zone.append(h("span", { class: "muted" }, "Loading zones…"));
    } else if (v.site?.kind === "one") {
      const r = zoneRules(v.plan, v.site.code);
      const sw = h("span", { class: "swatch", "aria-hidden": "true" });
      if (r) sw.style.backgroundColor = r.colour;
      else sw.classList.add("unknown");
      this.zone.append(sw, h("span", { class: "code" }, v.site.code));
      if (r) this.zone.append(h("span", { class: "names" }, `${r.nameEn} · ${r.nameTh}`));
      else this.zone.append(h("span", { class: "names" }, "rules not transcribed for this zone (see D-5)"));
    } else if (v.site?.kind === "multi") {
      this.zone.append(h("span", { class: "muted" }, "More than one zone"));
      this.warning.hidden = false;
      this.warning.textContent = `This plot touches ${v.site.codes.length} zones: ${v.site.codes.join(", ")}. A plot must lie in one zone, so no rules are computed.`;
    } else {
      this.zone.append(h("span", { class: "muted" }, "—"));
    }
  }
}
