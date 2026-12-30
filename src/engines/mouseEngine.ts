import type { MouseExportSnapshot } from './exportTypes';

export type CaptureMode = 'raw' | 'coalesced';
export type MouseButtonId = 0 | 1 | 2 | 3 | 4;

export interface ButtonMeta {
  id: MouseButtonId;
  shortLabel: string;
  name: string;
}

export const MOUSE_BUTTONS: readonly ButtonMeta[] = [
  { id: 0, shortLabel: 'LMB', name: 'Left Button' },
  { id: 2, shortLabel: 'RMB', name: 'Right Button' },
  { id: 1, shortLabel: 'MMB', name: 'Middle Button' },
  { id: 3, shortLabel: 'Side 4', name: 'Back / Side 4' },
  { id: 4, shortLabel: 'Side 5', name: 'Forward / Side 5' },
] as const;

export interface ButtonStats {
  id: MouseButtonId;
  shortLabel: string;
  name: string;
  clicks: number;
  chatterCount: number;
  isDown: boolean;
  lastHoldMs: number | null;
  lastGapMs: number | null;
  minGapMs: number | null;
}

export interface ClickLogEntry {
  seq: number;
  button: MouseButtonId;
  shortLabel: string;
  timestamp: number;
  interClickGapMs: number | null;
  holdDurationMs: number | null;
  isChatter: boolean;
  thresholdMs: number;
}

export interface MouseHistogram {
  bins: number[];
  minMs: number;
  maxMs: number;
  maxBinCount: number;
  meanMs: number;
  stdDevMs: number;
  sampleCount: number;
}

export interface MouseSnapshot {
  captureMode: CaptureMode;
  currentHz: number;
  peakHz: number;
  avgHz: number;
  meanIntervalMs: number;
  stdDevMs: number;
  p99IntervalMs: number;
  totalPackets: number;
  filteredIdleCount: number;
  sampleCount: number;
  isActive: boolean;
  chatterThresholdMs: number;
  totalClicks: number;
  totalChatter: number;
  buttonStats: ButtonStats[];
  clickLog: ClickLogEntry[];
}

const INTERVAL_CAP = 2048;
const RECENT_TS_CAP = 4096;
const TIMELINE_CAP = 240; // ~4 seconds at 60 fps
const TRAIL_CAP = 512;
const CLICK_LOG_CAP = 10;
const IDLE_GAP_MS = 100;
const WINDOW_HZ_MS = 250;
const ACTIVE_STALE_MS = 300;
const PEAK_MIN_SAMPLES = 8;

const BUTTON_LABEL_MAP: Record<MouseButtonId, string> = {
  0: 'LMB',
  1: 'MMB',
  2: 'RMB',
  3: 'Side 4',
  4: 'Side 5',
};

const BUTTON_NAME_MAP: Record<MouseButtonId, string> = {
  0: 'Left Button',
  1: 'Middle Button',
  2: 'Right Button',
  3: 'Back / Side 4',
  4: 'Forward / Side 5',
};

interface InternalButtonState {
  clicks: number;
  chatterCount: number;
  lastDownTs: number | null;
  activeDownTs: number | null;
  activeLogSeq: number | null;
  lastHoldMs: number | null;
  lastGapMs: number | null;
  minGapMs: number | null;
}

function isSupportedButton(button: number): button is MouseButtonId {
  return button >= 0 && button <= 4;
}

export class MouseEngine {
  readonly captureMode: CaptureMode;

  // Ring buffers — zero allocations on input events
  private readonly intervals = new Float64Array(INTERVAL_CAP);
  private intervalHead = 0;
  private intervalCount = 0;

  private readonly recentTs = new Float64Array(RECENT_TS_CAP);
  private recentTsHead = 0;
  private recentTsCount = 0;

  readonly timelineHz = new Float32Array(TIMELINE_CAP);
  timelineHead = 0;
  timelineCount = 0;

  readonly trailX = new Float32Array(TRAIL_CAP);
  readonly trailY = new Float32Array(TRAIL_CAP);
  readonly trailTime = new Float64Array(TRAIL_CAP);
  trailHead = 0;
  trailCount = 0;

