import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { Pause, Play } from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { TelemetryStrip, type TelemetryCell } from '../components/KpiCard';
import {
  KeyboardEngine,
  formatKeyCodeLabel,
  type KeyboardSnapshot,
} from '../engines/keyboardEngine';
import type { ExportSnapshot } from '../engines/exportTypes';
import { getEventTimeMs } from '../engines/timerProbe';
import type { StatusIndicator } from '../App';

export interface KeyboardLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: StatusIndicator) => void;
}

interface KeyDef {
  code: string;
  label: string;
  u?: number;
  spacer?: boolean;
}

const MAIN_ROWS: readonly (readonly KeyDef[])[] = [
  [
    { code: 'Escape', label: 'ESC', u: 1 },
    { code: '__sp1', label: '', u: 1, spacer: true },
    { code: 'F1', label: 'F1' },
    { code: 'F2', label: 'F2' },
    { code: 'F3', label: 'F3' },
    { code: 'F4', label: 'F4' },
    { code: '__sp2', label: '', u: 0.5, spacer: true },
    { code: 'F5', label: 'F5' },
    { code: 'F6', label: 'F6' },
    { code: 'F7', label: 'F7' },
    { code: 'F8', label: 'F8' },
    { code: '__sp3', label: '', u: 0.5, spacer: true },
    { code: 'F9', label: 'F9' },
    { code: 'F10', label: 'F10' },
    { code: 'F11', label: 'F11' },
    { code: 'F12', label: 'F12' },
  ],
  [
    { code: 'Backquote', label: '`' },
    { code: 'Digit1', label: '1' },
    { code: 'Digit2', label: '2' },
    { code: 'Digit3', label: '3' },
    { code: 'Digit4', label: '4' },
    { code: 'Digit5', label: '5' },
    { code: 'Digit6', label: '6' },
    { code: 'Digit7', label: '7' },
    { code: 'Digit8', label: '8' },
    { code: 'Digit9', label: '9' },
    { code: 'Digit0', label: '0' },
    { code: 'Minus', label: '-' },
    { code: 'Equal', label: '=' },
    { code: 'Backspace', label: 'BKSP', u: 2 },
  ],
  [
    { code: 'Tab', label: 'TAB', u: 1.5 },
    { code: 'KeyQ', label: 'Q' },
    { code: 'KeyW', label: 'W' },
    { code: 'KeyE', label: 'E' },
    { code: 'KeyR', label: 'R' },
    { code: 'KeyT', label: 'T' },
    { code: 'KeyY', label: 'Y' },
    { code: 'KeyU', label: 'U' },
    { code: 'KeyI', label: 'I' },
    { code: 'KeyO', label: 'O' },
    { code: 'KeyP', label: 'P' },
    { code: 'BracketLeft', label: '[' },
    { code: 'BracketRight', label: ']' },
    { code: 'Backslash', label: '\\', u: 1.5 },
  ],
  [
    { code: 'CapsLock', label: 'CAPS', u: 1.75 },
    { code: 'KeyA', label: 'A' },
    { code: 'KeyS', label: 'S' },
    { code: 'KeyD', label: 'D' },
    { code: 'KeyF', label: 'F' },
    { code: 'KeyG', label: 'G' },
    { code: 'KeyH', label: 'H' },
    { code: 'KeyJ', label: 'J' },
    { code: 'KeyK', label: 'K' },
    { code: 'KeyL', label: 'L' },
    { code: 'Semicolon', label: ';' },
    { code: 'Quote', label: "'" },
    { code: 'Enter', label: 'ENTER', u: 2.25 },
  ],
  [
    { code: 'ShiftLeft', label: 'SHIFT', u: 2.25 },
    { code: 'KeyZ', label: 'Z' },
    { code: 'KeyX', label: 'X' },
    { code: 'KeyC', label: 'C' },
    { code: 'KeyV', label: 'V' },
    { code: 'KeyB', label: 'B' },
    { code: 'KeyN', label: 'N' },
    { code: 'KeyM', label: 'M' },
    { code: 'Comma', label: ',' },
    { code: 'Period', label: '.' },
    { code: 'Slash', label: '/' },
    { code: 'ShiftRight', label: 'SHIFT', u: 2.75 },
  ],
  [
    { code: 'ControlLeft', label: 'CTRL', u: 1.25 },
    { code: 'MetaLeft', label: 'WIN', u: 1.25 },
    { code: 'AltLeft', label: 'ALT', u: 1.25 },
    { code: 'Space', label: 'SPACE', u: 6.25 },
    { code: 'AltRight', label: 'ALT', u: 1.25 },
    { code: 'MetaRight', label: 'WIN', u: 1.25 },
    { code: 'ContextMenu', label: 'MENU', u: 1.25 },
    { code: 'ControlRight', label: 'CTRL', u: 1.25 },
  ],
];

