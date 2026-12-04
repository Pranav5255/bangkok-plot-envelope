// Headline "Result" card text (D-B13). A pure restatement of core output: zone rules, envelope, designs and checks
// are passed in and only formatted here. No rule maths.
import { DEFAULT_ASSUMPTIONS, type BuildingType, type Check, type Design, type Envelope, type ZoneRules } from "../core";
import { fmtArea } from "./fmtarea";

export interface HeadlineInput {
  hasPlot: boolean;
  zoneCode: string | null; // set only for a valid single-zone plot
  zone: ZoneRules | null;
  envelope: Envelope | null;
  designs: Design[];
  checks: Record<string, Check[]>;
  designsNote: string | null;
  /** Existing reason text (invalid outline, outside, multi-zone, road needed, ...). */
  reason: string | null;
  /** D-B16: the main road width is a class default. */
  roadEstimated?: boolean;
  /** D-B20: building type, for the plain-English sentence. */
  type?: BuildingType;
  /** D-B27: plain names of the rules switched off in state (what-if view); empty or absent = the legal envelope. */
  offRules?: string[];
  /** D-B27: the yield assumptions in state (percent, m²), to say when they are not the defaults. */
  assumptions?: { efficiencyPct: number; avgUnitM2: number };
}

export type Headline =
  | { kind: "empty"; text: string }
  | { kind: "unavailable"; text: string }
  | { kind: "ready"; zoneLine: string; rows: { k: string; v: string }[]; designs: string; estimated: boolean; sentence: string; verdict: string; flags: string[];
    /** D-B27: "What-if view: road setback switched off. Not a legal envelope." when any rule is off, else null. */
    whatIf: string | null };

export const EMPTY_TEXT = "Pick an example plot or draw one to see what it allows.";

const fmt0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const fmtFar = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatHeadline(i: HeadlineInput): Headline {
  if (!i.hasPlot) return { kind: "empty", text: EMPTY_TEXT };
  const e = i.envelope;
  if (!i.zoneCode || !e) return { kind: "unavailable", text: i.reason ?? "Allowed envelope: not available yet" };
  if (e.floors.length === 0) return { kind: "unavailable", text: "Nothing can be built on this plot." };
  const zoneLine = i.zone ? `${i.zoneCode} · ${i.zone.nameEn}` : i.zoneCode;
  const rows = [{ k: "Max floor area (GFA)", v: `${fmtArea(e.maxGfaM2)} m²` }];
  if (i.zone) rows.push({ k: "Max FAR (zone)", v: fmtFar.format(i.zone.far) });
  rows.push({ k: "Max height", v: `${fmt1.format(e.maxHeightM)} m · ${fmt0.format(e.floors.length)} floors` });
  let designs: string;
  if (i.designsNote) designs = i.designsNote;
  else if (i.designs.length === 0) designs = "No design fits the envelope.";
  else {
    // A FLAG (e.g. EIA threshold) is advisory, not a failure: pass means no check is FAIL (D-B13).
    const cs = (d: Design) => i.checks[d.id] ?? [];
    const pass = i.designs.filter((d) => cs(d).length > 0 && cs(d).every((c) => c.pass !== false)).length;
    const flagged = i.designs.filter((d) => cs(d).some((c) => c.pass === "flag")).length;
    designs = `${pass} of ${i.designs.length} designs pass all checks${flagged > 0 ? ` (${flagged} with a flag to review)` : ""}`;
  }
  const verdict = i.designsNote || i.designs.length === 0 ? designs : verdictText(i);
  return { kind: "ready", zoneLine, rows, designs, estimated: !!i.roadEstimated, sentence: sentenceText(i, e), verdict, flags: flagLabels(i), whatIf: whatIfText(i.offRules) };
}

/** D-B27: the what-if warning, from the switched-off rules in state (never a rule recomputed here). */
export function whatIfText(off: string[] | undefined): string | null {
  if (!off || off.length === 0) return null;
  const list = off.length === 1 ? off[0] : `${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}`;
  return `What-if view: ${list} switched off. Not a legal envelope.`;
}

/** D-B27: "with the default assumptions", or "with your assumptions (90% sellable, 25 m² units)" once either is edited. */
export function assumptionsText(a: HeadlineInput["assumptions"]): string {
  const defPct = Math.round(DEFAULT_ASSUMPTIONS.efficiency * 100 * 100) / 100;
  if (!a || (a.efficiencyPct === defPct && a.avgUnitM2 === DEFAULT_ASSUMPTIONS.avgUnitM2)) return "with the default assumptions";
  return `with your assumptions (${fmt1.format(a.efficiencyPct)}% sellable, ${fmt1.format(a.avgUnitM2)} m² units)`;
}

