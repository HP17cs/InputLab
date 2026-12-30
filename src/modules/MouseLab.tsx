import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Info,
  Lock,
  MousePointer2,
  Unlock,
  Zap,
} from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { KpiCard } from '../components/KpiCard';
import {
  MOUSE_BUTTONS,
  MouseEngine,
  type MouseSnapshot,
} from '../engines/mouseEngine';
import type { ExportSnapshot } from '../engines/exportTypes';
import { getEventTimeMs, probeTimerResolution } from '../engines/timerProbe';

export interface MouseLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: { label: string; tone: 'cyan' | 'emerald' | 'amber' }) => void;
}

const REFERENCE_HZ_STEPS = [125, 500, 1000, 2000, 4000, 8000] as const;
const THRESHOLD_PRESETS = [30, 45, 60, 80] as const;

function pickPollingScaleMax(peakVisibleHz: number): number {
  if (peakVisibleHz <= 200) return 250;
  if (peakVisibleHz <= 550) return 600;
  if (peakVisibleHz <= 1150) return 1200;
  if (peakVisibleHz <= 2200) return 2400;
  if (peakVisibleHz <= 4400) return 4600;
  return 8800;
}

function getVisibleGridlines(scaleMax: number): number[] {
  return REFERENCE_HZ_STEPS.filter((hz) => hz <= scaleMax * 0.98);
}

