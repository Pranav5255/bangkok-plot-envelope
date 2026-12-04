// The panels around the map (D-B22): top bar tools, left inputs, right rules, floating result card.
// Every value shown comes from the core or the baked data; nothing is typed in by hand.
import { MAX_ROW_M, MIN_ROW_M, plotArea, thaiUnits, zoneRules, type BuildingType, type Check, type Design, type Envelope, type Plan, type Rule } from "../core";
import { BUILDINGS_CREDIT, ESTIMATED_COLOUR, MEASURED_COLOUR } from "./buildings3d";
import { RulesSection } from "./rules";
import type { RoadProps } from "./data";
import type { Preset } from "./presets";
import type { SiteResult } from "./site";
import { formatHeadline } from "./headline";
import { gloss } from "./gloss";
import { TypeSegment } from "./typeseg";
import { PHONE } from "./sheet";
import { fmtArea } from "./fmtarea";

export const OUTSIDE_MSG = "This plot is outside the data area (On Nut, Phrom Phong and Phaya Thai). No rules are computed.";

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
  canUndo: boolean; // something to undo while drawing or after the plot is closed (D-B21)
  road: RoadView | null; // null: no valid single-zone plot, so no road is looked up
  envelope: Envelope | null;
  rules: Rule[];
  effectsPending?: boolean; // switchable rules' off-effects not computed yet: show "calculating…" (D-26)
  rulesNote: string | null;
  disabledRules: string[];
  highlightRule: string | null;
  gis: { far: number; osr: number } | null; // raw GIS attributes of the plot's zone (D-5)
  envelopeNote: string | null;
  designs?: Design[];
  checks?: Record<string, Check[]>;
  designsNote?: string | null;
  buildings: BuildingsView;
  /** D-B27: yield assumptions in state, so the Result sentence can say when they are the user's own. */
  assumptions?: { efficiencyPct: number; avgUnitM2: number };
  /** D-B27: snapshot dates of the zones (selected plan) and roads files, read from their meta; null when absent. */
  dataDates?: { zones: string | null; roads: string | null };
}

/** The surrounding-buildings legend (D-7, D-8). Every number comes from the loaded file. */
export type BuildingsView =
  | { state: "loading" }
  | { state: "error" }
  | {
    state: "ready"; total: number; estimated: number; sourceName: string | null; release: string | null;
    fetched: string | null; gobYear: string | null; hidden: number;
  };

export interface RoadView {
  pending: boolean; // roads or platforms still loading
  name: string | null;
  rowM: number | null;
  source: string | null;
  /** D-B16: the width is not measured: a class default (loud) or OSM lanes (soft). Null for registry or typed widths. */
  guess: { kind: "class_default" | "osm_lanes"; cls: string } | null;
  override: number | null;
  edges: number[]; // edge lengths in metres, ctx.plot order
  roadEdge: number | null;
  blankEdges: number[]; // edges marked as blank side walls (D-A10)
  detectedEdge: number | null;
  detectedName: string | null;
  /** D-B23: short road name for the edge picker's option text ("Sukhumvit Rd"). */
  detectedShort?: string | null;
  note: string | null;
  conflictRows: number[] | null; // the BMA registry lists several widths for this road
  station: { name: string; distanceM: number } | null;
  stationMissing: boolean;
}

export interface PanelHandlers {
  onDraw: () => void;
  onUndo: () => void;
  onShare: () => string | null; // the share link for the current state, null with no plot
  onType: (t: BuildingType) => void;
  onPlan: (p: Plan) => void;
  onEdge: (edge: number) => void;
  onWidth: (rowM: number | null) => void;
  onBlankWall: (edge: number, blank: boolean) => void; // D-A10
  onPreset: (preset: Preset) => void;
  onRuleToggle: (id: string, enabled: boolean) => void;
  onRuleHover: (id: string | null) => void;
}

/** Where each part of the panel goes (D-B22). */
export interface PanelSlots {
  top: HTMLElement;      // top bar
  left: HTMLElement;     // inputs column body
  right: HTMLElement;    // rules column body
  card: HTMLElement;     // floating result card (headline-card)
  mapWrap: HTMLElement;  // the map's positioned wrapper, for the drawing hint
}

/** "ถนนสุขุมวิท (Sukhumvit Road)"; falls back to the BMA name, then the OSM class. */
export function roadLabel(p: RoadProps): string {
  if (p.name_th) return p.name && p.name !== p.name_th ? `${p.name_th} (${p.name})` : p.name_th;
  if (p.name) return p.name;
  if (p.bma_name) return p.bma_name;
  return `Unnamed ${p.class} road`;
}

/** D-B23: a short road name for tight places: English name (Road → Rd), else the Thai or registry name. */
export function roadShort(p: RoadProps): string {
  const n = p.name || p.name_th || p.bma_name || "unnamed road";
  return n.replace(/\bRoad\b/g, "Rd").replace(/\bStreet\b/g, "St");
}

