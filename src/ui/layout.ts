// D-B22: the page frame. Inputs left, map + floating result centre, rules right, designs docked under the map; on
// narrow screens one scrolling stack under a sticky map. Every region collapses with a real button (aria-expanded).
// Everything starts expanded on every load and nothing is persisted, so a first visit always shows the full picture.

export type RegionKind = "left" | "right" | "dock";

export interface Region {
  readonly el: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  readonly toggle: HTMLButtonElement;
  isOpen(): boolean;
  setOpen(open: boolean): void;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

// Icons point the way the panel will move: a left panel closes towards the left edge, and so on.
const ICON: Record<RegionKind, [string, string]> = { left: ["⟨", "⟩"], right: ["⟩", "⟨"], dock: ["▾", "▴"] };
const narrow = window.matchMedia("(max-width: 899px)");

/**
 * Wraps a region element with a header (title + collapse button) and a body that scrolls on its own.
 * `onChange` runs after the size change has finished (the CSS transition, or a short timeout when there is none).
 */
export function makeRegion(el: HTMLElement, kind: RegionKind, title: string, onChange: () => void, extra?: Node): Region {
  const label = h("span", { class: "region-title" }, title);
  const toggle = h("button", {
    type: "button", class: "region-toggle", "data-testid": `toggle-${kind}`, "aria-expanded": "true",
    "aria-controls": `${el.id}-body`,
  }) as HTMLButtonElement;
  const head = h("div", { class: "region-head" }, h("h2", { class: "region-h" }, label), ...(extra ? [extra] : []), toggle);
  const body = h("div", { class: "region-body", id: `${el.id}-body` });
  el.append(head, body);
  const shell = el.closest<HTMLElement>(".shell");
  let open = true;
  const paint = () => {
    toggle.setAttribute("aria-expanded", String(open));
    // In the narrow stack every section opens downwards, so it uses the dock's arrows.
    toggle.textContent = ICON[narrow.matches ? "dock" : kind][open ? 0 : 1];
    const verb = open ? "Hide" : "Show";
    toggle.setAttribute("aria-label", `${verb} ${title.toLowerCase()}`);
    toggle.title = `${verb} ${title.toLowerCase()}`;
    el.classList.toggle("collapsed", !open);
    if (shell) shell.dataset[kind] = open ? "open" : "closed";
  };
  const setOpen = (o: boolean) => {
    if (o === open) return;
    open = o;
    paint();
    afterResize(shell ?? el, onChange);
  };
  toggle.addEventListener("click", () => setOpen(!open));
  narrow.addEventListener("change", paint);
  paint();
  return { el, head, body, toggle, isOpen: () => open, setOpen };
}

/** Calls `fn` once when the frame's size transition ends, or after 320 ms if no transition runs (reduced motion). */
export function afterResize(target: HTMLElement, fn: () => void) {
  let done = false;
  const finish = () => { if (done) return; done = true; target.removeEventListener("transitionend", onEnd); fn(); };
  const onEnd = (e: TransitionEvent) => { if (/grid-template|height|width/.test(e.propertyName)) finish(); };
  target.addEventListener("transitionend", onEnd);
  setTimeout(finish, 320);
}

/**
 * Narrow screens (< 900 px): anchors that scroll the stack to a section. An anchor to a collapsed section opens it
 * first; anchors never hide anything.
 */
export function makeJumpBar(bar: HTMLElement, targets: { label: string; id: string; region?: Region }[]) {
  for (const t of targets) {
    const a = h("a", { href: `#${t.id}`, class: "jump" }, t.label);
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (t.region && !t.region.isOpen()) t.region.setOpen(true);
      document.getElementById(t.id)?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    bar.append(a);
  }
}