  // Virtual cursor for Pointer Lock mode (in CSS pixel coordinates)
  arenaWidth = 800;
  arenaHeight = 280;
  virtualX = 400;
  virtualY = 140;
  private virtualInitialized = false;

  // Scratch buffer for sorting P99 without allocating per snapshot
  private readonly sortScratch = new Float64Array(INTERVAL_CAP);

  // Burst de-quantization state for clamped browser clocks at 2–8 kHz
  private lastPacketTs: number | null = null;
  private sameTsBurstCount = 0;

  private totalPackets = 0;
  private filteredIdleCount = 0;
  private peakHz = 0;

  // Switch chatter tester state
  chatterThresholdMs = 45;
  private clickSeq = 0;
  private totalClicks = 0;
  private totalChatter = 0;
  private readonly buttonStates: Record<MouseButtonId, InternalButtonState>;
  private clickLog: ClickLogEntry[] = [];

  // Dirty revision counter read by throttled React sync
  version = 0;
  private lastTimelineSampleMs = 0;

  constructor() {
    this.captureMode =
      typeof window !== 'undefined' && 'onpointerrawupdate' in window
        ? 'raw'
        : 'coalesced';

    this.buttonStates = {
      0: this.createEmptyButtonState(),
      1: this.createEmptyButtonState(),
      2: this.createEmptyButtonState(),
      3: this.createEmptyButtonState(),
      4: this.createEmptyButtonState(),
    };
  }

  private createEmptyButtonState(): InternalButtonState {
    return {
      clicks: 0,
      chatterCount: 0,
      lastDownTs: null,
      activeDownTs: null,
      activeLogSeq: null,
      lastHoldMs: null,
      lastGapMs: null,
      minGapMs: null,
    };
  }

  setArenaSize(width: number, height: number): void {
    const w = Math.max(100, width);
    const h = Math.max(100, height);
    if (!this.virtualInitialized) {
      this.virtualX = w / 2;
      this.virtualY = h / 2;
      this.virtualInitialized = true;
    } else {
      this.virtualX = Math.min(w, Math.max(0, this.virtualX));
      this.virtualY = Math.min(h, Math.max(0, this.virtualY));
    }
    this.arenaWidth = w;
    this.arenaHeight = h;
  }

  setChatterThreshold(ms: number): void {
    this.chatterThresholdMs = Math.max(10, Math.min(120, Math.round(ms)));
    this.version++;
  }

  ingestSample(
    ts: number,
    localX: number,
    localY: number,
    dx: number,
    dy: number,
    isPointerLocked: boolean,
  ): void {
    this.totalPackets++;

    // Push into sliding timestamp window for instantaneous Hz
    this.recentTs[this.recentTsHead] = ts;
    this.recentTsHead = (this.recentTsHead + 1) % RECENT_TS_CAP;
    if (this.recentTsCount < RECENT_TS_CAP) this.recentTsCount++;

    // Burst de-quantization & idle gap filtering
    if (this.lastPacketTs !== null) {
      const dt = ts - this.lastPacketTs;
      if (dt > IDLE_GAP_MS) {
        // Ignore idle pause so average/jitter metrics stay clean
        this.filteredIdleCount++;
        this.sameTsBurstCount = 0;
        this.lastPacketTs = ts;
      } else if (dt <= 0) {
        // Browser timer quantized multiple rapid packets to the same timestamp
        this.sameTsBurstCount++;
      } else {
        const count = this.sameTsBurstCount + 1;
        const effectiveDt = dt / count;
        for (let i = 0; i < count; i++) {
          this.pushInterval(effectiveDt);
        }
        this.sameTsBurstCount = 0;
        this.lastPacketTs = ts;
      }
    } else {
      this.lastPacketTs = ts;
    }

    // Update motion trail coordinates
    let px: number;
    let py: number;
    if (isPointerLocked) {
      this.virtualX += dx;
      this.virtualY += dy;
      const w = this.arenaWidth;
      const h = this.arenaHeight;
      if (this.virtualX < 0) this.virtualX = ((this.virtualX % w) + w) % w;
      else if (this.virtualX > w) this.virtualX = this.virtualX % w;
      if (this.virtualY < 0) this.virtualY = ((this.virtualY % h) + h) % h;
      else if (this.virtualY > h) this.virtualY = this.virtualY % h;
      px = this.virtualX;
      py = this.virtualY;
    } else {
      px = localX;
      py = localY;
      this.virtualX = localX;
      this.virtualY = localY;
      this.virtualInitialized = true;
    }

    this.trailX[this.trailHead] = px;
    this.trailY[this.trailHead] = py;
    this.trailTime[this.trailHead] = ts;
    this.trailHead = (this.trailHead + 1) % TRAIL_CAP;
    if (this.trailCount < TRAIL_CAP) this.trailCount++;

    // Update peak Hz opportunistically using the sliding window
    const instHz = this.computeWindowHz(ts);
    if (instHz > this.peakHz) {
      this.peakHz = instHz;
    }

    this.version++;
  }

