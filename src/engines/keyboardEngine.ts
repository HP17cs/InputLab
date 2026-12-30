import type { KeyboardExportSnapshot } from './exportTypes';

export interface TapRecord {
  id: number;
  code: string;
  label: string;
  durationMs: number;
  timestamp: number;
}

export type SocdKind = 'clean' | 'overlap' | 'gap';

export interface SocdTransition {
  id: number;
  fromCode: string;
  toCode: string;
  fromLabel: string;
  toLabel: string;
  /** Signed ms: +X.X = overlap, -X.X = gap/dead-time, 0.0 = perfect handoff */
  deltaMs: number;
  kind: SocdKind;
  timestamp: number;
}

export interface ScanEstimate {
  minDeltaMs: number | null;
  estimatedHz: number | null;
  sampleCount: number;
}

export interface KeyboardSnapshot {
  heldCount: number;
  maxNkro: number;
  testedCount: number;
  lastTapMs: number | null;
  shortestTapMs: number | null;
  avgTapMs: number | null;
  totalTaps: number;
  taps: TapRecord[];
  scanEstimate: ScanEstimate;
  pairA: string;
  pairB: string;
  pairALabel: string;
  pairBLabel: string;
  pairAHeld: boolean;
  pairBHeld: boolean;
  socdTransitions: SocdTransition[];
  socdAvgOffsetMs: number | null;
  socdCleanRatePct: number | null;
  socdConsistencyScore: number | null;
}

const TAP_CAP = 30;
const SOCD_CAP = 12;
const SCAN_DELTA_CAP = 256;
const SOCD_MAX_GAP_MS = 600;
const SOCD_CLEAN_THRESHOLD_MS = 10;
const COMMON_SCAN_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;

export function formatKeyCodeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: 'SPACE',
    ShiftLeft: 'L-SHF',
    ShiftRight: 'R-SHF',
    ControlLeft: 'L-CTL',
    ControlRight: 'R-CTL',
    AltLeft: 'L-ALT',
    AltRight: 'R-ALT',
    MetaLeft: 'L-WIN',
    MetaRight: 'R-WIN',
    Enter: 'ENTER',
    Backspace: 'BKSP',
    Tab: 'TAB',
    CapsLock: 'CAPS',
    Escape: 'ESC',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Delete: 'DEL',
    Insert: 'INS',
    Home: 'HOME',
    End: 'END',
    PageUp: 'PGUP',
    PageDown: 'PGDN',
  };
  return map[code] ?? code;
}

interface PendingOverlap {
  fromCode: string;
  toCode: string;
  startTs: number;
}

export class KeyboardEngine {
  readonly heldKeys = new Map<string, number>();
  readonly testedKeys = new Set<string>();
  private maxNkro = 0;

  // Tap bench state
  private tapIdSeq = 0;
  private taps: TapRecord[] = [];
  private lastTapMs: number | null = null;
  private shortestTapMs: number | null = null;
  private totalTapSumMs = 0;
  private totalTaps = 0;

  // Scan interval quantization estimator
  private lastEventTs: number | null = null;
  private readonly scanDeltas = new Float64Array(SCAN_DELTA_CAP);
  private scanHead = 0;
  private scanCount = 0;
  private readonly scanScratch = new Float64Array(SCAN_DELTA_CAP);

  // SOCD / Counter-strafe state
  pairA = 'KeyA';
  pairB = 'KeyD';
  private socdIdSeq = 0;
  private socdTransitions: SocdTransition[] = [];
  private pendingOverlap: PendingOverlap | null = null;
  private lastPairUp: { code: string; ts: number } | null = null;

  version = 0;

  setSocdPair(codeA: string, codeB: string): void {
    if (codeA === codeB) return;
    this.pairA = codeA;
    this.pairB = codeB;
    this.socdTransitions = [];
    this.pendingOverlap = null;
    this.lastPairUp = null;
    this.version++;
  }

  private recordScanDelta(ts: number): void {
    if (this.lastEventTs !== null) {
      const dt = ts - this.lastEventTs;
      if (dt >= 0.12 && dt <= 50) {
        this.scanDeltas[this.scanHead] = dt;
        this.scanHead = (this.scanHead + 1) % SCAN_DELTA_CAP;
        if (this.scanCount < SCAN_DELTA_CAP) this.scanCount++;
      }
    }
    this.lastEventTs = ts;
  }

  private isPairKey(code: string): boolean {
    return code === this.pairA || code === this.pairB;
  }

  private oppositePairKey(code: string): string {
    return code === this.pairA ? this.pairB : this.pairA;
  }

