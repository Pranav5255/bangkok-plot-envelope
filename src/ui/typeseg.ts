// D-B23: the building type as a segmented control (Condo | Office | Low-rise) at the top of the Result card. It is
// a radio group (one tab stop, arrow keys move and select, Home/End) and drives the same state as `type-select`.
import type { BuildingType } from "../core";

const OPTIONS: { value: BuildingType; label: string; title: string }[] = [
  { value: "condo", label: "Condo", title: "Condominium" },
  { value: "office", label: "Office", title: "Office" },
  { value: "lowrise", label: "Low-rise", title: "Low-rise residential" },
];

export class TypeSegment {
  readonly el: HTMLElement;
  private buttons: HTMLButtonElement[];
  private value: BuildingType = "condo";

  constructor(onType: (t: BuildingType) => void) {
    this.el = document.createElement("div");
    this.el.className = "type-seg";
    this.el.setAttribute("role", "radiogroup");
    this.el.setAttribute("aria-label", "Building type");
    this.buttons = OPTIONS.map((o) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "seg";
      b.textContent = o.label;
      b.title = o.title;
      b.dataset.value = o.value;
      b.setAttribute("role", "radio");
      b.setAttribute("data-testid", `type-seg-${o.value}`);
      b.addEventListener("click", () => this.pick(o.value, onType, false));
      return b;
    });
    this.el.addEventListener("keydown", (e) => {
      const i = this.buttons.findIndex((b) => b.dataset.value === this.value);
      let j = -1;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % this.buttons.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + this.buttons.length) % this.buttons.length;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = this.buttons.length - 1;
      if (j < 0) return;
      e.preventDefault();
      this.pick(this.buttons[j].dataset.value as BuildingType, onType, true);
    });
    this.el.append(...this.buttons);
    this.set("condo");
  }

  private pick(v: BuildingType, onType: (t: BuildingType) => void, focus: boolean) {
    const changed = v !== this.value;
    this.set(v);
    if (focus) this.buttons.find((b) => b.dataset.value === v)?.focus();
    if (changed) onType(v);
  }

  /** Shows `v` as selected (roving tabindex: only the checked radio is a tab stop). */
  set(v: BuildingType) {
    this.value = v;
    for (const b of this.buttons) {
      const on = b.dataset.value === v;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
}
