import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
} from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Crosshair,
  Gamepad2,
  Gauge,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { KpiCard } from '../components/KpiCard';
import type { ExportSnapshot } from '../engines/exportTypes';
import {
  GamepadEngine,
  PEDAL_CHANNELS,
  STEERING_LOCKS,
  type ChannelBinding,
  type GamepadLabMode,
  type GamepadSnapshot,
  type SimulationProfile,
  type SteeringLockDeg,
  type WheelChannel,
} from '../engines/gamepadEngine';

export interface GamepadLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: {
    label: string;
    tone: 'cyan' | 'emerald' | 'amber';
  }) => void;
}

const PEDAL_COLORS = {
  clutch: {
    hex: '#22D3EE',
    bar: 'bg-[#22D3EE]',
    text: 'text-[#22D3EE]',
    border: 'border-cyan-500/40',
    glow: 'shadow-[0_0_16px_rgba(34,211,238,0.28)]',
    bit: 4,
  },
  brake: {
    hex: '#F43F5E',
    bar: 'bg-[#F43F5E]',
    text: 'text-[#F43F5E]',
    border: 'border-rose-500/40',
    glow: 'shadow-[0_0_16px_rgba(244,63,94,0.28)]',
    bit: 2,
  },
  throttle: {
    hex: '#10B981',
    bar: 'bg-[#10B981]',
    text: 'text-[#10B981]',
    border: 'border-emerald-500/40',
    glow: 'shadow-[0_0_16px_rgba(16,185,129,0.28)]',
    bit: 1,
  },
} as const;