/** Short English labels for Envelope.binding ids (CONTRACT "Fixed ids"). */
export const BINDING: Record<string, string> = {
  far: "the zone's floor area ratio (FAR)", osr: "the zone's open space ratio (OSR)", permeable: "permeable area", "open-space-bc": "open space (Building Control Act)",
  "road-setback": "road setback", "side-setback": "side setbacks", "highrise-setback": "high-rise 6 m setbacks",
  "highrise-gate": "high-rise gate (road width / frontage)", "height-plane": "height plane (2 × road width)",
  "condo-tier": "condo size tier (road width / station)", "floor-height": "floor height", parking: "parking", eia: "EIA threshold",
  zone: "zone rules not transcribed",
  "blank-side-setback": "blank side walls (1 m only up to 15 m)",
  "lowrise-height": "low-rise height cap (below 23 m)", // D-B27: was shown as the raw id
};
/** D-B27: plain names of the switchable rules, for the Result card's what-if line. */
export const OFF_NAME: Record<string, string> = {
  "road-setback": "road setback", "highrise-setback": "high-rise setback", "height-plane": "height plane", "lowrise-height": "low-rise height cap",
};
const fmt0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fmtM = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export type WidthParse = { kind: "empty" } | { kind: "ok"; value: number } | { kind: "error"; message: string };
/** Road-width input rules (D-B12): the bounds are the core's own MIN_ROW_M..MAX_ROW_M. */
export function parseWidthInput(raw: string): WidthParse {
  const t = raw.trim();
  if (t === "") return { kind: "empty" };
  const v = Number(t);
  if (!Number.isFinite(v) || v < MIN_ROW_M || v > MAX_ROW_M) {
    return { kind: "error", message: `Right-of-way must be between ${MIN_ROW_M} and ${MAX_ROW_M} m. The value was not applied.` };
  }
  return { kind: "ok", value: v };
}

const fmtOverride = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4, useGrouping: false }); // D-B13: never exponent notation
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

