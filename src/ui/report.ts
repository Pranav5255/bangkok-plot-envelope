// Client report (R47, D-21): a hidden DOM section filled from the same state getState() returns and shown only under
// @media print. Values are formatted here, never recomputed (reconciliation text mirrors designs.ts).
import { plotArea, zoneRules, type Check, type Design, type Envelope, type Plan, type Rule } from "../core";
import { areaText } from "./panel";
import { valueText } from "./rules";
import { actualText, shortLabel } from "./designs";
import { fmtArea } from "./fmtarea";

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
  /** D-B25: the design shown in 3D; its full checklist is printed next to the first design's. */
  selectedId?: string | null;
}

/**
 * D-B27: at most two full checklists, side by side: the first design and the selected one when it is another, else the
 * first two (three columns ran off the A4 page). Every design is still in the compact summary table.
 */
export function fullChecklistIds(designs: { id: string }[], selectedId: string | null | undefined): string[] {
  const first = designs[0]?.id;
  if (!first) return [];
  if (selectedId && selectedId !== first && designs.some((d) => d.id === selectedId)) return [first, selectedId];
  return designs.slice(0, 2).map((d) => d.id);
}

const fmt0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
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

/** D-B25: what each design stands for, in a few words for the print table (the full note is in the app). */
const ROLE: Record<string, string> = {
  slab: "Largest plate the open space allows",
  tower: "Half the plate: taller, more open ground",
  midrise: "Below 23 m, under 10,000 m²: no MR33 high-rise rules",
  "no-eia": "< 80 units, < 4,000 m²: no EIA (at the yield assumptions)",
  podium: "Slab plate below, tower plate above",
};
function tradeOff(d: Design, slab: Design | undefined): string {
  const role = ROLE[d.id] ?? "";
  if (!slab || d === slab) return role;
  const diff = Math.round((d.gfa - slab.gfa) / 10) * 10;
  return diff === 0 ? role : `${role}; ${diff > 0 ? "+" : "−"}${fmt0.format(Math.abs(diff))} m² vs slab`;
}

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
        h("p", {}, `Max GFA ${fmtArea(v.envelope.maxGfaM2, 1)} m² · max height ${fmt1.format(v.envelope.maxHeightM)} m · ${v.envelope.floors.length} floors`),
        v.disabledRules.length ? h("p", { class: "roff" }, "Not legal: some rules are switched off.") : ""));
    } else root.append(h("div", { class: "rblock", "data-testid": "report-envelope" }, h("h2", {}, "Allowed envelope"), h("p", {}, "not available")));

    const rules = h("div", { class: "rblock", "data-testid": "report-rules" }, h("h2", {}, "Rules and sources"));
    for (const r of v.rules) {
      const off = v.disabledRules.includes(r.id) || r.enabled === false;
      rules.append(h("p", { class: "rrule" }, `${r.title}: ${valueText(r.value, r.unit)} · ${r.source.instrument}, ${r.source.article}${off ? " · SWITCHED OFF" : ""}`));
    }
    root.append(rules);

    // D-B25: every design in one compact table; full checklists for the first two and the selected design.
    const full = fullChecklistIds(v.designs, v.selectedId);
    if (v.designs.length > 2) {
      const passOf = (d: Design) => {
        const cs = v.checks[d.id] ?? [];
        const flags = cs.filter((c) => c.pass === "flag").length, fails = cs.filter((c) => c.pass === false).length;
        return `${cs.filter((c) => c.pass === true).length}/${cs.length}${flags ? ` · ${flags} flag${flags > 1 ? "s" : ""}` : ""}${fails ? ` · ${fails} fail` : ""}`;
      };
      const eiaOf = (d: Design) => MARK[String((v.checks[d.id] ?? []).find((c) => c.id === "eia")?.pass)] ?? "—";
      const head = h("tr", {}, ...["Design", "GFA m²", "Height m", "Floors", "Units", "EIA", "Checks pass", "Trade-off"].map((t) => h("th", {}, t)));
      const rows = v.designs.map((d) => h("tr", { "data-testid": `report-summary-${d.id}` },
        h("td", {}, d.name), h("td", {}, fmtArea(d.gfa)), h("td", {}, fmt1.format(d.heightM)), h("td", {}, String(d.floors.length)),
        h("td", {}, d.units > 0 ? fmt0.format(d.units) : "—"), h("td", {}, eiaOf(d)), h("td", {}, passOf(d)),
        h("td", { class: "rnote" }, tradeOff(d, v.designs.find((x) => x.id === "slab")))));
      const left = v.designs.filter((d) => !full.includes(d.id)).map((d) => d.name);
      root.append(h("div", { class: "rblock", "data-testid": "report-designs" }, h("h2", {}, `Concept designs (${v.designs.length})`),
        h("table", { class: "rtable" }, h("thead", {}, head), h("tbody", {}, ...rows)),
        left.length ? h("p", { class: "rleft" }, `Full checklists below for ${full.map((id) => v.designs.find((d) => d.id === id)!.name).join(", ")}. `
          + `Left out to keep one page: the checklists of ${left.join(", ")} (their pass counts are above; pick one in the app to print its checklist).`) : ""));
    }
    const compact = v.designs.length > 2;
    const designs = h("div", { class: `rcols${compact ? " rcompact" : ""}` });
    for (const d of full.map((id) => v.designs.find((x) => x.id === id)!)) {
      const checks = v.checks[d.id] ?? [];
      const box = h("div", { class: "rblock", "data-testid": `report-design-${d.id}` }, h("h2", {}, d.name),
        h("p", {}, `GFA ${fmtArea(d.gfa, 1)} m² · height ${fmt1.format(d.heightM)} m · ${d.floors.length} floors · ${d.parking} parking`),
        h("p", { "data-testid": `report-yield-${d.id}` }, `${fmt1.format(d.nsaM2)} m² sellable (assumed)${d.units > 0 ? ` · ${d.units} units (assumed)` : ""}`));
      for (const c of checks) {
        const m = MARK[String(c.pass)];
        // D-B25: with more than two designs, one line per check (the dock's short label, numbers only) so the summary
        // table and up to three checklists stay on one A4 page; the full wording of each rule is in "Rules and sources".
        const text = !compact ? ` ${c.label}: actual ${actualText(c, d)} vs required ${val(c.required)}`
          : typeof c.actual === "number" ? ` ${shortLabel(c)}: ${val(c.actual)} (required ${val(c.required)})`
            : ` ${shortLabel(c)}: ${/does not apply/.test(c.label) ? "does not apply, " : ""}${actualText(c, d)}`;
        box.append(h("p", { class: `rcheck ${m.toLowerCase()}`, "data-testid": `report-check-${d.id}-${c.id}`, title: c.label }, h("b", {}, m), text));
      }
      designs.append(box);
    }
    root.append(designs);

    const recon = h("div", { class: "rblock", "data-testid": "report-reconciliation" }, h("h2", {}, "Reconciliation"));
    const plotM2 = plotArea(v.plot);
    for (const d of full.map((id) => v.designs.find((x) => x.id === id)!)) {
      const checks = v.checks[d.id] ?? [];
      const far = checks.find((c) => c.id === "far")?.actual;
      const open = checks.find((c) => c.id === "osr")?.actual;
      const sum = d.floors.reduce((s, f) => s + f.area, 0);
      recon.append(h("p", {}, h("b", {}, `${d.name}: `),
        `GFA = sum of floor areas (${d.floors.length} floors) = ${fmtArea(sum, 1)} m² (design GFA ${fmtArea(d.gfa, 1)} m²); ` +
        `FAR = ${fmtArea(d.gfa, 1)} ÷ ${fmt1.format(plotM2)} = ${typeof far === "number" ? fmt2.format(far) : "—"}; ` +
        `open space = ${fmt1.format(plotM2)} − ${fmt1.format(d.footprintArea)} = ${typeof open === "number" ? fmt1.format(open) : fmt1.format(plotM2 - d.footprintArea)} m²`));
    }
    root.append(h("p", { class: "rblock", "data-testid": "report-assumptions" }, `Yield assumptions (not facts): efficiency ${fmt1.format(v.assumptions.efficiencyPct)}% of GFA sellable, average unit ${fmt1.format(v.assumptions.avgUnitM2)} m². Sellable area = GFA × efficiency; units = sellable area ÷ unit size.`));
    root.append(recon, h("p", { class: "rfoot" }, `${CREDIT} Indicative, not legal advice.`));
  }
}
