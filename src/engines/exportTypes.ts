import type { CaptureMode, MouseHistogram } from './mouseEngine';
import type { SocdKind } from './keyboardEngine';
import type { SignalHealth, SteeringLockDeg } from './gamepadEngine';

export interface MouseExportSnapshot {
  kind: 'mouse';
  capturedAt: string;
  captureMode: CaptureMode;
  timerLabel: string;
  peakHz: number;
  avgHz: number;
  meanIntervalMs: number;
  stdDevMs: number;
  p99IntervalMs: number;
  totalChatter: number;
  totalClicks: number;
  sampleCount: number;
  totalPackets: number;
  timelineHz: number[];
  histogram: MouseHistogram;
}

export interface KeyboardExportSnapshot {
  kind: 'keyboard';
  capturedAt: string;
  shortestTapMs: number | null;
  avgTapMs: number | null;
  maxNkro: number;
  testedCount: number;
  totalTaps: number;
  scanMinDeltaMs: number | null;
  scanEstimatedHz: number | null;
  pairALabel: string;
  pairBLabel: string;
  socdCleanRatePct: number | null;
  socdAvgOffsetMs: number | null;
  socdConsistencyScore: number | null;
  taps: Array<{ label: string; durationMs: number }>;
  socdTransitions: Array<{
    fromLabel: string;
    toLabel: string;
    deltaMs: number;
    kind: SocdKind;
  }>;
}

export interface StickExportData {
  avgErrorPct: number;
  sampledSectors: number;
  restOffsetPct: number;
  deadzonePct: number;
  sectorMax: number[];
  sectorSampled: number[];
}

export interface GamepadControllerExportSnapshot {
  kind: 'gamepad-controller';
  capturedAt: string;
  deviceName: string;
  isSimulated: boolean;
  mapping: 'standard' | 'raw' | 'none';
  effectiveHz: number;
  leftStick: StickExportData;
  rightStick: StickExportData;
}

export interface GamepadWheelExportSnapshot {
  kind: 'gamepad-wheel';
  capturedAt: string;
  deviceName: string;
  isSimulated: boolean;
  mapping: 'standard' | 'raw' | 'none';
  steeringLockDeg: SteeringLockDeg;
  steeringAngleDeg: number;
  effectiveHz: number;
  signalHealth: SignalHealth;
  peakNoisePct: number;
  totalSpikes: number;
  brakeSpikes: number;
  scopeThrottle: number[];
  scopeBrake: number[];
  scopeClutch: number[];
  scopeSpikeMask: number[];
}

export type ExportSnapshot =
  | MouseExportSnapshot
  | KeyboardExportSnapshot
  | GamepadControllerExportSnapshot
  | GamepadWheelExportSnapshot;