const NAV_CLUSTER_ROWS: readonly (readonly KeyDef[])[] = [
  [
    { code: 'PrintScreen', label: 'PRT' },
    { code: 'ScrollLock', label: 'SCR' },
    { code: 'Pause', label: 'PAU' },
  ],
  [
    { code: 'Insert', label: 'INS' },
    { code: 'Home', label: 'HM' },
    { code: 'PageUp', label: 'PU' },
  ],
  [
    { code: 'Delete', label: 'DEL' },
    { code: 'End', label: 'END' },
    { code: 'PageDown', label: 'PD' },
  ],
  [
    { code: '__nav_sp1', label: '', spacer: true },
    { code: '__nav_sp2', label: '', spacer: true },
    { code: '__nav_sp3', label: '', spacer: true },
  ],
  [
    { code: '__arr_sp1', label: '', spacer: true },
    { code: 'ArrowUp', label: '↑' },
    { code: '__arr_sp2', label: '', spacer: true },
  ],
  [
    { code: 'ArrowLeft', label: '←' },
    { code: 'ArrowDown', label: '↓' },
    { code: 'ArrowRight', label: '→' },
  ],
];

const TOTAL_TKL_KEYS = 87;

const HIJACK_CODES = new Set<string>([
  'Tab',
  'Space',
  'AltLeft',
  'AltRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'ContextMenu',
  'Backspace',
  'Slash',
  'Quote',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

const SOCD_PRESETS = [
  { a: 'KeyA', b: 'KeyD', label: 'A/D' },
  { a: 'KeyW', b: 'KeyS', label: 'W/S' },
  { a: 'ArrowLeft', b: 'ArrowRight', label: '←/→' },
] as const;

export function KeyboardLab({
  resetHandlerRef,
  exportHandlerRef,
  onStatusChange,
}: KeyboardLabProps) {
  const engineRef = useRef<KeyboardEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new KeyboardEngine();
  }
  const keycapElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastSyncRef = useRef({ time: 0, version: -1 });
  const captureActiveRef = useRef(true);
  const rebindTargetRef = useRef<'a' | 'b' | null>(null);

  const [snapshot, setSnapshot] = useState<KeyboardSnapshot>(() =>
    engineRef.current!.getSnapshot(),
  );
  const [captureActive, setCaptureActive] = useState(true);
  const [rebindTarget, setRebindTarget] = useState<'a' | 'b' | null>(null);

  const syncSnapshotNow = useCallback(() => {
    const engine = engineRef.current!;
    lastSyncRef.current = {
      time: performance.now(),
      version: engine.version,
    };
    setSnapshot(engine.getSnapshot());
  }, []);

  const syncSocdKeycapBadges = useCallback((pairA: string, pairB: string) => {
    for (const [code, el] of keycapElsRef.current.entries()) {
      if (code === pairA) el.dataset.socd = 'a';
      else if (code === pairB) el.dataset.socd = 'b';
      else delete el.dataset.socd;
    }
  }, []);

  const handleReset = useCallback(() => {
    const engine = engineRef.current!;
    engine.reset();
    for (const el of keycapElsRef.current.values()) {
      delete el.dataset.held;
      delete el.dataset.tested;
    }
    syncSocdKeycapBadges(engine.pairA, engine.pairB);
    syncSnapshotNow();
  }, [syncSnapshotNow, syncSocdKeycapBadges]);

  useEffect(() => {
    resetHandlerRef.current = handleReset;
    return () => {
      if (resetHandlerRef.current === handleReset) {
        resetHandlerRef.current = null;
      }
    };
  }, [handleReset, resetHandlerRef]);

  useEffect(() => {
    const exporter = () => engineRef.current!.getExportSnapshot();
    exportHandlerRef.current = exporter;
    return () => {
      if (exportHandlerRef.current === exporter) {
        exportHandlerRef.current = null;
      }
    };
  }, [exportHandlerRef]);

  useEffect(() => {
    captureActiveRef.current = captureActive;
    rebindTargetRef.current = rebindTarget;
    if (rebindTarget !== null) {
      onStatusChange?.({
        label: `REBIND ${rebindTarget.toUpperCase()}`,
        tone: 'warn',
      });
    } else if (captureActive) {
      onStatusChange?.({ label: 'CAPTURE ACTIVE', tone: 'optimal' });
    } else {
      onStatusChange?.({ label: 'PAUSED', tone: 'warn' });
    }
  }, [captureActive, rebindTarget, onStatusChange]);

  useEffect(() => {
    const engine = engineRef.current!;
    syncSocdKeycapBadges(engine.pairA, engine.pairB);
  }, [syncSocdKeycapBadges]);

  useEffect(() => {
    const engine = engineRef.current!;

    const isTypingInFormOrDialog = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return true;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      return (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable)
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInFormOrDialog(e)) return;
      if (e.altKey && e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) return;

      const pendingRebind = rebindTargetRef.current;
      if (pendingRebind !== null) {
        e.preventDefault();
        if (e.code === 'Escape') {
          rebindTargetRef.current = null;
          setRebindTarget(null);
          return;
        }
        const nextA = pendingRebind === 'a' ? e.code : engine.pairA;
        const nextB = pendingRebind === 'b' ? e.code : engine.pairB;
        if (nextA !== nextB) {
          engine.setSocdPair(nextA, nextB);
          syncSocdKeycapBadges(nextA, nextB);
        }
        rebindTargetRef.current = null;
        setRebindTarget(null);
        syncSnapshotNow();
        return;
      }

      if (!captureActiveRef.current) return;
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyI' || e.code === 'KeyR')) return;
      if (HIJACK_CODES.has(e.code)) e.preventDefault();
      if (e.repeat) return;

      const ts = getEventTimeMs(e);
      engine.handleKeyDown(e.code, formatKeyCodeLabel(e.code), ts);

      const el = keycapElsRef.current.get(e.code);
      if (el) {
        el.dataset.held = 'true';
        el.dataset.tested = 'true';
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isTypingInFormOrDialog(e)) return;
      if (!captureActiveRef.current) return;
      if (HIJACK_CODES.has(e.code)) e.preventDefault();

      const ts = getEventTimeMs(e);
      engine.handleKeyUp(e.code, ts);

      const el = keycapElsRef.current.get(e.code);
      if (el) delete el.dataset.held;
    };

    const onBlur = () => {
      engine.releaseAllKeys();
      for (const el of keycapElsRef.current.values()) {
        delete el.dataset.held;
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [syncSnapshotNow, syncSocdKeycapBadges]);

  useEffect(() => {
    let rafId: number | null = null;
    const tick = (now: number) => {
      const engine = engineRef.current!;
      if (now - lastSyncRef.current.time >= 55) {
        if (engine.version !== lastSyncRef.current.version) {
          lastSyncRef.current = {
            time: now,
            version: engine.version,
          };
          setSnapshot(engine.getSnapshot());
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

  const applySocdPreset = useCallback(
    (a: string, b: string) => {
      const engine = engineRef.current!;
      engine.setSocdPair(a, b);
      syncSocdKeycapBadges(a, b);
      setRebindTarget(null);
      syncSnapshotNow();
    },
    [syncSnapshotNow, syncSocdKeycapBadges],
  );

  // Canvas 1: Hairline bar chart of last 30 taps
  const drawTapChart = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const snap = engineRef.current!.getSnapshot();
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 22;
      const padLeft = 38;
      const padRight = 12;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const bottomY = padTop + plotH;

      const taps = snap.taps;
      if (taps.length === 0) {
        ctx.fillStyle = '#52525B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Tap any key to measure hold duration',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      let maxTap = 80;
      for (const t of taps) {
        if (t.durationMs > maxTap) maxTap = t.durationMs;
      }
      const scaleMax = Math.min(400, Math.max(60, Math.ceil(maxTap / 20) * 20));

      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 3; g++) {
        const val = (scaleMax * g) / 3;
        const y = bottomY - (val / scaleMax) * plotH;
        ctx.strokeStyle =
          g === 0 ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#52525B';
        ctx.fillText(`${Math.round(val)}`, padLeft - 6, y);
      }

      const slots = 30;
      const slotW = plotW / slots;
      const barGap = Math.max(1.5, slotW * 0.25);
      const barW = Math.max(2, slotW - barGap);
      const startOffset = slots - taps.length;

      for (let i = 0; i < taps.length; i++) {
        const t = taps[i];
        const clamped = Math.min(scaleMax, t.durationMs);
        const barH = Math.max(2, (clamped / scaleMax) * plotH);
        const x = padLeft + (startOffset + i) * slotW + barGap / 2;
        const y = bottomY - barH;

        ctx.fillStyle =
          t.durationMs < 35
            ? '#22C55E'
            : t.durationMs <= 90
              ? '#F4F4F5'
              : '#EAB308';
        ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.floor(barW)), Math.ceil(barH));

        if (slotW >= 13 || i % 2 === taps.length % 2) {
          ctx.fillStyle = '#52525B';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.font = '400 8px "JetBrains Mono", monospace';
          ctx.fillText(
            t.label.length > 2 ? t.label.slice(0, 2) : t.label,
            x + barW / 2,
            bottomY + 5,
          );
        }
      }

      if (snap.shortestTapMs !== null && snap.shortestTapMs <= scaleMax) {
        const recY = bottomY - (snap.shortestTapMs / scaleMax) * plotH;
        ctx.save();
        ctx.strokeStyle = '#FF5500';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, recY);
        ctx.lineTo(width - padRight, recY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#FF5500';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.fillText(
          `PB ${snap.shortestTapMs.toFixed(1)}ms`,
          padLeft + 4,
          Math.max(padTop + 10, recY - 2),
        );
      }
    },
    [],
  );

  // Canvas 2: Zero-centered Counter-Strafe / SOCD divergence timeline
  const drawSocdChart = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const snap = engineRef.current!.getSnapshot();
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 22;
      const padLeft = 14;
      const padRight = 14;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const midY = padTop + plotH / 2;

      const maxRangeMs = Math.max(
        60,
        ...snap.socdTransitions.map((t) => Math.min(200, Math.abs(t.deltaMs) * 1.25)),
      );
      const pxPerMs = (plotH / 2 - 12) / maxRangeMs;

      // Subtle ±10ms clean zone band
      const bandH = Math.max(5, 10 * pxPerMs);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.06)';
      ctx.fillRect(padLeft, midY - bandH, plotW, bandH * 2);

      // Center 0.0ms axis
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, midY);
      ctx.lineTo(width - padRight, midY);
      ctx.stroke();

      ctx.font = '400 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#EAB308';
      ctx.textBaseline = 'top';
      ctx.fillText('OVERLAP +ms', padLeft + 2, 4);
      ctx.fillStyle = '#38BDF8';
      ctx.textBaseline = 'bottom';
      ctx.fillText('GAP −ms', padLeft + 2, height - 4);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#22C55E';
      ctx.textBaseline = 'middle';
      ctx.fillText('0.0ms', width - padRight - 2, midY - 8);

      const items = snap.socdTransitions;
      if (items.length === 0) {
        ctx.fillStyle = '#52525B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(
          `Alternate ${snap.pairALabel} ↔ ${snap.pairBLabel} to measure transitions`,
          padLeft + plotW / 2,
          midY + 24,
        );
        return;
      }

      const slots = 12;
      const slotW = plotW / slots;
      const barW = Math.max(8, Math.min(24, slotW * 0.54));
      const startOffset = slots - items.length;

      for (let i = 0; i < items.length; i++) {
        const t = items[i];
        const cx = padLeft + (startOffset + i + 0.5) * slotW;
        const clamped = Math.max(-maxRangeMs, Math.min(maxRangeMs, t.deltaMs));
        const barH = Math.max(3, Math.abs(clamped) * pxPerMs);
        const y = clamped >= 0 ? midY - barH : midY;

        ctx.fillStyle =
          t.kind === 'clean'
            ? '#22C55E'
            : t.kind === 'overlap'
              ? '#EAB308'
              : '#38BDF8';
        ctx.fillRect(Math.round(cx - barW / 2), Math.round(y), Math.round(barW), Math.max(2, Math.round(barH)));

        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const sign = t.deltaMs > 0 ? '+' : t.deltaMs < 0 ? '−' : '';
        const txt = `${sign}${Math.abs(t.deltaMs).toFixed(0)}`;
        if (clamped >= 0) {
          ctx.textBaseline = 'bottom';
          ctx.fillText(txt, cx, Math.max(padTop + 10, y - 3));
        } else {
          ctx.textBaseline = 'top';
          ctx.fillText(txt, cx, Math.min(padTop + plotH - 10, y + barH + 3));
        }

        ctx.fillStyle = '#52525B';
        ctx.font = '400 8px "JetBrains Mono", monospace';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          `${t.fromLabel.slice(0, 1)}→${t.toLabel.slice(0, 1)}`,
          cx,
          height - 4,
        );
      }
    },
    [],
  );

  const registerKeyEl = useCallback(
    (code: string) => (el: HTMLDivElement | null) => {
      if (el) keycapElsRef.current.set(code, el);
      else keycapElsRef.current.delete(code);
    },
    [],
  );

  const stripCells: TelemetryCell[] = [
    {
      label: 'Shortest Tap',
      value: snapshot.shortestTapMs !== null ? snapshot.shortestTapMs.toFixed(1) : '—',
      unit: snapshot.shortestTapMs !== null ? 'ms' : undefined,
      subtitle: 'PB',
      tone: snapshot.shortestTapMs !== null ? 'default' : 'muted',
      hero: true,
    },
    {
      label: 'Avg Tap',
      value: snapshot.avgTapMs !== null ? snapshot.avgTapMs.toFixed(1) : '—',
      unit: snapshot.avgTapMs !== null ? 'ms' : undefined,
      subtitle: `${snapshot.totalTaps} taps`,
      tone: snapshot.avgTapMs !== null ? 'default' : 'muted',
    },
    {
      label: 'Max NKRO',
      value: snapshot.maxNkro.toString(),
      unit: 'keys',
      subtitle: `${snapshot.heldCount} held`,
      tone: snapshot.maxNkro > 0 ? 'default' : 'muted',
    },
    {
      label: 'Tested',
      value: `${snapshot.testedCount}`,
      unit: `/${TOTAL_TKL_KEYS}`,
      tone: snapshot.testedCount > 0 ? 'default' : 'muted',
    },
    {
      label: 'Scan Est.',
      value:
        snapshot.scanEstimate.estimatedHz !== null
          ? `~${snapshot.scanEstimate.estimatedHz}`
          : '—',
      unit: snapshot.scanEstimate.estimatedHz !== null ? 'Hz' : undefined,
      subtitle:
        snapshot.scanEstimate.minDeltaMs !== null
          ? `Δ${snapshot.scanEstimate.minDeltaMs.toFixed(2)}ms`
          : undefined,
      tone: snapshot.scanEstimate.estimatedHz !== null ? 'warn' : 'muted',
    },
    {
      label: 'SOCD Clean',
      value:
        snapshot.socdCleanRatePct !== null
          ? Math.round(snapshot.socdCleanRatePct).toString()
          : '—',
      unit: snapshot.socdCleanRatePct !== null ? '%' : undefined,
      subtitle: '<10ms',
      tone:
        snapshot.socdCleanRatePct === null
          ? 'muted'
          : snapshot.socdCleanRatePct >= 75
            ? 'optimal'
            : 'warn',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Unified Flush Telemetry Strip */}
      <TelemetryStrip cells={stripCells} />

      {/* Sculpted ANSI TKL Keyboard Deck */}
      <section className="overflow-hidden rounded-[6px] border border-white/[0.08] bg-[#111113]">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-[#F4F4F5]">
              ANSI 87-Key Matrix
            </span>
            <span className="text-[#52525B]">·</span>
            <span className="font-mono text-[10px] tabular-nums text-[#A1A1AA]">
              {snapshot.heldCount} held · {snapshot.testedCount}/{TOTAL_TKL_KEYS} tested
            </span>
            <span className="hidden text-[#52525B] sm:inline">·</span>
            <span
              className={`hidden font-mono text-[10px] sm:inline ${
                captureActive ? 'text-[#22C55E]' : 'text-[#EAB308]'
              }`}
            >
              {captureActive ? 'SHORTCUT GUARD ON' : 'CAPTURE PAUSED'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !captureActive;
              setCaptureActive(next);
              if (!next) {
                engineRef.current?.releaseAllKeys();
                for (const el of keycapElsRef.current.values()) {
                  delete el.dataset.held;
                }
                syncSnapshotNow();
              }
            }}
            className="inline-flex h-6 items-center gap-1.5 rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] px-2 font-mono text-[10px] text-[#A1A1AA] transition-colors hover:border-white/[0.24] hover:text-[#F4F4F5]"
          >
            {captureActive ? (
              <>
                <Pause className="h-2.5 w-2.5" />
                <span>PAUSE</span>
              </>
            ) : (
              <>
                <Play className="h-2.5 w-2.5" />
                <span>RESUME</span>
              </>
            )}
          </button>
        </header>

        {/* Recessed Graphite Aluminum Tray */}
        <div className="overflow-x-auto p-3">
          <div className="mx-auto min-w-[780px] max-w-[1080px] rounded-[4px] border border-white/[0.06] bg-[#0D0D0F] p-3">
            <div className="flex gap-4">
              {/* Main 60% + F-Row */}
              <div className="flex flex-1 flex-col gap-1.5">
                {MAIN_ROWS.map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    className={`flex gap-1.5 ${rowIdx === 0 ? 'mb-1.5' : ''}`}
                  >
                    {row.map((k) => {
                      if (k.spacer) {
                        return (
                          <div
                            key={k.code}
                            style={{ flexGrow: k.u ?? 1, flexBasis: 0 }}
                            aria-hidden="true"
                          />
                        );
                      }
                      return (
                        <div
                          key={k.code}
                          ref={registerKeyEl(k.code)}
                          data-keycap=""
                          style={{ flexGrow: k.u ?? 1, flexBasis: 0 }}
                          className="flex h-10 min-w-0 items-center justify-center px-1 font-mono text-[10px] font-medium tracking-tight"
                        >
                          <span className="truncate">{k.label}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* 3×2 Nav Cluster + Inverted-T Arrows */}
              <div className="flex w-[144px] shrink-0 flex-col gap-1.5">
                {NAV_CLUSTER_ROWS.map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    className={`grid grid-cols-3 gap-1.5 ${rowIdx === 0 ? 'mb-1.5' : ''}`}
                  >
                    {row.map((k) => {
                      if (k.spacer) {
                        return <div key={k.code} className="h-10" aria-hidden="true" />;
                      }
                      return (
                        <div
                          key={k.code}
                          ref={registerKeyEl(k.code)}
                          data-keycap=""
                          className="flex h-10 items-center justify-center px-0.5 font-mono text-[9px] font-medium tracking-tight"
                        >
                          {k.label}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-3.5 py-1.5 font-mono text-[9.5px] text-[#52525B]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-[1px] bg-[#FF5500]" /> HELD
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-[1px] border border-white/[0.25] bg-[#1C1C20]" />{' '}
              TESTED
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-[2px] w-3 bg-[#FF5500]" />
              <i className="h-[2px] w-3 bg-[#38BDF8]" />
              SOCD ({snapshot.pairALabel}/{snapshot.pairBLabel})
            </span>
          </div>
          <span>TAB · SPACE · ALT · F1–F12 CAPTURED</span>
        </div>
      </section>

      {/* Bottom Flush Split Diagnostic Row */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-white/[0.08] bg-white/[0.08] xl:grid-cols-2">
        {/* Left: Rapid Trigger & Tap Bench */}
        <section className="flex flex-col bg-[#111113]">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
            <span className="text-[11px] font-medium text-[#F4F4F5]">
              Rapid Trigger &amp; Tap Bench
            </span>
            <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#52525B]">
              <span>
                last{' '}
                <strong className="font-medium text-[#F4F4F5]">
                  {snapshot.lastTapMs !== null ? `${snapshot.lastTapMs.toFixed(1)}ms` : '—'}
                </strong>
              </span>
              <span>·</span>
              <span>{snapshot.totalTaps} taps</span>
              <span>·</span>
              <span className="text-[#22C55E]">&lt;35</span>
              <span className="text-[#F4F4F5]">35–90</span>
              <span className="text-[#EAB308]">&gt;90</span>
            </div>
          </header>

          <div className="h-[190px] flex-1 bg-[#0D0D0F]">
            <CanvasChart
              ariaLabel="Scrolling bar strip of the last 30 key tap durations"
              onDraw={drawTapChart}
            />
          </div>
        </section>

        {/* Right: Counter-Strafe / SOCD Analyzer */}
        <section className="flex flex-col bg-[#111113]">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-medium text-[#F4F4F5]">
                SOCD / Counter-Strafe
              </span>
              <div className="flex items-center gap-1 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    setRebindTarget((prev) => (prev === 'a' ? null : 'a'))
                  }
                  className={`min-w-[34px] rounded-[3px] border px-1.5 py-0.5 font-medium transition-colors ${
                    rebindTarget === 'a'
                      ? 'border-[#EAB308] bg-[#EAB308]/15 text-[#EAB308]'
                      : snapshot.pairAHeld
                        ? 'border-[#FF5500] bg-[#FF5500] text-[#0A0A0B]'
                        : 'border-white/[0.12] bg-[#0D0D0F] text-[#F4F4F5] hover:border-white/[0.24]'
                  }`}
                >
                  {rebindTarget === 'a' ? '…' : snapshot.pairALabel}
                </button>
                <span className="text-[#52525B]">↔</span>
                <button
                  type="button"
                  onClick={() =>
                    setRebindTarget((prev) => (prev === 'b' ? null : 'b'))
                  }
                  className={`min-w-[34px] rounded-[3px] border px-1.5 py-0.5 font-medium transition-colors ${
                    rebindTarget === 'b'
                      ? 'border-[#EAB308] bg-[#EAB308]/15 text-[#EAB308]'
                      : snapshot.pairBHeld
                        ? 'border-[#38BDF8] bg-[#38BDF8] text-[#0A0A0B]'
                        : 'border-white/[0.12] bg-[#0D0D0F] text-[#F4F4F5] hover:border-white/[0.24]'
                  }`}
                >
                  {rebindTarget === 'b' ? '…' : snapshot.pairBLabel}
                </button>
              </div>
              {snapshot.pairAHeld && snapshot.pairBHeld ? (
                <span className="font-mono text-[9.5px] font-medium text-[#EAB308]">
                  OVERLAP
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
              <span className="text-[#52525B]">
                score{' '}
                <strong className="font-medium text-[#F4F4F5]">
                  {snapshot.socdConsistencyScore !== null
                    ? `${snapshot.socdConsistencyScore}%`
                    : '—'}
                </strong>
              </span>
              <span className="text-[#52525B]">·</span>
              <span className="text-[#52525B]">
                avg{' '}
                <strong className="font-medium text-[#F4F4F5]">
                  {snapshot.socdAvgOffsetMs !== null
                    ? `${snapshot.socdAvgOffsetMs > 0 ? '+' : snapshot.socdAvgOffsetMs < 0 ? '−' : ''}${Math.abs(
                        snapshot.socdAvgOffsetMs,
                      ).toFixed(1)}ms`
                    : '—'}
                </strong>
              </span>
              <div className="flex items-center gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08]">
                {SOCD_PRESETS.map((p) => {
                  const active = snapshot.pairA === p.a && snapshot.pairB === p.b;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applySocdPreset(p.a, p.b)}
                      className={`px-1.5 py-0.5 text-[9.5px] transition-colors ${
                        active
                          ? 'bg-[#18181B] text-[#FF5500]'
                          : 'bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </header>

          <div className="h-[190px] flex-1 bg-[#0D0D0F]">
            <CanvasChart
              ariaLabel="Zero-centered counter-strafe SOCD divergence timeline"
              onDraw={drawSocdChart}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