  private pushSocdTransition(
    fromCode: string,
    toCode: string,
    rawDeltaMs: number,
    timestamp: number,
  ): void {
    const deltaMs = Math.abs(rawDeltaMs) < 0.05 ? 0 : rawDeltaMs;
    const kind: SocdKind =
      Math.abs(deltaMs) < SOCD_CLEAN_THRESHOLD_MS
        ? 'clean'
        : deltaMs > 0
          ? 'overlap'
          : 'gap';

    const entry: SocdTransition = {
      id: ++this.socdIdSeq,
      fromCode,
      toCode,
      fromLabel: formatKeyCodeLabel(fromCode),
      toLabel: formatKeyCodeLabel(toCode),
      deltaMs,
      kind,
      timestamp,
    };

    this.socdTransitions.push(entry);
    if (this.socdTransitions.length > SOCD_CAP) {
      this.socdTransitions.shift();
    }
  }

  handleKeyDown(code: string, _label: string, ts: number): void {
    // Guard against duplicate keydown if OS/browser fires repeat without e.repeat
    if (this.heldKeys.has(code)) return;

    this.recordScanDelta(ts);
    this.heldKeys.set(code, ts);
    this.testedKeys.add(code);

    if (this.heldKeys.size > this.maxNkro) {
      this.maxNkro = this.heldKeys.size;
    }

    // SOCD / Counter-strafe detection
    if (this.isPairKey(code)) {
      const other = this.oppositePairKey(code);
      if (this.heldKeys.has(other)) {
        // Both keys held simultaneously → wait for release to measure exact overlap duration
        this.pendingOverlap = {
          fromCode: other,
          toCode: code,
          startTs: ts,
        };
        this.lastPairUp = null;
      } else if (
        this.lastPairUp &&
        this.lastPairUp.code === other &&
        ts - this.lastPairUp.ts <= SOCD_MAX_GAP_MS
      ) {
        // Released previous key, now pressed opposite key → gap / dead-time
        const gapMs = -(ts - this.lastPairUp.ts);
        this.pushSocdTransition(other, code, gapMs, ts);
        this.lastPairUp = null;
      } else {
        this.lastPairUp = null;
      }
    }

    this.version++;
  }

  handleKeyUp(code: string, ts: number): void {
    const downTs = this.heldKeys.get(code);
    if (downTs === undefined) return;

    this.recordScanDelta(ts);
    this.heldKeys.delete(code);

    const durationMs = Math.max(0, ts - downTs);
    if (durationMs < 5_000) {
      this.lastTapMs = durationMs;
      this.totalTapSumMs += durationMs;
      this.totalTaps++;
      if (this.shortestTapMs === null || durationMs < this.shortestTapMs) {
        this.shortestTapMs = durationMs;
      }
      this.taps.push({
        id: ++this.tapIdSeq,
        code,
        label: formatKeyCodeLabel(code),
        durationMs,
        timestamp: ts,
      });
      if (this.taps.length > TAP_CAP) {
        this.taps.shift();
      }
    }

    // Complete pending SOCD overlap or record pair release timestamp
    if (this.isPairKey(code)) {
      if (this.pendingOverlap) {
        if (
          code === this.pendingOverlap.fromCode ||
          code === this.pendingOverlap.toCode
        ) {
          const overlapMs = Math.max(0, ts - this.pendingOverlap.startTs);
          this.pushSocdTransition(
            this.pendingOverlap.fromCode,
            this.pendingOverlap.toCode,
            overlapMs,
            ts,
          );
          this.pendingOverlap = null;
          // Do not double-count this release as a gap start for an already completed overlap
          this.lastPairUp = null;
        }
      } else {
        this.lastPairUp = { code, ts };
      }
    }

    this.version++;
  }

  releaseAllKeys(): void {
    if (this.heldKeys.size === 0 && this.pendingOverlap === null) return;
    this.heldKeys.clear();
    this.pendingOverlap = null;
    this.lastPairUp = null;
    this.version++;
  }

  private computeScanEstimate(): ScanEstimate {
    const n = this.scanCount;
    if (n < 4) {
      return { minDeltaMs: null, estimatedHz: null, sampleCount: n };
    }

    for (let i = 0; i < n; i++) {
      this.scanScratch[i] = this.scanDeltas[i];
    }
    const slice = this.scanScratch.subarray(0, n);
    slice.sort();

    // Use the 5th percentile (at least index 0) to reject a single OS scheduling quirk
    const p05Idx = n >= 16 ? Math.floor(n * 0.05) : 0;
    const minDeltaMs = slice[p05Idx];
    const rawHz = minDeltaMs > 0 ? 1000 / minDeltaMs : 0;

    let nearestHz: number = COMMON_SCAN_RATES[0];
    let bestRatio = Number.POSITIVE_INFINITY;
    for (const rate of COMMON_SCAN_RATES) {
      const ratio = Math.abs(Math.log2(rawHz / rate));
      if (ratio < bestRatio) {
        bestRatio = ratio;
        nearestHz = rate;
      }
    }

    return {
      minDeltaMs,
      estimatedHz: nearestHz,
      sampleCount: n,
    };
  }

