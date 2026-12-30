import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Lock, Unlock } from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { TelemetryStrip, type TelemetryCell } from '../components/KpiCard';
import {
  MOUSE_BUTTONS,
  MouseEngine,
  type MouseSnapshot,
} from '../engines/mouseEngine';
import type { ExportSnapshot } from '../engines/exportTypes';
import { getEventTimeMs, probeTimerResolution } from '../engines/timerProbe';
import type { StatusIndicator } from '../App';

export interface MouseLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: StatusIndicator) => void;
}

const REFERENCE_HZ_STEPS = [125, 500, 1000, 2000, 4000, 8000] as const;
const THRESHOLD_PRESETS = [30, 45, 60, 80] as const;
const SHORT_BUTTON_LABELS: Record<number, string> = {
  0: 'LMB',
  1: 'MMB',
  2: 'RMB',
  3: 'M4',
  4: 'M5',
};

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
  const timelineTagRef = useRef<HTMLSpanElement | null>(null);
  const lockedRef = useRef(false);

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
    if (liveHzWatermarkRef.current) liveHzWatermarkRef.current.textContent = '0 Hz';
    if (timelineTagRef.current) timelineTagRef.current.textContent = '0 Hz';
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
    const shortTimer =
      timerProbe.resolutionMs <= 0.02
        ? '<0.02ms'
        : `~${timerProbe.resolutionMs.toFixed(2)}ms`;

    if (isPointerLocked) {
      onStatusChange?.({ label: `LOCKED · ${shortTimer}`, tone: 'signal' });
    } else if (engineRef.current?.captureMode === 'raw') {
      onStatusChange?.({ label: `RAW · ${shortTimer}`, tone: 'optimal' });
    } else {
      onStatusChange?.({ label: `COALESCED · ${shortTimer}`, tone: 'warn' });
    }
  }, [isPointerLocked, onStatusChange, timerProbe.resolutionMs]);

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

  // Throttled ~18 Hz UI KPI synchronization loop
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

  // Canvas 1: Calibrated Arena Tapered #FF5500 Vector Trail + Sharp White Head Dot
  const handleTrailResize = useCallback((width: number, height: number) => {
    engineRef.current?.setArenaSize(width, height);
  }, []);

  const drawTrail = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, now: number) => {
      const engine = engineRef.current!;
      ctx.clearRect(0, 0, width, height);

      // Subtle center hairline axes
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();

      // Corner L-bracket registration marks
      const m = 14;
      const len = 10;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      // TL
      ctx.moveTo(m, m + len);
      ctx.lineTo(m, m);
      ctx.lineTo(m + len, m);
      // TR
      ctx.moveTo(width - m - len, m);
      ctx.lineTo(width - m, m);
      ctx.lineTo(width - m, m + len);
      // BL
      ctx.moveTo(m, height - m - len);
      ctx.lineTo(m, height - m);
      ctx.lineTo(m + len, height - m);
      // BR
      ctx.moveTo(width - m - len, height - m);
      ctx.lineTo(width - m, height - m);
      ctx.lineTo(width - m, height - m - len);
      ctx.stroke();

      const liveHz = engine.computeWindowHz(now);
      const hzText = `${Math.round(liveHz)} Hz`;
      if (liveHzWatermarkRef.current) liveHzWatermarkRef.current.textContent = hzText;
      if (timelineTagRef.current) timelineTagRef.current.textContent = hzText;

      const cap = engine.getTrailCapacity();
      const count = engine.trailCount;
      if (count === 0) return;

      const fadeMs = 950;
      let prevX = 0;
      let prevY = 0;
      let hasPrev = false;

      // Crisp tapered #FF5500 vector segments (oldest -> newest)
      ctx.lineCap = 'round';
      for (let i = count - 1; i >= 0; i--) {
        const idx = (engine.trailHead - 1 - i + cap) % cap;
        const age = now - engine.trailTime[idx];
        if (age > fadeMs || age < -100) {
          hasPrev = false;
          continue;
        }
        const t = Math.max(0, 1 - Math.max(0, age) / fadeMs);
        const x = engine.trailX[idx];
        const y = engine.trailY[idx];

        if (hasPrev) {
          const dist = Math.hypot(x - prevX, y - prevY);
          if (dist < width * 0.45 && dist < height * 0.65) {
            ctx.beginPath();
            ctx.strokeStyle = `rgba(255, 85, 0, ${t * 0.9})`;
            ctx.lineWidth = 0.6 + t * 1.6;
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
        }

        prevX = x;
        prevY = y;
        hasPrev = true;
      }

      // Sharp hairline crosshair reticle + white head dot
      if (hasPrev) {
        ctx.strokeStyle = lockedRef.current
          ? 'rgba(255, 85, 0, 0.75)'
          : 'rgba(244, 244, 245, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(prevX, prevY, 9, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#F4F4F5';
        ctx.beginPath();
        ctx.arc(prevX, prevY, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [],
  );

  // Canvas 2: Matte Polling Timeline (#FF5500 1.5px polyline + 8% fade)
  const drawTimeline = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, now: number) => {
      const engine = engineRef.current!;
      engine.sampleTimeline(now);

      ctx.clearRect(0, 0, width, height);

      const padTop = 14;
      const padBottom = 20;
      const padLeft = 44;
      const padRight = 12;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const bottomY = padTop + plotH;

      const cap = engine.getTimelineCapacity();
      const count = engine.timelineCount;

      let maxVisibleHz = 0;
      for (let i = 0; i < count; i++) {
        const idx = (engine.timelineHead - 1 - i + cap) % cap;
        const v = engine.timelineHz[idx];
        if (v > maxVisibleHz) maxVisibleHz = v;
      }
      const scaleMax = pickPollingScaleMax(maxVisibleHz);
      const gridlines = getVisibleGridlines(scaleMax);

      ctx.font = '400 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      let lastLabelY = Number.NEGATIVE_INFINITY;
      const descending = [...gridlines].sort((a, b) => b - a);
      for (const hz of descending) {
        const y = bottomY - (hz / scaleMax) * plotH;
        const canLabel = y - lastLabelY >= 14 && bottomY - y >= 14;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        if (canLabel) {
          ctx.fillStyle = '#52525B';
          ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, padLeft - 8, y);
          lastLabelY = y;
        }
      }

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, bottomY);
      ctx.lineTo(width - padRight, bottomY);
      ctx.stroke();

      ctx.fillStyle = '#52525B';
      ctx.fillText('0', padLeft - 8, bottomY);

      if (count < 2) {
        ctx.fillStyle = '#52525B';
        ctx.textAlign = 'center';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Move pointer in arena to stream polling rate',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const stepX = plotW / (cap - 1);
      const startX = width - padRight - (count - 1) * stepX;

      ctx.beginPath();
      const lineStroke = new Path2D();
      for (let i = 0; i < count; i++) {
        const idx = (engine.timelineHead - count + i + cap) % cap;
        const val = Math.min(scaleMax, Math.max(0, engine.timelineHz[idx]));
        const x = startX + i * stepX;
        const y = bottomY - (val / scaleMax) * plotH;
        if (i === 0) {
          ctx.moveTo(x, y);
          lineStroke.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
          lineStroke.lineTo(x, y);
        }
      }

      ctx.lineTo(width - padRight, bottomY);
      ctx.lineTo(startX, bottomY);
      ctx.closePath();

      const fade = ctx.createLinearGradient(0, padTop, 0, bottomY);
      fade.addColorStop(0, 'rgba(255, 85, 0, 0.08)');
      fade.addColorStop(1, 'rgba(255, 85, 0, 0)');
      ctx.fillStyle = fade;
      ctx.fill();

      ctx.strokeStyle = '#FF5500';
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke(lineStroke);

      const newestIdx = (engine.timelineHead - 1 + cap) % cap;
      const newestVal = Math.min(scaleMax, Math.max(0, engine.timelineHz[newestIdx]));
      const ny = bottomY - (newestVal / scaleMax) * plotH;
      ctx.fillStyle = '#F4F4F5';
      ctx.beginPath();
      ctx.arc(width - padRight, ny, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#52525B';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.fillText('4.0s WINDOW', width - padRight, height - 4);
    },
    [],
  );

  // Canvas 3: Crisp-Edged Interval Distribution Histogram
  const drawHistogram = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      const hist = engine.getHistogram(28);
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 22;
      const padLeft = 14;
      const padRight = 14;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const bottomY = padTop + plotH;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 3; g++) {
        const y = padTop + (plotH * g) / 3;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();
      }

      if (hist.sampleCount === 0) {
        ctx.fillStyle = '#52525B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Awaiting interval samples (idle >100ms filtered)',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const binCount = hist.bins.length;
      const slotW = plotW / binCount;
      const barGap = 1;
      const barW = Math.max(2, slotW - barGap);
      const binSpanMs = (hist.maxMs - hist.minMs) / binCount;

      for (let i = 0; i < binCount; i++) {
        const count = hist.bins[i];
        if (count === 0) continue;
        const binCenterMs = hist.minMs + (i + 0.5) * binSpanMs;
        const h = Math.max(2, (count / hist.maxBinCount) * (plotH - 4));
        const x = padLeft + i * slotW;
        const y = bottomY - h;

        const isOutlier =
          hist.meanMs > 0 &&
          (binCenterMs > hist.meanMs * 2.1 ||
            (hist.stdDevMs > 0.05 && binCenterMs > hist.meanMs + hist.stdDevMs * 3));
        const isJitter =
          hist.meanMs > 0 &&
          !isOutlier &&
          (binCenterMs > hist.meanMs * 1.4 ||
            (hist.stdDevMs > 0.05 && Math.abs(binCenterMs - hist.meanMs) > hist.stdDevMs * 1.6));

        if (isOutlier) ctx.fillStyle = '#EF4444';
        else if (isJitter) ctx.fillStyle = '#EAB308';
        else if (count === hist.maxBinCount) ctx.fillStyle = '#F4F4F5';
        else ctx.fillStyle = '#71717A';

        ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.floor(barW)), Math.ceil(h));
      }

      // Dashed mean marker
      if (hist.meanMs >= hist.minMs && hist.meanMs <= hist.maxMs) {
        const meanX =
          padLeft + ((hist.meanMs - hist.minMs) / (hist.maxMs - hist.minMs)) * plotW;
        ctx.save();
        ctx.strokeStyle = '#22C55E';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(meanX, padTop);
        ctx.lineTo(meanX, bottomY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#22C55E';
        ctx.font = '500 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = meanX > width * 0.72 ? 'right' : 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          `μ ${hist.meanMs.toFixed(2)}ms`,
          meanX > width * 0.72 ? meanX - 4 : meanX + 4,
          padTop - 3,
        );
      }

      ctx.fillStyle = '#52525B';
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.textBaseline = 'bottom';
      for (let t = 0; t <= 4; t++) {
        const val = hist.minMs + ((hist.maxMs - hist.minMs) * t) / 4;
        const x = padLeft + (plotW * t) / 4;
        ctx.textAlign = t === 0 ? 'left' : t === 4 ? 'right' : 'center';
        ctx.fillText(`${val.toFixed(hist.maxMs < 2 ? 2 : 1)}ms`, x, height - 4);
      }
    },
    [],
  );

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

  const stripCells: TelemetryCell[] = [
    {
      label: 'Live Polling',
      value: snapshot.isActive ? Math.round(snapshot.currentHz).toString() : '0',
      unit: 'Hz',
      subtitle: '250ms',
      tone: snapshot.isActive ? 'default' : 'muted',
      hero: true,
    },
    {
      label: 'Peak',
      value: Math.round(snapshot.peakHz).toString(),
      unit: 'Hz',
      tone: snapshot.peakHz > 0 ? 'default' : 'muted',
    },
    {
      label: 'Average',
      value: snapshot.sampleCount > 0 ? Math.round(snapshot.avgHz).toString() : '—',
      unit: snapshot.sampleCount > 0 ? 'Hz' : undefined,
      tone: snapshot.sampleCount > 0 ? 'default' : 'muted',
    },
    {
      label: 'Mean Interval',
      value: snapshot.sampleCount > 0 ? snapshot.meanIntervalMs.toFixed(2) : '—',
      unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
      tone: snapshot.sampleCount > 0 ? 'default' : 'muted',
    },
    {
      label: 'Jitter σ',
      value: snapshot.sampleCount > 1 ? snapshot.stdDevMs.toFixed(2) : '—',
      unit: snapshot.sampleCount > 1 ? 'ms' : undefined,
      tone:
        snapshot.sampleCount <= 1
          ? 'muted'
          : snapshot.stdDevMs < 0.35
            ? 'optimal'
            : snapshot.stdDevMs < 1.0
              ? 'warn'
              : 'fault',
    },
    {
      label: 'P99',
      value: snapshot.sampleCount > 0 ? snapshot.p99IntervalMs.toFixed(2) : '—',
      unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
      tone:
        snapshot.sampleCount === 0
          ? 'muted'
          : snapshot.p99IntervalMs > snapshot.meanIntervalMs * 2.2
            ? 'fault'
            : 'default',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Unified Flush Telemetry Readout Strip */}
      <TelemetryStrip cells={stripCells} />

      {/* Timing Disclosure (toggled from subtle arena ? button) */}
      {showTimingNote ? (
        <div className="rounded-[4px] border border-white/[0.12] bg-[#111113] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#A1A1AA]">
          <span className="font-mono text-[#F4F4F5]">TIMING NOTE · </span>
          Chromium exposes <code className="font-mono text-[#F4F4F5]">pointerrawupdate</code>{' '}
          for unthrottled sub-frame packets; other engines fall back to VSync{' '}
          <code className="font-mono text-[#F4F4F5]">getCoalescedEvents()</code>. Without
          COOP/COEP isolation, browsers clamp{' '}
          <code className="font-mono text-[#F4F4F5]">performance.now()</code> to ~0.10 ms.
          InputLab applies a 250 ms sliding window and burst de-quantization so 2–8 kHz
          average rates remain accurate.
        </div>
      ) : null}

      {/* Asymmetric 2-Column Workbench (42% Arena / 58% Stacked Oscilloscopes) */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-white/[0.08] bg-white/[0.08] lg:grid-cols-12">
        {/* Left: Calibrated Recessed Capture Arena */}
        <div
          ref={arenaRef}
          onClick={togglePointerLock}
          role="application"
          aria-label="Mouse polling rate capture arena. Click or press Space to toggle pointer lock."
          className={`arena-dot-grid relative h-[320px] cursor-crosshair overflow-hidden lg:col-span-5 lg:h-[420px] ${
            isPointerLocked ? 'ring-1 ring-inset ring-[#FF5500]/60' : ''
          }`}
        >
          <CanvasChart
            ariaLabel="Real-time mouse sample vector trace"
            onDraw={drawTrail}
            onResize={handleTrailResize}
          />

          {/* Top-left inline capture metadata (inset clear of corner L-bracket) */}
          <div className="pointer-events-auto absolute left-6 top-3 flex items-center gap-2 font-mono text-[10px] text-[#A1A1AA]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                snapshot.captureMode === 'raw' ? 'bg-[#22C55E]' : 'bg-[#EAB308]'
              }`}
            />
            <span>
              {snapshot.captureMode === 'raw'
                ? 'RAW · pointerrawupdate'
                : 'COALESCED · fallback'}
            </span>
            <span className="text-[#52525B]">·</span>
            <span className="text-[#A1A1AA]">{timerProbe.label}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowTimingNote((v) => !v);
              }}
              aria-expanded={showTimingNote}
              title="Browser timing limits"
              className="rounded-[2px] border border-white/[0.12] bg-[#111113] px-1 text-[9px] text-[#A1A1AA] hover:border-white/[0.24] hover:text-[#F4F4F5]"
            >
              ?
            </button>
          </div>

          {/* Top-right packet counter (inset clear of corner L-bracket) */}
          <div className="pointer-events-none absolute right-6 top-3 font-mono text-[10px] tabular-nums text-[#52525B]">
            {snapshot.totalPackets.toLocaleString()} pkts · {snapshot.filteredIdleCount} idle
          </div>

          {/* Bottom-left live Hz readout */}
          <div className="pointer-events-none absolute bottom-3 left-6 font-mono">
            <span
              ref={liveHzWatermarkRef}
              className={`text-xl font-medium tabular-nums tracking-tight ${
                isPointerLocked ? 'text-[#FF5500]' : 'text-[#F4F4F5]'
              }`}
            >
              0 Hz
            </span>
          </div>

          {/* Bottom-right Pointer Lock prompt / button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePointerLock();
            }}
            className={`absolute bottom-3 right-6 inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-1 font-mono text-[10px] transition-colors ${
              isPointerLocked
                ? 'border-[#FF5500] bg-[#FF5500] text-[#0A0A0B] font-medium'
                : 'border-white/[0.12] bg-[#111113]/90 text-[#A1A1AA] hover:border-white/[0.24] hover:text-[#F4F4F5]'
            }`}
          >
            {isPointerLocked ? (
              <>
                <Unlock className="h-3 w-3" />
                <span>LOCKED · ESC TO EXIT</span>
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" />
                <span>CLICK OR SPACE TO LOCK</span>
              </>
            )}
          </button>
        </div>

        {/* Right: Stacked Flush Oscilloscope Panels */}
        <div className="flex flex-col divide-y divide-white/[0.08] bg-[#111113] lg:col-span-7 lg:h-[420px]">
          {/* Panel 1: Polling Timeline */}
          <section className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center justify-between px-3.5 py-2">
              <span className="text-[11px] font-medium text-[#A1A1AA]">
                Polling Timeline
              </span>
              <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                <span className="text-[#52525B]">125–8000 Hz</span>
                <span className="text-[#52525B]">|</span>
                <span ref={timelineTagRef} className="text-[#F4F4F5]">
                  0 Hz
                </span>
              </div>
            </header>
            <div className="relative h-[160px] min-h-0 flex-1 bg-[#0D0D0F] lg:h-auto">
              <CanvasChart
                ariaLabel="Live scrolling polling rate graph in Hertz"
                onDraw={drawTimeline}
              />
            </div>
          </section>

          {/* Panel 2: Interval Distribution Histogram */}
          <section className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center justify-between px-3.5 py-2">
              <span className="text-[11px] font-medium text-[#A1A1AA]">
                Interval Distribution
              </span>
              <div className="flex items-center gap-2.5 font-mono text-[10px] tabular-nums text-[#52525B]">
                <span>{snapshot.sampleCount} samples</span>
                <span>·</span>
                <span className="text-[#F4F4F5]">peak</span>
                <span className="text-[#EAB308]">jitter</span>
                <span className="text-[#EF4444]">spike</span>
              </div>
            </header>
            <div className="relative h-[160px] min-h-0 flex-1 bg-[#0D0D0F] lg:h-auto">
              <CanvasChart
                ariaLabel="Histogram of packet arrival intervals in milliseconds"
                onDraw={drawHistogram}
              />
            </div>
          </section>
        </div>
      </div>

      {/* Switch Chatter Bench (Full-Width Flush Strip) */}
      <section className="cv-auto overflow-hidden rounded-[6px] border border-white/[0.08] bg-[#111113]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-3.5 py-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-[#F4F4F5]">
              Switch Chatter Bench
            </span>
            <span className="text-[#52525B]">·</span>
            <span className="font-mono text-[10px] tabular-nums text-[#A1A1AA]">
              {snapshot.totalClicks} clicks
            </span>
            <span className="text-[#52525B]">·</span>
            <span
              className={`font-mono text-[10px] font-medium tabular-nums ${
                snapshot.totalChatter > 0 ? 'text-[#EF4444]' : 'text-[#22C55E]'
              }`}
            >
              {snapshot.totalChatter} chatter
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="chatter-threshold"
              className="font-mono text-[10px] text-[#A1A1AA]"
            >
              THRESHOLD{' '}
              <span className="tabular-nums text-[#F4F4F5]">&lt;{thresholdUi}ms</span>
            </label>
            <input
              id="chatter-threshold"
              type="range"
              min={15}
              max={100}
              step={1}
              value={thresholdUi}
              onChange={(e) => handleThresholdChange(Number(e.target.value))}
              className="telemetry-range w-24"
            />
            <div className="flex items-center gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08]">
              {THRESHOLD_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleThresholdChange(preset)}
                  className={`px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    thresholdUi === preset
                      ? 'bg-[#18181B] text-[#FF5500]'
                      : 'bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-px bg-white/[0.08] lg:grid-cols-12">
          {/* Left: Click Pad + 5-Channel Tactile Switch Strip */}
          <div className="flex flex-col gap-px bg-white/[0.08] lg:col-span-7">
            <div
              onMouseDown={handleChatterMouseDown}
              onMouseUp={handleChatterMouseUp}
              onContextMenu={(e) => e.preventDefault()}
              onAuxClick={(e) => e.preventDefault()}
              role="region"
              aria-label="Switch chatter click test surface"
              className="flex h-20 cursor-pointer select-none flex-col items-center justify-center bg-[#0D0D0F] transition-colors hover:bg-[#121215] active:bg-[#18181B]"
            >
              <span className="font-mono text-[11px] font-medium text-[#A1A1AA]">
                CLICK RAPIDLY WITH ANY BUTTON TO TEST DEBOUNCE
              </span>
              <span className="mt-0.5 font-mono text-[10px] text-[#52525B]">
                Context menu and Side 4/5 navigation suppressed inside pad
              </span>
            </div>

            <div className="grid grid-cols-2 gap-px bg-white/[0.08] sm:grid-cols-5">
              {MOUSE_BUTTONS.map((meta) => {
                const stat = snapshot.buttonStats.find((b) => b.id === meta.id)!;
                const hasChatter = stat.chatterCount > 0;
                return (
                  <div
                    key={meta.id}
                    className={`px-3 py-2.5 transition-colors duration-75 ${
                      stat.isDown
                        ? 'bg-[#FF5500] text-[#0A0A0B]'
                        : hasChatter
                          ? 'bg-[#EF4444]/15 text-[#F4F4F5]'
                          : 'bg-[#111113] text-[#F4F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-[11px] font-semibold">
                        {SHORT_BUTTON_LABELS[meta.id] ?? stat.shortLabel}
                      </span>
                      <span
                        className={`text-[10px] tabular-nums ${
                          stat.isDown
                            ? 'text-[#0A0A0B]'
                            : hasChatter
                              ? 'text-[#EF4444]'
                              : 'text-[#52525B]'
                        }`}
                      >
                        {stat.chatterCount > 0 ? `${stat.chatterCount} ERR` : 'OK'}
                      </span>
                    </div>
                    <div
                      className={`mt-1.5 space-y-0.5 font-mono text-[10px] tabular-nums ${
                        stat.isDown ? 'text-[#0A0A0B]/80' : 'text-[#52525B]'
                      }`}
                    >
                      <div className="flex justify-between">
                        <span>N</span>
                        <span className={stat.isDown ? 'text-[#0A0A0B]' : 'text-[#A1A1AA]'}>
                          {stat.clicks}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Hold</span>
                        <span className={stat.isDown ? 'text-[#0A0A0B]' : 'text-[#A1A1AA]'}>
                          {stat.lastHoldMs !== null ? `${stat.lastHoldMs.toFixed(1)}` : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>MinΔ</span>
                        <span
                          className={
                            stat.isDown
                              ? 'text-[#0A0A0B]'
                              : stat.minGapMs !== null && stat.minGapMs < thresholdUi
                                ? 'text-[#EF4444]'
                                : 'text-[#A1A1AA]'
                          }
                        >
                          {stat.minGapMs !== null ? `${stat.minGapMs.toFixed(1)}` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Dense Monospace Event Table */}
          <div className="overflow-x-auto bg-[#0D0D0F] lg:col-span-5">
            <table className="w-full text-left font-mono text-[10.5px] tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.08] text-[9.5px] uppercase text-[#52525B]">
                  <th className="px-3 py-1.5 font-medium">Btn</th>
                  <th className="px-3 py-1.5 font-medium">Gap (ms)</th>
                  <th className="px-3 py-1.5 font-medium">Hold (ms)</th>
                  <th className="px-3 py-1.5 text-right font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {snapshot.clickLog.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-3 py-10 text-center text-[10px] text-[#52525B]"
                    >
                      NO CLICKS RECORDED
                    </td>
                  </tr>
                ) : (
                  snapshot.clickLog.map((entry) => (
                    <tr
                      key={entry.seq}
                      className={entry.isChatter ? 'bg-[#EF4444]/10' : ''}
                    >
                      <td className="px-3 py-1 text-[#F4F4F5]">
                        {SHORT_BUTTON_LABELS[entry.button] ?? entry.shortLabel}
                      </td>
                      <td
                        className={`px-3 py-1 ${
                          entry.isChatter ? 'text-[#EF4444]' : 'text-[#A1A1AA]'
                        }`}
                      >
                        {entry.interClickGapMs !== null
                          ? entry.interClickGapMs.toFixed(1)
                          : '—'}
                      </td>
                      <td className="px-3 py-1 text-[#A1A1AA]">
                        {entry.holdDurationMs !== null
                          ? entry.holdDurationMs.toFixed(1)
                          : 'held'}
                      </td>
                      <td
                        className={`px-3 py-1 text-right font-medium ${
                          entry.isChatter ? 'text-[#EF4444]' : 'text-[#22C55E]'
                        }`}
                      >
                        {entry.isChatter ? 'CHATTER' : 'OK'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
