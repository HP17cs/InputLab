import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { ChevronDown, ChevronUp, Cpu, RotateCcw } from 'lucide-react';
import { CanvasChart } from '../components/CanvasChart';
import { TelemetryStrip, type TelemetryCell } from '../components/KpiCard';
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
import type { ExportSnapshot } from '../engines/exportTypes';
import type { StatusIndicator } from '../App';

export interface GamepadLabProps {
  resetHandlerRef: MutableRefObject<(() => void) | null>;
  exportHandlerRef: MutableRefObject<(() => ExportSnapshot) | null>;
  onStatusChange?: (status: StatusIndicator) => void;
}

const PEDAL_COLORS = {
  clutch: {
    hex: '#38BDF8',
    bar: 'bg-[#38BDF8]',
    text: 'text-[#38BDF8]',
  },
  brake: {
    hex: '#EF4444',
    bar: 'bg-[#EF4444]',
    text: 'text-[#EF4444]',
  },
  throttle: {
    hex: '#22C55E',
    bar: 'bg-[#22C55E]',
    text: 'text-[#22C55E]',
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
  const unitR = Math.min(width, height) * 0.37;

  // Concentric hairline rings (25 / 50 / 75%)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (const frac of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, unitR * frac, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Polar degree ticks every 30°, major at 0/90/180/270°
  for (let d = 0; d < 360; d += 30) {
    const a = (d * Math.PI) / 180;
    const major = d % 90 === 0;
    const r1 = unitR * (major ? 1.04 : 1.02);
    const r2 = unitR * (major ? 1.12 : 1.07);
    ctx.strokeStyle = major
      ? 'rgba(255, 255, 255, 0.25)'
      : 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }

  // Polar degree labels
  ctx.font = '400 8.5px "JetBrains Mono", monospace';
  ctx.fillStyle = '#52525B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('0°', cx + unitR * 1.24, cy);
  ctx.fillText('90°', cx, cy + unitR * 1.22);
  ctx.fillText('180°', cx - unitR * 1.25, cy);
  ctx.fillText('270°', cx, cy - unitR * 1.21);

  // Subtle translucent deadzone ring
  if (stick.deadzonePct > 0) {
    const dzR = (stick.deadzonePct / 100) * unitR;
    ctx.fillStyle = 'rgba(234, 179, 8, 0.1)';
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, dzR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Crosshair axes
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - unitR * 1.08, cy);
  ctx.lineTo(cx + unitR * 1.08, cy);
  ctx.moveTo(cx, cy - unitR * 1.08);
  ctx.lineTo(cx, cy + unitR * 1.08);
  ctx.stroke();

  // Dashed ideal unit circle (r = 1.0)
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, unitR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 72-sector outer-gate polygon
  const sectorCount = 72;
  let sampledPoints = 0;
  for (let i = 0; i < sectorCount; i++) {
    if (stick.sectorSampled[i]) sampledPoints++;
  }

  if (sampledPoints > 0) {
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
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();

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
          err <= 0.05 ? '#F4F4F5' : err <= 0.12 ? '#FF5500' : '#EF4444';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
        ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
        ctx.stroke();
      } else {
        const a = ((i + 0.5) * 5 * Math.PI) / 180;
        const r = Math.min(1.22, stick.sectorMax[i]);
        const err = Math.abs(r - 1);
        ctx.fillStyle =
          err <= 0.05 ? '#F4F4F5' : err <= 0.12 ? '#FF5500' : '#EF4444';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r * unitR, cy + Math.sin(a) * r * unitR, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      prevIdx = i;
    }

    if (firstIdx !== -1 && prevIdx !== -1 && firstIdx !== prevIdx) {
      if (sectorCount - prevIdx + firstIdx <= 4) {
        const a1 = ((prevIdx + 0.5) * 5 * Math.PI) / 180;
        const r1 = Math.min(1.22, stick.sectorMax[prevIdx]);
        const a2 = ((firstIdx + 0.5) * 5 * Math.PI) / 180;
        const r2 = Math.min(1.22, stick.sectorMax[firstIdx]);
        const err = Math.max(Math.abs(r1 - 1), Math.abs(r2 - 1));
        ctx.strokeStyle =
          err <= 0.05 ? '#F4F4F5' : err <= 0.12 ? '#FF5500' : '#EF4444';
        ctx.lineWidth = 1.8;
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
    const alpha = Math.max(0.1, 0.55 * (1 - i / sCap));
    ctx.fillStyle = `rgba(244, 244, 245, ${alpha})`;
    ctx.beginPath();
    ctx.arc(
      cx + stick.scatterX[idx] * unitR,
      cy + stick.scatterY[idx] * unitR,
      1.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Live vector + dot
  const lx = cx + Math.max(-1.22, Math.min(1.22, stick.x)) * unitR;
  const ly = cy + Math.max(-1.22, Math.min(1.22, stick.y)) * unitR;
  ctx.strokeStyle = '#FF5500';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(lx, ly);
  ctx.stroke();

  ctx.fillStyle = '#FF5500';
  ctx.beginPath();
  ctx.arc(lx, ly, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#F4F4F5';
  ctx.beginPath();
  ctx.arc(lx, ly, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Live numeric XY readout (top-right inside recessed scope)
  ctx.font = '400 9.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#A1A1AA';
  ctx.fillText(`X ${stick.x >= 0 ? '+' : ''}${stick.x.toFixed(3)}`, width - 8, 7);
  ctx.fillText(`Y ${stick.y >= 0 ? '+' : ''}${stick.y.toFixed(3)}`, width - 8, 19);
}

function drawTriggerTrace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  buffer: Float32Array,
  head: number,
  count: number,
  strokeHex: string,
): void {
  ctx.clearRect(0, 0, width, height);
  const padY = 5;
  const plotH = Math.max(8, height - padY * 2);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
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
  for (let i = 0; i < count; i++) {
    const idx = (head - count + i + cap) % cap;
    const v = Math.max(0, Math.min(1, buffer[idx]));
    const x = startX + i * stepX;
    const y = padY + plotH - v * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = strokeHex;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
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

  useEffect(() => {
    if (snapshot.simulationProfile !== 'off') {
      onStatusChange?.({ label: 'SIMULATED', tone: 'warn' });
    } else if (snapshot.isCalibrating) {
      onStatusChange?.({ label: 'CALIBRATING', tone: 'warn' });
    } else if (snapshot.bindingChannel !== null) {
      onStatusChange?.({
        label: `BIND ${snapshot.bindingChannel.toUpperCase()}`,
        tone: 'warn',
      });
    } else if (snapshot.activeDevice) {
      onStatusChange?.({ label: 'LIVE HID', tone: 'optimal' });
    } else {
      onStatusChange?.({ label: 'NO HARDWARE', tone: 'muted' });
    }
  }, [
    snapshot.simulationProfile,
    snapshot.isCalibrating,
    snapshot.bindingChannel,
    snapshot.activeDevice,
    onStatusChange,
  ]);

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
      drawTriggerTrace(ctx, w, h, e.l2Trace, e.triggerHead, e.triggerCount, '#FF5500');
    },
    [],
  );

  const drawR2Trace = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const e = engineRef.current!;
      drawTriggerTrace(ctx, w, h, e.r2Trace, e.triggerHead, e.triggerCount, '#22C55E');
    },
    [],
  );

  // Precision motorsport steering dial (matte, #FF5500 sweep, #22C55E TDC notch)
  const drawSteeringGauge = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const snap = engineRef.current!.getSnapshot(false);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 + 4;
      const outerR = Math.min(width, height) * 0.42;
      const halfLockRad = Math.PI * 0.8;
      const angleNorm = snap.steeringNormalized;
      const deg = snap.steeringAngleDeg;
      const wheelRad = (deg * Math.PI) / 180;

      // Thin crisp arc track
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, -Math.PI / 2 - halfLockRad, -Math.PI / 2 + halfLockRad);
      ctx.stroke();

      // #FF5500 sweep arc from center-zero
      if (Math.abs(angleNorm) > 0.005) {
        ctx.strokeStyle = '#FF5500';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          outerR,
          -Math.PI / 2,
          -Math.PI / 2 + angleNorm * halfLockRad,
          angleNorm < 0,
        );
        ctx.stroke();
      }

      // Precision graduation ticks
      for (let i = -8; i <= 8; i++) {
        const a = -Math.PI / 2 + (i / 8) * halfLockRad;
        const major = i === 0 || Math.abs(i) === 8 || i % 4 === 0;
        const r1 = outerR - (major ? 12 : 8);
        const r2 = outerR - 4;
        ctx.strokeStyle =
          i === 0
            ? '#22C55E'
            : major
              ? 'rgba(255, 255, 255, 0.35)'
              : 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = i === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
      }

      // Matte minimal wheel silhouette
      const rimR = outerR * 0.72;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(wheelRad);

      ctx.strokeStyle = '#27272A';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-rimR + 4, 2);
      ctx.lineTo(rimR - 4, 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, rimR - 4);
      ctx.stroke();

      ctx.strokeStyle = '#3F3F46';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(0, 0, rimR, 0, Math.PI * 2);
      ctx.stroke();

      // Top center alignment stripe (#FF5500)
      ctx.strokeStyle = '#FF5500';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(0, 0, rimR, -Math.PI / 2 - 0.12, -Math.PI / 2 + 0.12);
      ctx.stroke();

      ctx.fillStyle = '#111113';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, rimR * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();

      // Crisp centered degree readout box
      ctx.fillStyle = '#0A0A0B';
      ctx.fillRect(cx - 48, cy - 15, 96, 30);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - 48, cy - 15, 96, 30);

      ctx.fillStyle = '#F4F4F5';
      ctx.font = '500 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`, cx, cy + 0.5);

      // Lock limits
      ctx.fillStyle = '#52525B';
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      const half = snap.steeringLockDeg / 2;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`−${half}°`, cx - outerR * 0.62, height - 4);
      ctx.fillText(`+${half}°`, cx + outerR * 0.62, height - 4);
      ctx.fillStyle = '#22C55E';
      ctx.fillText('0°', cx, cy - outerR - 8);
    },
    [],
  );

  // Full-width Potentiometer Oscilloscope with top-edge spike tick indicators
  const drawOscilloscope = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const engine = engineRef.current!;
      ctx.clearRect(0, 0, width, height);

      const padTop = 18;
      const padBottom = 20;
      const padLeft = 42;
      const padRight = 12;
      const plotW = Math.max(10, width - padLeft - padRight);
      const plotH = Math.max(10, height - padTop - padBottom);
      const bottomY = padTop + plotH;

      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const pct of [0, 25, 50, 75, 100]) {
        const y = bottomY - (pct / 100) * plotH;
        ctx.strokeStyle =
          pct === 0 || pct === 100
            ? 'rgba(255, 255, 255, 0.1)'
            : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(width - padRight, y);
        ctx.stroke();

        ctx.fillStyle = '#52525B';
        ctx.fillText(`${pct}%`, padLeft - 8, y);
      }

      const cap = engine.getScopeCapacity();
      const count = engine.scopeCount;
      if (count < 2) {
        ctx.fillStyle = '#52525B';
        ctx.textAlign = 'center';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(
          'Awaiting pedal telemetry — connect hardware or enable Simulate Wheel',
          padLeft + plotW / 2,
          padTop + plotH / 2,
        );
        return;
      }

      const stepX = plotW / (cap - 1);
      const startX = width - padRight - (count - 1) * stepX;

      // Top-edge spike ticks + hairline vertical markers
      for (let i = 0; i < count; i++) {
        const idx = (engine.scopeHead - count + i + cap) % cap;
        const mask = engine.scopeSpikeMask[idx];
        if (mask === 0) continue;
        const x = startX + i * stepX;

        ctx.strokeStyle = 'rgba(239, 68, 68, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, bottomY);
        ctx.stroke();

        ctx.fillStyle = mask & 2 ? '#EF4444' : '#EAB308';
        ctx.fillRect(x - 1, padTop - 9, 2, 7);
      }

      const drawTrace = (buf: Float32Array, color: string) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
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

      ctx.fillStyle = '#52525B';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '400 9.5px "JetBrains Mono", monospace';
      ctx.fillText('4.0s WINDOW', width - padRight, height - 4);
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
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => {
            engineRef.current?.startBinding(channel);
            syncSnapshotNow();
          }}
          className={`rounded-[3px] border px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase transition-colors ${
            isBinding
              ? 'border-[#EAB308] bg-[#EAB308]/15 text-[#EAB308]'
              : 'border-white/[0.12] bg-[#0D0D0F] text-[#A1A1AA] hover:border-white/[0.24] hover:text-[#F4F4F5]'
          }`}
        >
          {isBinding ? 'MOVE…' : 'BIND'}
        </button>

        <select
          aria-label={`${channel} axis selector`}
          value={binding.axisIndex === null ? 'none' : String(binding.axisIndex)}
          onChange={(e) => {
            const val = e.target.value === 'none' ? null : Number(e.target.value);
            engineRef.current?.setChannelAxis(channel, val);
            syncSnapshotNow();
          }}
          className="rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] px-1 py-0.5 font-mono text-[9.5px] text-[#F4F4F5] focus:border-[#FF5500] focus:outline-none"
        >
          <option value="none">None</option>
          {axisOptions.map((idx) => (
            <option key={idx} value={idx}>
              AX {idx}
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
          className={`rounded-[3px] border px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase transition-colors ${
            binding.invert
              ? 'border-[#EAB308] bg-[#EAB308]/15 text-[#EAB308]'
              : 'border-white/[0.12] bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
          }`}
        >
          INV{binding.invert ? ' ON' : ''}
        </button>
      </div>
    );
  };

  const stripCells: TelemetryCell[] =
    mode === 'controller'
      ? [
          {
            label: 'L-Stick Error',
            value:
              snapshot.leftStick.sampledSectors > 0
                ? snapshot.leftStick.avgCircularityErrorPct.toFixed(1)
                : '—',
            unit: snapshot.leftStick.sampledSectors > 0 ? '%' : undefined,
            subtitle: `${snapshot.leftStick.sampledSectors}/72`,
            tone:
              snapshot.leftStick.sampledSectors === 0
                ? 'muted'
                : snapshot.leftStick.avgCircularityErrorPct <= 6
                  ? 'optimal'
                  : snapshot.leftStick.avgCircularityErrorPct <= 12
                    ? 'warn'
                    : 'fault',
            hero: true,
          },
          {
            label: 'R-Stick Error',
            value:
              snapshot.rightStick.sampledSectors > 0
                ? snapshot.rightStick.avgCircularityErrorPct.toFixed(1)
                : '—',
            unit: snapshot.rightStick.sampledSectors > 0 ? '%' : undefined,
            subtitle: `${snapshot.rightStick.sampledSectors}/72`,
            tone:
              snapshot.rightStick.sampledSectors === 0
                ? 'muted'
                : snapshot.rightStick.avgCircularityErrorPct <= 6
                  ? 'optimal'
                  : snapshot.rightStick.avgCircularityErrorPct <= 12
                    ? 'warn'
                    : 'fault',
          },
          {
            label: 'Effective Rate',
            value: snapshot.hasActiveSignal ? Math.round(snapshot.effectiveHz).toString() : '0',
            unit: 'Hz',
            tone: snapshot.effectiveHz > 0 ? 'default' : 'muted',
          },
          {
            label: 'Mapping',
            value: snapshot.activeDevice
              ? snapshot.activeDevice.mapping === 'standard'
                ? 'Standard'
                : 'Raw HID'
              : 'Idle',
            subtitle: snapshot.activeDevice
              ? `${snapshot.axisCount}ax · ${snapshot.buttonCount}btn`
              : undefined,
            tone: snapshot.activeDevice ? 'default' : 'muted',
          },
        ]
      : [
          {
            label: 'Steering Angle',
            value: `${snapshot.steeringAngleDeg >= 0 ? '+' : ''}${snapshot.steeringAngleDeg.toFixed(1)}`,
            unit: '°',
            subtitle: `${snapshot.steeringLockDeg}° lock`,
            tone: 'default',
            hero: true,
          },
          {
            label: 'Signal Health',
            value: snapshot.signalHealth,
            tone:
              snapshot.signalHealth === 'Spiking'
                ? 'fault'
                : snapshot.signalHealth === 'Noisy'
                  ? 'warn'
                  : 'optimal',
          },
          {
            label: 'Peak Noise',
            value: snapshot.peakNoisePct.toFixed(2),
            unit: '%',
            tone: snapshot.peakNoisePct > 0.8 ? 'warn' : 'default',
          },
          {
            label: 'Spikes',
            value: snapshot.totalSpikes.toString(),
            subtitle: `Brake ${snapshot.pedals.brake.spikeCount}`,
            tone: snapshot.totalSpikes > 0 ? 'fault' : 'optimal',
          },
          {
            label: 'Effective Rate',
            value: snapshot.hasActiveSignal ? Math.round(snapshot.effectiveHz).toString() : '0',
            unit: 'Hz',
            tone: snapshot.effectiveHz > 0 ? 'default' : 'muted',
          },
        ];

  return (
    <div className="space-y-3">
      {/* Compact Single-Row Instrument Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 rounded-[4px] border border-white/[0.08] bg-[#111113] px-3 py-2 ${
          isSimulated ? 'border-t-2 border-t-[#EAB308]' : ''
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          {/* Segmented Mode Toggle */}
          <div
            role="group"
            aria-label="Gamepad mode"
            className="flex items-center gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => setMode('controller')}
              className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === 'controller'
                  ? 'bg-[#18181B] text-[#FF5500]'
                  : 'bg-[#0D0D0F] text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              Controller
            </button>
            <button
              type="button"
              onClick={() => setMode('wheel')}
              className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === 'wheel'
                  ? 'bg-[#18181B] text-[#FF5500]'
                  : 'bg-[#0D0D0F] text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              Wheel &amp; Pedals
            </button>
          </div>

          {/* Flexible Device Selector */}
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
              if (val === 'sim:gamepad') handleSetSimulation('gamepad');
              else if (val === 'sim:wheel') handleSetSimulation('wheel');
              else if (val !== '') {
                engineRef.current?.selectDevice(Number(val));
                syncSnapshotNow();
              }
            }}
            className="h-7 min-w-[180px] flex-1 max-w-[460px] truncate rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] px-2 font-mono text-[11px] text-[#F4F4F5] focus:border-[#FF5500] focus:outline-none"
          >
            {snapshot.devices.length === 0 && !isSimulated ? (
              <option value="">No hardware detected — press any controller button</option>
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
            <span className="font-mono text-[10px] font-medium text-[#EAB308]">
              [SIMULATED]
            </span>
          ) : null}
        </div>

        {/* Simulation Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          {isSimulated ? (
            <div className="flex items-center gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08]">
              <button
                type="button"
                onClick={() => handleSetSimulation('gamepad', 'controller')}
                className={`px-2 py-1 font-mono text-[10px] transition-colors ${
                  snapshot.simulationProfile === 'gamepad'
                    ? 'bg-[#18181B] text-[#EAB308]'
                    : 'bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
                }`}
              >
                Gamepad
              </button>
              <button
                type="button"
                onClick={() => handleSetSimulation('wheel', 'wheel')}
                className={`px-2 py-1 font-mono text-[10px] transition-colors ${
                  snapshot.simulationProfile === 'wheel'
                    ? 'bg-[#18181B] text-[#EAB308]'
                    : 'bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
                }`}
              >
                Wheel
              </button>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              if (isSimulated) handleSetSimulation('off');
              else handleSetSimulation(mode === 'wheel' ? 'wheel' : 'gamepad');
            }}
            className={`inline-flex h-7 items-center gap-1.5 rounded-[3px] border px-2.5 font-mono text-[10px] font-medium transition-colors ${
              isSimulated
                ? 'border-[#EAB308]/50 bg-[#EAB308]/10 text-[#EAB308] hover:bg-[#EAB308]/20'
                : 'border-white/[0.12] bg-[#0D0D0F] text-[#A1A1AA] hover:border-white/[0.24] hover:text-[#F4F4F5]'
            }`}
          >
            <Cpu className="h-3 w-3" />
            <span>{isSimulated ? 'STOP SIM' : 'SIMULATE'}</span>
          </button>
        </div>
      </div>

      {/* Compact Single-Line Disconnected Prompt */}
      {showDisconnected ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-white/[0.08] bg-[#0D0D0F] px-3.5 py-2 font-mono text-[10.5px]">
          <span className="text-[#A1A1AA]">
            CONNECT USB/BT HARDWARE &amp; PRESS ANY INPUT · OR TEST WITH:
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSetSimulation('gamepad', 'controller')}
              className="rounded-[3px] border border-white/[0.12] bg-[#111113] px-2 py-0.5 text-[#EAB308] hover:border-[#EAB308]/50"
            >
              Sim: Gamepad
            </button>
            <button
              type="button"
              onClick={() => handleSetSimulation('wheel', 'wheel')}
              className="rounded-[3px] border border-white/[0.12] bg-[#111113] px-2 py-0.5 text-[#EAB308] hover:border-[#EAB308]/50"
            >
              Sim: Wheel &amp; Pedals
            </button>
          </div>
        </div>
      ) : null}

      {/* Unified Flush Telemetry Readout Strip */}
      <TelemetryStrip cells={stripCells} />

      {mode === 'controller' ? (
        <div className="space-y-3">
          {/* Dual Circularity Oscilloscopes */}
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-white/[0.08] bg-white/[0.08] lg:grid-cols-2">
            {(
              [
                {
                  key: 'left' as const,
                  title: 'Left Stick Circularity',
                  stats: snapshot.leftStick,
                  draw: drawLeftStick,
                },
                {
                  key: 'right' as const,
                  title: 'Right Stick Circularity',
                  stats: snapshot.rightStick,
                  draw: drawRightStick,
                },
              ] as const
            ).map(({ key, title, stats, draw }) => (
              <section key={key} className="bg-[#111113]">
                <header className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2">
                  <span className="text-[11px] font-medium text-[#F4F4F5]">
                    {title}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#52525B]">
                    {stats.sampledSectors}/72 sectors · r=1.0
                  </span>
                </header>

                <div className="p-3.5">
                  <div className="mx-auto aspect-square w-full max-w-[290px] overflow-hidden rounded-[4px] border border-white/[0.08] bg-[#0D0D0F]">
                    <CanvasChart
                      ariaLabel={`${title} polar scope`}
                      onDraw={draw}
                    />
                  </div>
                </div>

                {/* Flush 4-Cell Readout Directly Beneath Scope */}
                <div className="grid grid-cols-4 gap-px border-t border-white/[0.08] bg-white/[0.08] font-mono tabular-nums">
                  <div className="bg-[#0D0D0F] px-3 py-2">
                    <div className="text-[9px] uppercase text-[#52525B]">Error</div>
                    <div
                      className={`mt-0.5 text-sm font-medium ${
                        stats.sampledSectors === 0
                          ? 'text-[#52525B]'
                          : stats.avgCircularityErrorPct <= 6
                            ? 'text-[#22C55E]'
                            : stats.avgCircularityErrorPct <= 12
                              ? 'text-[#EAB308]'
                              : 'text-[#EF4444]'
                      }`}
                    >
                      {stats.sampledSectors > 0
                        ? `${stats.avgCircularityErrorPct.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-[#0D0D0F] px-3 py-2">
                    <div className="text-[9px] uppercase text-[#52525B]">Cover</div>
                    <div className="mt-0.5 text-sm font-medium text-[#F4F4F5]">
                      {stats.sampledSectors}/72
                    </div>
                  </div>
                  <div className="bg-[#0D0D0F] px-3 py-2">
                    <div className="text-[9px] uppercase text-[#52525B]">Offset</div>
                    <div
                      className={`mt-0.5 text-sm font-medium ${
                        stats.restOffsetPct <= stats.deadzonePct
                          ? 'text-[#22C55E]'
                          : 'text-[#EAB308]'
                      }`}
                    >
                      {stats.restOffsetPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="bg-[#0D0D0F] px-3 py-2">
                    <div className="text-[9px] uppercase text-[#52525B]">Ovr/Und</div>
                    <div className="mt-0.5 text-xs font-medium text-[#A1A1AA]">
                      +{stats.maxOvershootPct.toFixed(0)}/−
                      {stats.maxUndershootPct.toFixed(0)}%
                    </div>
                  </div>
                </div>

                {/* Inline Deadzone Slider */}
                <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] px-3.5 py-2 font-mono text-[10px]">
                  <label htmlFor={`deadzone-${key}`} className="text-[#A1A1AA]">
                    DEADZONE{' '}
                    <span className="tabular-nums text-[#F4F4F5]">
                      {stats.deadzonePct}%
                    </span>
                  </label>
                  <input
                    id={`deadzone-${key}`}
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={stats.deadzonePct}
                    onChange={(e) => {
                      engineRef.current?.setStickDeadzone(key, Number(e.target.value));
                      syncSnapshotNow();
                    }}
                    className="telemetry-range flex-1 max-w-[180px]"
                  />
                  <span
                    className={
                      stats.isInsideDeadzone ? 'text-[#22C55E]' : 'text-[#EAB308]'
                    }
                  >
                    {stats.isInsideDeadzone ? 'CENTER' : 'ACTIVE'}
                  </span>
                </div>
              </section>
            ))}
          </div>

          {/* Flush Analog Trigger Linearity Strip */}
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-white/[0.08] bg-white/[0.08] md:grid-cols-2">
            {[
              {
                id: 'L2',
                label: 'L2 / LT Linearity',
                value: snapshot.l2Value,
                barClass: 'bg-[#FF5500]',
                draw: drawL2Trace,
              },
              {
                id: 'R2',
                label: 'R2 / RT Linearity',
                value: snapshot.r2Value,
                barClass: 'bg-[#22C55E]',
                draw: drawR2Trace,
              },
            ].map((tr) => {
              const pct = Math.max(0, Math.min(100, tr.value * 100));
              return (
                <section key={tr.id} className="space-y-2 bg-[#111113] p-3.5">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-[#A1A1AA]">{tr.label}</span>
                    <span className="tabular-nums text-[#F4F4F5]">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden bg-[#0D0D0F]">
                    <div
                      className={`h-full transition-[width] duration-[30ms] ${tr.barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="h-14 overflow-hidden rounded-[3px] border border-white/[0.06] bg-[#0D0D0F]">
                    <CanvasChart
                      ariaLabel={`${tr.label} trace`}
                      onDraw={tr.draw}
                    />
                  </div>
                </section>
              );
            })}
          </div>

          {/* Collapsible Hardware-Pinout Raw Input Matrix */}
          <section className="overflow-hidden rounded-[6px] border border-white/[0.08] bg-[#111113]">
            <button
              type="button"
              onClick={() => {
                const next = !rawOpen;
                rawOpenRef.current = next;
                setRawOpen(next);
                syncSnapshotNow();
              }}
              aria-expanded={rawOpen}
              className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-[#18181B]"
            >
              <div className="flex items-center gap-2 font-mono">
                <span className="text-[11px] font-medium text-[#F4F4F5] font-sans">
                  Raw Input Pinout
                </span>
                <span className="text-[#52525B]">·</span>
                <span className="text-[10px] text-[#52525B]">
                  {snapshot.buttonCount} buttons · {snapshot.axisCount} axes
                </span>
              </div>
              {rawOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#A1A1AA]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#A1A1AA]" />
              )}
            </button>

            {rawOpen ? (
              <div className="space-y-3 border-t border-white/[0.08] bg-[#0D0D0F] p-3.5">
                {snapshot.rawButtons.length === 0 ? (
                  <p className="font-mono text-[10px] text-[#52525B]">
                    NO RAW PIN DATA
                  </p>
                ) : (
                  <div className="grid grid-cols-6 gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-9 md:grid-cols-12">
                    {snapshot.rawButtons.map((btn) => (
                      <div
                        key={btn.index}
                        className={`relative px-1.5 py-1.5 text-center font-mono text-[9.5px] tabular-nums ${
                          btn.pressed
                            ? 'bg-[#FF5500] text-[#0A0A0B]'
                            : 'bg-[#111113] text-[#A1A1AA]'
                        }`}
                      >
                        <div className="font-medium">B{btn.index}</div>
                        <div
                          className={`text-[8.5px] ${
                            btn.pressed ? 'text-[#0A0A0B]/75' : 'text-[#52525B]'
                          }`}
                        >
                          {btn.value.toFixed(2)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {snapshot.rawAxes.length > 0 ? (
                  <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2">
                    {snapshot.rawAxes.map((val, idx) => {
                      const clamped = Math.max(-1, Math.min(1, val));
                      const leftPct = clamped >= 0 ? 50 : 50 + clamped * 50;
                      const widthPct = Math.abs(clamped) * 50;
                      return (
                        <div key={idx} className="bg-[#111113] px-3 py-2">
                          <div className="flex justify-between font-mono text-[10px] tabular-nums">
                            <span className="text-[#52525B]">AX {idx}</span>
                            <span className="text-[#F4F4F5]">
                              {val >= 0 ? '+' : ''}
                              {val.toFixed(3)}
                            </span>
                          </div>
                          <div className="relative mt-1 h-1.5 bg-[#0D0D0F]">
                            <span className="absolute bottom-0 left-1/2 top-0 w-px bg-white/[0.2]" />
                            <span
                              className="absolute bottom-0 top-0 bg-[#FF5500]"
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : (
        /* Wheel & Pedals Mode */
        <div className="space-y-3">
          {/* Upper Flush Split: Steering Gauge + 3-Pedal Bench */}
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-[6px] border border-white/[0.08] bg-white/[0.08] lg:grid-cols-12">
            {/* Left: Precision Motorsport Steering Dial */}
            <section className="flex flex-col bg-[#111113] lg:col-span-5">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
                <span className="text-[11px] font-medium text-[#F4F4F5]">
                  Steering Gauge
                </span>
                <div className="flex items-center gap-px overflow-hidden rounded-[3px] border border-white/[0.08] bg-white/[0.08]">
                  {STEERING_LOCKS.map((deg: SteeringLockDeg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => {
                        engineRef.current?.setSteeringLock(deg);
                        syncSnapshotNow();
                      }}
                      className={`px-1.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                        snapshot.steeringLockDeg === deg
                          ? 'bg-[#18181B] text-[#FF5500]'
                          : 'bg-[#0D0D0F] text-[#52525B] hover:text-[#A1A1AA]'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </header>

              <div className="flex flex-1 items-center justify-center p-3.5">
                <div className="aspect-square w-full max-w-[260px] rounded-[4px] border border-white/[0.06] bg-[#0D0D0F]">
                  <CanvasChart
                    ariaLabel="Radial steering wheel angle gauge"
                    onDraw={drawSteeringGauge}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0D0D0F] px-3.5 py-2">
                <span className="font-mono text-[10px] tabular-nums text-[#52525B]">
                  RAW{' '}
                  <strong className="font-medium text-[#F4F4F5]">
                    {snapshot.steeringRaw >= 0 ? '+' : ''}
                    {snapshot.steeringRaw.toFixed(3)}
                  </strong>
                </span>
                {renderChannelControls('steering', snapshot.steeringBinding)}
              </div>
            </section>

            {/* Right: Tall Tick-Marked 3-Pedal Bench */}
            <section className="flex flex-col bg-[#111113] lg:col-span-7">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
                <span className="text-[11px] font-medium text-[#F4F4F5]">
                  3-Pedal Telemetry
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.toggleCalibrating();
                      syncSnapshotNow();
                    }}
                    className={`rounded-[3px] border px-2 py-0.5 font-mono text-[9.5px] font-medium uppercase transition-colors ${
                      snapshot.isCalibrating
                        ? 'border-[#EAB308] bg-[#EAB308] text-[#0A0A0B]'
                        : 'border-white/[0.12] bg-[#0D0D0F] text-[#F4F4F5] hover:border-white/[0.24]'
                    }`}
                  >
                    {snapshot.isCalibrating ? 'LOCK TRAVEL' : 'CALIBRATE TRAVEL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.resetDeviceConfig();
                      syncSnapshotNow();
                    }}
                    title="Reset saved axis bindings"
                    className="inline-flex items-center gap-1 rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] px-2 py-0.5 font-mono text-[9.5px] text-[#A1A1AA] hover:text-[#F4F4F5]"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>DEFAULTS</span>
                  </button>
                </div>
              </header>

              <div className="grid flex-1 grid-cols-1 gap-px bg-white/[0.08] sm:grid-cols-3">
                {PEDAL_CHANNELS.map((ch) => {
                  const p = snapshot.pedals[ch];
                  const palette = PEDAL_COLORS[ch];
                  const pct = Math.max(0, Math.min(100, p.normalized * 100));
                  return (
                    <div
                      key={ch}
                      className="flex flex-col justify-between gap-2.5 bg-[#111113] p-3.5"
                    >
                      <div className="flex items-baseline justify-between font-mono">
                        <span className={`text-[10.5px] font-medium uppercase ${palette.text}`}>
                          {p.label}
                        </span>
                        <span className="text-lg font-medium tabular-nums text-[#F4F4F5]">
                          {pct.toFixed(1)}
                          <span className="ml-0.5 text-[10px] text-[#52525B]">%</span>
                        </span>
                      </div>

                      {/* Tall Precision Meter with Tick Marks */}
                      <div className="mx-auto flex items-stretch gap-2">
                        <div className="flex flex-col justify-between py-0.5 font-mono text-[8px] text-[#52525B]">
                          <span>100</span>
                          <span>75</span>
                          <span>50</span>
                          <span>25</span>
                          <span>0</span>
                        </div>
                        <div className="relative flex h-36 w-12 flex-col justify-end overflow-hidden rounded-[2px] border border-white/[0.1] bg-[#0D0D0F]">
                          {[25, 50, 75].map((tick) => (
                            <span
                              key={tick}
                              aria-hidden="true"
                              className="pointer-events-none absolute left-0 right-0 h-px bg-white/[0.06]"
                              style={{ bottom: `${tick}%` }}
                            />
                          ))}
                          <div
                            className={`w-full transition-[height] duration-[30ms] ${palette.bar}`}
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-0.5 font-mono text-[10px] tabular-nums text-[#52525B]">
                        <div className="flex justify-between">
                          <span>RAW</span>
                          <span className="text-[#A1A1AA]">
                            {p.raw >= 0 ? '+' : ''}
                            {p.raw.toFixed(3)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>NOISE</span>
                          <span
                            className={
                              p.noiseFloorPct > 0.8 ? 'text-[#EAB308]' : 'text-[#A1A1AA]'
                            }
                          >
                            {p.noiseFloorPct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>SPIKES</span>
                          <span
                            className={
                              p.spikeCount > 0 ? 'text-[#EF4444]' : 'text-[#22C55E]'
                            }
                          >
                            {p.spikeCount}
                          </span>
                        </div>
                      </div>

                      <div className="border-t border-white/[0.08] pt-2">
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
                <div className="border-t border-[#EAB308]/40 bg-[#EAB308]/10 px-3.5 py-1.5 font-mono text-[10px] text-[#EAB308]">
                  RECORDING TRAVEL — depress pedals fully and turn wheel lock-to-lock, then click LOCK TRAVEL.
                </div>
              ) : null}
            </section>
          </div>

          {/* Wide Recessed Potentiometer Oscilloscope */}
          <section className="overflow-hidden rounded-[6px] border border-white/[0.08] bg-[#111113]">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-medium text-[#F4F4F5]">
                  Potentiometer Oscilloscope
                </span>
                <span className="text-[#52525B]">·</span>
                <span
                  className={`font-mono text-[10px] font-medium uppercase ${
                    snapshot.signalHealth === 'Spiking'
                      ? 'text-[#EF4444]'
                      : snapshot.signalHealth === 'Noisy'
                        ? 'text-[#EAB308]'
                        : 'text-[#22C55E]'
                  }`}
                >
                  {snapshot.signalHealth}
                </span>
              </div>

              <div className="flex items-center gap-3 font-mono text-[10px] text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1.5">
                  <i className="h-[2px] w-2.5 bg-[#22C55E]" /> THR
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="h-[2px] w-2.5 bg-[#EF4444]" /> BRK
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="h-[2px] w-2.5 bg-[#38BDF8]" /> CLT
                </span>
                <span className="text-[#52525B]">|</span>
                <span className="tabular-nums text-[#52525B]">
                  {snapshot.totalSpikes} spikes · {snapshot.peakNoisePct.toFixed(2)}% noise
                </span>
              </div>
            </header>

            <div className="h-56 w-full bg-[#0D0D0F]">
              <CanvasChart
                ariaLabel="Scrolling 3-channel pedal potentiometer oscilloscope"
                onDraw={drawOscilloscope}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
