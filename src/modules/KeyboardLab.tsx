import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  ArrowLeftRight,
  Gauge,
  Keyboard,
  Pause,
  Play,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { KpiCard } from '../components/KpiCard';
import {
  KeyboardEngine,
  formatKeyCodeLabel,
  type KeyboardSnapshot,
} from '../engines/keyboardEngine';
import type { ExportSnapshot } from '../engines/exportTypes';
import { getEventTimeMs } from '../engines/timerProbe';

export interface KeyboardLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: { label: string; tone: 'cyan' | 'emerald' | 'amber' }) => void;
}

interface KeyDef {
  code: string;
  label: string;
  u?: number;
  spacer?: boolean;
}

// Compact ANSI TKL 87-key physical layout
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
  { a: 'KeyA', b: 'KeyD', label: 'A / D' },
  { a: 'KeyW', b: 'KeyS', label: 'W / S' },
  { a: 'ArrowLeft', b: 'ArrowRight', label: '← / →' },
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
        label: `REBIND KEY ${rebindTarget.toUpperCase()}`,
        tone: 'amber',
      });
    } else if (captureActive) {
      onStatusChange?.({ label: 'CAPTURE ACTIVE', tone: 'emerald' });
    } else {
      onStatusChange?.({ label: 'CAPTURE PAUSED', tone: 'amber' });
    }
  }, [captureActive, rebindTarget, onStatusChange]);

  // Mark default SOCD keys on initial mount
  useEffect(() => {
    const engine = engineRef.current!;
    syncSocdKeycapBadges(engine.pairA, engine.pairB);
  }, [syncSocdKeycapBadges]);

  // Global key capture listener with direct DOM keycap mutations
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
      // Never capture or block input while typing in Export Modal or form fields
      if (isTypingInFormOrDialog(e)) return;

      // Always allow Alt+R global reset shortcut
      if (e.altKey && e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        return;
      }

      // Handle SOCD rebinding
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

      // Skip modifier hijacks for browser dev shortcuts (Ctrl/Cmd+Shift+I, Ctrl+R, etc.)
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyI' || e.code === 'KeyR')) {
        return;
      }

      if (HIJACK_CODES.has(e.code)) {
        e.preventDefault();
      }

      if (e.repeat) return;

      const ts = getEventTimeMs(e);
      engine.handleKeyDown(e.code, formatKeyCodeLabel(e.code), ts);

      // Direct DOM keycap highlight (zero React re-render)
      const el = keycapElsRef.current.get(e.code);
      if (el) {
        el.dataset.held = 'true';
        el.dataset.tested = 'true';
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isTypingInFormOrDialog(e)) return;
      if (!captureActiveRef.current) return;
      if (HIJACK_CODES.has(e.code)) {
        e.preventDefault();
      }

      const ts = getEventTimeMs(e);
      engine.handleKeyUp(e.code, ts);

      const el = keycapElsRef.current.get(e.code);
      if (el) {
        delete el.dataset.held;
      }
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

  // Throttled ~18 Hz React KPI sync loop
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

  // Canvas 1: Last 30 Tap Durations Bar Strip
  const drawTapChart = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      const snap = engine.getSnapshot();
      ctx.clearRect(0, 0, width, height);

      const padTop = 20;
      const padBottom = 24;
      const padLeft = 40;
      const padRight = 12;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);

      const taps = snap.taps;
      if (taps.length === 0) {
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Tap any key to measure hold duration & scan quantization',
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

      // Horizontal guide grid
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 3; g++) {
        const val = (scaleMax * g) / 3;
        const y = padTop + plotH - (val / scaleMax) * plotH;
        ctx.strokeStyle = g === 0 ? '#1E2530' : 'rgba(30, 37, 48, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.fillText(`${Math.round(val)}`, padLeft - 6, y);
      }

      // Draw up to 30 bars right-aligned
      const slots = 30;
      const slotW = plotW / slots;
      const gap = Math.max(1.5, slotW * 0.22);
      const barW = Math.max(2, slotW - gap);
      const startOffset = slots - taps.length;

      for (let i = 0; i < taps.length; i++) {
        const t = taps[i];
        const clamped = Math.min(scaleMax, t.durationMs);
        const barH = Math.max(3, (clamped / scaleMax) * plotH);
        const x = padLeft + (startOffset + i) * slotW + gap / 2;
        const y = padTop + plotH - barH;

        if (t.durationMs < 35) ctx.fillStyle = '#10B981';
        else if (t.durationMs <= 90) ctx.fillStyle = '#22D3EE';
        else ctx.fillStyle = '#F59E0B';

        ctx.fillRect(x, y, barW, barH);

        // Key label along bottom for latest 16 or when wide enough
        if (slotW >= 13 || i % 2 === taps.length % 2) {
          ctx.fillStyle = '#64748b';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.font = '500 8px "JetBrains Mono", monospace';
          const shortKey = t.label.length > 2 ? t.label.slice(0, 2) : t.label;
          ctx.fillText(shortKey, x + barW / 2, padTop + plotH + 6);
        }
      }

      // Dashed shortest tap record line
      if (snap.shortestTapMs !== null && snap.shortestTapMs <= scaleMax) {
        const recY = padTop + plotH - (snap.shortestTapMs / scaleMax) * plotH;
        ctx.save();
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, recY);
        ctx.lineTo(width - padRight, recY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#10B981';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.fillText(
          `PB ${snap.shortestTapMs.toFixed(1)} ms`,
          padLeft + 4,
          Math.max(padTop + 10, recY - 2),
        );
      }
    },
    [],
  );

  // Canvas 2: Last 12 Counter-Strafe / SOCD Transitions Timeline
  const drawSocdChart = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      const snap = engine.getSnapshot();
      ctx.clearRect(0, 0, width, height);

      const padTop = 20;
      const padBottom = 26;
      const padLeft = 18;
      const padRight = 18;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const midY = padTop + plotH / 2;

      // Clean ±10 ms zone band
      const maxRangeMs = Math.max(
        60,
        ...snap.socdTransitions.map((t) => Math.min(200, Math.abs(t.deltaMs) * 1.25)),
      );
      const pxPerMs = (plotH / 2 - 12) / maxRangeMs;

      const cleanBandH = Math.max(6, 10 * pxPerMs);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.fillRect(padLeft, midY - cleanBandH, plotW, cleanBandH * 2);

      // Center 0.0 ms axis
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, midY);
      ctx.lineTo(width - padRight, midY);
      ctx.stroke();

      // Zone labels
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.textBaseline = 'top';
      ctx.fillText('▲ OVERLAP (+ms)', padLeft + 2, 4);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.7)';
      ctx.textBaseline = 'bottom';
      ctx.fillText('▼ GAP / DEAD-TIME (−ms)', padLeft + 2, height - 4);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
      ctx.textBaseline = 'middle';
      ctx.fillText('0.0 ms', width - padRight - 2, midY - 8);

      const items = snap.socdTransitions;
      if (items.length === 0) {
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(
          `Alternate ${snap.pairALabel} ↔ ${snap.pairBLabel} to analyze counter-strafe timing`,
          padLeft + plotW / 2,
          midY + 26,
        );
        return;
      }

      const slots = 12;
      const slotW = plotW / slots;
      const barW = Math.max(10, Math.min(28, slotW * 0.56));
      const startOffset = slots - items.length;

      for (let i = 0; i < items.length; i++) {
        const t = items[i];
        const cx = padLeft + (startOffset + i + 0.5) * slotW;
        const clamped = Math.max(-maxRangeMs, Math.min(maxRangeMs, t.deltaMs));
        const barH = Math.max(4, Math.abs(clamped) * pxPerMs);
        const y = clamped >= 0 ? midY - barH : midY;

        if (t.kind === 'clean') ctx.fillStyle = '#10B981';
        else if (t.kind === 'overlap') ctx.fillStyle = '#F59E0B';
        else ctx.fillStyle = '#22D3EE';

        ctx.fillRect(cx - barW / 2, y, barW, barH);

        // Signed ms label
        ctx.font = '600 9px "JetBrains Mono", monospace';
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

        // Direction micro-label
        ctx.fillStyle = '#64748b';
        ctx.font = '500 8px "JetBrains Mono", monospace';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          `${t.fromLabel.slice(0, 1)}→${t.toLabel.slice(0, 1)}`,
          cx,
          height - 16,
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

  return (
    <div className="space-y-4">
      {/* Capture Bar + NKRO Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
              captureActive
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {captureActive
              ? 'Shortcut Guard Active (Tab / Space / Alt / F1–F12 captured)'
              : 'Capture Paused'}
          </span>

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
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-white"
          >
            {captureActive ? (
              <>
                <Pause className="h-3 w-3" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3 w-3" /> Resume
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums">
          <span className="text-slate-400">
            Held:{' '}
            <strong className="text-cyan-300">{snapshot.heldCount}</strong>
          </span>
          <span className="text-slate-400">
            Max NKRO:{' '}
            <strong className="text-emerald-400">{snapshot.maxNkro}</strong>
          </span>
          <span className="text-slate-400">
            Tested:{' '}
            <strong className="text-slate-200">
              {snapshot.testedCount} / {TOTAL_TKL_KEYS}
            </strong>
          </span>
        </div>
      </div>

      {/* Interactive TKL Visual Keyboard */}
      <section className="overflow-x-auto rounded-lg border border-[#1E2530] bg-[#11151C] p-3 sm:p-4">
        <div className="mx-auto flex min-w-[780px] max-w-[1060px] gap-4">
          {/* 60% Main + Function Block */}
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
                      className="flex h-10 min-w-0 items-center justify-center rounded-[5px] px-1 font-mono text-[10px] font-medium tracking-tight"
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
                      className="flex h-10 items-center justify-center rounded-[5px] px-0.5 font-mono text-[9px] font-medium tracking-tight"
                    >
                      {k.label}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1E2530]/80 pt-2.5 font-mono text-[10px] text-slate-500">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[2px] border border-cyan-400 bg-cyan-400/30" />
              Held
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[2px] border border-cyan-500/40 bg-cyan-500/10" />
              Tested
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-[2px] border border-amber-500/60 bg-[#0e131a]" />
              SOCD Pair ({snapshot.pairALabel} / {snapshot.pairBLabel})
            </span>
          </div>
          <span>Alt+R resets tested keys &amp; telemetry</span>
        </div>
      </section>

      {/* Lower Diagnostic Benches */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Rapid Trigger & Shortest-Tap Bench */}
        <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
          <header className="flex items-center justify-between border-b border-[#1E2530] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Timer className="h-3.5 w-3.5 text-cyan-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Rapid Trigger &amp; Shortest-Tap Bench
              </h2>
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              Last 30 taps · keydown→keyup
            </span>
          </header>

          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <KpiCard
                compact
                label="Last Tap"
                value={snapshot.lastTapMs !== null ? snapshot.lastTapMs.toFixed(1) : '—'}
                unit={snapshot.lastTapMs !== null ? 'ms' : undefined}
                accent="cyan"
              />
              <KpiCard
                compact
                label="Shortest PB"
                value={
                  snapshot.shortestTapMs !== null
                    ? snapshot.shortestTapMs.toFixed(1)
                    : '—'
                }
                unit={snapshot.shortestTapMs !== null ? 'ms' : undefined}
                accent="emerald"
              />
              <KpiCard
                compact
                label="Avg Tap"
                value={snapshot.avgTapMs !== null ? snapshot.avgTapMs.toFixed(1) : '—'}
                unit={snapshot.avgTapMs !== null ? 'ms' : undefined}
                accent="neutral"
                subtitle={`${snapshot.totalTaps} taps`}
              />
              <KpiCard
                compact
                label="Scan Est."
                value={
                  snapshot.scanEstimate.estimatedHz !== null
                    ? `~${snapshot.scanEstimate.estimatedHz}`
                    : '—'
                }
                unit={snapshot.scanEstimate.estimatedHz !== null ? 'Hz' : undefined}
                accent={
                  snapshot.scanEstimate.minDeltaMs !== null ? 'amber' : 'neutral'
                }
                subtitle={
                  snapshot.scanEstimate.minDeltaMs !== null
                    ? `min Δ ${snapshot.scanEstimate.minDeltaMs.toFixed(2)}ms`
                    : 'Need ≥4 deltas'
                }
              />
            </div>

            <div className="h-44 overflow-hidden rounded-md border border-[#1E2530] bg-[#0C1016]">
              <CanvasChart
                ariaLabel="Scrolling bar strip of the last 30 key tap durations"
                onDraw={drawTapChart}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-emerald-500" /> &lt;35ms
                </span>
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-cyan-400" /> 35–90ms
                </span>
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-amber-500" /> &gt;90ms
                </span>
              </div>
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3" />
                OS/browser loop limits sub-ms scan estimates
              </span>
            </div>
          </div>
        </section>

        {/* Counter-Strafe / SOCD Overlap Analyzer */}
        <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2530] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-3.5 w-3.5 text-amber-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Counter-Strafe / SOCD Analyzer
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              {SOCD_PRESETS.map((p) => {
                const active = snapshot.pairA === p.a && snapshot.pairB === p.b;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applySocdPreset(p.a, p.b)}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                      active
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-[#1E2530] bg-[#090B0E] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </header>

          <div className="space-y-3 p-4">
            {/* Configurable Pair Controls + Live State */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1E2530] bg-[#0C1016] px-3 py-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setRebindTarget((prev) => (prev === 'a' ? null : 'a'))
                  }
                  className={`min-w-[54px] rounded border px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                    rebindTarget === 'a'
                      ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200'
                      : snapshot.pairAHeld
                        ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                        : 'border-[#2A3444] bg-[#11151C] text-slate-200 hover:border-amber-500/50'
                  }`}
                >
                  {rebindTarget === 'a' ? 'PRESS...' : snapshot.pairALabel}
                </button>
                <span className="font-mono text-xs text-slate-500">↔</span>
                <button
                  type="button"
                  onClick={() =>
                    setRebindTarget((prev) => (prev === 'b' ? null : 'b'))
                  }
                  className={`min-w-[54px] rounded border px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                    rebindTarget === 'b'
                      ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200'
                      : snapshot.pairBHeld
                        ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                        : 'border-[#2A3444] bg-[#11151C] text-slate-200 hover:border-amber-500/50'
                  }`}
                >
                  {rebindTarget === 'b' ? 'PRESS...' : snapshot.pairBLabel}
                </button>
              </div>

              <div className="flex items-center gap-2 font-mono text-[10px]">
                {snapshot.pairAHeld && snapshot.pairBHeld ? (
                  <span className="rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                    BOTH HELD (OVERLAP)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Keyboard className="h-3 w-3" />
                    Click key badge to rebind
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <KpiCard
                compact
                label="Consistency"
                value={
                  snapshot.socdConsistencyScore !== null
                    ? snapshot.socdConsistencyScore.toString()
                    : '—'
                }
                unit={snapshot.socdConsistencyScore !== null ? '%' : undefined}
                accent={
                  snapshot.socdConsistencyScore === null
                    ? 'neutral'
                    : snapshot.socdConsistencyScore >= 80
                      ? 'emerald'
                      : snapshot.socdConsistencyScore >= 55
                        ? 'amber'
                        : 'rose'
                }
              />
              <KpiCard
                compact
                label="Avg Offset"
                value={
                  snapshot.socdAvgOffsetMs !== null
                    ? `${snapshot.socdAvgOffsetMs > 0 ? '+' : snapshot.socdAvgOffsetMs < 0 ? '−' : ''}${Math.abs(
                        snapshot.socdAvgOffsetMs,
                      ).toFixed(1)}`
                    : '—'
                }
                unit={snapshot.socdAvgOffsetMs !== null ? 'ms' : undefined}
                accent={
                  snapshot.socdAvgOffsetMs === null
                    ? 'neutral'
                    : Math.abs(snapshot.socdAvgOffsetMs) < 10
                      ? 'emerald'
                      : snapshot.socdAvgOffsetMs > 0
                        ? 'amber'
                        : 'cyan'
                }
              />
              <KpiCard
                compact
                label="Clean (<10ms)"
                value={
                  snapshot.socdCleanRatePct !== null
                    ? Math.round(snapshot.socdCleanRatePct).toString()
                    : '—'
                }
                unit={snapshot.socdCleanRatePct !== null ? '%' : undefined}
                accent="emerald"
                subtitle={`${snapshot.socdTransitions.length}/12 transitions`}
              />
            </div>

            <div className="h-44 overflow-hidden rounded-md border border-[#1E2530] bg-[#0C1016]">
              <CanvasChart
                ariaLabel="Visual timeline of the last 12 counter-strafe SOCD key transitions"
                onDraw={drawSocdChart}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-emerald-500" /> Clean (&lt;10ms)
                </span>
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-amber-500" /> Overlap (+ms)
                </span>
                <span className="inline-flex items-center gap-1">
                  <i className="h-2 w-2 rounded-xs bg-cyan-400" /> Gap (−ms)
                </span>
              </div>
              <span>Last 12 alternations</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