export function MouseLab({
  resetHandlerRef,
  exportHandlerRef,
  onStatusChange,
}: MouseLabProps) {
  const engineRef = useRef<MouseEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new MouseEngine();
  }
  const timerProbe = useMemo(() => probeTimerResolution(), []);

  const arenaRef = useRef<HTMLDivElement | null>(null);
  const lastSyncRef = useRef({ time: 0, version: -1, wasActive: false });
  const liveHzWatermarkRef = useRef<HTMLSpanElement | null>(null);
  const lockedRef = useRef(false);
  const showThresholdFallbackRef = useRef(
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? !CSS.supports('accent-color', 'auto')
      : false,
  );

  const [snapshot, setSnapshot] = useState<MouseSnapshot>(() =>
    engineRef.current!.getSnapshot(performance.now()),
  );
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [showTimingNote, setShowTimingNote] = useState(false);
  const [thresholdUi, setThresholdUi] = useState(45);

  const syncSnapshotNow = useCallback(() => {
    const engine = engineRef.current!;
    const now = performance.now();
    const next = engine.getSnapshot(now);
    lastSyncRef.current = {
      time: now,
      version: engine.version,
      wasActive: next.isActive,
    };
    setSnapshot(next);
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.reset();
    if (liveHzWatermarkRef.current) {
      liveHzWatermarkRef.current.textContent = '0 Hz';
    }
    syncSnapshotNow();
  }, [syncSnapshotNow]);

  useEffect(() => {
    resetHandlerRef.current = handleReset;
    return () => {
      if (resetHandlerRef.current === handleReset) {
        resetHandlerRef.current = null;
      }
    };
  }, [handleReset, resetHandlerRef]);

  useEffect(() => {
    const exporter = () => engineRef.current!.getExportSnapshot(timerProbe.label);
    exportHandlerRef.current = exporter;
    return () => {
      if (exportHandlerRef.current === exporter) {
        exportHandlerRef.current = null;
      }
    };
  }, [exportHandlerRef, timerProbe.label]);

  useEffect(() => {
    lockedRef.current = isPointerLocked;
    if (isPointerLocked) {
      onStatusChange?.({ label: 'POINTER LOCKED', tone: 'emerald' });
    } else if (engineRef.current?.captureMode === 'raw') {
      onStatusChange?.({ label: 'RAW READY', tone: 'cyan' });
    } else {
      onStatusChange?.({ label: 'COALESCED MODE', tone: 'amber' });
    }
  }, [isPointerLocked, onStatusChange]);

  const togglePointerLock = useCallback(() => {
    const arena = arenaRef.current;
    if (!arena) return;

    if (document.pointerLockElement === arena) {
      document.exitPointerLock?.();
      return;
    }

    try {
      const result = arena.requestPointerLock({
        unadjustedMovement: true,
      } as PointerLockOptions) as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Graceful fallback if unadjustedMovement is unsupported by OS/browser
          try {
            arena.requestPointerLock?.();
          } catch {
            // Ignore denied lock
          }
        });
      }
    } catch {
      try {
        arena.requestPointerLock?.();
      } catch {
        // Ignore denied lock
      }
    }
  }, []);

  // High-frequency pointer capture (zero React state updates per event)
  useEffect(() => {
    const arena = arenaRef.current;
    const engine = engineRef.current!;
    if (!arena) return;

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === arena;
      lockedRef.current = locked;
      setIsPointerLocked(locked);
    };

    const ingestPointerEvent = (rawEvent: Event) => {
      const e = rawEvent as PointerEvent;
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') {
        return;
      }

      const locked = document.pointerLockElement === arena;
      // When unlocked, ignore events fired on document outside the arena
      if (!locked && !arena.contains(e.target as Node | null)) {
        return;
      }

      const rect = arena.getBoundingClientRect();
      const events: PointerEvent[] =
        engine.captureMode === 'coalesced' &&
        typeof e.getCoalescedEvents === 'function'
          ? e.getCoalescedEvents()
          : [e];

      const list = events.length > 0 ? events : [e];
      for (let i = 0; i < list.length; i++) {
        const sub = list[i];
        const ts = getEventTimeMs(sub);
        const localX = Math.max(0, Math.min(rect.width, sub.clientX - rect.left));
        const localY = Math.max(0, Math.min(rect.height, sub.clientY - rect.top));
        engine.ingestSample(
          ts,
          localX,
          localY,
          sub.movementX || 0,
          sub.movementY || 0,
          locked,
        );
      }
    };

    const eventName =
      engine.captureMode === 'raw' ? 'pointerrawupdate' : 'pointermove';

    // Listen on document when locked and also handle unlocked inside arena via containment check
    document.addEventListener(eventName, ingestPointerEvent, { passive: true });
    document.addEventListener('pointerlockchange', handlePointerLockChange);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (document.querySelector('dialog[open]')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'button' ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      togglePointerLock();
    };

    const handleBlur = () => {
      engine.releaseAllButtons();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleBlur);

    return () => {
      document.removeEventListener(eventName, ingestPointerEvent);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleBlur);
      if (document.pointerLockElement === arena) {
        document.exitPointerLock?.();
      }
    };
  }, [togglePointerLock]);

  // Throttled ~18 Hz UI KPI synchronization loop (decoupled from input events)
  useEffect(() => {
    let rafId: number | null = null;

    const tick = (now: number) => {
      const engine = engineRef.current!;
      const elapsed = now - lastSyncRef.current.time;
      if (elapsed >= 55) {
        const snap = engine.getSnapshot(now);
        const dirty =
          engine.version !== lastSyncRef.current.version ||
          snap.isActive !== lastSyncRef.current.wasActive;

        if (dirty) {
          lastSyncRef.current = {
            time: now,
            version: engine.version,
            wasActive: snap.isActive,
          };
          setSnapshot(snap);
        } else {
          lastSyncRef.current.time = now;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Canvas 1: Motion Trail Pad
  const handleTrailResize = useCallback((width: number, height: number) => {
    engineRef.current?.setArenaSize(width, height);
  }, []);

  const drawTrail = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, now: number) => {
      const engine = engineRef.current!;
      ctx.clearRect(0, 0, width, height);

      // Crosshair reference lines
      ctx.save();
      ctx.strokeStyle = 'rgba(30, 37, 48, 0.7)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      ctx.restore();

      const liveHz = engine.computeWindowHz(now);
      if (liveHzWatermarkRef.current) {
        liveHzWatermarkRef.current.textContent = `${Math.round(liveHz)} Hz`;
      }

      const cap = engine.getTrailCapacity();
      const count = engine.trailCount;
      if (count === 0) return;

      const fadeMs = 750;
      let prevX = 0;
      let prevY = 0;
      let hasPrev = false;

      // Draw chronologically oldest -> newest
      for (let i = count - 1; i >= 0; i--) {
        const idx = (engine.trailHead - 1 - i + cap) % cap;
        const age = now - engine.trailTime[idx];
        if (age > fadeMs || age < -100) {
          hasPrev = false;
          continue;
        }
        const alpha = Math.max(0, 1 - Math.max(0, age) / fadeMs);
        const x = engine.trailX[idx];
        const y = engine.trailY[idx];

        // Skip wrap-around jumps in Pointer Lock mode
        if (hasPrev) {
          const dist = Math.hypot(x - prevX, y - prevY);
          if (dist < width * 0.45 && dist < height * 0.65) {
            ctx.beginPath();
            ctx.strokeStyle = `rgba(34, 211, 238, ${alpha * 0.45})`;
            ctx.lineWidth = 1.4;
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
        }

        // Raw sample dot
        ctx.fillStyle = `rgba(34, 211, 238, ${alpha * 0.9})`;
        const radius = i === 0 ? 3.2 : 1.5;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        prevX = x;
        prevY = y;
        hasPrev = true;
      }

      // Crisp reticle at newest sample
      if (hasPrev) {
        ctx.strokeStyle = lockedRef.current
          ? 'rgba(16, 185, 129, 0.95)'
          : 'rgba(34, 211, 238, 0.9)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(prevX, prevY, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
    [],
  );

  // Canvas 2: Live Polling Timeline
  const drawTimeline = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, now: number) => {
      const engine = engineRef.current!;
      engine.sampleTimeline(now);

      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 22;
      const padLeft = 46;
      const padRight = 14;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);

      const cap = engine.getTimelineCapacity();
      const count = engine.timelineCount;

      // Determine auto-scale ceiling from visible window
      let maxVisibleHz = 0;
      for (let i = 0; i < count; i++) {
        const idx = (engine.timelineHead - 1 - i + cap) % cap;
        const v = engine.timelineHz[idx];
        if (v > maxVisibleHz) maxVisibleHz = v;
      }
      const scaleMax = pickPollingScaleMax(maxVisibleHz);
      const gridlines = getVisibleGridlines(scaleMax);

      // Baseline & horizontal reference gridlines (skip labels that would collide)
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const bottomY = padTop + plotH;
      let lastLabelY = Number.NEGATIVE_INFINITY;
      const descendingGridlines = [...gridlines].sort((a, b) => b - a);
      for (const hz of descendingGridlines) {
        const y = bottomY - (hz / scaleMax) * plotH;
        const canDrawLabel = y - lastLabelY >= 14 && bottomY - y >= 14;

        ctx.strokeStyle =
          hz === 1000 || hz === 4000 || hz === 8000
            ? 'rgba(51, 65, 85, 0.55)'
            : 'rgba(30, 37, 48, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        if (canDrawLabel) {
          ctx.fillStyle = '#64748b';
          ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, padLeft - 8, y);
          lastLabelY = y;
        }
      }

      // Bottom axis
      ctx.strokeStyle = '#1E2530';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, bottomY);
      ctx.lineTo(width - padRight, bottomY);
      ctx.stroke();

      ctx.fillStyle = '#475569';
      ctx.fillText('0', padLeft - 8, bottomY);

      if (count < 2) {
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Move mouse inside capture arena to stream polling telemetry',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const stepX = plotW / (cap - 1);
      const startX = width - padRight - (count - 1) * stepX;

      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const idx = (engine.timelineHead - count + i + cap) % cap;
        const val = Math.min(scaleMax, Math.max(0, engine.timelineHz[idx]));
        const x = startX + i * stepX;
        const y = padTop + plotH - (val / scaleMax) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      // Area fill gradient
      const lineStroke = new Path2D();
      for (let i = 0; i < count; i++) {
        const idx = (engine.timelineHead - count + i + cap) % cap;
        const val = Math.min(scaleMax, Math.max(0, engine.timelineHz[idx]));
        const x = startX + i * stepX;
        const y = padTop + plotH - (val / scaleMax) * plotH;
        if (i === 0) lineStroke.moveTo(x, y);
        else lineStroke.lineTo(x, y);
      }

      ctx.lineTo(width - padRight, padTop + plotH);
      ctx.lineTo(startX, padTop + plotH);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
      grad.addColorStop(1, 'rgba(34, 211, 238, 0.01)');
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.stroke(lineStroke);

      // Right-edge live dot
      const newestIdx = (engine.timelineHead - 1 + cap) % cap;
      const newestVal = Math.min(scaleMax, Math.max(0, engine.timelineHz[newestIdx]));
      const ny = padTop + plotH - (newestVal / scaleMax) * plotH;
      ctx.fillStyle = '#22D3EE';
      ctx.beginPath();
      ctx.arc(width - padRight, ny, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Axis caption
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'right';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText('4.0 s window', width - padRight, height - 8);
    },
    [],
  );

  // Canvas 3: Interval Distribution Histogram
  const drawHistogram = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      const hist = engine.getHistogram(28);
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 26;
      const padLeft = 14;
      const padRight = 14;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);

      // Subtle horizontal guide lines
      ctx.strokeStyle = 'rgba(30, 37, 48, 0.6)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 3; g++) {
        const y = padTop + (plotH * g) / 3;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
      }

      if (hist.sampleCount === 0) {
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Awaiting interval samples (idle >100 ms filtered)',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const binCount = hist.bins.length;
      const slotW = plotW / binCount;
      const barGap = 2;
      const barW = Math.max(2, slotW - barGap);
      const binSpanMs = (hist.maxMs - hist.minMs) / binCount;

      for (let i = 0; i < binCount; i++) {
        const count = hist.bins[i];
        if (count === 0) continue;
        const binCenterMs = hist.minMs + (i + 0.5) * binSpanMs;
        const h = Math.max(2, (count / hist.maxBinCount) * (plotH - 4));
        const x = padLeft + i * slotW + barGap / 2;
        const y = padTop + plotH - h;

        const isExtremeOutlier =
          hist.meanMs > 0 &&
          (binCenterMs > hist.meanMs * 2.1 ||
            (hist.stdDevMs > 0.05 && binCenterMs > hist.meanMs + hist.stdDevMs * 3));
        const isMinorJitter =
          hist.meanMs > 0 &&
          !isExtremeOutlier &&
          (binCenterMs > hist.meanMs * 1.4 ||
            (hist.stdDevMs > 0.05 && Math.abs(binCenterMs - hist.meanMs) > hist.stdDevMs * 1.6));

        if (isExtremeOutlier) ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
        else if (isMinorJitter) ctx.fillStyle = 'rgba(245, 158, 11, 0.82)';
        else if (Math.abs(binCenterMs - hist.meanMs) <= binSpanMs * 1.1) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.88)';
        } else {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.72)';
        }

        ctx.fillRect(x, y, barW, h);
      }

      // Mean interval vertical marker
      if (hist.meanMs >= hist.minMs && hist.meanMs <= hist.maxMs) {
        const meanX =
          padLeft + ((hist.meanMs - hist.minMs) / (hist.maxMs - hist.minMs)) * plotW;
        ctx.save();
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(meanX, padTop);
        ctx.lineTo(meanX, padTop + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#10B981';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = meanX > width * 0.7 ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(
          `μ ${hist.meanMs.toFixed(2)} ms`,
          meanX > width * 0.7 ? meanX - 5 : meanX + 5,
          padTop + 2,
        );
      }

      // X-axis labels
      ctx.fillStyle = '#64748b';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textBaseline = 'bottom';
      const ticks = 5;
      for (let t = 0; t <= ticks; t++) {
        const val = hist.minMs + ((hist.maxMs - hist.minMs) * t) / ticks;
        const x = padLeft + (plotW * t) / ticks;
        ctx.textAlign = t === 0 ? 'left' : t === ticks ? 'right' : 'center';
        ctx.fillText(`${val.toFixed(hist.maxMs < 2 ? 2 : 1)}ms`, x, height - 6);
      }
    },
    [],
  );

  // Switch Chatter click pad handlers
  const handleChatterMouseDown = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    engineRef.current?.handleButtonDown(e.button, getEventTimeMs(e.nativeEvent));
  }, []);

  const handleChatterMouseUp = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    engineRef.current?.handleButtonUp(e.button, getEventTimeMs(e.nativeEvent));
  }, []);

  const handleThresholdChange = useCallback((val: number) => {
    setThresholdUi(val);
    engineRef.current?.setChatterThreshold(val);
  }, []);

  const jitterAccent =
    snapshot.sampleCount === 0
      ? 'neutral'
      : snapshot.stdDevMs < 0.35
        ? 'emerald'
        : snapshot.stdDevMs < 1.0
          ? 'amber'
          : 'rose';

  const rangeProgressPct = ((thresholdUi - 15) / (100 - 15)) * 100;

  return (
    <div className="space-y-4">
      {/* Mode & Honesty Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
              snapshot.captureMode === 'raw'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            {snapshot.captureMode === 'raw'
              ? 'Raw Unthrottled (pointerrawupdate)'
              : 'Coalesced Fallback (getCoalescedEvents)'}
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1 font-mono text-[11px] text-slate-300">
            Timer: <span className="text-cyan-300">{timerProbe.label}</span>
          </span>

          <button
            type="button"
            onClick={() => setShowTimingNote((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-slate-400 transition-colors hover:text-slate-200 focus-visible:outline focus-visible:outline-cyan-400"
            aria-expanded={showTimingNote}
          >
            <Info className="h-3.5 w-3.5" />
            <span>Browser Limits</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-slate-500 sm:inline">
            Idle &gt;100ms filtered ({snapshot.filteredIdleCount})
          </span>
          <button
            type="button"
            onClick={togglePointerLock}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-cyan-400 ${
              isPointerLocked
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
            }`}
          >
            {isPointerLocked ? (
              <>
                <Unlock className="h-3.5 w-3.5" />
                <span>Locked · Esc to Exit</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>Lock Cursor [Space]</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showTimingNote ? (
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-950/15 px-4 py-3 text-xs leading-relaxed text-slate-300">
          <strong className="text-cyan-300">Browser Timing Honesty:</strong> Chromium
          exposes <code className="font-mono text-cyan-200">pointerrawupdate</code> for
          unthrottled sub-frame mouse packets, while Firefox/Safari fall back to VSync-aligned{' '}
          <code className="font-mono text-cyan-200">getCoalescedEvents()</code>. Without
          cross-origin isolation headers (COOP/COEP), browsers clamp{' '}
          <code className="font-mono text-cyan-200">performance.now()</code> to ~0.10 ms
          against timing side-channels. InputLab uses a 250 ms sliding window and burst
          de-quantization so 2,000–8,000 Hz average polling rates stay accurate.
        </div>
      ) : null}

      {/* Interactive Capture Arena */}
      <div
        ref={arenaRef}
        onClick={togglePointerLock}
        role="application"
        aria-label="Mouse polling rate capture arena. Click or press Space to toggle pointer lock."
        className={`arena-grid group relative h-64 w-full cursor-crosshair overflow-hidden rounded-lg border bg-[#0B0E14] transition-colors sm:h-72 ${
          isPointerLocked
            ? 'border-emerald-500/60 shadow-[inset_0_0_40px_rgba(16,185,129,0.08)]'
            : 'border-[#1E2530] hover:border-cyan-500/40'
        }`}
      >
        <CanvasChart
          ariaLabel="Real-time mouse sample vector trail"
          onDraw={drawTrail}
          onResize={handleTrailResize}
        />

        {/* Top-left subtle arena caption */}
        <div className="pointer-events-none absolute left-3.5 top-3 flex items-center gap-2">
          <Crosshair
            className={`h-3.5 w-3.5 ${
              isPointerLocked ? 'text-emerald-400' : 'text-cyan-400/80'
            }`}
          />
          <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {isPointerLocked
              ? 'Pointer Lock Active — Sweep Continuously (Esc to Exit)'
              : 'Capture Arena — Move or Click to Lock Cursor'}
          </span>
        </div>

        {/* Bottom-right live Hz watermark */}
        <div className="pointer-events-none absolute bottom-3 right-4 text-right">
          <span
            ref={liveHzWatermarkRef}
            className={`block font-mono text-3xl font-bold tabular-nums tracking-tight sm:text-4xl ${
              isPointerLocked ? 'text-emerald-400/90' : 'text-cyan-400/85'
            }`}
          >
            0 Hz
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            {snapshot.totalPackets.toLocaleString()} packets captured
          </span>
        </div>
      </div>

      {/* 6 Primary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard
          label="Current Polling"
          value={snapshot.isActive ? Math.round(snapshot.currentHz).toString() : '0'}
          unit="Hz"
          accent={snapshot.isActive ? 'cyan' : 'neutral'}
          subtitle="250 ms window"
        />
        <KpiCard
          label="Peak Polling"
          value={Math.round(snapshot.peakHz).toString()}
          unit="Hz"
          accent={snapshot.peakHz > 0 ? 'emerald' : 'neutral'}
          subtitle="Session max"
        />
        <KpiCard
          label="Average Polling"
          value={snapshot.sampleCount > 0 ? Math.round(snapshot.avgHz).toString() : '—'}
          unit={snapshot.sampleCount > 0 ? 'Hz' : undefined}
          accent={snapshot.sampleCount > 0 ? 'cyan' : 'neutral'}
          subtitle={`${snapshot.sampleCount} active samples`}
        />
        <KpiCard
          label="Mean Interval"
          value={snapshot.sampleCount > 0 ? snapshot.meanIntervalMs.toFixed(2) : '—'}
          unit={snapshot.sampleCount > 0 ? 'ms' : undefined}
          accent="neutral"
          subtitle="Target 1.00 ms @1k"
        />
        <KpiCard
          label="Std Dev / Jitter"
          value={snapshot.sampleCount > 1 ? snapshot.stdDevMs.toFixed(2) : '—'}
          unit={snapshot.sampleCount > 1 ? 'ms' : undefined}
          accent={jitterAccent}
          subtitle="Lower is cleaner"
        />
        <KpiCard
          label="P99 Interval"
          value={snapshot.sampleCount > 0 ? snapshot.p99IntervalMs.toFixed(2) : '—'}
          unit={snapshot.sampleCount > 0 ? 'ms' : undefined}
          accent={
            snapshot.sampleCount === 0
              ? 'neutral'
              : snapshot.p99IntervalMs > snapshot.meanIntervalMs * 2.2
                ? 'rose'
                : 'amber'
          }
          subtitle="99th pct spike"
        />
      </div>

      {/* Dual Telemetry Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
          <header className="flex items-center justify-between border-b border-[#1E2530] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Live Polling Timeline
              </h2>
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              Auto-scale · 125–8000 Hz
            </span>
          </header>
          <div className="h-52 w-full bg-[#0C1016]">
            <CanvasChart
              ariaLabel="Live scrolling polling rate graph in Hertz"
              onDraw={drawTimeline}
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
          <header className="flex items-center justify-between border-b border-[#1E2530] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <MousePointer2 className="h-3.5 w-3.5 text-emerald-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Interval Distribution Histogram
              </h2>
            </div>
            <div className="flex items-center gap-2.5 font-mono text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <i className="h-2 w-2 rounded-xs bg-emerald-500" /> mean
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="h-2 w-2 rounded-xs bg-amber-500" /> jitter
              </span>
              <span className="inline-flex items-center gap-1">
                <i className="h-2 w-2 rounded-xs bg-rose-500" /> spike
              </span>
            </div>
          </header>
          <div className="h-52 w-full bg-[#0C1016]">
            <CanvasChart
              ariaLabel="Histogram of packet arrival intervals in milliseconds"
              onDraw={drawHistogram}
            />
          </div>
        </section>
      </div>

      {/* Switch Chatter & Double-Click Tester */}
      <section className="cv-auto overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2530] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              className={`h-4 w-4 ${
                snapshot.totalChatter > 0 ? 'text-rose-400' : 'text-slate-400'
              }`}
            />
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Switch Chatter &amp; Double-Click Tester
              </h2>
              <p className="text-[11px] text-slate-500">
                Tests LMB, RMB, MMB, Side 4, and Side 5 for unintentional bounce presses
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="chatter-threshold"
                className="font-mono text-[11px] text-slate-400"
              >
                Threshold:{' '}
                <span className="font-semibold text-cyan-300 tabular-nums">
                  &lt; {thresholdUi} ms
                </span>
              </label>
              <input
                id="chatter-threshold"
                type="range"
                min={15}
                max={100}
                step={1}
                value={thresholdUi}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (showThresholdFallbackRef.current) {
                    e.currentTarget.style.setProperty(
                      '--range-progress',
                      `${((v - 15) / (100 - 15)) * 100}%`,
                    );
                  }
                  handleThresholdChange(v);
                }}
                style={
                  showThresholdFallbackRef.current
                    ? ({ '--range-progress': `${rangeProgressPct}%` } as React.CSSProperties)
                    : undefined
                }
                className="telemetry-range w-24"
              />
            </div>

            <div className="flex items-center gap-1">
              {THRESHOLD_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleThresholdChange(preset)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    thresholdUi === preset
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-[#1E2530] bg-[#090B0E] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}ms
                </button>
              ))}
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums ${
                snapshot.totalChatter > 0
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {snapshot.totalChatter > 0 ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {snapshot.totalChatter} Chatter
            </span>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12">
          {/* Interactive Click Pad + 5 Button Tiles */}
          <div className="space-y-3 lg:col-span-7">
            <div
              onMouseDown={handleChatterMouseDown}
              onMouseUp={handleChatterMouseUp}
              onContextMenu={(e) => e.preventDefault()}
              onAuxClick={(e) => e.preventDefault()}
              role="region"
              aria-label="Switch chatter click test surface"
              className="flex h-28 cursor-pointer select-none flex-col items-center justify-center rounded-lg border border-dashed border-[#2A3444] bg-[#0B0E14] transition-colors hover:border-cyan-500/50 active:border-cyan-400 active:bg-cyan-500/5"
            >
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                Click Rapidly Here With Any Mouse Button
              </span>
              <span className="mt-1 font-mono text-[11px] text-slate-500">
                Context menu &amp; Side 4/5 navigation are suppressed inside this pad
              </span>
              <span className="mt-2 font-mono text-[11px] text-cyan-400 tabular-nums">
                Total clicks: {snapshot.totalClicks}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {MOUSE_BUTTONS.map((meta) => {
                const stat = snapshot.buttonStats.find((b) => b.id === meta.id)!;
                const hasChatter = stat.chatterCount > 0;
                return (
                  <div
                    key={meta.id}
                    className={`rounded-md border p-2.5 transition-colors ${
                      stat.isDown
                        ? 'border-cyan-400 bg-cyan-500/15'
                        : hasChatter
                          ? 'border-rose-500/50 bg-rose-500/10'
                          : 'border-[#1E2530] bg-[#0C1016]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-semibold text-slate-200">
                        {stat.shortLabel}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-semibold tabular-nums ${
                          hasChatter ? 'text-rose-400' : 'text-slate-500'
                        }`}
                      >
                        {stat.chatterCount > 0 ? `${stat.chatterCount}!` : '0 err'}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                      <div className="flex justify-between">
                        <span>Clicks</span>
                        <span className="text-slate-200">{stat.clicks}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Hold</span>
                        <span className="text-slate-200">
                          {stat.lastHoldMs !== null
                            ? `${stat.lastHoldMs.toFixed(1)}ms`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Min gap</span>
                        <span
                          className={
                            stat.minGapMs !== null && stat.minGapMs < thresholdUi
                              ? 'text-rose-400 font-semibold'
                              : 'text-slate-200'
                          }
                        >
                          {stat.minGapMs !== null
                            ? `${stat.minGapMs.toFixed(1)}ms`
                            : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Last 10 Clicks Log */}
          <div className="overflow-hidden rounded-md border border-[#1E2530] bg-[#0C1016] lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[#1E2530] px-3 py-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Recent Click Log (Last 10)
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                down→down / down→up
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-[#1E2530] text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-1.5 font-medium">Btn</th>
                    <th className="px-3 py-1.5 font-medium">Inter-Click</th>
                    <th className="px-3 py-1.5 font-medium">Hold</th>
                    <th className="px-3 py-1.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2530]/60">
                  {snapshot.clickLog.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-8 text-center text-[11px] text-slate-600"
                      >
                        No clicks recorded yet
                      </td>
                    </tr>
                  ) : (
                    snapshot.clickLog.map((entry) => (
                      <tr
                        key={entry.seq}
                        className={entry.isChatter ? 'bg-rose-500/10' : ''}
                      >
                        <td className="px-3 py-1.5 font-medium text-slate-200">
                          {entry.shortLabel}
                        </td>
                        <td
                          className={`px-3 py-1.5 ${
                            entry.isChatter ? 'font-semibold text-rose-300' : 'text-slate-300'
                          }`}
                        >
                          {entry.interClickGapMs !== null
                            ? `${entry.interClickGapMs.toFixed(1)} ms`
                            : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-slate-300">
                          {entry.holdDurationMs !== null
                            ? `${entry.holdDurationMs.toFixed(1)} ms`
                            : 'held'}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {entry.isChatter ? (
                            <span className="inline-flex rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-300">
                              Chatter
                            </span>
                          ) : (
                            <span className="inline-flex rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-emerald-300">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
