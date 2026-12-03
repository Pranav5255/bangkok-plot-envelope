// Headline "Result" card text (D-B13). A pure restatement of core output: zone rules, envelope, designs and checks
// are passed in and only formatted here. No rule maths.
import type { Check, Design, Envelope, ZoneRules } from "../core";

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
}

export type Headline =
  | { kind: "empty"; text: string }
  | { kind: "unavailable"; text: string }
  | { kind: "ready"; zoneLine: string; rows: { k: string; v: string }[]; designs: string; estimated: boolean };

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
  const rows = [{ k: "Max floor area (GFA)", v: `${fmt0.format(e.maxGfaM2)} m²` }];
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
  return { kind: "ready", zoneLine, rows, designs, estimated: !!i.roadEstimated };
}
