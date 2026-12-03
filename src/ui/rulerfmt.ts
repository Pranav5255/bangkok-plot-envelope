// Label text for the live drawing ruler (D-B21). Pure.

/** Distance label: metres to 0.1 m, e.g. "12.3 m". Non-finite input gives "–". */
export function formatLength(m: number): string {
  return Number.isFinite(m) ? `${m.toFixed(1)} m` : "–";
}

/** True when a keydown target is a field where typing (and Ctrl+Z, Backspace) belongs to the field. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = el?.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
}
