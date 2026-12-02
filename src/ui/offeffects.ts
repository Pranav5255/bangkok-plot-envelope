// Per-rule off-effects (D-26): one extra full envelope per switchable rule, so they never run inside the main update
// (rules, envelope, designs, checks, 3D; R32 lastUpdateMs). The UI schedules them after it, memoised by the inputs
// that matter, and a newer update cancels a pending stale run.
import type { Envelope, Rule, RuleOffEffects, SiteContext } from "../core";

/** Stable key of the inputs the off-effects depend on. Key order is fixed; disabled rules are sorted. */
export function effectsKey(ctx: SiteContext): string {
  return JSON.stringify([
    ctx.plot, ctx.roadEdge, ctx.roadRowM, ctx.zoneCode, ctx.plan, ctx.type, ctx.stationDistanceM, ctx.floorToFloorM ?? null,
    [...(ctx.disabledRules ?? [])].sort(),
  ]);
}

/** `rules` with the effects merged in (new objects; the input is not changed). */
export function withEffects(rules: Rule[], fx: RuleOffEffects): Rule[] {
  return rules.map((r) => (fx[r.id] ? { ...r, ...fx[r.id] } : r));
}

type Idle = { request: (f: () => void) => number; cancel: (h: number) => void };
const defaultIdle = (): Idle => {
  const w = globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  if (typeof w.requestIdleCallback === "function" && typeof w.cancelIdleCallback === "function") {
    return { request: (f) => w.requestIdleCallback!(f, { timeout: 200 }), cancel: (h) => w.cancelIdleCallback!(h) };
  }
  return { request: (f) => setTimeout(f, 0) as unknown as number, cancel: (h) => clearTimeout(h) };
};

export class OffEffectsScheduler {
  private memo = new Map<string, RuleOffEffects>();
  private pending: number | null = null;
  private gen = 0;

  constructor(
    private compute: (ctx: SiteContext, base?: Envelope) => RuleOffEffects,
    private idle: Idle = defaultIdle(),
    private maxEntries = 64,
  ) {}

  /** Drops any pending run (a newer update, or a plot with nothing to compute). */
  cancel() {
    this.gen++;
    if (this.pending != null) this.idle.cancel(this.pending);
    this.pending = null;
  }

  /**
   * Cancels any pending run, then: memo hit → returns the effects now; miss → returns null and later calls `done`
   * with them (never for a run that a newer request or cancel() replaced). `base` must be the envelope of `ctx`.
   */
  request(ctx: SiteContext, base: Envelope | undefined, done: (fx: RuleOffEffects) => void): RuleOffEffects | null {
    this.cancel();
    const key = effectsKey(ctx);
    const hit = this.memo.get(key);
    if (hit) {
      this.memo.delete(key); // refresh its place (least recently used goes first)
      this.memo.set(key, hit);
      return hit;
    }
    const gen = this.gen;
    this.pending = this.idle.request(() => {
      this.pending = null;
      if (gen !== this.gen) return;
      let fx: RuleOffEffects;
      try {
        fx = this.compute(ctx, base);
      } catch {
        fx = {};
      }
      this.memo.set(key, fx);
      while (this.memo.size > this.maxEntries) this.memo.delete(this.memo.keys().next().value as string);
      if (gen === this.gen) done(fx);
    });
    return null;
  }
}
