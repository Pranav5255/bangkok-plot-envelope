// Frame-time measurement for the 3D scene (R34). Read by window.__app.measureOrbit and by the frame-time script.
import type { Map as MlMap } from "maplibre-gl";

/** Frame-time stats in ms. `longFrames` counts frames over LONG_FRAME_MS (a frame that misses 30 fps). */
export interface FrameStats { frames: number; p50: number; p95: number; max: number; longFrames: number }

export const LONG_FRAME_MS = 33;

/** Nearest-rank percentile of an ascending list (q in 0..1). */
function percentile(sorted: number[], q: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}

/** p50, p95 (nearest rank), max and the count of long frames. Non-finite deltas are dropped; an empty list gives zeros. */
export function frameStats(deltas: number[]): FrameStats {
  const d = deltas.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  if (!d.length) return { frames: 0, p50: 0, p95: 0, max: 0, longFrames: 0 };
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    frames: d.length,
    p50: r(percentile(d, 0.5)),
    p95: r(percentile(d, 0.95)),
    max: r(d[d.length - 1]),
    longFrames: d.filter((x) => x > LONG_FRAME_MS).length,
  };
}

export interface OrbitOptions { seconds?: number; degPerSec?: number; pitch?: number }

/**
 * Orbits the camera round the current centre for `seconds`, turning the bearing at `degPerSec` with one jumpTo per
 * requestAnimationFrame, and returns the time between consecutive frames. Every jumpTo asks MapLibre for a repaint,
 * so each frame draws the whole scene (basemap, context buildings, envelope and design). `pitch`, when given, is set
 * before the first frame. The camera is put back where it was at the end.
 */
export function measureOrbit(map: MlMap, { seconds = 4, degPerSec = 45, pitch }: OrbitOptions = {}): Promise<FrameStats> {
  const start = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  if (pitch !== undefined) map.jumpTo({ pitch });
  return new Promise((resolve) => {
    const deltas: number[] = [];
    let t0 = -1, prev = -1;
    const step = (t: number) => {
      if (t0 < 0) t0 = t;
      else deltas.push(t - prev);
      prev = t;
      if (t - t0 >= seconds * 1000) {
        map.jumpTo(start);
        resolve(frameStats(deltas));
        return;
      }
      map.jumpTo({ bearing: start.bearing + (degPerSec * (t - t0)) / 1000 });
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
