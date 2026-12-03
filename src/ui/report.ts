// Client report (R47, D-21): a hidden DOM section filled from the same state getState() returns and shown only under
// @media print. Values are formatted here, never recomputed (reconciliation text mirrors designs.ts).
import { plotArea, zoneRules, type Check, type Design, type Envelope, type Plan, type Rule } from "../core";
import { areaText } from "./panel";
import { valueText } from "./rules";

export interface ReportView {
  plot: [number, number][] | null; // local metres (ctx.plot)
  invalidReason: string | null;
  plan: Plan;
  zoneCode: string | null;
  roadName: string | null;
  roadRowM: number | null;
  roadSource: string | null;
  blankEdges: number[]; // D-A10: edges marked as blank side walls (road edge excluded)
  type: string;
  rules: Rule[];
  disabledRules: string[];
  envelope: Envelope | null;
  designs: Design[];
  checks: Record<string, Check[]>;
  assumptions: { efficiencyPct: number; avgUnitM2: number };
}

const fmt1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CREDIT = "Data: BMA zoning B.E. 2556, BMA road registry, OSM/Overture/© Google Open Buildings 2.5D.";

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
const val = (v: unknown): string =>
  typeof v === "number" ? (Number.isFinite(v) ? fmt2.format(v).replace(/\.00$/, "") : v > 0 ? "no limit" : "—") : v == null ? "—" : String(v);
const MARK: Record<string, string> = { true: "PASS", false: "FAIL", flag: "FLAG" };

export class Report {
  readonly el: HTMLElement;
  constructor() {
    this.el = h("section", { class: "report", "data-testid": "report", "aria-hidden": "true" });
    document.body.append(this.el);
  }

  update(v: ReportView) {
    const root = this.el;
    const date = new Date().toISOString().slice(0, 10);
    root.replaceChildren(h("h1", {}, `Site feasibility report · ${date}`));
    if (!v.plot || v.invalidReason || !v.zoneCode) {
      root.append(h("p", { "data-testid": "report-empty" }, "No valid plot"));
      return;
    }
    const zr = zoneRules(v.plan, v.zoneCode);
    const planName = v.plan === "2556" ? "BMA town plan B.E. 2556" : `town plan ${v.plan}`;
    const rowTxt = v.roadRowM != null ? `ROW ${fmt1.format(v.roadRowM)} m${v.roadSource ? ` (${v.roadSource})` : ""}` : "ROW unknown";
    const top = h("div", { class: "rcols" },
      h("div", { class: "rblock", "data-testid": "report-plot" }, h("h2", {}, "Plot"), h("p", {}, areaText(plotArea(v.plot)))),
      h("div", { class: "rblock", "data-testid": "report-zone" }, h("h2", {}, "Zone"),
        h("p", {}, `${v.zoneCode}${zr ? ` · ${zr.nameEn} · ${zr.nameTh}` : ""} · ${planName}`),
        h("p", {}, `Road: ${v.roadName ?? "none found"} · ${rowTxt} · building type: ${v.type}`,
          // D-A10: on the same line, so the one-page layout does not grow.
          ...(v.blankEdges.length ? [" · ", h("span", { "data-testid": "report-blank-walls" },
            `blank side walls (no windows): ${v.blankEdges.length === 1 ? "edge" : "edges"} ${v.blankEdges.map((e) => e + 1).join(", ")}`)] : []))));
    root.append(top);
    if (v.envelope) {
      root.append(h("div", { class: "rblock", "data-testid": "report-envelope" }, h("h2", {}, "Allowed envelope"),
        h("p", {}, `Max GFA ${fmt1.format(v.envelope.maxGfaM2)} m² · max height ${fmt1.format(v.envelope.maxHeightM)} m · ${v.envelope.floors.length} floors`),
        v.disabledRules.length ? h("p", { class: "roff" }, "Not legal: some rules are switched off.") : ""));
    } else root.append(h("div", { class: "rblock", "data-testid": "report-envelope" }, h("h2", {}, "Allowed envelope"), h("p", {}, "not available")));

    const rules = h("div", { class: "rblock", "data-testid": "report-rules" }, h("h2", {}, "Rules and sources"));
    for (const r of v.rules) {
      const off = v.disabledRules.includes(r.id) || r.enabled === false;
      rules.append(h("p", { class: "rrule" }, `${r.title}: ${valueText(r.value, r.unit)} · ${r.source.instrument}, ${r.source.article}${off ? " · SWITCHED OFF" : ""}`));
    }
    root.append(rules);

    const designs = h("div", { class: "rcols" });
    for (const d of v.designs.slice(0, 2)) {
      const checks = v.checks[d.id] ?? [];
      const box = h("div", { class: "rblock", "data-testid": `report-design-${d.id}` }, h("h2", {}, d.name),
        h("p", {}, `GFA ${fmt1.format(d.gfa)} m² · height ${fmt1.format(d.heightM)} m · ${d.floors.length} floors · ${d.parking} parking`),
        h("p", { "data-testid": `report-yield-${d.id}` }, `${fmt1.format(d.nsaM2)} m² sellable (assumed)${d.units > 0 ? ` · ${d.units} units (assumed)` : ""}`));
      for (const c of checks) {
        const m = MARK[String(c.pass)];
        box.append(h("p", { class: `rcheck ${m.toLowerCase()}`, "data-testid": `report-check-${d.id}-${c.id}` },
          h("b", {}, m), ` ${c.label}: actual ${val(c.actual)} vs required ${val(c.required)}`));
      }
      designs.append(box);
    }
    root.append(designs);

    const recon = h("div", { class: "rblock", "data-testid": "report-reconciliation" }, h("h2", {}, "Reconciliation"));
    const plotM2 = plotArea(v.plot);
    for (const d of v.designs.slice(0, 2)) {
      const checks = v.checks[d.id] ?? [];
      const far = checks.find((c) => c.id === "far")?.actual;
      const open = checks.find((c) => c.id === "osr")?.actual;
      const sum = d.floors.reduce((s, f) => s + f.area, 0);
      recon.append(h("p", {}, h("b", {}, `${d.name}: `),
        `GFA = sum of floor areas (${d.floors.length} floors) = ${fmt1.format(sum)} m² (design GFA ${fmt1.format(d.gfa)} m²); ` +
        `FAR = ${fmt1.format(d.gfa)} ÷ ${fmt1.format(plotM2)} = ${typeof far === "number" ? fmt2.format(far) : "—"}; ` +
        `open space = ${fmt1.format(plotM2)} − ${fmt1.format(d.footprintArea)} = ${typeof open === "number" ? fmt1.format(open) : fmt1.format(plotM2 - d.footprintArea)} m²`));
    }
    root.append(h("p", { class: "rblock", "data-testid": "report-assumptions" }, `Yield assumptions (not facts): efficiency ${fmt1.format(v.assumptions.efficiencyPct)}% of GFA sellable, average unit ${fmt1.format(v.assumptions.avgUnitM2)} m². Sellable area = GFA × efficiency; units = sellable area ÷ unit size.`));
    root.append(recon, h("p", { class: "rfoot" }, `${CREDIT} Indicative, not legal advice.`));
  }
}