function drawStickScope(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stick: GamepadEngine['leftStick'],
): void {
  ctx.clearRect(0, 0, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const unitR = Math.min(width, height) * 0.39;

  // Background concentric guide rings (25 / 50 / 75%)
  ctx.strokeStyle = 'rgba(30, 37, 48, 0.8)';
  ctx.lineWidth = 1;
  for (const frac of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, unitR * frac, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Virtual deadzone translucent circle
  if (stick.deadzonePct > 0) {
    const dzR = (stick.deadzonePct / 100) * unitR;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, dzR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Crosshair axes
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - unitR * 1.18, cy);
  ctx.lineTo(cx + unitR * 1.18, cy);
  ctx.moveTo(cx, cy - unitR * 1.18);
  ctx.lineTo(cx, cy + unitR * 1.18);
  ctx.stroke();

  // Ideal unit circle (r = 1.0)
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, unitR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 72-sector outer gate circularity polygon
  const sectorCount = 72;
  let sampledPoints = 0;
  for (let i = 0; i < sectorCount; i++) {
    if (stick.sectorSampled[i]) sampledPoints++;
  }

  if (sampledPoints > 0) {
    // Soft fill polygon connecting sampled points
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < sectorCount; i++) {
      if (!stick.sectorSampled[i]) continue;
      const angle = ((i + 0.5) * 5 * Math.PI) / 180;
      const r = Math.min(1.22, stick.sectorMax[i]) * unitR;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    if (sampledPoints >= 3) ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
    ctx.fill();

    // Colored perimeter segments (emerald near 1.0, amber/rose on error)
    let prevIdx = -1;
    let firstIdx = -1;
    for (let i = 0; i < sectorCount; i++) {
      if (!stick.sectorSampled[i]) continue;
      if (firstIdx === -1) firstIdx = i;
      if (prevIdx !== -1 && (i - prevIdx <= 4 || i - prevIdx === 1)) {
        const a1 = ((prevIdx + 0.5) * 5 * Math.PI) / 180;
        const r1 = Math.min(1.22, stick.sectorMax[prevIdx]);
        const a2 = ((i + 0.5) * 5 * Math.PI) / 180;
        const r2 = Math.min(1.22, stick.sectorMax[i]);
        const err = Math.max(Math.abs(r1 - 1), Math.abs(r2 - 1));
        ctx.strokeStyle =
          err <= 0.05 ? '#10B981' : err <= 0.12 ? '#F59E0B' : '#F43F5E';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
        ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
        ctx.stroke();
      } else {
        // Lone sampled sector dot
        const a = ((i + 0.5) * 5 * Math.PI) / 180;
        const r = Math.min(1.22, stick.sectorMax[i]);
        const err = Math.abs(r - 1);
        ctx.fillStyle =
          err <= 0.05 ? '#10B981' : err <= 0.12 ? '#F59E0B' : '#F43F5E';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r * unitR, cy + Math.sin(a) * r * unitR, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      prevIdx = i;
    }

    // Wrap closing segment if sector 71 and 0 are close
    if (firstIdx !== -1 && prevIdx !== -1 && firstIdx !== prevIdx) {
      const wrapGap = sectorCount - prevIdx + firstIdx;
      if (wrapGap <= 4) {
        const a1 = ((prevIdx + 0.5) * 5 * Math.PI) / 180;
        const r1 = Math.min(1.22, stick.sectorMax[prevIdx]);
        const a2 = ((firstIdx + 0.5) * 5 * Math.PI) / 180;
        const r2 = Math.min(1.22, stick.sectorMax[firstIdx]);
        const err = Math.max(Math.abs(r1 - 1), Math.abs(r2 - 1));
        ctx.strokeStyle =
          err <= 0.05 ? '#10B981' : err <= 0.12 ? '#F59E0B' : '#F43F5E';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
        ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
        ctx.stroke();
      }
    }
  }

  // 200-point center-return scatter dots
  const sCap = stick.scatterX.length;
  for (let i = 0; i < stick.scatterCount; i++) {
    const idx = (stick.scatterHead - 1 - i + sCap) % sCap;
    const alpha = Math.max(0.12, 0.72 * (1 - i / sCap));
    ctx.fillStyle = `rgba(34, 211, 238, ${alpha})`;
    ctx.beginPath();
    ctx.arc(
      cx + stick.scatterX[idx] * unitR,
      cy + stick.scatterY[idx] * unitR,
      1.6,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Live vector line + crosshair dot
  const lx = cx + Math.max(-1.22, Math.min(1.22, stick.x)) * unitR;
  const ly = cy + Math.max(-1.22, Math.min(1.22, stick.y)) * unitR;
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(lx, ly);
  ctx.stroke();

  ctx.fillStyle = '#22D3EE';
  ctx.strokeStyle = '#090B0E';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Micro labels
  ctx.font = '500 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('r = 1.0', cx, cy + unitR + 6);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `X ${stick.x >= 0 ? '+' : ''}${stick.x.toFixed(3)}`,
    width - 10,
    8,
  );
  ctx.fillText(
    `Y ${stick.y >= 0 ? '+' : ''}${stick.y.toFixed(3)}`,
    width - 10,
    21,
  );
}

function drawTriggerTrace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  buffer: Float32Array,
  head: number,
  count: number,
  strokeHex: string,
  fillRgba: string,
): void {
  ctx.clearRect(0, 0, width, height);
  const padY = 6;
  const plotH = Math.max(8, height - padY * 2);

  // 50% guide line
  ctx.strokeStyle = 'rgba(30, 37, 48, 0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, padY + plotH / 2);
  ctx.lineTo(width, padY + plotH / 2);
  ctx.stroke();

  if (count < 2) return;
  const cap = buffer.length;
  const stepX = width / (cap - 1);
  const startX = width - (count - 1) * stepX;

  ctx.beginPath();
  const line = new Path2D();
  for (let i = 0; i < count; i++) {
    const idx = (head - count + i + cap) % cap;
    const v = Math.max(0, Math.min(1, buffer[idx]));
    const x = startX + i * stepX;
    const y = padY + plotH - v * plotH;
    if (i === 0) {
      ctx.moveTo(x, y);
      line.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
      line.lineTo(x, y);
    }
  }
  ctx.lineTo(width, padY + plotH);
  ctx.lineTo(startX, padY + plotH);
  ctx.closePath();
  ctx.fillStyle = fillRgba;
  ctx.fill();

  ctx.strokeStyle = strokeHex;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.stroke(line);
}

export function GamepadLab({
  resetHandlerRef,
  exportHandlerRef,
  onStatusChange,
}: GamepadLabProps) {
  const engineRef = useRef<GamepadEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new GamepadEngine();
  }
  const lastSyncRef = useRef({ time: 0, version: -1 });
  const rawOpenRef = useRef(false);
  const modeRef = useRef<GamepadLabMode>('controller');
  const showRangeFallbackRef = useRef(
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? !CSS.supports('accent-color', 'auto')
      : false,
  );

  const [mode, setMode] = useState<GamepadLabMode>('controller');
  const [rawOpen, setRawOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<GamepadSnapshot>(() =>
    engineRef.current!.getSnapshot(false),
  );

  useEffect(() => {
    rawOpenRef.current = rawOpen;
  }, [rawOpen]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Start / stop dedicated rAF gamepad polling loop inside engine
  useEffect(() => {
    const engine = engineRef.current!;
    engine.start();
    return () => {
      engine.stop();
    };
  }, []);

  const syncSnapshotNow = useCallback(() => {
    const engine = engineRef.current!;
    lastSyncRef.current = {
      time: performance.now(),
      version: engine.version,
    };
    setSnapshot(engine.getSnapshot(rawOpenRef.current));
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.resetTelemetry();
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
    const exporter = () => engineRef.current!.getExportSnapshot(modeRef.current);
    exportHandlerRef.current = exporter;
    return () => {
      if (exportHandlerRef.current === exporter) {
        exportHandlerRef.current = null;
      }
    };
  }, [exportHandlerRef]);

  // Update header live status pill based on hardware / simulation state
  useEffect(() => {
    if (snapshot.simulationProfile !== 'off') {
      onStatusChange?.({ label: 'SIMULATED SIGNAL', tone: 'amber' });
    } else if (snapshot.isCalibrating) {
      onStatusChange?.({ label: 'CALIBRATING', tone: 'amber' });
    } else if (snapshot.bindingChannel !== null) {
      onStatusChange?.({
        label: `BIND ${snapshot.bindingChannel.toUpperCase()}`,
        tone: 'amber',
      });
    } else if (snapshot.activeDevice) {
      onStatusChange?.({ label: 'LIVE GAMEPAD', tone: 'emerald' });
    } else {
      onStatusChange?.({ label: 'NO HARDWARE', tone: 'cyan' });
    }
  }, [
    snapshot.simulationProfile,
    snapshot.isCalibrating,
    snapshot.bindingChannel,
    snapshot.activeDevice,
    onStatusChange,
  ]);

  // Throttled ~18 Hz UI KPI synchronization loop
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
          setSnapshot(engine.getSnapshot(rawOpenRef.current));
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

  const handleSetSimulation = useCallback(
    (profile: SimulationProfile, switchMode?: GamepadLabMode) => {
      engineRef.current?.setSimulationProfile(profile);
      if (switchMode) setMode(switchMode);
      syncSnapshotNow();
    },
    [syncSnapshotNow],
  );

  // Canvas draw callbacks
  const drawLeftStick = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      drawStickScope(ctx, w, h, engineRef.current!.leftStick);
    },
    [],
  );

  const drawRightStick = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      drawStickScope(ctx, w, h, engineRef.current!.rightStick);
    },
    [],
  );

  const drawL2Trace = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const e = engineRef.current!;
      drawTriggerTrace(
        ctx,
        w,
        h,
        e.l2Trace,
        e.triggerHead,
        e.triggerCount,
        '#22D3EE',
        'rgba(34, 211, 238, 0.16)',
      );
    },
    [],
  );

  const drawR2Trace = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const e = engineRef.current!;
      drawTriggerTrace(
        ctx,
        w,
        h,
        e.r2Trace,
        e.triggerHead,
        e.triggerCount,
        '#10B981',
        'rgba(16, 185, 129, 0.16)',
      );
    },
    [],
  );

  const drawSteeringGauge = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      const snap = engine.getSnapshot(false);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 + 4;
      const outerR = Math.min(width, height) * 0.42;
      const halfLockRad = Math.PI * 0.8; // Arc sweep representation
      const angleNorm = snap.steeringNormalized; // -1..+1
      const deg = snap.steeringAngleDeg;
      const wheelRad = ((deg * Math.PI) / 180);

      // Outer dial track
      ctx.strokeStyle = '#1E2530';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, -Math.PI / 2 - halfLockRad, -Math.PI / 2 + halfLockRad);
      ctx.stroke();

      // Active lock-to-lock arc fill from center-zero
      if (Math.abs(angleNorm) > 0.005) {
        ctx.strokeStyle = '#22D3EE';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const start = -Math.PI / 2;
        const end = -Math.PI / 2 + angleNorm * halfLockRad;
        ctx.arc(cx, cy, outerR, start, end, angleNorm < 0);
        ctx.stroke();
      }

      // Tick marks around outer dial
      const tickSteps = 8;
      for (let i = -tickSteps; i <= tickSteps; i++) {
        const a = -Math.PI / 2 + (i / tickSteps) * halfLockRad;
        const major = i === 0 || Math.abs(i) === tickSteps || i % 4 === 0;
        const r1 = outerR - (major ? 14 : 10);
        const r2 = outerR - 6;
        ctx.strokeStyle = i === 0 ? '#10B981' : major ? '#64748b' : '#334155';
        ctx.lineWidth = i === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
      }

      // Rotating stylized steering wheel silhouette
      const rimR = outerR * 0.7;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(wheelRad);

      // Spokes
      ctx.strokeStyle = '#1E2530';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-rimR + 4, 2);
      ctx.lineTo(rimR - 4, 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, rimR - 4);
      ctx.stroke();

      // Wheel rim
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(0, 0, rimR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#0B0E14';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, rimR, 0, Math.PI * 2);
      ctx.stroke();

      // Top center alignment stripe
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, rimR, -Math.PI / 2 - 0.14, -Math.PI / 2 + 0.14);
      ctx.stroke();

      // Hub
      ctx.fillStyle = '#11151C';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, rimR * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();

      // Center digital readout
      ctx.fillStyle = 'rgba(9, 11, 14, 0.85)';
      ctx.beginPath();
      ctx.roundRect(cx - 46, cy - 14, 92, 28, 6);
      ctx.fill();
      ctx.strokeStyle = '#1E2530';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`, cx, cy + 0.5);

      // Lock limits caption
      ctx.fillStyle = '#64748b';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      const half = snap.steeringLockDeg / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`−${half}°`, cx - outerR * 0.62, height - 4);
      ctx.fillText(`+${half}°`, cx + outerR * 0.62, height - 4);
      ctx.fillStyle = '#10B981';
      ctx.fillText('0°', cx, cy - outerR - 10);
    },
    [],
  );

  const drawOscilloscope = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 22;
      const padLeft = 44;
      const padRight = 14;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const bottomY = padTop + plotH;

      // 0 / 25 / 50 / 75 / 100% gridlines
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const pct of [0, 25, 50, 75, 100]) {
        const y = bottomY - (pct / 100) * plotH;
        ctx.strokeStyle =
          pct === 0 || pct === 100
            ? 'rgba(51, 65, 85, 0.6)'
            : 'rgba(30, 37, 48, 0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.fillText(`${pct}%`, padLeft - 8, y);
      }

      const cap = engine.getScopeCapacity();
      const count = engine.scopeCount;
      if (count < 2) {
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Awaiting pedal telemetry — connect hardware or enable Sim: Wheel & Pedals',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const stepX = plotW / (cap - 1);
      const startX = width - padRight - (count - 1) * stepX;

      const drawTrace = (buf: Float32Array, color: string) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.9;
        ctx.lineJoin = 'round';
        for (let i = 0; i < count; i++) {
          const idx = (engine.scopeHead - count + i + cap) % cap;
          const v = Math.max(0, Math.min(1, buf[idx]));
          const x = startX + i * stepX;
          const y = bottomY - v * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };

      drawTrace(engine.scopeClutch, PEDAL_COLORS.clutch.hex);
      drawTrace(engine.scopeThrottle, PEDAL_COLORS.throttle.hex);
      drawTrace(engine.scopeBrake, PEDAL_COLORS.brake.hex);

      // Draw spike markers directly on the waveform
      for (let i = 0; i < count; i++) {
        const idx = (engine.scopeHead - count + i + cap) % cap;
        const mask = engine.scopeSpikeMask[idx];
        if (mask === 0) continue;

        const x = startX + i * stepX;
        // Subtle vertical warning tick
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, bottomY);
        ctx.stroke();

        const drawDiamond = (val: number, color: string) => {
          const y = bottomY - Math.max(0, Math.min(1, val)) * plotH;
          ctx.fillStyle = color;
          ctx.strokeStyle = '#090B0E';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y - 5.5);
          ctx.lineTo(x + 4.5, y);
          ctx.lineTo(x, y + 5.5);
          ctx.lineTo(x - 4.5, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        };

        if (mask & 1) drawDiamond(engine.scopeThrottle[idx], '#F59E0B');
        if (mask & 2) drawDiamond(engine.scopeBrake[idx], '#F43F5E');
        if (mask & 4) drawDiamond(engine.scopeClutch[idx], '#22D3EE');
      }

      ctx.fillStyle = '#475569';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText('4.0 s window', width - padRight, height - 4);
    },
    [],
  );

  const axisOptions = Array.from(
    { length: Math.max(4, snapshot.axisCount) },
    (_, i) => i,
  );

  const isSimulated = snapshot.simulationProfile !== 'off';
  const showDisconnected = !snapshot.hasActiveSignal && !isSimulated;

  const renderChannelControls = (
    channel: WheelChannel,
    binding: Pick<ChannelBinding, 'axisIndex' | 'invert'>,
  ) => {
    const isBinding = snapshot.bindingChannel === channel;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            engineRef.current?.startBinding(channel);
            syncSnapshotNow();
          }}
          className={`rounded border px-2 py-1 font-mono text-[10px] font-semibold uppercase transition-colors ${
            isBinding
              ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200'
              : 'border-[#2A3444] bg-[#090B0E] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200'
          }`}
        >
          {isBinding ? 'Move...' : 'Bind'}
        </button>

        <select
          aria-label={`${channel} axis selector`}
          value={binding.axisIndex === null ? 'none' : String(binding.axisIndex)}
          onChange={(e) => {
            const val = e.target.value === 'none' ? null : Number(e.target.value);
            engineRef.current?.setChannelAxis(channel, val);
            syncSnapshotNow();
          }}
          className="rounded border border-[#2A3444] bg-[#090B0E] px-1.5 py-1 font-mono text-[10px] text-slate-200 focus:border-cyan-500/60 focus:outline-none"
        >
          <option value="none">Unassigned</option>
          {axisOptions.map((idx) => (
            <option key={idx} value={idx}>
              Axis {idx}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={binding.invert}
          onClick={() => {
            engineRef.current?.toggleChannelInvert(channel);
            syncSnapshotNow();
          }}
          className={`rounded border px-2 py-1 font-mono text-[10px] font-medium transition-colors ${
            binding.invert
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
              : 'border-[#2A3444] bg-[#090B0E] text-slate-400 hover:text-slate-200'
          }`}
        >
          Invert{binding.invert ? ' ON' : ''}
        </button>
      </div>
    );
  };

  const healthAccent =
    snapshot.signalHealth === 'Spiking'
      ? 'rose'
      : snapshot.signalHealth === 'Noisy'
        ? 'amber'
        : 'emerald';

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Mode Switcher, Device Selector & Simulation Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E2530] bg-[#11151C] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Mode Switcher */}
          <div
            role="group"
            aria-label="Gamepad Lab mode"
            className="flex items-center gap-1 rounded-md border border-[#1E2530] bg-[#090B0E] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('controller')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'controller'
                  ? 'bg-[#192230] text-cyan-200 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.35)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              Controller Mode
            </button>
            <button
              type="button"
              onClick={() => setMode('wheel')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'wheel'
                  ? 'bg-[#192230] text-cyan-200 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.35)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" />
              Wheel &amp; Pedals Mode
            </button>
          </div>

          {/* Device Selector */}
          <select
            aria-label="Select connected gamepad or wheel"
            value={
              isSimulated
                ? `sim:${snapshot.simulationProfile}`
                : snapshot.selectedDeviceIndex !== null
                  ? String(snapshot.selectedDeviceIndex)
                  : ''
            }
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'sim:gamepad') {
                handleSetSimulation('gamepad');
              } else if (val === 'sim:wheel') {
                handleSetSimulation('wheel');
              } else if (val !== '') {
                engineRef.current?.selectDevice(Number(val));
                syncSnapshotNow();
              }
            }}
            className="max-w-full truncate rounded-md border border-[#1E2530] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-500/60 focus:outline-none sm:max-w-[380px] lg:max-w-[440px]"
          >
            {snapshot.devices.length === 0 && !isSimulated ? (
              <option value="">No hardware detected</option>
            ) : null}
            {snapshot.devices.map((d) => (
              <option key={d.index} value={String(d.index)}>
                #{d.index} · {d.id} ({d.axisCount}ax/{d.buttonCount}btn)
              </option>
            ))}
            {isSimulated ? (
              <option value={`sim:${snapshot.simulationProfile}`}>
                [SIM] {snapshot.activeDevice?.id}
              </option>
            ) : null}
          </select>

          {isSimulated ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              <Sparkles className="h-3 w-3" />
              Simulated Signal
            </span>
          ) : null}
        </div>

        {/* Simulation Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (isSimulated) {
                handleSetSimulation('off');
              } else {
                handleSetSimulation(mode === 'wheel' ? 'wheel' : 'gamepad');
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isSimulated
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20'
                : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isSimulated ? 'Stop Simulation' : 'Simulate Hardware'}</span>
          </button>

          {isSimulated ? (
            <>
              <button
                type="button"
                onClick={() => handleSetSimulation('gamepad', 'controller')}
                className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                  snapshot.simulationProfile === 'gamepad'
                    ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                    : 'border-[#1E2530] bg-[#090B0E] text-slate-400 hover:text-slate-200'
                }`}
              >
                Sim: Gamepad
              </button>
              <button
                type="button"
                onClick={() => handleSetSimulation('wheel', 'wheel')}
                className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                  snapshot.simulationProfile === 'wheel'
                    ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                    : 'border-[#1E2530] bg-[#090B0E] text-slate-400 hover:text-slate-200'
                }`}
              >
                Sim: Wheel &amp; Pedals
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Disconnected Hardware Empty State Banner */}
      {showDisconnected ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-[#2A3444] bg-[#0C1016] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <Gamepad2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                No Controller or Wheel Detected
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Plug in a USB/Bluetooth gamepad, steering wheel, or pedal set and press
                any button or move an axis so{' '}
                <code className="font-mono text-cyan-300">navigator.getGamepads()</code>{' '}
                exposes it. No hardware handy? Launch a deterministic simulation profile:
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSetSimulation('gamepad', 'controller')}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
            >
              Sim: Gamepad
            </button>
            <button
              type="button"
              onClick={() => handleSetSimulation('wheel', 'wheel')}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
            >
              Sim: Wheel &amp; Pedals
            </button>
          </div>
        </section>
      ) : null}

      {/* Live 4-Card KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Effective Rate"
          value={snapshot.hasActiveSignal ? Math.round(snapshot.effectiveHz).toString() : '0'}
          unit="Hz"
          accent={snapshot.effectiveHz > 0 ? 'cyan' : 'neutral'}
          subtitle="Idle frames filtered"
        />
        <KpiCard
          label="Mode / Mapping"
          value={
            snapshot.activeDevice
              ? snapshot.activeDevice.mapping === 'standard'
                ? 'Standard'
                : 'Raw HID'
              : 'Idle'
          }
          accent={isSimulated ? 'amber' : snapshot.activeDevice ? 'emerald' : 'neutral'}
          subtitle={
            snapshot.activeDevice
              ? `${snapshot.axisCount} axes · ${snapshot.buttonCount} buttons`
              : 'Awaiting device'
          }
        />

        {mode === 'controller' ? (
          <>
            <KpiCard
              label="L-Stick Error"
              value={
                snapshot.leftStick.sampledSectors > 0
                  ? snapshot.leftStick.avgCircularityErrorPct.toFixed(1)
                  : '—'
              }
              unit={snapshot.leftStick.sampledSectors > 0 ? '%' : undefined}
              accent={
                snapshot.leftStick.sampledSectors === 0
                  ? 'neutral'
                  : snapshot.leftStick.avgCircularityErrorPct <= 6
                    ? 'emerald'
                    : snapshot.leftStick.avgCircularityErrorPct <= 12
                      ? 'amber'
                      : 'rose'
              }
              subtitle={`${snapshot.leftStick.sampledSectors}/72 sectors sampled`}
            />
            <KpiCard
              label="R-Stick Error"
              value={
                snapshot.rightStick.sampledSectors > 0
                  ? snapshot.rightStick.avgCircularityErrorPct.toFixed(1)
                  : '—'
              }
              unit={snapshot.rightStick.sampledSectors > 0 ? '%' : undefined}
              accent={
                snapshot.rightStick.sampledSectors === 0
                  ? 'neutral'
                  : snapshot.rightStick.avgCircularityErrorPct <= 6
                    ? 'emerald'
                    : snapshot.rightStick.avgCircularityErrorPct <= 12
                      ? 'amber'
                      : 'rose'
              }
              subtitle={`${snapshot.rightStick.sampledSectors}/72 sectors sampled`}
            />
          </>
        ) : (
          <>
            <KpiCard
              label="Steering Angle"
              value={`${snapshot.steeringAngleDeg >= 0 ? '+' : ''}${snapshot.steeringAngleDeg.toFixed(1)}`}
              unit="°"
              accent="cyan"
              subtitle={`Lock: ${snapshot.steeringLockDeg}° (±${snapshot.steeringLockDeg / 2}°)`}
            />
            <KpiCard
              label="Signal Health"
              value={snapshot.signalHealth}
              accent={healthAccent}
              subtitle={`${snapshot.totalSpikes} spikes · ${snapshot.peakNoisePct.toFixed(2)}% noise`}
            />
          </>
        )}
      </div>

      {mode === 'controller' ? (
        <div className="space-y-4">
          {/* Dual-Stick Circularity & Drift Analyzers */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(
              [
                {
                  key: 'left' as const,
                  title: 'Left Stick · Circularity & Drift',
                  stats: snapshot.leftStick,
                  draw: drawLeftStick,
                },
                {
                  key: 'right' as const,
                  title: 'Right Stick · Circularity & Drift',
                  stats: snapshot.rightStick,
                  draw: drawRightStick,
                },
              ] as const
            ).map(({ key, title, stats, draw }) => {
              const dzProgress = (stats.deadzonePct / 25) * 100;
              return (
                <section
                  key={key}
                  className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]"
                >
                  <header className="flex items-center justify-between border-b border-[#1E2530] px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <CircleDot className="h-3.5 w-3.5 text-cyan-400" />
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                        {title}
                      </h2>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {stats.sampledSectors}/72 sectors
                    </span>
                  </header>

                  <div className="p-4">
                    <div className="mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-md border border-[#1E2530] bg-[#0B0E14]">
                      <CanvasChart
                        ariaLabel={`${title} polar circularity and drift scatter plot`}
                        onDraw={draw}
                      />
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded border border-[#1E2530] bg-[#0C1016] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-500">
                          Avg Error
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                            stats.sampledSectors === 0
                              ? 'text-slate-400'
                              : stats.avgCircularityErrorPct <= 6
                                ? 'text-emerald-400'
                                : stats.avgCircularityErrorPct <= 12
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                          }`}
                        >
                          {stats.sampledSectors > 0
                            ? `${stats.avgCircularityErrorPct.toFixed(1)}%`
                            : '—'}
                        </div>
                      </div>

                      <div className="rounded border border-[#1E2530] bg-[#0C1016] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-500">
                          Coverage
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-cyan-300">
                          {stats.sampledSectors}/72
                        </div>
                      </div>

                      <div className="rounded border border-[#1E2530] bg-[#0C1016] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-500">
                          Rest Offset
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                            stats.restOffsetPct <= stats.deadzonePct
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {stats.restOffsetPct.toFixed(1)}%
                        </div>
                      </div>

                      <div className="rounded border border-[#1E2530] bg-[#0C1016] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-500">
                          Over / Under
                        </div>
                        <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-300">
                          +{stats.maxOvershootPct.toFixed(0)} / −
                          {stats.maxUndershootPct.toFixed(0)}%
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1E2530] bg-[#0C1016] px-3 py-2">
                      <label
                        htmlFor={`deadzone-${key}`}
                        className="font-mono text-[10px] text-slate-400"
                      >
                        Virtual Deadzone:{' '}
                        <strong className="text-amber-300 tabular-nums">
                          {stats.deadzonePct}%
                        </strong>
                      </label>
                      <input
                        id={`deadzone-${key}`}
                        type="range"
                        min={0}
                        max={25}
                        step={1}
                        value={stats.deadzonePct}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (showRangeFallbackRef.current) {
                            e.currentTarget.style.setProperty(
                              '--range-progress',
                              `${(v / 25) * 100}%`,
                            );
                          }
                          engineRef.current?.setStickDeadzone(key, v);
                          syncSnapshotNow();
                        }}
                        style={
                          showRangeFallbackRef.current
                            ? ({ '--range-progress': `${dzProgress}%` } as CSSProperties)
                            : undefined
                        }
                        className="telemetry-range w-32"
                      />
                      <span
                        className={`font-mono text-[10px] ${
                          stats.isInsideDeadzone ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {stats.isInsideDeadzone ? 'In Deadzone' : 'Active Input'}
                      </span>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Analog Triggers & Linearity Strip */}
          <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
            <header className="flex items-center justify-between border-b border-[#1E2530] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Analog Triggers &amp; Linearity (L2 / R2)
                </h2>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                3.0 s scrolling trace
              </span>
            </header>

            <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
              {[
                {
                  id: 'L2',
                  label: 'L2 / LT Trigger',
                  value: snapshot.l2Value,
                  barClass: 'bg-[#22D3EE]',
                  textClass: 'text-[#22D3EE]',
                  draw: drawL2Trace,
                },
                {
                  id: 'R2',
                  label: 'R2 / RT Trigger',
                  value: snapshot.r2Value,
                  barClass: 'bg-[#10B981]',
                  textClass: 'text-[#10B981]',
                  draw: drawR2Trace,
                },
              ].map((tr) => {
                const pct = Math.max(0, Math.min(100, tr.value * 100));
                return (
                  <div key={tr.id} className="space-y-2">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-slate-300">{tr.label}</span>
                      <span className={`font-semibold tabular-nums ${tr.textClass}`}>
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#1E2530] bg-[#090B0E]">
                      <div
                        className={`h-full transition-[width] duration-[30ms] ${tr.barClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="h-16 overflow-hidden rounded-md border border-[#1E2530] bg-[#0B0E14]">
                      <CanvasChart
                        ariaLabel={`${tr.label} scrolling analog linearity trace`}
                        onDraw={tr.draw}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Collapsible Raw Input Matrix */}
          <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
            <button
              type="button"
              onClick={() => {
                const next = !rawOpen;
                rawOpenRef.current = next;
                setRawOpen(next);
                syncSnapshotNow();
              }}
              aria-expanded={rawOpen}
              className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-[#161C26]"
            >
              <div className="flex items-center gap-2">
                <Crosshair className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Raw Input Matrix (Buttons &amp; Axes)
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {snapshot.buttonCount} buttons · {snapshot.axisCount} axes
                </span>
              </div>
              {rawOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {rawOpen ? (
              <div className="space-y-4 border-t border-[#1E2530] p-4">
                <div>
                  <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                    Buttons (B0..B{Math.max(0, snapshot.rawButtons.length - 1)})
                  </div>
                  {snapshot.rawButtons.length === 0 ? (
                    <p className="font-mono text-xs text-slate-500">No button data yet</p>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8 md:grid-cols-10">
                      {snapshot.rawButtons.map((btn) => (
                        <div
                          key={btn.index}
                          className={`relative overflow-hidden rounded border px-2 py-1.5 text-center font-mono text-[10px] tabular-nums ${
                            btn.pressed
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                              : 'border-[#1E2530] bg-[#0C1016] text-slate-400'
                          }`}
                        >
                          <div
                            className="absolute bottom-0 left-0 right-0 bg-cyan-400/25"
                            style={{ height: `${Math.min(100, btn.value * 100)}%` }}
                          />
                          <div className="relative z-10 font-semibold">B{btn.index}</div>
                          <div className="relative z-10 text-[9px] text-slate-400">
                            {btn.value.toFixed(2)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                    Raw Axes (−1.00 to +1.00)
                  </div>
                  {snapshot.rawAxes.length === 0 ? (
                    <p className="font-mono text-xs text-slate-500">No axis data yet</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {snapshot.rawAxes.map((val, idx) => {
                        const clamped = Math.max(-1, Math.min(1, val));
                        const leftPct = clamped >= 0 ? 50 : 50 + clamped * 50;
                        const widthPct = Math.abs(clamped) * 50;
                        return (
                          <div
                            key={idx}
                            className="rounded border border-[#1E2530] bg-[#0C1016] px-3 py-2"
                          >
                            <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                              <span className="text-slate-400">Axis {idx}</span>
                              <span className="text-cyan-300">
                                {val >= 0 ? '+' : ''}
                                {val.toFixed(3)}
                              </span>
                            </div>
                            <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-[#1E2530]">
                              <span className="absolute bottom-0 left-1/2 top-0 w-px bg-slate-500" />
                              <span
                                className="absolute bottom-0 top-0 rounded-full bg-[#22D3EE]"
                                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : (
        /* View B: Wheel & Pedals Mode */
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Steering Angle Telemetry Gauge */}
            <section className="flex flex-col overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C] lg:col-span-5">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2530] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Gauge className="h-3.5 w-3.5 text-cyan-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    Steering Angle Gauge
                  </h2>
                </div>
                <select
                  aria-label="Steering rotation lock degrees"
                  value={snapshot.steeringLockDeg}
                  onChange={(e) => {
                    engineRef.current?.setSteeringLock(
                      Number(e.target.value) as SteeringLockDeg,
                    );
                    syncSnapshotNow();
                  }}
                  className="rounded border border-[#2A3444] bg-[#090B0E] px-2 py-0.5 font-mono text-[10px] text-cyan-300 focus:border-cyan-500/60 focus:outline-none"
                >
                  {STEERING_LOCKS.map((deg) => (
                    <option key={deg} value={deg}>
                      {deg}° Lock
                    </option>
                  ))}
                </select>
              </header>

              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="mx-auto aspect-square w-full max-w-[270px] overflow-hidden rounded-md border border-[#1E2530] bg-[#0B0E14]">
                  <CanvasChart
                    ariaLabel="Live radial steering wheel angle gauge"
                    onDraw={drawSteeringGauge}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1E2530] bg-[#0C1016] px-3 py-2">
                  <span className="font-mono text-[10px] text-slate-400">
                    Steering Raw:{' '}
                    <strong className="text-slate-200 tabular-nums">
                      {snapshot.steeringRaw >= 0 ? '+' : ''}
                      {snapshot.steeringRaw.toFixed(3)}
                    </strong>
                  </span>
                  {renderChannelControls('steering', snapshot.steeringBinding)}
                </div>
              </div>
            </section>

            {/* 3-Pedal Telemetry & Calibration Panel */}
            <section className="flex flex-col overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C] lg:col-span-7">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2530] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Wrench className="h-3.5 w-3.5 text-emerald-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    3-Pedal Telemetry &amp; Calibration
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.toggleCalibrating();
                      syncSnapshotNow();
                    }}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition-colors ${
                      snapshot.isCalibrating
                        ? 'animate-pulse border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                    }`}
                  >
                    {snapshot.isCalibrating ? 'Lock Travel' : 'Calibrate Travel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.resetDeviceConfig();
                      syncSnapshotNow();
                    }}
                    title="Reset saved axis bindings and calibration"
                    className="inline-flex items-center gap-1 rounded border border-[#2A3444] bg-[#090B0E] px-2 py-1 font-mono text-[10px] text-slate-400 transition-colors hover:text-slate-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Defaults
                  </button>
                </div>
              </header>

              <div className="grid flex-1 grid-cols-1 gap-3 p-4 sm:grid-cols-3">
                {PEDAL_CHANNELS.map((ch) => {
                  const p = snapshot.pedals[ch];
                  const palette = PEDAL_COLORS[ch];
                  const pct = Math.max(0, Math.min(100, p.normalized * 100));
                  return (
                    <div
                      key={ch}
                      className="flex flex-col justify-between gap-2.5 rounded-md border border-[#1E2530] bg-[#0C1016] p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`font-mono text-xs font-semibold ${palette.text}`}>
                          {p.label}
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-slate-100">
                          {pct.toFixed(1)}%
                        </span>
                      </div>

                      {/* Vertical precision bar */}
                      <div className="mx-auto flex h-36 w-14 flex-col justify-end overflow-hidden rounded-md border border-[#1E2530] bg-[#090B0E] p-1">
                        <div
                          className={`w-full rounded-sm transition-[height] duration-[30ms] ${palette.bar} ${pct > 3 ? palette.glow : ''}`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>

                      <div className="space-y-1 font-mono text-[10px] tabular-nums text-slate-400">
                        <div className="flex justify-between">
                          <span>Raw</span>
                          <span className="text-slate-200">
                            {p.raw >= 0 ? '+' : ''}
                            {p.raw.toFixed(3)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Noise Floor</span>
                          <span
                            className={
                              p.noiseFloorPct > 0.8 ? 'text-amber-300' : 'text-slate-200'
                            }
                          >
                            {p.noiseFloorPct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Spikes</span>
                          <span
                            className={
                              p.spikeCount > 0 ? 'font-bold text-rose-400' : 'text-emerald-400'
                            }
                          >
                            {p.spikeCount}
                          </span>
                        </div>
                      </div>

                      <div className="border-t border-[#1E2530] pt-2">
                        {renderChannelControls(ch, {
                          axisIndex: p.axisIndex,
                          invert: p.invert,
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {snapshot.isCalibrating ? (
                <div className="border-t border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-[11px] text-amber-200">
                  Recording physical min/max travel — press each pedal fully to its stop
                  and turn wheel lock-to-lock, then click <strong>Lock Travel</strong>.
                </div>
              ) : null}
            </section>
          </div>

          {/* Full-Width 3-Channel Pedal Potentiometer Oscilloscope */}
          <section className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C]">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2530] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-rose-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Pedal Potentiometer Oscilloscope
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <i className="h-2 w-2 rounded-xs bg-[#10B981]" /> Throttle
                </span>
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <i className="h-2 w-2 rounded-xs bg-[#F43F5E]" /> Brake
                </span>
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <i className="h-2 w-2 rounded-xs bg-[#22D3EE]" /> Clutch
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                    snapshot.signalHealth === 'Spiking'
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                      : snapshot.signalHealth === 'Noisy'
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  {snapshot.signalHealth === 'Clean' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {snapshot.signalHealth}
                </span>
              </div>
            </header>

            <div className="grid grid-cols-3 gap-2.5 border-b border-[#1E2530] bg-[#0E1218] px-4 py-2.5">
              <div className="font-mono">
                <span className="block text-[9px] uppercase tracking-wider text-slate-500">
                  Peak Noise
                </span>
                <span
                  className={`text-sm font-semibold tabular-nums ${
                    snapshot.peakNoisePct > 0.8 ? 'text-amber-300' : 'text-emerald-400'
                  }`}
                >
                  {snapshot.peakNoisePct.toFixed(2)}%
                </span>
              </div>
              <div className="font-mono">
                <span className="block text-[9px] uppercase tracking-wider text-slate-500">
                  Spike Count
                </span>
                <span
                  className={`text-sm font-semibold tabular-nums ${
                    snapshot.totalSpikes > 0 ? 'text-rose-400' : 'text-slate-200'
                  }`}
                >
                  {snapshot.totalSpikes}
                </span>
              </div>
              <div className="font-mono">
                <span className="block text-[9px] uppercase tracking-wider text-slate-500">
                  Brake Spikes
                </span>
                <span
                  className={`text-sm font-semibold tabular-nums ${
                    snapshot.pedals.brake.spikeCount > 0
                      ? 'text-rose-400'
                      : 'text-slate-200'
                  }`}
                >
                  {snapshot.pedals.brake.spikeCount}
                </span>
              </div>
            </div>

            <div className="h-60 w-full bg-[#0B0E14]">
              <CanvasChart
                ariaLabel="Scrolling 3-channel pedal oscilloscope highlighting potentiometer spikes"
                onDraw={drawOscilloscope}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