const fmtPct = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export class Panel {
  private printBtn: HTMLButtonElement;
  private legendShare: HTMLElement;
  private legendDate: HTMLElement;
  private legendHidden: HTMLElement;
  private drawBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private shareBtn: HTMLButtonElement;
  private shareInput: HTMLInputElement;
  private shareStatus: HTMLElement;
  private status: HTMLElement;
  private area: HTMLElement;
  private error: HTMLElement;
  private zone: HTMLElement;
  private warning: HTMLElement;
  private typeSel: HTMLSelectElement;
  private planSel: HTMLSelectElement;
  private banner: HTMLElement;
  private envelope: HTMLElement;
  private rulesSec: RulesSection;
  private roadName: HTMLElement;
  private roadWidth: HTMLElement;
  private roadSource: HTMLElement;
  private guessChip: HTMLElement;
  private widthInput: HTMLInputElement;
  private widthMsg: HTMLElement;
  private edgeSel: HTMLSelectElement;
  private roadNote: HTMLElement;
  private conflict: HTMLElement;
  private station: HTMLElement;
  private roadBody: HTMLElement;
  private roadEmpty: HTMLElement;
  private headline: HTMLElement = h("div", { class: "headline-body" });
  private edgeKey = "";
  private blankBox: HTMLElement = h("fieldset", { class: "blank-walls", hidden: "" });
  private blankKey = "";
  private onBlankWall: PanelHandlers["onBlankWall"];
  private shownOverride: number | null = null;
  private exLabel: HTMLElement;
  private drawHint: HTMLElement;
  private sharePop: HTMLElement;
  private hlZone: HTMLElement = h("span", { class: "hl-zone" });
  private edgeFull: HTMLElement = h("p", { class: "edge-full hint" });
  /** D-B23: Condo | Office | Low-rise at the top of the Result card; kept in sync with type-select. */
  readonly typeSeg: TypeSegment;
  private examples: HTMLElement;
  private drawLabel = "";
  /** Where the measure tool puts its button (D-B22). */
  readonly measureSlot: HTMLElement = h("span", { class: "measure-slot" });
  /** The legend block; the app puts the assumptions block before it. */
  readonly legendEl: HTMLElement;

  private hlCard!: HTMLElement;
  private dataDates: PanelView["dataDates"] | null = null;

  constructor(slots: PanelSlots, handlers: PanelHandlers, presets: Preset[]) {
    this.rulesSec = new RulesSection(handlers.onRuleToggle, handlers.onRuleHover);
    this.onBlankWall = handlers.onBlankWall;
    this.drawBtn = h("button", { type: "button", class: "btn primary draw-btn", "data-testid": "draw-plot" }, "Draw plot") as HTMLButtonElement;
    this.typeSeg = new TypeSegment((t) => handlers.onType(t));
    this.drawBtn.addEventListener("click", handlers.onDraw);
    const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
    this.undoBtn = h("button", { type: "button", class: "btn", "data-testid": "draw-undo", title: `Undo (${mac ? "⌘Z" : "Ctrl+Z"}); redo with ${mac ? "⌘⇧Z" : "Ctrl+Shift+Z"}` }, "Undo") as HTMLButtonElement;
    this.undoBtn.disabled = true;
    this.undoBtn.addEventListener("click", handlers.onUndo);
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

    this.printBtn = h("button", { type: "button", class: "btn tool print-btn", "data-testid": "report-print" }, "Print report") as HTMLButtonElement;
    this.printBtn.addEventListener("click", () => window.print());
    this.area = h("p", { class: "value", "data-testid": "plot-area" }, "No plot yet");
    this.error = h("p", { class: "alert", role: "alert", "data-testid": "plot-error", hidden: "" });
    this.zone = h("div", { class: "zone", "data-testid": "zone-code" });
    this.warning = h("p", { class: "alert", role: "alert", "data-testid": "zone-warning", hidden: "" });
    this.envelope = h("div", { class: "env", "data-testid": "envelope-stats" }, "Allowed envelope: not available yet");

    // Road block (D-3, D-13)
    this.roadName = h("p", { class: "value", "data-testid": "road-name" });
    this.roadWidth = h("span", { class: "row-w", "data-testid": "road-width" });
    this.guessChip = h("p", { class: "row-guess", role: "status", hidden: "", "data-testid": "row-guess-warning" });
    this.roadSource = h("span", { class: "row-src", "data-testid": "road-width-source" });
    this.widthInput = h("input", {
      type: "number", min: String(MIN_ROW_M), max: String(MAX_ROW_M), step: "0.5", inputmode: "decimal", id: "road-width-input", "data-testid": "road-width-input",
      placeholder: "e.g. 12",
    }) as HTMLInputElement;
    this.widthMsg = h("p", { class: "alert", role: "alert", hidden: "" });
    const apply = () => {
      const p = parseWidthInput(this.widthInput.value);
      const bad = this.widthInput.validity.badInput; // type=number blanks unparsable text; value is "" but the box is not empty
      if (bad || p.kind === "error") {
        this.widthMsg.hidden = false;
        this.widthMsg.textContent = p.kind === "error" ? p.message : `Right-of-way must be between ${MIN_ROW_M} and ${MAX_ROW_M} m. The value was not applied.`;
        this.widthInput.setAttribute("aria-invalid", "true");
        return;
      }
      this.widthMsg.hidden = true;
      this.widthInput.removeAttribute("aria-invalid");
      handlers.onWidth(p.kind === "ok" ? p.value : null);
    };
    this.widthInput.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); });
    this.widthInput.addEventListener("change", apply);
    this.widthInput.addEventListener("input", () => { if (this.widthInput.validity.badInput) apply(); });
    this.edgeSel = h("select", { "data-testid": "road-edge-select", id: "road-edge-select" }) as HTMLSelectElement;
    this.edgeSel.addEventListener("change", () => {
      const i = Number(this.edgeSel.value);
      if (this.edgeSel.value !== "" && Number.isInteger(i)) handlers.onEdge(i);
    });
    this.roadNote = h("p", { class: "alert", role: "status", hidden: "" });
    this.conflict = h("p", { class: "hint", hidden: "" });
    this.station = h("p", { class: "station" });
    this.roadEmpty = h("p", { class: "muted" }, "—");
    this.roadBody = h("div", { hidden: "" },
      this.roadName,
      h("p", { class: "row" }, this.roadWidth, " · ", this.roadSource),
      this.guessChip,
      this.conflict,
      h("div", { class: "field stack" }, h("label", { for: "road-edge-select" }, "Edge facing the road"), this.edgeSel, this.edgeFull),
      h("div", { class: "field" }, h("label", { for: "road-width-input" }, "Right-of-way (m)"), this.widthInput),
      this.widthMsg,
      this.blankBox,
      this.roadNote,
      this.station);

    // Share link (R33, D-13): built on click, never written to the address bar.
    this.shareBtn = h("button", { type: "button", class: "btn tool", "data-testid": "share-button", "aria-haspopup": "dialog", "aria-expanded": "false" }, "Share") as HTMLButtonElement;
    this.shareInput = h("input", { type: "text", readonly: "", "aria-label": "Share link", "data-testid": "share-link" }) as HTMLInputElement;
    this.shareInput.readOnly = true;
    this.shareInput.addEventListener("focus", () => this.shareInput.select());
    this.shareStatus = h("p", { class: "hint", role: "status" });
    // D-B22: the link field lives in a small popover under the Share button; Esc or a click outside closes it.
    this.sharePop = h("div", { class: "share-pop", role: "dialog", "aria-label": "Share link", hidden: "" },
      h("p", { class: "share-h" }, "Link to this plot and its settings"), this.shareInput, this.shareStatus);
    const closePop = () => { this.sharePop.hidden = true; this.shareBtn.setAttribute("aria-expanded", "false"); };
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !this.sharePop.hidden) { closePop(); this.shareBtn.focus(); } });
    document.addEventListener("pointerdown", (e) => {
      const t = e.target as Node | null;
      if (!this.sharePop.hidden && t && !this.sharePop.contains(t) && !this.shareBtn.contains(t)) closePop();
    });
    this.shareBtn.addEventListener("click", async () => {
      const link = handlers.onShare();
      if (!link) return;
      this.sharePop.hidden = false;
      this.shareBtn.setAttribute("aria-expanded", "true");
      this.shareInput.value = link;
      this.shareStatus.textContent = "Select and copy";
      try {
        await navigator.clipboard.writeText(link);
        this.shareStatus.textContent = "Copied";
      } catch { /* the link is still in the box */ }
    });

    // Presets (R37): one click loads a real plot through the same path as __app.setPlot.
    // D-B22: a segmented control in the top bar, short names; the full name and zone are the tooltip.
    // D-B23: between 900 and 1279 px, when the chips do not fit the bar, they fold into an "Examples ▾" menu
    // (never a clipped chip); on phones they are one horizontally scrolling row.
    const exToggle = h("button", { type: "button", class: "btn ex-toggle", "aria-expanded": "false", "aria-controls": "ex-list", "aria-haspopup": "true" },
      "Examples ▾") as HTMLButtonElement;
    const presetList = h("div", { class: "presets", id: "ex-list", role: "group", "aria-label": "Example plots" }, ...presets.map((p, i) => {
      const b = h("button", { type: "button", class: "btn preset", "data-testid": `preset-${i + 1}`, title: `${p.label} (${p.note})` },
        h("span", { class: "pname" }, p.short)) as HTMLButtonElement;
      b.addEventListener("click", () => { setExOpen(false); handlers.onPreset(p); });
      return b;
    }));
    const setExOpen = (open: boolean) => {
      this.examples.classList.toggle("open", open);
      exToggle.setAttribute("aria-expanded", String(open));
    };
    exToggle.addEventListener("click", () => {
      const open = !this.examples.classList.contains("open");
      setExOpen(open);
      if (open) presetList.querySelector<HTMLButtonElement>("button")?.focus();
    });

    // Surrounding buildings legend (D-7, D-8)
    const swatch = (colour: string, label: string) => {
      const sw = h("span", { class: "swatch", "aria-hidden": "true" });
      sw.style.backgroundColor = colour;
      return h("li", {}, sw, h("span", {}, label));
    };
    this.legendShare = h("p", { "data-testid": "legend-estimated-share" }, "Loading surrounding buildings…");
    this.legendDate = h("p", { class: "hint", "data-testid": "data-date" });
    this.legendHidden = h("p", { class: "hint", hidden: "" });

    this.exLabel = h("span", { class: "ex-label" }, "New here? Start with an example.");
    this.drawHint = h("p", { class: "draw-hint", role: "status", hidden: "" },
      "Click once per corner (the ruler shows the edge length). Click the first corner to close. Backspace or Ctrl+Z undoes a corner; Esc cancels.");

    this.examples = h("div", { class: "examples" }, this.exLabel, exToggle, presetList);
    // D-B23: on phones Measure, Print report and Share live in a "⋯" menu (one tap opens it; the items are plain
    // buttons, reachable with Tab; Esc or a tap outside closes it). On desktop the menu is shown inline.
    const moreBtn = h("button", { type: "button", class: "btn more-btn", "aria-expanded": "false", "aria-controls": "tools-menu", "aria-haspopup": "true", "aria-label": "More tools: measure, print, share", title: "More tools" }, "⋯") as HTMLButtonElement;
    const menu = h("div", { class: "tools-menu", id: "tools-menu" }, this.measureSlot, this.printBtn, h("div", { class: "share-wrap" }, this.shareBtn, this.sharePop));
    const tools = h("div", { class: "tools" }, moreBtn, menu);
    const setMenu = (open: boolean) => { tools.classList.toggle("open", open); moreBtn.setAttribute("aria-expanded", String(open)); };
    moreBtn.addEventListener("click", () => {
      const open = !tools.classList.contains("open");
      setMenu(open);
      if (open) menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    });
    // Measure and Print act at once, so the menu closes; Share keeps it open to show the link under it.
    menu.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("[data-testid=measure-btn], [data-testid=report-print]")) setMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (tools.classList.contains("open") && this.sharePop.hidden) { setMenu(false); moreBtn.focus(); }
      if (this.examples.classList.contains("open")) { setExOpen(false); exToggle.focus(); }
    });
    document.addEventListener("pointerdown", (e) => {
      const t = e.target as Node | null;
      if (t && tools.classList.contains("open") && !tools.contains(t)) setMenu(false);
      if (t && this.examples.classList.contains("open") && !this.examples.contains(t)) setExOpen(false);
    });
    slots.top.append(
      h("h1", { class: "brand", title: "Bangkok (On Nut / Phrom Phong): rules with legal sources, the 3D allowed envelope and two concept designs" },
        h("span", { class: "brand-long" }, "What can I build here?"), h("span", { class: "brand-short" }, "What can I build?")),
      h("div", { class: "draw-row" }, this.drawBtn, this.undoBtn),
      this.examples,
      tools,
    );
    window.addEventListener("resize", () => this.fitExamples());
    PHONE.addEventListener("change", () => this.fitExamples());
    requestAnimationFrame(() => this.fitExamples());
    void document.fonts?.ready.then(() => this.fitExamples());
    slots.mapWrap.append(this.drawHint);

    // Floating result card (D-B13, D-B20, D-B22): minimises to its sentence.
    const hlToggle = h("button", { type: "button", class: "region-toggle hl-toggle", "data-testid": "toggle-headline", "aria-expanded": "true" }) as HTMLButtonElement;
    const paintHl = (open: boolean) => {
      hlToggle.setAttribute("aria-expanded", String(open));
      hlToggle.textContent = open ? "–" : "+";
      hlToggle.title = open ? "Minimise the result to its sentence" : "Show the full result";
      hlToggle.setAttribute("aria-label", hlToggle.title);
      slots.card.classList.toggle("min", !open);
    };
    hlToggle.addEventListener("click", () => paintHl(slots.card.classList.contains("min")));
    paintHl(true);
    slots.card.append(h("div", { class: "hl-head" }, h("h2", {}, "Result"), this.hlZone, hlToggle), this.typeSeg.el, this.headline);
    this.hlCard = slots.card;
    slots.card.hidden = true; // D-B26: no card until there is a plot to report on

    this.legendEl = h("section", { class: "card legend" }, h("h2", {}, "Surrounding buildings and data"),
      h("ul", { class: "swatches" },
        swatch(MEASURED_COLOUR, "Measured height (OSM / Overture / Google Open Buildings 2.5D)"),
        swatch(ESTIMATED_COLOUR, "Estimated height (class default)")),
      this.legendShare, this.legendHidden, this.legendDate,
      h("p", { class: "credit" }, BUILDINGS_CREDIT));

    slots.left.append(
      this.status,
      h("section", { class: "card" }, h("h2", {}, "Plot"), this.area, this.error,
        h("div", { class: "zone-wrap" }, this.zone), this.warning),
      h("section", { class: "card" },
        h("div", { class: "field stack" }, h("label", { for: "type-select" }, "Building type"), this.typeSel),
        h("div", { class: "field stack" }, h("label", { for: "plan-select" }, "Town plan"), this.planSel),
        this.banner),
      h("section", { class: "card" }, h("h2", {}, "Road"), this.roadEmpty, this.roadBody),
      this.legendEl,
    );

    slots.right.append(
      h("section", { class: "card env-card" }, h("h2", {}, ...gloss("Allowed envelope")), this.envelope),
      this.rulesSec.el,
    );
  }

  /**
   * D-B23: on desktop, fold the example chips into the "Examples ▾" menu when they do not fit the bar. Measured with
   * the chips inline, in the same frame, so nothing flickers. Phones always use the scrolling row.
   */
  fitExamples() {
    const ex = this.examples;
    ex.classList.remove("as-menu", "open");
    if (PHONE.matches) return;
    const list = ex.querySelector<HTMLElement>(".presets")!;
    const bar = ex.parentElement!;
    if (list.scrollWidth > list.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1) ex.classList.add("as-menu");
  }

  render(v: PanelView) {
    this.printBtn.disabled = !(v.hasPlot && !v.invalidReason && v.site?.kind === "one");
    const drawLabel = v.drawing ? "drawing" : v.hasPlot ? "Redraw plot" : "Draw plot";
    if (drawLabel !== this.drawLabel) {
      this.drawLabel = drawLabel;
      // D-B23: the "(Esc to cancel)" part is hidden on phones (no keyboard), so the top bar stays one row.
      if (v.drawing) this.drawBtn.replaceChildren("Drawing…", h("span", { class: "long" }, " (Esc to cancel)"));
      else this.drawBtn.textContent = drawLabel;
      this.fitExamples();
    }
    this.drawBtn.disabled = v.drawing;
    this.undoBtn.disabled = !v.canUndo;
    this.shareBtn.disabled = !v.hasPlot;
    this.shareBtn.title = v.hasPlot ? "Copy a link to this plot" : "Draw a plot first";
    this.exLabel.textContent = v.hasPlot ? "Examples" : "New here? Start with an example.";
    this.typeSeg.set(v.type);
    this.drawHint.hidden = !v.drawing;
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

    this.renderHeadline(v, err);
    this.renderRoad(v.road);
    this.renderEnvelope(v);
    this.rulesSec.render(v);
    this.dataDates = v.dataDates ?? null;
    this.renderLegend(v.buildings);
  }

  private renderHeadline(v: PanelView, err: string | null) {
    const one = v.hasPlot && !v.invalidReason && !v.zonesPending && v.site?.kind === "one" ? v.site : null;
    const reason = err ?? (v.site?.kind === "multi" && v.hasPlot && !v.invalidReason ? this.warning.textContent : null)
      ?? v.envelopeNote ?? (v.zonesPending ? "Loading zones…" : null) ?? (v.road?.note ? "Allowed envelope: needs the road edge and its width." : null);
    const r = formatHeadline({
      hasPlot: v.hasPlot, zoneCode: one ? one.code : null, zone: one ? zoneRules(v.plan, one.code) : null,
      envelope: one ? v.envelope : null, designs: v.designs ?? [], checks: v.checks ?? {}, designsNote: v.designsNote ?? null, reason,
      roadEstimated: v.road?.guess?.kind === "class_default" && !v.road.pending, type: v.type,
      offRules: v.disabledRules.map((id) => OFF_NAME[id] ?? id), assumptions: v.assumptions,
    });
    // D-B26: the card takes map space, so it only shows once a plot exists (drawn or an example); a plot that gets no
    // envelope still shows the card, because it carries the reason.
    this.hlCard.hidden = r.kind === "empty";
    this.headline.replaceChildren();
    this.hlZone.textContent = r.kind === "ready" ? r.zoneLine : "";
    if (r.kind !== "ready") { this.headline.append(h("p", { class: `hl-sentence${r.kind === "empty" ? " muted" : ""}` }, r.text)); return; }
    // D-B27: before anything else (and kept when minimised): the draft plan, and the what-if warning in amber.
    if (v.plan === "draft") this.headline.append(h("p", { class: "hl-draft", "data-testid": "headline-draft" }, "DRAFT plan, not in force"));
    if (r.whatIf) this.headline.append(h("p", { class: "hl-whatif", role: "status", "data-testid": "headline-not-legal" }, r.whatIf));
    // D-B22: sentence first (kept when minimised), then the verdict and three chips (max GFA, FAR, max height).
    this.headline.append(
      h("p", { class: "hl-sentence", "data-testid": "headline-sentence" }, r.sentence),
      h("div", { class: "hl-more" },
        h("p", { class: `hl-verdict${r.whatIf ? " whatif" : ""}`, "data-testid": "headline-verdict" }, r.verdict),
        h("div", { class: "hl-chips" }, ...r.rows.map((x) => h("div", { class: "chip" }, h("span", { class: "k" }, ...gloss(x.k)), h("span", { class: "v" }, x.v)))),
        h("p", { class: "hl-designs sr-only", "data-testid": "headline-designs" }, r.designs),
        ...(r.estimated ? [h("p", { class: "hl-estimated" }, "Road width estimated: check it in the Road box")] : [])));
  }

  private renderLegend(b: BuildingsView) {
    this.legendHidden.hidden = true;
    if (b.state === "loading") {
      this.legendShare.textContent = "Loading surrounding buildings…";
      this.legendDate.textContent = "";
      return;
    }
    if (b.state === "error") {
      this.legendShare.textContent = "Surrounding buildings could not be loaded.";
      this.legendDate.textContent = "";
      return;
    }
    const pct = b.total > 0 ? (100 * b.estimated) / b.total : 0;
    this.legendShare.textContent = `${fmtPct.format(pct)}% of ${fmt0.format(b.total)} buildings have estimated heights`;
    const date = [
      `Buildings: ${b.sourceName ?? "extract"}${b.release ? ` ${b.release}` : ""}${b.fetched ? `, fetched ${b.fetched}` : ""}`,
      `heights: Google Open Buildings 2.5D${b.gobYear ? ` (${b.gobYear})` : ""}`,
    ];
    // D-B27: the zones and roads snapshot dates too, read from their files' meta (never typed).
    const dd = this.dataDates;
    if (dd?.zones) date.push(`zones: BMA GIS, fetched ${dd.zones}`);
    if (dd?.roads) date.push(`roads: OSM + BMA registry, fetched ${dd.roads}`);
    this.legendDate.textContent = date.join(" · ");
    if (b.hidden > 0) {
      this.legendHidden.hidden = false;
      this.legendHidden.textContent = `${fmt0.format(b.hidden)} existing building${b.hidden === 1 ? "" : "s"} on the plot hidden (the plot is assumed cleared).`;
    }
  }

  private renderRoad(r: RoadView | null) {
    this.roadBody.hidden = !r;
    this.roadEmpty.hidden = !!r;
    if (!r) return;
    if (r.pending) {
      this.roadName.textContent = "Loading roads…";
      this.roadWidth.textContent = "";
      this.roadSource.textContent = "";
    } else {
      this.roadName.textContent = r.name ?? "—";
      this.roadWidth.textContent = r.override != null ? `${fmtOverride.format(r.override)} m right-of-way (typed)`
        : r.rowM != null ? `${fmtM.format(r.rowM)} m right-of-way` : "width unknown";
      this.roadSource.textContent = r.source ?? "no source";
    }
    const g = r.pending ? null : r.guess;
    this.guessChip.hidden = !g;
    this.guessChip.classList.toggle("soft", g?.kind === "osm_lanes");
    this.guessChip.textContent = !g ? "" : g.kind === "class_default"
      ? `Width is a guess (default for ${g.cls}). Measure it and type the real width.` : "Estimated from lane count";
    this.conflict.hidden = !r.conflictRows;
    this.conflict.textContent = r.conflictRows
      ? `The BMA registry lists more than one width for this road (${r.conflictRows.map((x) => fmtM.format(x)).join(", ")} m). It is not a legal survey; type the width if you know it.`
      : "";

    // One option per edge; rebuilt only when the edges or the detected road change.
    const key = JSON.stringify([r.edges.map((x) => x.toFixed(1)), r.detectedEdge, r.detectedName, r.detectedShort, r.roadEdge == null]);
    if (key !== this.edgeKey) {
      this.edgeKey = key;
      const opts: HTMLOptionElement[] = [];
      if (r.roadEdge == null) opts.push(h("option", { value: "", disabled: "" }, "Pick the edge that faces the road") as HTMLOptionElement);
      // D-B23: short option text so the closed select is not cut ("Edge 1 · 40 m · Sukhumvit Rd"); the full text is
      // the option's title and the line under the select.
      r.edges.forEach((len, i) => {
        const faces = i === r.detectedEdge && r.detectedName;
        const full = `Edge ${i + 1} (${fmtM.format(len)} m)${faces ? ` faces ${r.detectedName}` : ""}`;
        const short = `Edge ${i + 1} · ${fmtM.format(len)} m${faces ? ` · ${r.detectedShort ?? r.detectedName}` : ""}`;
        opts.push(h("option", { value: String(i), title: full }, short) as HTMLOptionElement);
      });
      this.edgeSel.replaceChildren(...opts);
    }
    this.edgeSel.value = r.roadEdge == null ? "" : String(r.roadEdge);
    const sel = this.edgeSel.selectedOptions[0];
    this.edgeFull.textContent = sel && sel.value !== "" ? sel.title : "";
    this.edgeFull.hidden = !this.edgeFull.textContent;

    // Keep what the user is typing, unless the override changed underneath it (applied, or cleared by a new plot).
    // D-B13: while the range error is showing, the text and the error stay together.
    const errShown = !this.widthMsg.hidden;
    if (r.override !== this.shownOverride || (document.activeElement !== this.widthInput && !errShown)) {
      this.widthInput.value = r.override != null ? fmtOverride.format(r.override) : "";
      if (r.override !== this.shownOverride) { this.widthMsg.hidden = true; this.widthInput.removeAttribute("aria-invalid"); }
    }
    this.shownOverride = r.override;

    this.renderBlankWalls(r);

    this.roadNote.hidden = !r.note;
    this.roadNote.textContent = r.note ?? "";
    this.station.textContent = r.pending ? ""
      : r.station ? `Nearest BTS/MRT platform: ${r.station.name}, ${fmt0.format(r.station.distanceM)} m`
      : r.stationMissing ? "Nearest BTS/MRT platform: unknown (no platform data)" : "";
  }

  /**
   * D-A10: one "Blank wall on this side (no windows)" checkbox per plot edge that is not the road edge
   * (`blank-wall-<edge>`, edge = road-edge-select's option value). Rebuilt only when the edges or the road edge change.
   */
  private renderBlankWalls(r: RoadView) {
    const show = r.roadEdge != null && !r.pending;
    this.blankBox.hidden = !show;
    if (!show) { this.blankKey = ""; this.blankBox.replaceChildren(); return; }
    const key = JSON.stringify([r.edges.map((x) => x.toFixed(1)), r.roadEdge]);
    if (key !== this.blankKey) {
      this.blankKey = key;
      const rows = r.edges.flatMap((len, i) => {
        if (i === r.roadEdge) return [];
        const id = `blank-wall-${i}`;
        const box = h("input", { type: "checkbox", id, "data-testid": id }) as HTMLInputElement;
        box.addEventListener("change", () => this.onBlankWall(i, box.checked));
        return [h("div", { class: "blank-row" }, box,
          h("label", { for: id }, `Edge ${i + 1} (${fmtM.format(len)} m): blank wall on this side (no windows)`))];
      });
      this.blankBox.replaceChildren(
        h("legend", {}, "Neighbour walls"),
        ...rows,
        h("p", { class: "hint" }, "A blank wall has no windows, doors or vents. It may stand 1 m from the boundary up to 15 m tall, "
          + "2 m below 23 m (BKK ข้อ 55), instead of 2 m / 3 m. No effect on a high-rise (6 m all round)."));
    }
    this.blankBox.querySelectorAll<HTMLInputElement>("input[data-testid^=blank-wall-]").forEach((b) => {
      b.checked = r.blankEdges.includes(Number(b.dataset.testid!.slice("blank-wall-".length)));
    });
  }

  private renderEnvelope(v: PanelView) {
    const el = this.envelope;
    el.replaceChildren();
    const e = v.envelope;
    if (!e) {
      const msg = v.envelopeNote
        ?? (v.road?.note ? "Allowed envelope: needs the road edge and its width." : "Allowed envelope: not available yet");
      el.append(h("p", { class: "muted" }, msg));
      return;
    }
    const lab = (b: string) => BINDING[b] ?? b;
    if (e.floors.length === 0) {
      el.append(h("p", {}, "Nothing can be built on this plot."),
        h("p", { class: "muted" }, `Removed by: ${e.binding.map(lab).join(", ") || "the setbacks"}.`));
      return;
    }
    const row = (k: string, val: string) => h("div", { class: "kv" }, h("span", { class: "k" }, ...gloss(k)), h("span", { class: "v" }, val));
    el.append(
      ...(v.disabledRules.length > 0 ? [h("p", { class: "alert-off", "data-testid": "not-legal" },
        `Not legal: ${v.disabledRules.length} rule(s) switched off`)] : []),
      row("Max floor area (GFA)", `${fmtArea(e.maxGfaM2)} m²`),
      row("Geometric envelope", `${fmtArea(e.geomGfaM2)} m²`),
      row("Max height", `${fmtM.format(e.maxHeightM)} m`),
      row("Floors", fmt0.format(e.floors.length)),
      h("p", { class: "binding" }, ...gloss(`Limited by: ${e.binding.map(lab).join(", ") || "nothing else"}`)),
    );
  }
}