  private pushInterval(dtMs: number): void {
    this.intervals[this.intervalHead] = dtMs;
    this.intervalHead = (this.intervalHead + 1) % INTERVAL_CAP;
    if (this.intervalCount < INTERVAL_CAP) this.intervalCount++;
  }

  /**
   * Computes instantaneous polling rate over a 250 ms sliding window.
   * Resilient to 0.1 ms timer clamping even at 8,000 Hz.
   */
  computeWindowHz(now: number): number {
    if (this.recentTsCount < 2 || this.lastPacketTs === null) return 0;
    if (now - this.lastPacketTs > ACTIVE_STALE_MS) return 0;

    const cutoff = now - WINDOW_HZ_MS;
    let countInWindow = 0;
    let oldestTs = this.lastPacketTs;
    let newestTs = 0;

    for (let i = 0; i < this.recentTsCount; i++) {
      const idx = (this.recentTsHead - 1 - i + RECENT_TS_CAP) % RECENT_TS_CAP;
      const t = this.recentTs[idx];
      if (t < cutoff) break;
      countInWindow++;
      if (t < oldestTs) oldestTs = t;
      if (t > newestTs) newestTs = t;
    }

    if (countInWindow < PEAK_MIN_SAMPLES) {
      return 0;
    }

    const span = newestTs - oldestTs;
    if (span <= 1) return 0;

    // Using (n - 1) / span avoids overcounting endpoint intervals
    const hz = ((countInWindow - 1) * 1000) / span;
    return Math.min(16_000, hz);
  }

  /**
   * Called once per animation frame by the Polling Timeline canvas.
   * Keeps the 60fps chart moving smoothly even when the mouse pauses.
   */
  sampleTimeline(now: number): number {
    if (this.lastTimelineSampleMs > 0 && now - this.lastTimelineSampleMs < 14) {
      return this.getLatestTimelineHz();
    }
    this.lastTimelineSampleMs = now;
    const hz = this.computeWindowHz(now);
    this.timelineHz[this.timelineHead] = hz;
    this.timelineHead = (this.timelineHead + 1) % TIMELINE_CAP;
    if (this.timelineCount < TIMELINE_CAP) this.timelineCount++;
    return hz;
  }

  private getLatestTimelineHz(): number {
    if (this.timelineCount === 0) return 0;
    const idx = (this.timelineHead - 1 + TIMELINE_CAP) % TIMELINE_CAP;
    return this.timelineHz[idx];
  }

  getTimelineCapacity(): number {
    return TIMELINE_CAP;
  }

  getTrailCapacity(): number {
    return TRAIL_CAP;
  }

  private computeStats(): {
    meanMs: number;
    stdDevMs: number;
    p99Ms: number;
    avgHz: number;
  } {
    const n = this.intervalCount;
    if (n === 0) {
      return { meanMs: 0, stdDevMs: 0, p99Ms: 0, avgHz: 0 };
    }

    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = this.intervals[i];
      sum += v;
      this.sortScratch[i] = v;
    }
    const meanMs = sum / n;

    let sqDiffSum = 0;
    for (let i = 0; i < n; i++) {
      const d = this.intervals[i] - meanMs;
      sqDiffSum += d * d;
    }
    const stdDevMs = n > 1 ? Math.sqrt(sqDiffSum / (n - 1)) : 0;