  private computeSocdMetrics(): {
    avgOffsetMs: number | null;
    cleanRatePct: number | null;
    consistencyScore: number | null;
  } {
    const items = this.socdTransitions;
    const n = items.length;
    if (n === 0) {
      return {
        avgOffsetMs: null,
        cleanRatePct: null,
        consistencyScore: null,
      };
    }

    let sumSigned = 0;
    let sumAbs = 0;
    let cleanCount = 0;
    for (const t of items) {
      sumSigned += t.deltaMs;
      sumAbs += Math.abs(t.deltaMs);
      if (t.kind === 'clean') cleanCount++;
    }

    const avgOffsetMs = sumSigned / n;
    const avgAbs = sumAbs / n;
    const cleanRatePct = (cleanCount / n) * 100;

    let varianceSum = 0;
    for (const t of items) {
      const d = t.deltaMs - avgOffsetMs;
      varianceSum += d * d;
    }
    const stdDev = n > 1 ? Math.sqrt(varianceSum / (n - 1)) : 0;

    // Score blends proximity to 0 ms (50%), clean hit rate (30%), and low spread (20%)
    const proximityScore = Math.max(0, 100 - avgAbs * 1.6);
    const spreadScore = Math.max(0, 100 - stdDev * 1.8);
    const consistencyScore = Math.round(
      Math.max(
        0,
        Math.min(100, proximityScore * 0.5 + cleanRatePct * 0.3 + spreadScore * 0.2),
      ),
    );

    return {
      avgOffsetMs,
      cleanRatePct,
      consistencyScore,
    };
  }

  getSnapshot(): KeyboardSnapshot {
    const socd = this.computeSocdMetrics();
    return {
      heldCount: this.heldKeys.size,
      maxNkro: this.maxNkro,
      testedCount: this.testedKeys.size,
      lastTapMs: this.lastTapMs,
      shortestTapMs: this.shortestTapMs,
      avgTapMs: this.totalTaps > 0 ? this.totalTapSumMs / this.totalTaps : null,
      totalTaps: this.totalTaps,
      taps: [...this.taps],
      scanEstimate: this.computeScanEstimate(),
      pairA: this.pairA,
      pairB: this.pairB,
      pairALabel: formatKeyCodeLabel(this.pairA),
      pairBLabel: formatKeyCodeLabel(this.pairB),
      pairAHeld: this.heldKeys.has(this.pairA),
      pairBHeld: this.heldKeys.has(this.pairB),
      socdTransitions: [...this.socdTransitions],
      socdAvgOffsetMs: socd.avgOffsetMs,
      socdCleanRatePct: socd.cleanRatePct,
      socdConsistencyScore: socd.consistencyScore,
    };
  }

  getExportSnapshot(): KeyboardExportSnapshot {
    const snap = this.getSnapshot();
    return {
      kind: 'keyboard',
      capturedAt: new Date().toISOString(),
      shortestTapMs: snap.shortestTapMs,
      avgTapMs: snap.avgTapMs,
      maxNkro: snap.maxNkro,
      testedCount: snap.testedCount,
      totalTaps: snap.totalTaps,
      scanMinDeltaMs: snap.scanEstimate.minDeltaMs,
      scanEstimatedHz: snap.scanEstimate.estimatedHz,
      pairALabel: snap.pairALabel,
      pairBLabel: snap.pairBLabel,
      socdCleanRatePct: snap.socdCleanRatePct,
      socdAvgOffsetMs: snap.socdAvgOffsetMs,
      socdConsistencyScore: snap.socdConsistencyScore,
      taps: snap.taps.map((t) => ({ label: t.label, durationMs: t.durationMs })),
      socdTransitions: snap.socdTransitions.map((t) => ({
        fromLabel: t.fromLabel,
        toLabel: t.toLabel,
        deltaMs: t.deltaMs,
        kind: t.kind,
      })),
    };
  }

  reset(): void {
    this.heldKeys.clear();
    this.testedKeys.clear();
    this.maxNkro = 0;

    this.tapIdSeq = 0;
    this.taps = [];
    this.lastTapMs = null;
    this.shortestTapMs = null;
    this.totalTapSumMs = 0;
    this.totalTaps = 0;

    this.lastEventTs = null;
    this.scanDeltas.fill(0);
    this.scanHead = 0;
    this.scanCount = 0;

    this.socdIdSeq = 0;
    this.socdTransitions = [];
    this.pendingOverlap = null;
    this.lastPairUp = null;

    this.version++;
  }
}