/** Round to a figure a person would say: nearest 100 from 1,000 up, nearest 10 below. */
export function roundArea(m2: number): number {
  return m2 >= 1000 ? Math.round(m2 / 100) * 100 : Math.round(m2 / 10) * 10;
}

/** D-B20: one plain sentence from values the card already has plus the best design's unit yield (never a rule). */
export function sentenceText(i: HeadlineInput, e: Envelope): string {
  const floors = e.floors.length;
  const lead = `You can build up to ${fmt0.format(floors)} floor${floors === 1 ? "" : "s"} (${fmt0.format(Math.round(e.maxHeightM))} m)`;
  const area = `${fmt0.format(roundArea(e.maxGfaM2))} m²`;
  const type = i.type ?? "condo";
  if (type === "office") return `${lead} and about ${area} of office floor area.`;
  const units = Math.max(0, ...i.designs.map((d) => d.units));
  // D-B27: a low-rise design is a block of up to 7 floors, not houses: "units".
  const word = type === "lowrise" ? "units" : "condo units";
  const u = units >= 10 ? Math.round(units / 10) * 10 : units;
  const tail = units > 0 ? ` — roughly ${fmt0.format(u)} ${word} ${assumptionsText(i.assumptions)}` : "";
  return `${lead} and about ${area} of floor area${tail}.`;
}

const cs = (i: HeadlineInput, d: Design) => i.checks[d.id] ?? [];

/** Distinct labels of flagged checks, in first-seen order. */
export function flagLabels(i: HeadlineInput): string[] {
  const out: string[] = [];
  for (const d of i.designs) for (const c of cs(i, d)) if (c.pass === "flag" && !out.includes(c.label)) out.push(c.label);
  return out;
}

/** D-B20: "Both designs pass. 1 item to check: EIA", "1 of 2 designs passes.", "No design passes: <reason>". */
export function verdictText(i: HeadlineInput): string {
  const n = i.designs.length;
  const pass = i.designs.filter((d) => cs(i, d).length > 0 && cs(i, d).every((c) => c.pass !== false)).length;
  const flags = flagLabels(i);
  let head: string;
  if (pass === 0) {
    const count = new Map<string, number>();
    for (const d of i.designs) for (const c of cs(i, d)) if (c.pass === false) count.set(c.label, (count.get(c.label) ?? 0) + 1);
    const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    head = `No design passes${main ? `: ${main}` : ""}.`;
  } else if (pass === n && n <= 2) head = n === 1 ? "The design passes." : "Both designs pass.";
  // D-B25: with more than two designs the count is spelled out ("4 of 4 designs pass.").
  else head = `${pass} of ${n} design${n === 1 ? "" : "s"} ${pass === 1 && n > 1 ? "passes" : "pass"}.`;
  const reg = regulationText(i);
  if (reg) head = `${head} ${reg}`;
  if (flags.length === 0) return head;
  return flags.length === 1 ? `${head} 1 item to check: ${flags[0]}` : `${head} ${flags.length} items to check: ${flags.join("; ")}`;
}

/**
 * D-B25: one sentence on the designs that are a regulatory choice, when they exist and pass: "A mid-rise below 23 m
 * avoids the high-rise rules (−2,800 m²)." / "Keeping to 79 units avoids the EIA (−8,100 m²)." The floor area given up is
 * against the slab, rounded as in the sentence (roundArea). Empty when neither design is there.
 */
export function regulationText(i: HeadlineInput): string {
  const slab = i.designs.find((d) => d.id === "slab");
  const ok = (d: Design) => cs(i, d).length > 0 && cs(i, d).every((c) => c.pass !== false);
  const cost = (d: Design) => {
    if (!slab || typeof slab.gfa !== "number" || typeof d.gfa !== "number") return "";
    const diff = roundArea(Math.abs(slab.gfa - d.gfa));
    return diff === 0 ? "" : ` (${slab.gfa > d.gfa ? "−" : "+"}${fmt0.format(diff)} m²)`;
  };
  const parts: string[] = [];
  const mid = i.designs.find((d) => d.id === "midrise");
  if (mid && ok(mid)) parts.push(`a mid-rise below 23 m avoids the high-rise rules${cost(mid)}`);
  const eia = i.designs.find((d) => d.id === "no-eia");
  if (eia && ok(eia)) parts.push(`${eia.units > 0 ? `keeping to ${fmt0.format(eia.units)} units` : "staying under the EIA line"} avoids the EIA${cost(eia)}`);
  if (!parts.length) return "";
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
