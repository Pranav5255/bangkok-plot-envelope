// Legal instruments cited by the rules list and the checklist (brief/research/building_control.md:19-27,
// brief/research/zoning.md:10-15). Every URL is the primary text (or the official draft) the rule was read from.

import type { Plan, RuleSource } from "./types";

const URL = {
  g56: "https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf",
  draft: "https://drive.google.com/file/d/1TUHldvRIL8-BdzsExLCSg7rRtSFopKLl/view",
  mr55: "https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf",
  mr33: "https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf",
  bkk: "https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf",
  eia: "https://www.onep.go.th/wp-content/uploads/2024/01/2567-01-05-p240-mnre-announcement.pdf",
} as const;

export const SRC = {
  g56: (article: string): RuleSource => ({ instrument: "Bangkok Comprehensive Plan B.E. 2556 (G56, ministerial regulation)", article, url: URL.g56 }),
  draft: (article: string): RuleSource => ({ instrument: "Draft 4th-revision Bangkok plan (NOT in force)", article, url: URL.draft }),
  mr55: (article: string): RuleSource => ({ instrument: "Ministerial Regulation No. 55 (B.E. 2543), as amended", article, url: URL.mr55 }),
  mr33: (article: string): RuleSource => ({ instrument: "Ministerial Regulation No. 33 (B.E. 2535), as amended", article, url: URL.mr33 }),
  bkk: (article: string): RuleSource => ({ instrument: "BMA Building Control Ordinance B.E. 2544", article, url: URL.bkk }),
  eia: (article: string): RuleSource => ({ instrument: "MNRE notification under the National Environmental Quality Act B.E. 2535: projects that need an EIA (B.E. 2566)", article, url: URL.eia }),
};

/**
 * EIA items. The notification's annex table numbers its project types by "ลำดับ" (item), not "ข้อ" (clause), so the
 * article says "annex item"; brief/research/building_control.md:334-340 gives ลำดับ 31 (condo: ≥ 80 units or
 * ≥ 4,000 m²) and ลำดับ 27, sub-item 27.3 (a private office that is high-rise or extra-large). The instrument names the
 * parent Act, which is what the [R21] citation pattern matches.
 */
export const EIA_ARTICLE = {
  residential: "Annex item ลำดับ 31 (multi-family residential)",
  office: "Annex item ลำดับ 27.3 (private office, high-rise or extra-large)",
} as const;

/** G56 zone clause numbers (zones.ts comments; brief/research/zoning.md §2). */
const G56_CLAUSE: Record<string, number> = {
  "ย.1": 8, "ย.2": 9, "ย.3": 10, "ย.4": 11, "ย.5": 12, "ย.6": 13, "ย.7": 14, "ย.8": 15, "ย.9": 16, "ย.10": 17,
  "พ.1": 18, "พ.2": 19, "พ.3": 20, "พ.4": 21, "พ.5": 22, "อ.1": 23, "อ.2": 24, "อ.3": 25,
  "ก.1": 26, "ก.2": 27, "ก.3": 28, "ก.4": 29, "ก.5": 30, "ศ.1": 31, "ศ.2": 32,
};

/** Source of a zone's own clause (FAR, OSR, permeable ground, use tiers). `zone` is the category, e.g. "พ.3". */
export function zoneSource(plan: Plan, zone: string, sub = ""): RuleSource {
  if (plan === "2556" && Object.hasOwn(G56_CLAUSE, zone)) return SRC.g56(`ข้อ ${G56_CLAUSE[zone]}${sub} (${zone})`);
  return plan === "2556" ? SRC.g56(`zone clause (${zone})`) : SRC.draft(`zone clause (${zone})`);
}