    // Partial slice sort on pre-allocated scratch typed array
    const slice = this.sortScratch.subarray(0, n);
    slice.sort();
    const p99Index = Math.min(n - 1, Math.floor(n * 0.99));
    const p99Ms = slice[p99Index];

    const avgHz = meanMs > 0 ? 1000 / meanMs : 0;
    return { meanMs, stdDevMs, p99Ms, avgHz };
  }

  getHistogram(binCount = 28): MouseHistogram {
    const n = this.intervalCount;
    const bins = new Array<number>(binCount).fill(0);
    if (n === 0) {
      return {
        bins,
        minMs: 0,
        maxMs: 4,
        maxBinCount: 1,
        meanMs: 0,
        stdDevMs: 0,
        sampleCount: 0,
      };
    }

    const { meanMs, stdDevMs, p99Ms } = this.computeStats();
    const minMs = 0;
    // Dynamically frame the main cluster + spikes clearly across 125 Hz to 8000 Hz
    const dynamicMax = Math.max(meanMs * 2.2, p99Ms * 1.35, 0.5);
    let maxMs: number;
    if (dynamicMax <= 0.6) maxMs = 0.6;
    else if (dynamicMax <= 1.2) maxMs = 1.2;
    else if (dynamicMax <= 2.5) maxMs = 2.5;
    else if (dynamicMax <= 5) maxMs = 5;
    else if (dynamicMax <= 10) maxMs = 10;
    else if (dynamicMax <= 16) maxMs = 16;
    else maxMs = Math.min(100, Math.ceil(dynamicMax / 5) * 5);

    const span = maxMs - minMs;
    let maxBinCount = 1;

    for (let i = 0; i < n; i++) {
      const v = this.intervals[i];
      let b = Math.floor(((v - minMs) / span) * binCount);
      if (b < 0) b = 0;
      else if (b >= binCount) b = binCount - 1;
      bins[b]++;
      if (bins[b] > maxBinCount) maxBinCount = bins[b];
    }

    return {
      bins,
      minMs,
      maxMs,
      maxBinCount,
      meanMs,
      stdDevMs,
      sampleCount: n,
    };
  }

  handleButtonDown(button: number, ts: number): void {
    if (!isSupportedButton(button)) return;
    const state = this.buttonStates[button];

    const interClickGapMs =
      state.lastDownTs !== null ? Math.max(0, ts - state.lastDownTs) : null;
    const isChatter =
      interClickGapMs !== null && interClickGapMs < this.chatterThresholdMs;

    state.clicks++;
    state.lastDownTs = ts;
    state.activeDownTs = ts;
    state.lastGapMs = interClickGapMs;
    if (
      interClickGapMs !== null &&
      (state.minGapMs === null || interClickGapMs < state.minGapMs)
    ) {
      state.minGapMs = interClickGapMs;
    }

    this.totalClicks++;
    if (isChatter) {
      state.chatterCount++;
      this.totalChatter++;
    }

    const seq = ++this.clickSeq;
    state.activeLogSeq = seq;

    const entry: ClickLogEntry = {
      seq,
      button,
      shortLabel: BUTTON_LABEL_MAP[button],
      timestamp: ts,
      interClickGapMs,
      holdDurationMs: null,
      isChatter,
      thresholdMs: this.chatterThresholdMs,
    };

    this.clickLog.unshift(entry);
    if (this.clickLog.length > CLICK_LOG_CAP) {
      this.clickLog.length = CLICK_LOG_CAP;
    }

    this.version++;
  }

  handleButtonUp(button: number, ts: number): void {
    if (!isSupportedButton(button)) return;
    const state = this.buttonStates[button];
    if (state.activeDownTs === null) return;

    const holdMs = Math.max(0, ts - state.activeDownTs);
    state.lastHoldMs = holdMs;

    if (state.activeLogSeq !== null) {
      const entry = this.clickLog.find((c) => c.seq === state.activeLogSeq);
      if (entry) {
        entry.holdDurationMs = holdMs;
      }
    }

    state.activeDownTs = null;
    state.activeLogSeq = null;
    this.version++;
  }

  releaseAllButtons(): void {
    let changed = false;
    for (const meta of MOUSE_BUTTONS) {
      const state = this.buttonStates[meta.id];
      if (state.activeDownTs !== null) {
        state.activeDownTs = null;
        state.activeLogSeq = null;
        changed = true;
      }
    }
    if (changed) this.version++;
  }

  getSnapshot(now: number): MouseSnapshot {
    const currentHz = this.computeWindowHz(now);
    const { meanMs, stdDevMs, p99Ms, avgHz } = this.computeStats();
    const isActive =
      this.lastPacketTs !== null && now - this.lastPacketTs <= ACTIVE_STALE_MS;

    const buttonStats: ButtonStats[] = MOUSE_BUTTONS.map((meta) => {
      const s = this.buttonStates[meta.id];
      return {
        id: meta.id,
        shortLabel: BUTTON_LABEL_MAP[meta.id],
        name: BUTTON_NAME_MAP[meta.id],
        clicks: s.clicks,
        chatterCount: s.chatterCount,
        isDown: s.activeDownTs !== null,
        lastHoldMs: s.lastHoldMs,
        lastGapMs: s.lastGapMs,
        minGapMs: s.minGapMs,
      };
    });

    return {
      captureMode: this.captureMode,
      currentHz,
      peakHz: this.peakHz,
      avgHz,
      meanIntervalMs: meanMs,
      stdDevMs,
      p99IntervalMs: p99Ms,
      totalPackets: this.totalPackets,
      filteredIdleCount: this.filteredIdleCount,
      sampleCount: this.intervalCount,
      isActive,
      chatterThresholdMs: this.chatterThresholdMs,
      totalClicks: this.totalClicks,
      totalChatter: this.totalChatter,
      buttonStats,
      clickLog: this.clickLog.map((e) => ({ ...e })),
    };
  }

  getExportSnapshot(timerLabel: string): MouseExportSnapshot {
    const snap = this.getSnapshot(performance.now());
    const timeline: number[] = [];
    for (let i = 0; i < this.timelineCount; i++) {
      const idx = (this.timelineHead - this.timelineCount + i + TIMELINE_CAP) % TIMELINE_CAP;
      timeline.push(this.timelineHz[idx]);
    }
    return {
      kind: 'mouse',
      capturedAt: new Date().toISOString(),
      captureMode: snap.captureMode,
      timerLabel,
      peakHz: snap.peakHz,
      avgHz: snap.avgHz,
      meanIntervalMs: snap.meanIntervalMs,
      stdDevMs: snap.stdDevMs,
      p99IntervalMs: snap.p99IntervalMs,
      totalChatter: snap.totalChatter,
      totalClicks: snap.totalClicks,
      sampleCount: snap.sampleCount,
      totalPackets: snap.totalPackets,
      timelineHz: timeline,
      histogram: this.getHistogram(28),
    };
  }

  reset(): void {
    this.intervals.fill(0);
    this.intervalHead = 0;
    this.intervalCount = 0;

    this.recentTs.fill(0);
    this.recentTsHead = 0;
    this.recentTsCount = 0;

    this.timelineHz.fill(0);
    this.timelineHead = 0;
    this.timelineCount = 0;
    this.lastTimelineSampleMs = 0;

    this.trailX.fill(0);
    this.trailY.fill(0);
    this.trailTime.fill(0);
    this.trailHead = 0;
    this.trailCount = 0;

    this.virtualX = this.arenaWidth / 2;
    this.virtualY = this.arenaHeight / 2;

    this.lastPacketTs = null;
    this.sameTsBurstCount = 0;
    this.totalPackets = 0;
    this.filteredIdleCount = 0;
    this.peakHz = 0;

    this.clickSeq = 0;
    this.totalClicks = 0;
    this.totalChatter = 0;
    this.clickLog = [];
    for (const meta of MOUSE_BUTTONS) {
      this.buttonStates[meta.id] = this.createEmptyButtonState();
    }

    this.version++;
  }
}