// Yield assumptions (R49, D-22): editable efficiency (percent) and average unit size (m²), plus per-design sellable
// area and units read from the design in state. Never recomputed here.
export interface YieldView {
  efficiencyPct: number;
  avgUnitM2: number;
  designs: { id: string; name: string; nsaM2: number; units: number }[];
}
export interface YieldHandlers {
  /** Returns an error message when the value is rejected, otherwise null. */
  onEfficiency: (pct: number) => string | null;
  onUnitSize: (m2: number) => string | null;
}

const yfmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export class YieldPanel {
  readonly el: HTMLElement;
  private eff: HTMLInputElement;
  private size: HTMLInputElement;
  private effMsg: HTMLElement;
  private sizeMsg: HTMLElement;
  private list: HTMLElement;

  constructor(handlers: YieldHandlers) {
    const mk = (id: string, label: string, attrs: Record<string, string>) => {
      const input = h("input", { type: "number", inputmode: "decimal", id, "data-testid": id, ...attrs }) as HTMLInputElement;
      const msg = h("p", { class: "alert", role: "alert", hidden: "" });
      return { input, msg, field: h("div", { class: "field" }, h("label", { for: id }, label), input) };
    };
    const e = mk("assumption-efficiency", "Efficiency (% of GFA sellable)", { min: "1", max: "100", step: "1" });
    const s = mk("assumption-unit-size", "Average unit size (m²)", { min: "0", step: "any" });
    this.eff = e.input; this.size = s.input; this.effMsg = e.msg; this.sizeMsg = s.msg;
    const wire = (input: HTMLInputElement, msg: HTMLElement, fn: (n: number) => string | null) => {
      let handled: string | null = null;
      const apply = () => {
        const raw = input.value.trim();
        delete input.dataset.dirty;
        if (raw === handled) return; // Enter then blur/change must not recompute twice
        handled = raw;
        const n = Number(raw);
        const err = raw === "" ? "Type a number." : fn(n);
        msg.hidden = !err;
        msg.textContent = err ?? "";
        input.setAttribute("aria-invalid", String(!!err));
        if (err) input.dataset.invalid = "true"; else delete input.dataset.invalid;
      };
      input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") apply(); });
      // D-B25: typed but not applied yet; render() must not overwrite it (a render between typing and Enter, e.g. when
      // the per-rule effects arrive, used to put the old value back and lose the edit: R49 flaked on main).
      input.addEventListener("input", () => { handled = null; input.dataset.dirty = "true"; });
      input.addEventListener("change", apply);
      input.addEventListener("blur", () => {
        apply();
        if (input.dataset.invalid) { input.value = input.dataset.lastValid ?? ""; handled = null; delete input.dataset.invalid; }
      });
    };
    wire(this.eff, this.effMsg, handlers.onEfficiency);
    wire(this.size, this.sizeMsg, handlers.onUnitSize);
    this.list = h("div", { class: "yield-list" });
    this.el = h("section", { class: "card", "data-testid": "assumptions" },
      h("h2", {}, "Yield assumptions (editable, not facts)"),
      e.field, this.effMsg, s.field, this.sizeMsg,
      h("p", { class: "hint" }, "Sellable area = GFA × efficiency. Units = sellable area ÷ average unit size. Both values are assumptions."),
      this.list);
  }

  render(v: YieldView) {
    // Remember the applied value; a rejected entry is reset to it on blur. While invalid input is still being edited, leave it.
    this.eff.dataset.lastValid = String(v.efficiencyPct);
    this.size.dataset.lastValid = String(v.avgUnitM2);
    if (!this.eff.dataset.invalid && !this.eff.dataset.dirty) this.eff.value = String(v.efficiencyPct);
    if (!this.size.dataset.invalid && !this.size.dataset.dirty) this.size.value = String(v.avgUnitM2);
    this.list.replaceChildren(...v.designs.map((d) => h("p", { class: "yield-row" },
      h("strong", {}, `${d.name}: `),
      h("span", { "data-testid": `yield-nsa-${d.id}` }, `${yfmt.format(d.nsaM2)} m² sellable (assumed)`),
      ...(d.units > 0 ? [" · ", h("span", { "data-testid": `yield-units-${d.id}` }, `${yfmt.format(d.units)} units (assumed)`)] : []))));
  }
}
