export interface TimerProbeResult {
  resolutionMs: number;
  crossOriginIsolated: boolean;
  label: string;
}

/**
 * Returns the highest-precision timestamp available for a DOM event.
 * Falls back to `performance.now()` if `event.timeStamp` uses a different epoch
 * or is invalid (e.g., synthetic events or older WebKit builds).
 */
export function getEventTimeMs(e: Event): number {
  const perfNow = performance.now();
  const ts = e.timeStamp;
  if (Number.isFinite(ts) && ts > 0 && Math.abs(ts - perfNow) < 10_000) {
    return ts;
  }
  return perfNow;
}

/**
 * Empirically probes the browser's `performance.now()` clock granularity.
 * Bounded to at most 2,000 iterations and 2 ms wall time so it never stalls startup.
 */
export function probeTimerResolution(): TimerProbeResult {
  const crossOriginIsolated =
    typeof window !== 'undefined' && window.crossOriginIsolated === true;

  let minDelta = Number.POSITIVE_INFINITY;
  const start = performance.now();
  let prev = start;

  for (let i = 0; i < 2000; i++) {
    const now = performance.now();
    const delta = now - prev;
    if (delta > 0 && delta < minDelta) {
      minDelta = delta;
    }
    prev = now;
    if (now - start > 2) break;
  }

  const resolutionMs = Number.isFinite(minDelta) ? minDelta : 1.0;

  let label: string;
  if (resolutionMs <= 0.02) {
    label = crossOriginIsolated ? '<0.02 ms (COI)' : '<0.02 ms';
  } else if (resolutionMs < 0.08) {
    label = `~${resolutionMs.toFixed(2)} ms${crossOriginIsolated ? ' (COI)' : ''}`;
  } else if (resolutionMs < 0.25) {
    label = `~${resolutionMs.toFixed(2)} ms (Clamped)`;
  } else {
    label = `~${resolutionMs.toFixed(2)} ms (Coarse)`;
  }

  return {
    resolutionMs,
    crossOriginIsolated,
    label,
  };
}
