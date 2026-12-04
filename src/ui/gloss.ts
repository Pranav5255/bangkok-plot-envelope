// D-B20: plain-English glosses for planning jargon, shown as <abbr title> tooltips (also read by screen readers).
export const GLOSS: Record<string, string> = {
  gfa: "GFA: gross floor area, the total floor area of all floors",
  far: "FAR: floor area ratio, the floor area allowed per m² of land",
  osr: "OSR: open space ratio, the open space required per m² of floor area",
  row: "ROW: right-of-way, the road reserve width from property line to property line",
  envelope: "Envelope: the 3D space a building may fill",
  setback: "Setback: the required distance from the boundary",
  bca: "BCA open space: building-control open space, the share of the plot the Building Control Act's ministerial regulation requires to stay open (MR55 ข้อ 33); separate from the zone's OSR", // D-B27
};

const RE = /\b(GFA|FAR|OSR|ROW|BCA)\b|\b(envelope|setback)s?\b/gi;

/** Split text into strings and <abbr> nodes; every jargon word gets its gloss as a tooltip. */
export function gloss(text: string): (Node | string)[] {
  const out: (Node | string)[] = [];
  let last = 0;
  for (const m of text.matchAll(RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    const a = document.createElement("abbr");
    a.className = "gl";
    a.tabIndex = 0;
    a.title = GLOSS[(m[1] ?? m[2]).toLowerCase()];
    a.textContent = m[0];
    out.push(a);
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
