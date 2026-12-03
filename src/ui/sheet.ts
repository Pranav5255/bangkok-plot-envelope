// D-B23: phones (< 900 px). The map fills the screen under the top bar; everything else is one bottom sheet.
// Peek = the Result card (answer + building type), sized to its content and at most 45% of the screen; half; full.
// Drag the handle, or tap it (Enter / Space) to cycle peek → half → full → peek; ArrowUp / ArrowDown step.
// No library: CSS height plus pointer events. The visible height is published as --sheet-h on the shell, so the
// map's bottom controls (attribution, measure result, drawing hint) sit above the sheet.

export type Snap = "peek" | "half" | "full";
const ORDER: Snap[] = ["peek", "half", "full"];
/** Phones (< 900 px). A stub outside the browser, so modules that import this still load in unit tests. */
export const PHONE: MediaQueryList = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(max-width: 899px)")
  : ({ matches: false, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList);

export class BottomSheet {
  readonly handle: HTMLButtonElement;
  private state: Snap = "peek";
  private drag: { id: number; y0: number; h0: number; moved: boolean; t0: number } | null = null;

  constructor(private sheet: HTMLElement, private peekEl: HTMLElement, private shell: HTMLElement, private onSettle: () => void = () => {}) {
    this.handle = document.createElement("button");
    this.handle.type = "button";
    this.handle.className = "sheet-handle";
    this.handle.setAttribute("aria-controls", sheet.id);
    this.handle.append(Object.assign(document.createElement("span"), { className: "grip" }));
    sheet.prepend(this.handle);

    this.handle.addEventListener("pointerdown", (e) => {
      if (!PHONE.matches || (e.pointerType === "mouse" && e.button !== 0)) return;
      this.drag = { id: e.pointerId, y0: e.clientY, h0: this.sheet.getBoundingClientRect().height, moved: false, t0: performance.now() };
      this.handle.setPointerCapture(e.pointerId);
      this.sheet.classList.add("dragging");
    });
    this.handle.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const dy = d.y0 - e.clientY;
      if (Math.abs(dy) > 6) d.moved = true;
      if (d.moved) this.apply(Math.max(this.heights().peek * 0.6, Math.min(this.heights().full, d.h0 + dy)));
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      this.sheet.classList.remove("dragging");
      if (!d.moved) return; // a tap: the click handler cycles
      const h = this.sheet.getBoundingClientRect().height;
      const v = (d.y0 - e.clientY) / Math.max(1, performance.now() - d.t0); // px/ms, + = up
      const hs = this.heights();
      // A flick goes one step in its direction; otherwise the nearest snap point wins.
      let best: Snap = ORDER.reduce((a, b) => (Math.abs(hs[b] - h) < Math.abs(hs[a] - h) ? b : a));
      if (Math.abs(v) > 0.5) best = v > 0 ? (h > hs.half ? "full" : "half") : (h < hs.half ? "peek" : "half");
      this.handle.dataset.dragged = "1"; // swallow the click that follows the drag
      this.snap(best);
    };
    this.handle.addEventListener("pointerup", end);
    this.handle.addEventListener("pointercancel", end);
    this.handle.addEventListener("click", () => {
      if (this.handle.dataset.dragged) { delete this.handle.dataset.dragged; return; }
      this.snap(ORDER[(ORDER.indexOf(this.state) + 1) % ORDER.length]);
    });
    this.handle.addEventListener("keydown", (e) => {
      const i = ORDER.indexOf(this.state);
      if (e.key === "ArrowUp" && i < 2) { e.preventDefault(); this.snap(ORDER[i + 1]); }
      if (e.key === "ArrowDown" && i > 0) { e.preventDefault(); this.snap(ORDER[i - 1]); }
    });

    // The peek follows its content (a longer verdict, a minimised card) while the sheet is at peek.
    new ResizeObserver(() => { if (!this.drag) this.layout(); }).observe(peekEl);
    window.addEventListener("resize", () => this.layout());
    PHONE.addEventListener("change", () => this.layout());
    this.layout();
  }

  get snapState(): Snap { return this.state; }

  /** Pixel heights of the three snap points for the current screen. */
  heights(): Record<Snap, number> {
    const top = this.shell.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0;
    const full = Math.max(120, this.shell.clientHeight - top);
    const content = this.handle.offsetHeight + this.peekEl.offsetHeight;
    const peek = Math.min(content, Math.round(window.innerHeight * 0.45), full);
    const half = Math.max(peek, Math.min(full, Math.round(this.shell.clientHeight * 0.55)));
    return { peek, half, full };
  }

  /** The peek height in px (0 on desktop), for framing a plot above the sheet. */
  peekHeight(): number { return PHONE.matches ? this.heights().peek : 0; }

  snap(s: Snap) {
    this.state = s;
    this.layout();
    setTimeout(this.onSettle, 260);
  }

  private apply(h: number) {
    this.sheet.style.height = `${Math.round(h)}px`;
    this.shell.style.setProperty("--sheet-h", `${Math.round(h)}px`);
  }

  private layout() {
    if (!PHONE.matches) {
      this.sheet.style.removeProperty("height");
      this.shell.style.removeProperty("--sheet-h");
      this.sheet.removeAttribute("data-snap");
      return;
    }
    const hs = this.heights();
    this.apply(hs[this.state]);
    this.sheet.dataset.snap = this.state;
    const next = ORDER[(ORDER.indexOf(this.state) + 1) % ORDER.length];
    const label = { peek: "Result sheet, collapsed", half: "Result sheet, half open", full: "Result sheet, full screen" }[this.state];
    this.handle.setAttribute("aria-label", `${label}. Tap to ${next === "peek" ? "collapse" : next === "half" ? "open half way" : "open full screen"}; drag to resize.`);
    this.handle.setAttribute("aria-expanded", String(this.state !== "peek"));
  }
}
