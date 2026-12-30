import type {
  GamepadControllerExportSnapshot,
  GamepadWheelExportSnapshot,
} from './exportTypes';

export type GamepadLabMode = 'controller' | 'wheel';
export type SimulationProfile = 'off' | 'gamepad' | 'wheel';
export type WheelChannel = 'steering' | 'throttle' | 'brake' | 'clutch';
export type SteeringLockDeg = 270 | 360 | 540 | 720 | 900 | 1080;
export type SignalHealth = 'Clean' | 'Noisy' | 'Spiking';

export const STEERING_LOCKS: readonly SteeringLockDeg[] = [
  270, 360, 540, 720, 900, 1080,
] as const;

export const WHEEL_CHANNELS: readonly WheelChannel[] = [
  'steering',
  'throttle',
  'brake',
  'clutch',
] as const;

export const PEDAL_CHANNELS: readonly ('clutch' | 'brake' | 'throttle')[] = [
  'clutch',
  'brake',
  'throttle',
] as const;

export interface GamepadDeviceInfo {
  index: number;
  id: string;
  mapping: 'standard' | 'raw';
  axisCount: number;
  buttonCount: number;
  isSimulated: boolean;
}

export interface ChannelBinding {
  axisIndex: number | null;
  invert: boolean;
  minRaw: number;
  maxRaw: number;
}

export interface WheelDeviceConfig {
  steeringLockDeg: SteeringLockDeg;
  channels: Record<WheelChannel, ChannelBinding>;
}

export interface StickStats {
  x: number;
  y: number;
  radius: number;
  avgCircularityErrorPct: number;
  sampledSectors: number;
  maxOvershootPct: number;
  maxUndershootPct: number;
  restOffsetX: number;
  restOffsetY: number;
  restOffsetPct: number;
  microJitterPct: number;
  deadzonePct: number;
  isInsideDeadzone: boolean;
}

export interface PedalTelemetry {
  channel: 'clutch' | 'brake' | 'throttle';
  label: string;
  normalized: number; // 0..1
  raw: number;
  axisIndex: number | null;
  invert: boolean;
  minRaw: number;
  maxRaw: number;
  noiseFloorPct: number;
  spikeCount: number;
}

export interface RawButtonState {
  index: number;
  pressed: boolean;
  value: number;
}

export interface GamepadSnapshot {
  devices: GamepadDeviceInfo[];
  selectedDeviceIndex: number | null;
  activeDevice: GamepadDeviceInfo | null;
  simulationProfile: SimulationProfile;
  effectiveHz: number;
  hasActiveSignal: boolean;
  axisCount: number;
  buttonCount: number;

  // Sticks
  leftStick: StickStats;
  rightStick: StickStats;

  // Triggers
  l2Value: number;
  r2Value: number;

  // Wheel & Pedals
  steeringLockDeg: SteeringLockDeg;
  steeringNormalized: number; // -1..+1
  steeringAngleDeg: number;
  steeringRaw: number;
  steeringBinding: ChannelBinding;
  pedals: {
    clutch: PedalTelemetry;
    brake: PedalTelemetry;
    throttle: PedalTelemetry;
  };
  peakNoisePct: number;
  totalSpikes: number;
  signalHealth: SignalHealth;

  // Binding & calibration status
  bindingChannel: WheelChannel | null;
  isCalibrating: boolean;

  // Optional raw input matrix (populated only when expanded)
  rawButtons: RawButtonState[];
  rawAxes: number[];
}

const SECTOR_COUNT = 72; // 5° per sector
const SCATTER_CAP = 200;
const JITTER_WINDOW = 60;
const TRIGGER_TRACE_CAP = 180; // ~3s at 60fps
const SCOPE_CAP = 240; // ~4s at 60fps
const UPDATE_TS_CAP = 512;
const NOISE_WINDOW = 30;
const HIST_WINDOW = 5;
const STORAGE_KEY = 'inputlab:wheel-config:v1';

const SIM_GAMEPAD_ID = 'Simulated DualSense / Xbox Telemetry Controller';
const SIM_WHEEL_ID = 'Simulated Direct-Drive 900° Wheel & Load-Cell Pedals';

const DEFAULT_CONFIG: WheelDeviceConfig = {
  steeringLockDeg: 900,
  channels: {
    steering: { axisIndex: 0, invert: false, minRaw: -1, maxRaw: 1 },
    throttle: { axisIndex: 1, invert: false, minRaw: -1, maxRaw: 1 },
    brake: { axisIndex: 2, invert: false, minRaw: -1, maxRaw: 1 },
    clutch: { axisIndex: 3, invert: false, minRaw: -1, maxRaw: 1 },
  },
};

function cloneConfig(cfg: WheelDeviceConfig): WheelDeviceConfig {
  return {
    steeringLockDeg: cfg.steeringLockDeg,
    channels: {
      steering: { ...cfg.channels.steering },
      throttle: { ...cfg.channels.throttle },
      brake: { ...cfg.channels.brake },
      clutch: { ...cfg.channels.clutch },
    },
  };
}

function loadAllConfigs(): Record<string, WheelDeviceConfig> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<WheelDeviceConfig>>;
    const out: Record<string, WheelDeviceConfig> = {};
    for (const [id, partial] of Object.entries(parsed)) {
      if (!partial || typeof partial !== 'object') continue;
      const lock = STEERING_LOCKS.includes(partial.steeringLockDeg as SteeringLockDeg)
        ? (partial.steeringLockDeg as SteeringLockDeg)
        : 900;
      const base = cloneConfig(DEFAULT_CONFIG);
      base.steeringLockDeg = lock;
      if (partial.channels && typeof partial.channels === 'object') {
        for (const ch of WHEEL_CHANNELS) {
          const c = partial.channels[ch];
          if (!c || typeof c !== 'object') continue;
          const axisIdx =
            c.axisIndex === null
              ? null
              : typeof c.axisIndex === 'number' && Number.isInteger(c.axisIndex) && c.axisIndex >= 0
                ? c.axisIndex
                : base.channels[ch].axisIndex;
          const minRaw = typeof c.minRaw === 'number' && Number.isFinite(c.minRaw) ? c.minRaw : -1;
          const maxRaw = typeof c.maxRaw === 'number' && Number.isFinite(c.maxRaw) ? c.maxRaw : 1;
          base.channels[ch] = {
            axisIndex: axisIdx,
            invert: Boolean(c.invert),
            minRaw,
            maxRaw: Math.abs(maxRaw - minRaw) > 0.05 ? maxRaw : 1,
          };
        }
      }
      out[id] = base;
    }
    return out;
  } catch {
    return {};
  }
}

function saveAllConfigs(configs: Record<string, WheelDeviceConfig>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(configs));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

class StickTracker {
  readonly sectorMax = new Float32Array(SECTOR_COUNT);
  readonly sectorSampled = new Uint8Array(SECTOR_COUNT);
  readonly scatterX = new Float32Array(SCATTER_CAP);
  readonly scatterY = new Float32Array(SCATTER_CAP);
  scatterHead = 0;
  scatterCount = 0;

  private readonly jitterX = new Float32Array(JITTER_WINDOW);
  private readonly jitterY = new Float32Array(JITTER_WINDOW);
  private jitterHead = 0;
  private jitterCount = 0;

  x = 0;
  y = 0;
  radius = 0;
  restOffsetX = 0;
  restOffsetY = 0;
  restOffsetPct = 0;
  microJitterPct = 0;
  deadzonePct = 5;

  update(rawX: number, rawY: number): void {
    const x = Math.max(-1.25, Math.min(1.25, Number.isFinite(rawX) ? rawX : 0));
    const y = Math.max(-1.25, Math.min(1.25, Number.isFinite(rawY) ? rawY : 0));
    const r = Math.hypot(x, y);

    this.x = x;
    this.y = y;
    this.radius = r;

    // 72-sector (5° each) circularity envelope
    if (r >= 0.35) {
      let deg = (Math.atan2(y, x) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const sector = Math.min(SECTOR_COUNT - 1, Math.floor(deg / 5));
      this.sectorSampled[sector] = 1;
      if (r > this.sectorMax[sector]) {
        this.sectorMax[sector] = r;
      }
    }

    // Center-return scatter & micro-jitter
    if (r <= 0.35) {
      this.scatterX[this.scatterHead] = x;
      this.scatterY[this.scatterHead] = y;
      this.scatterHead = (this.scatterHead + 1) % SCATTER_CAP;
      if (this.scatterCount < SCATTER_CAP) this.scatterCount++;

      // Smooth resting offset estimate while near center
      this.restOffsetX = this.restOffsetX * 0.9 + x * 0.1;
      this.restOffsetY = this.restOffsetY * 0.9 + y * 0.1;
      this.restOffsetPct = Math.hypot(this.restOffsetX, this.restOffsetY) * 100;

      this.jitterX[this.jitterHead] = x;
      this.jitterY[this.jitterHead] = y;
      this.jitterHead = (this.jitterHead + 1) % JITTER_WINDOW;
      if (this.jitterCount < JITTER_WINDOW) this.jitterCount++;

      if (this.jitterCount >= 4) {
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < this.jitterCount; i++) {
          const jx = this.jitterX[i];
          const jy = this.jitterY[i];
          if (jx < minX) minX = jx;
          if (jx > maxX) maxX = jx;
          if (jy < minY) minY = jy;
          if (jy > maxY) maxY = jy;
        }
        this.microJitterPct = Math.max(maxX - minX, maxY - minY) * 100;
      }
    }
  }

  getStats(): StickStats {
    let sampled = 0;
    let errSum = 0;
    let maxOver = 0;
    let maxUnder = 0;

    for (let i = 0; i < SECTOR_COUNT; i++) {
      if (!this.sectorSampled[i]) continue;
      sampled++;
      const r = this.sectorMax[i];
      const diff = r - 1;
      errSum += Math.abs(diff);
      if (diff > maxOver) maxOver = diff;
      if (-diff > maxUnder) maxUnder = -diff;
    }

    const avgCircularityErrorPct = sampled > 0 ? (errSum / sampled) * 100 : 0;
    const isInsideDeadzone = this.radius * 100 <= this.deadzonePct;

    return {
      x: this.x,
      y: this.y,
      radius: this.radius,
      avgCircularityErrorPct,
      sampledSectors: sampled,
      maxOvershootPct: maxOver * 100,
      maxUndershootPct: maxUnder * 100,
      restOffsetX: this.restOffsetX,
      restOffsetY: this.restOffsetY,
      restOffsetPct: this.restOffsetPct,
      microJitterPct: this.microJitterPct,
      deadzonePct: this.deadzonePct,
      isInsideDeadzone,
    };
  }

  reset(): void {
    this.sectorMax.fill(0);
    this.sectorSampled.fill(0);
    this.scatterX.fill(0);
    this.scatterY.fill(0);
    this.scatterHead = 0;
    this.scatterCount = 0;
    this.jitterX.fill(0);
    this.jitterY.fill(0);
    this.jitterHead = 0;
    this.jitterCount = 0;
    this.restOffsetX = 0;
    this.restOffsetY = 0;
    this.restOffsetPct = 0;
    this.microJitterPct = 0;
  }
}

class PedalSignalTracker {
  private readonly hist = new Float32Array(HIST_WINDOW);
  private histCount = 0;
  private readonly noiseBuf = new Float32Array(NOISE_WINDOW);
  private noiseHead = 0;
  private noiseCount = 0;
  private spikeCooldown = 0;

  normalized = 0;
  raw = -1;
  noiseFloorPct = 0;
  spikeCount = 0;

  /**
   * Pushes a new normalized pedal reading (0..1).
   * Returns true if a non-physical rebound spike was detected on the peak frame.
   */
  push(norm: number, raw: number): boolean {
    this.normalized = norm;
    this.raw = raw;

    // Shift tiny 5-sample history (newest at index 0)
    for (let i = HIST_WINDOW - 1; i > 0; i--) {
      this.hist[i] = this.hist[i - 1];
    }
    this.hist[0] = norm;
    if (this.histCount < HIST_WINDOW) this.histCount++;

    this.noiseBuf[this.noiseHead] = norm;
    this.noiseHead = (this.noiseHead + 1) % NOISE_WINDOW;
    if (this.noiseCount < NOISE_WINDOW) this.noiseCount++;

      // Detrended high-frequency residual noise (exclude confirmed spike transients)
      if (this.noiseCount >= 6) {
        let minR = Number.POSITIVE_INFINITY;
        let maxR = Number.NEGATIVE_INFINITY;
        let used = 0;
        for (let i = 1; i < this.noiseCount - 1; i++) {
          const idxPrev = (this.noiseHead - 1 - (i + 1) + NOISE_WINDOW * 2) % NOISE_WINDOW;
          const idxCurr = (this.noiseHead - 1 - i + NOISE_WINDOW * 2) % NOISE_WINDOW;
          const idxNext = (this.noiseHead - 1 - (i - 1) + NOISE_WINDOW * 2) % NOISE_WINDOW;
          const trend = (this.noiseBuf[idxPrev] + this.noiseBuf[idxNext]) * 0.5;
          const resid = this.noiseBuf[idxCurr] - trend;
          if (Math.abs(resid) > 0.035) continue;
          if (resid < minR) minR = resid;
          if (resid > maxR) maxR = resid;
          used++;
        }
        if (used >= 3) {
          const rawFloor = (maxR - minR) * 100;
          this.noiseFloorPct = this.noiseFloorPct * 0.85 + Math.min(25, rawFloor) * 0.15;
        }
      }

    if (this.spikeCooldown > 0) {
      this.spikeCooldown--;
      return false;
    }

    // Rebound spike detector: check 1–3 frame transient jump that reverses direction
    if (this.histCount >= 3) {
      const after = this.hist[0];
      // 1-frame sharp spike: [after, peak, before]
      const peak1 = this.hist[1];
      const before1 = this.hist[2];
      const jump1 = Math.abs(peak1 - before1);
      const rebound1 = Math.abs(after - before1);
      if (jump1 > 0.04 && rebound1 < jump1 * 0.65 && Math.abs(after - peak1) > 0.03) {
        this.spikeCount++;
        this.spikeCooldown = 4;
        return true;
      }

      // 2-frame spike: [after, pB, pA, before]
      if (this.histCount >= 4) {
        const pA = this.hist[2];
        const before2 = this.hist[3];
        const jump2 = Math.abs(pA - before2);
        const rebound2 = Math.abs(after - before2);
        if (jump2 > 0.045 && rebound2 < jump2 * 0.65) {
          this.spikeCount++;
          this.spikeCooldown = 4;
          return true;
        }
      }
    }

    return false;
  }

  reset(): void {
    this.hist.fill(0);
    this.histCount = 0;
    this.noiseBuf.fill(0);
    this.noiseHead = 0;
    this.noiseCount = 0;
    this.spikeCooldown = 0;
    this.noiseFloorPct = 0;
    this.spikeCount = 0;
  }
}

export class GamepadEngine {
  readonly leftStick = new StickTracker();
  readonly rightStick = new StickTracker();

  readonly l2Trace = new Float32Array(TRIGGER_TRACE_CAP);
  readonly r2Trace = new Float32Array(TRIGGER_TRACE_CAP);
  triggerHead = 0;
  triggerCount = 0;

  readonly scopeThrottle = new Float32Array(SCOPE_CAP);
  readonly scopeBrake = new Float32Array(SCOPE_CAP);
  readonly scopeClutch = new Float32Array(SCOPE_CAP);
  /** Bitmask per slot: 1 = throttle spike, 2 = brake spike, 4 = clutch spike */
  readonly scopeSpikeMask = new Uint8Array(SCOPE_CAP);
  scopeHead = 0;
  scopeCount = 0;

  readonly clutchTracker = new PedalSignalTracker();
  readonly brakeTracker = new PedalSignalTracker();
  readonly throttleTracker = new PedalSignalTracker();

  private readonly updateTs = new Float64Array(UPDATE_TS_CAP);
  private updateTsHead = 0;
  private updateTsCount = 0;
  private lastPadTimestamp = -1;
  private lastSampleHash = 0;
  private lastActiveSignalMs = 0;

  private devices: GamepadDeviceInfo[] = [];
  private selectedDeviceIndex: number | null = null;
  simulationProfile: SimulationProfile = 'off';

  private savedConfigs: Record<string, WheelDeviceConfig> = {};
  private bindingChannel: WheelChannel | null = null;
  private bindingBaselines: number[] = [];

  private isCalibrating = false;
  private calMin: Partial<Record<WheelChannel, number>> = {};
  private calMax: Partial<Record<WheelChannel, number>> = {};

  private rawAxes: number[] = [];
  private rawButtons: RawButtonState[] = [];
  private l2Value = 0;
  private r2Value = 0;
  private steeringNormalized = 0;
  private steeringRaw = 0;

  private rafId: number | null = null;
  private running = false;
  private simStartTime = 0;
  private simFrameCount = 0;
  private lastScopeSampleMs = 0;
  private lastDeviceScanMs = 0;
  private lastSimBrakeSpikeTime = -10;

  version = 0;

  private readonly onConnected = (e: Event) => {
    const ge = e as GamepadEvent;
    this.scanDevices();
    if (this.simulationProfile === 'off' && this.selectedDeviceIndex === null && ge.gamepad) {
      this.selectedDeviceIndex = ge.gamepad.index;
    }
    this.version++;
  };

  private readonly onDisconnected = () => {
    this.scanDevices();
    if (
      this.selectedDeviceIndex !== null &&
      !this.devices.some((d) => d.index === this.selectedDeviceIndex)
    ) {
      this.selectedDeviceIndex = this.devices[0]?.index ?? null;
    }
    this.version++;
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.running && this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  constructor() {
    this.savedConfigs = typeof window !== 'undefined' ? loadAllConfigs() : {};
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.simStartTime = performance.now();
    this.scanDevices();
    window.addEventListener('gamepadconnected', this.onConnected);
    window.addEventListener('gamepaddisconnected', this.onDisconnected);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (!document.hidden) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('gamepadconnected', this.onConnected);
    window.removeEventListener('gamepaddisconnected', this.onDisconnected);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  setSimulationProfile(profile: SimulationProfile): void {
    if (this.simulationProfile === profile) return;
    this.simulationProfile = profile;
    this.simStartTime = performance.now();
    this.simFrameCount = 0;
    this.lastSimBrakeSpikeTime = -10;
    this.bindingChannel = null;
    this.isCalibrating = false;
    this.resetTelemetry();
    if (profile === 'off') {
      this.scanDevices();
    }
    this.version++;
  }

  selectDevice(index: number): void {
    if (this.simulationProfile !== 'off') {
      this.simulationProfile = 'off';
    }
    this.selectedDeviceIndex = index;
    this.bindingChannel = null;
    this.isCalibrating = false;
    this.lastPadTimestamp = -1;
    this.resetTelemetry();
    this.version++;
  }

  setStickDeadzone(stick: 'left' | 'right', pct: number): void {
    const clamped = Math.max(0, Math.min(25, Math.round(pct)));
    if (stick === 'left') this.leftStick.deadzonePct = clamped;
    else this.rightStick.deadzonePct = clamped;
    this.version++;
  }

  private getActiveConfigKey(): string {
    const dev = this.getActiveDeviceInfo();
    return dev ? dev.id : '__default__';
  }

  getActiveConfig(): WheelDeviceConfig {
    const key = this.getActiveConfigKey();
    if (!this.savedConfigs[key]) {
      this.savedConfigs[key] = cloneConfig(DEFAULT_CONFIG);
    }
    return this.savedConfigs[key];
  }

  private persistConfig(): void {
    saveAllConfigs(this.savedConfigs);
  }

  setSteeringLock(lockDeg: SteeringLockDeg): void {
    const cfg = this.getActiveConfig();
    cfg.steeringLockDeg = lockDeg;
    this.persistConfig();
    this.version++;
  }

  setChannelAxis(channel: WheelChannel, axisIndex: number | null): void {
    const cfg = this.getActiveConfig();
    cfg.channels[channel].axisIndex = axisIndex;
    this.persistConfig();
    this.version++;
  }

  toggleChannelInvert(channel: WheelChannel): void {
    const cfg = this.getActiveConfig();
    cfg.channels[channel].invert = !cfg.channels[channel].invert;
    this.persistConfig();
    this.version++;
  }

  resetDeviceConfig(): void {
    const key = this.getActiveConfigKey();
    this.savedConfigs[key] = cloneConfig(DEFAULT_CONFIG);
    this.persistConfig();
    this.isCalibrating = false;
    this.bindingChannel = null;
    this.version++;
  }

  startBinding(channel: WheelChannel): void {
    if (this.bindingChannel === channel) {
      this.bindingChannel = null;
      this.version++;
      return;
    }
    this.isCalibrating = false;
    this.bindingChannel = channel;
    this.bindingBaselines = [...this.rawAxes];
    this.version++;
  }

  cancelBinding(): void {
    if (this.bindingChannel !== null) {
      this.bindingChannel = null;
      this.version++;
    }
  }

  toggleCalibrating(): void {
    this.bindingChannel = null;
    const cfg = this.getActiveConfig();

    if (!this.isCalibrating) {
      this.isCalibrating = true;
      this.calMin = {};
      this.calMax = {};
      for (const ch of WHEEL_CHANNELS) {
        const idx = cfg.channels[ch].axisIndex;
        if (idx !== null && idx < this.rawAxes.length) {
          this.calMin[ch] = this.rawAxes[idx];
          this.calMax[ch] = this.rawAxes[idx];
        }
      }
    } else {
      // Lock recorded physical travel where meaningful range was observed
      for (const ch of WHEEL_CHANNELS) {
        const mn = this.calMin[ch];
        const mx = this.calMax[ch];
        if (mn !== undefined && mx !== undefined && mx - mn > 0.15) {
          cfg.channels[ch].minRaw = mn;
          cfg.channels[ch].maxRaw = mx;
        }
      }
      this.isCalibrating = false;
      this.persistConfig();
    }
    this.version++;
  }

  private getActiveDeviceInfo(): GamepadDeviceInfo | null {
    if (this.simulationProfile === 'gamepad') {
      return {
        index: -1,
        id: SIM_GAMEPAD_ID,
        mapping: 'standard',
        axisCount: 4,
        buttonCount: 17,
        isSimulated: true,
      };
    }
    if (this.simulationProfile === 'wheel') {
      return {
        index: -2,
        id: SIM_WHEEL_ID,
        mapping: 'raw',
        axisCount: 4,
        buttonCount: 12,
        isSimulated: true,
      };
    }
    if (this.selectedDeviceIndex === null) return null;
    return this.devices.find((d) => d.index === this.selectedDeviceIndex) ?? null;
  }

  private scanDevices(): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) {
      this.devices = [];
      return;
    }
    const list = navigator.getGamepads();
    const detected: GamepadDeviceInfo[] = [];
    for (const pad of list) {
      if (!pad || !pad.connected) continue;
      detected.push({
        index: pad.index,
        id: pad.id || `Gamepad ${pad.index}`,
        mapping: pad.mapping === 'standard' ? 'standard' : 'raw',
        axisCount: pad.axes.length,
        buttonCount: pad.buttons.length,
        isSimulated: false,
      });
    }
    this.devices = detected;
    if (
      this.selectedDeviceIndex === null ||
      !detected.some((d) => d.index === this.selectedDeviceIndex)
    ) {
      this.selectedDeviceIndex = detected[0]?.index ?? null;
    }
  }

  private generateSimulatedFrame(now: number): {
    axes: number[];
    buttons: RawButtonState[];
    timestamp: number;
  } {
    const t = (now - this.simStartTime) / 1000;
    this.simFrameCount++;

    if (this.simulationProfile === 'gamepad') {
      // Left Stick: outer gate circularity sweep with ~6.5% elliptical error
      const theta = t * 1.55;
      const gateR =
        1.0 +
        0.095 * Math.cos(2 * theta - 0.35) -
        0.036 * Math.sin(4 * theta + 0.2) +
        0.02 * Math.cos(theta * 3);
      const lx = Math.cos(theta) * gateR;
      const ly = Math.sin(theta) * gateR;

      // Right Stick: subtle resting drift (~3.2% offset) + micro-jitter
      const jitterX = Math.sin(t * 21.3) * 0.0038 + Math.cos(t * 47.1) * 0.0022;
      const jitterY = Math.cos(t * 17.7) * 0.0036 + Math.sin(t * 39.4) * 0.002;
      const rx = 0.028 + jitterX;
      const ry = -0.016 + jitterY;

      const l2 = 0.5 + 0.5 * Math.sin(t * 1.8 - 0.7);
      const r2 = 0.5 + 0.5 * Math.sin(t * 1.45 + 1.1);

      const buttons: RawButtonState[] = Array.from({ length: 17 }, (_, i) => {
        if (i === 6) return { index: 6, pressed: l2 > 0.08, value: l2 };
        if (i === 7) return { index: 7, pressed: r2 > 0.08, value: r2 };
        const phase = (t * 1.6 + i * 0.55) % 4.0;
        const active = (i < 4 || i === 4 || i === 5) && phase < 0.38;
        return { index: i, pressed: active, value: active ? 1 : 0 };
      });

      return {
        axes: [lx, ly, rx, ry],
        buttons,
        timestamp: now,
      };
    }

    // Sim: Wheel & Pedals (900° weave + progressive pedals + deterministic brake spikes)
    const steer =
      0.52 * Math.sin(t * 0.95) +
      0.24 * Math.sin(t * 2.15 + 0.6) +
      0.08 * Math.cos(t * 0.42);
    const clampedSteer = Math.max(-1, Math.min(1, steer));

    // Throttle ramps 0..1 mapped to raw -1..+1
    const throttleNorm = Math.max(
      0,
      Math.min(1, 0.5 + 0.5 * Math.sin(t * 1.35 - 0.4) + 0.06 * Math.sin(t * 3.1)),
    );
    const throttleRaw = throttleNorm * 2 - 1;

    // Brake threshold curves + realistic single-frame dirty-pot spikes every ~1.5 s
    const brakeBase = Math.max(0, Math.sin(t * 1.35 + 2.45));
    let brakeNorm = Math.pow(brakeBase, 1.35) * 0.92;
    // Inject small micro-noise on brake
    brakeNorm += Math.sin(t * 53.0) * 0.0045;

    if (t - this.lastSimBrakeSpikeTime >= 1.45 && this.simFrameCount > 12) {
      this.lastSimBrakeSpikeTime = t;
      const spikeDir = brakeNorm > 0.72 ? -1 : 1;
      brakeNorm = Math.max(0, Math.min(1, brakeNorm + spikeDir * 0.19));
    }
    const brakeRaw = Math.max(-1, Math.min(1, brakeNorm * 2 - 1));

    // Clutch crisp shift pulse every ~2.8 s
    const clutchCycle = t % 2.8;
    const clutchNorm =
      clutchCycle < 0.22
        ? clutchCycle / 0.22
        : clutchCycle < 0.42
          ? 1
          : clutchCycle < 0.72
            ? Math.max(0, 1 - (clutchCycle - 0.42) / 0.3)
            : 0;
    const clutchRaw = clutchNorm * 2 - 1;

    const buttons: RawButtonState[] = Array.from({ length: 12 }, (_, i) => {
      const paddle =
        (i === 4 && clutchCycle > 0.22 && clutchCycle < 0.34) ||
        (i === 5 && clutchCycle > 1.5 && clutchCycle < 1.62);
      return { index: i, pressed: paddle, value: paddle ? 1 : 0 };
    });

    return {
      axes: [clampedSteer, throttleRaw, brakeRaw, clutchRaw],
      buttons,
      timestamp: now,
    };
  }

  private mapNormalizedPedal(raw: number, binding: ChannelBinding): number {
    const span = binding.maxRaw - binding.minRaw;
    let n = Math.abs(span) > 0.05 ? (raw - binding.minRaw) / span : (raw + 1) * 0.5;
    n = Math.max(0, Math.min(1, n));
    return binding.invert ? 1 - n : n;
  }

  private mapNormalizedSteering(raw: number, binding: ChannelBinding): number {
    const span = binding.maxRaw - binding.minRaw;
    let n = Math.abs(span) > 0.05 ? ((raw - binding.minRaw) / span) * 2 - 1 : raw;
    n = Math.max(-1, Math.min(1, n));
    return binding.invert ? -n : n;
  }

  private recordUpdateSample(now: number, padTimestamp: number, axes: number[], buttons: RawButtonState[]): void {
    // Fast change hash to catch browsers that freeze gamepad.timestamp
    let hash = 0;
    for (let i = 0; i < axes.length; i++) {
      hash += Math.round(axes[i] * 10000) * (i + 1.37);
    }
    for (let i = 0; i < buttons.length; i++) {
      hash += Math.round(buttons[i].value * 1000) * (i + 7.13);
    }

    const changed =
      padTimestamp > this.lastPadTimestamp ||
      Math.abs(hash - this.lastSampleHash) > 0.5;

    if (changed) {
      this.lastPadTimestamp = padTimestamp;
      this.lastSampleHash = hash;
      this.lastActiveSignalMs = now;
      this.updateTs[this.updateTsHead] = now;
      this.updateTsHead = (this.updateTsHead + 1) % UPDATE_TS_CAP;
      if (this.updateTsCount < UPDATE_TS_CAP) this.updateTsCount++;
    }
  }

  private computeEffectiveHz(now: number): number {
    if (this.updateTsCount < 2 || now - this.lastActiveSignalMs > 450) return 0;
    const cutoff = now - 1000;
    let count = 0;
    let oldest = now;
    let newest = 0;

    for (let i = 0; i < this.updateTsCount; i++) {
      const idx = (this.updateTsHead - 1 - i + UPDATE_TS_CAP) % UPDATE_TS_CAP;
      const t = this.updateTs[idx];
      if (t < cutoff) break;
      count++;
      if (t < oldest) oldest = t;
      if (t > newest) newest = t;
    }

    if (count < 2) return 0;
    const span = newest - oldest;
    if (span < 25) return 0;
    return Math.min(2000, ((count - 1) * 1000) / span);
  }

  private readonly tick = (now: number) => {
    this.rafId = null;
    if (!this.running || document.hidden) return;

    // Periodic fallback scan for devices that appear without firing gamepadconnected
    if (now - this.lastDeviceScanMs > 400) {
      this.lastDeviceScanMs = now;
      this.scanDevices();
    }

    let axes: number[] | null = null;
    let buttons: RawButtonState[] | null = null;
    let padTs = now;

    if (this.simulationProfile !== 'off') {
      const sim = this.generateSimulatedFrame(now);
      axes = sim.axes;
      buttons = sim.buttons;
      padTs = sim.timestamp;
    } else if (
      this.selectedDeviceIndex !== null &&
      typeof navigator !== 'undefined' &&
      navigator.getGamepads
    ) {
      const pad = navigator.getGamepads()[this.selectedDeviceIndex];
      if (pad && pad.connected) {
        axes = Array.from(pad.axes);
        buttons = pad.buttons.map((b, i) => ({
          index: i,
          pressed: b.pressed,
          value: b.value,
        }));
        padTs = pad.timestamp || now;
      }
    }

    if (axes && buttons) {
      this.rawAxes = axes;
      this.rawButtons = buttons;
      this.recordUpdateSample(now, padTs, axes, buttons);

      // Click-to-Bind auto-detection (locks axis with largest delta > 0.18)
      if (this.bindingChannel !== null) {
        let bestAxis = -1;
        let bestDelta = 0.18;
        for (let i = 0; i < axes.length; i++) {
          const base = this.bindingBaselines[i] ?? 0;
          const delta = Math.abs(axes[i] - base);
          if (delta > bestDelta) {
            bestDelta = delta;
            bestAxis = i;
          }
        }
        if (bestAxis >= 0) {
          this.setChannelAxis(this.bindingChannel, bestAxis);
          this.bindingChannel = null;
        }
      }

      // Calibration min/max recording
      const cfg = this.getActiveConfig();
      if (this.isCalibrating) {
        for (const ch of WHEEL_CHANNELS) {
          const idx = cfg.channels[ch].axisIndex;
          if (idx === null || idx >= axes.length) continue;
          const v = axes[idx];
          if (this.calMin[ch] === undefined || v < this.calMin[ch]!) {
            this.calMin[ch] = v;
          }
          if (this.calMax[ch] === undefined || v > this.calMax[ch]!) {
            this.calMax[ch] = v;
          }
        }
      }

      // Sticks
      this.leftStick.update(axes[0] ?? 0, axes[1] ?? 0);
      this.rightStick.update(axes[2] ?? 0, axes[3] ?? 0);

      // Analog triggers (standard mapping indices 6 & 7)
      this.l2Value = buttons[6]?.value ?? 0;
      this.r2Value = buttons[7]?.value ?? 0;
      this.l2Trace[this.triggerHead] = this.l2Value;
      this.r2Trace[this.triggerHead] = this.r2Value;
      this.triggerHead = (this.triggerHead + 1) % TRIGGER_TRACE_CAP;
      if (this.triggerCount < TRIGGER_TRACE_CAP) this.triggerCount++;

      // Wheel steering
      const sBind = cfg.channels.steering;
      this.steeringRaw =
        sBind.axisIndex !== null && sBind.axisIndex < axes.length
          ? axes[sBind.axisIndex]
          : 0;
      this.steeringNormalized =
        sBind.axisIndex !== null && sBind.axisIndex < axes.length
          ? this.mapNormalizedSteering(this.steeringRaw, sBind)
          : 0;

      // Pedals + Potentiometer Spike / Noise detection + Oscilloscope sampling
      const sampleScope = now - this.lastScopeSampleMs >= 14;
      if (sampleScope) {
        this.lastScopeSampleMs = now;
        const tBind = cfg.channels.throttle;
        const bBind = cfg.channels.brake;
        const cBind = cfg.channels.clutch;

        const tRaw =
          tBind.axisIndex !== null && tBind.axisIndex < axes.length
            ? axes[tBind.axisIndex]
            : tBind.minRaw;
        const bRaw =
          bBind.axisIndex !== null && bBind.axisIndex < axes.length
            ? axes[bBind.axisIndex]
            : bBind.minRaw;
        const cRaw =
          cBind.axisIndex !== null && cBind.axisIndex < axes.length
            ? axes[cBind.axisIndex]
            : cBind.minRaw;

        const tNorm =
          tBind.axisIndex !== null ? this.mapNormalizedPedal(tRaw, tBind) : 0;
        const bNorm =
          bBind.axisIndex !== null ? this.mapNormalizedPedal(bRaw, bBind) : 0;
        const cNorm =
          cBind.axisIndex !== null ? this.mapNormalizedPedal(cRaw, cBind) : 0;

        const tSpike = tBind.axisIndex !== null ? this.throttleTracker.push(tNorm, tRaw) : false;
        const bSpike = bBind.axisIndex !== null ? this.brakeTracker.push(bNorm, bRaw) : false;
        const cSpike = cBind.axisIndex !== null ? this.clutchTracker.push(cNorm, cRaw) : false;

        this.scopeThrottle[this.scopeHead] = tNorm;
        this.scopeBrake[this.scopeHead] = bNorm;
        this.scopeClutch[this.scopeHead] = cNorm;

        // Place spike marker on the peak frame (one slot behind if rebound detected)
        const spikeSlot =
          (this.scopeHead - (this.scopeCount >= 1 ? 1 : 0) + SCOPE_CAP) % SCOPE_CAP;
        this.scopeSpikeMask[this.scopeHead] = 0;
        if (tSpike) this.scopeSpikeMask[spikeSlot] |= 1;
        if (bSpike) this.scopeSpikeMask[spikeSlot] |= 2;
        if (cSpike) this.scopeSpikeMask[spikeSlot] |= 4;

        this.scopeHead = (this.scopeHead + 1) % SCOPE_CAP;
        if (this.scopeCount < SCOPE_CAP) this.scopeCount++;
      }

      this.version++;
    }

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  getTriggerCapacity(): number {
    return TRIGGER_TRACE_CAP;
  }

  getScopeCapacity(): number {
    return SCOPE_CAP;
  }

  getSnapshot(includeRawMatrix: boolean): GamepadSnapshot {
    const now = performance.now();
    const activeDevice = this.getActiveDeviceInfo();
    const cfg = this.getActiveConfig();

    const clutchTel: PedalTelemetry = {
      channel: 'clutch',
      label: 'Clutch',
      normalized: this.clutchTracker.normalized,
      raw: this.clutchTracker.raw,
      axisIndex: cfg.channels.clutch.axisIndex,
      invert: cfg.channels.clutch.invert,
      minRaw: cfg.channels.clutch.minRaw,
      maxRaw: cfg.channels.clutch.maxRaw,
      noiseFloorPct: this.clutchTracker.noiseFloorPct,
      spikeCount: this.clutchTracker.spikeCount,
    };

    const brakeTel: PedalTelemetry = {
      channel: 'brake',
      label: 'Brake',
      normalized: this.brakeTracker.normalized,
      raw: this.brakeTracker.raw,
      axisIndex: cfg.channels.brake.axisIndex,
      invert: cfg.channels.brake.invert,
      minRaw: cfg.channels.brake.minRaw,
      maxRaw: cfg.channels.brake.maxRaw,
      noiseFloorPct: this.brakeTracker.noiseFloorPct,
      spikeCount: this.brakeTracker.spikeCount,
    };

    const throttleTel: PedalTelemetry = {
      channel: 'throttle',
      label: 'Throttle',
      normalized: this.throttleTracker.normalized,
      raw: this.throttleTracker.raw,
      axisIndex: cfg.channels.throttle.axisIndex,
      invert: cfg.channels.throttle.invert,
      minRaw: cfg.channels.throttle.minRaw,
      maxRaw: cfg.channels.throttle.maxRaw,
      noiseFloorPct: this.throttleTracker.noiseFloorPct,
      spikeCount: this.throttleTracker.spikeCount,
    };

    const peakNoisePct = Math.max(
      clutchTel.noiseFloorPct,
      brakeTel.noiseFloorPct,
      throttleTel.noiseFloorPct,
    );
    const totalSpikes =
      clutchTel.spikeCount + brakeTel.spikeCount + throttleTel.spikeCount;

    const signalHealth: SignalHealth =
      totalSpikes > 0 ? 'Spiking' : peakNoisePct > 0.8 ? 'Noisy' : 'Clean';

    return {
      devices: [...this.devices],
      selectedDeviceIndex: this.selectedDeviceIndex,
      activeDevice,
      simulationProfile: this.simulationProfile,
      effectiveHz: this.computeEffectiveHz(now),
      hasActiveSignal: activeDevice !== null,
      axisCount: activeDevice?.axisCount ?? this.rawAxes.length,
      buttonCount: activeDevice?.buttonCount ?? this.rawButtons.length,
      leftStick: this.leftStick.getStats(),
      rightStick: this.rightStick.getStats(),
      l2Value: this.l2Value,
      r2Value: this.r2Value,
      steeringLockDeg: cfg.steeringLockDeg,
      steeringNormalized: this.steeringNormalized,
      steeringAngleDeg: this.steeringNormalized * (cfg.steeringLockDeg / 2),
      steeringRaw: this.steeringRaw,
      steeringBinding: { ...cfg.channels.steering },
      pedals: {
        clutch: clutchTel,
        brake: brakeTel,
        throttle: throttleTel,
      },
      peakNoisePct,
      totalSpikes,
      signalHealth,
      bindingChannel: this.bindingChannel,
      isCalibrating: this.isCalibrating,
      rawButtons: includeRawMatrix ? this.rawButtons.map((b) => ({ ...b })) : [],
      rawAxes: includeRawMatrix ? [...this.rawAxes] : [],
    };
  }

  getExportSnapshot(
    mode: GamepadLabMode,
  ): GamepadControllerExportSnapshot | GamepadWheelExportSnapshot {
    const snap = this.getSnapshot(false);
    const deviceName = snap.activeDevice?.id ?? 'Disconnected Device';
    const isSimulated = snap.simulationProfile !== 'off';
    const mapping: 'standard' | 'raw' | 'none' = snap.activeDevice
      ? snap.activeDevice.mapping
      : 'none';

    if (mode === 'controller') {
      return {
        kind: 'gamepad-controller',
        capturedAt: new Date().toISOString(),
        deviceName,
        isSimulated,
        mapping,
        effectiveHz: snap.effectiveHz,
        leftStick: {
          avgErrorPct: snap.leftStick.avgCircularityErrorPct,
          sampledSectors: snap.leftStick.sampledSectors,
          restOffsetPct: snap.leftStick.restOffsetPct,
          deadzonePct: snap.leftStick.deadzonePct,
          sectorMax: Array.from(this.leftStick.sectorMax),
          sectorSampled: Array.from(this.leftStick.sectorSampled),
        },
        rightStick: {
          avgErrorPct: snap.rightStick.avgCircularityErrorPct,
          sampledSectors: snap.rightStick.sampledSectors,
          restOffsetPct: snap.rightStick.restOffsetPct,
          deadzonePct: snap.rightStick.deadzonePct,
          sectorMax: Array.from(this.rightStick.sectorMax),
          sectorSampled: Array.from(this.rightStick.sectorSampled),
        },
      };
    }

    const throttle: number[] = [];
    const brake: number[] = [];
    const clutch: number[] = [];
    const spikes: number[] = [];
    for (let i = 0; i < this.scopeCount; i++) {
      const idx = (this.scopeHead - this.scopeCount + i + SCOPE_CAP) % SCOPE_CAP;
      throttle.push(this.scopeThrottle[idx]);
      brake.push(this.scopeBrake[idx]);
      clutch.push(this.scopeClutch[idx]);
      spikes.push(this.scopeSpikeMask[idx]);
    }

    return {
      kind: 'gamepad-wheel',
      capturedAt: new Date().toISOString(),
      deviceName,
      isSimulated,
      mapping,
      steeringLockDeg: snap.steeringLockDeg,
      steeringAngleDeg: snap.steeringAngleDeg,
      effectiveHz: snap.effectiveHz,
      signalHealth: snap.signalHealth,
      peakNoisePct: snap.peakNoisePct,
      totalSpikes: snap.totalSpikes,
      brakeSpikes: snap.pedals.brake.spikeCount,
      scopeThrottle: throttle,
      scopeBrake: brake,
      scopeClutch: clutch,
      scopeSpikeMask: spikes,
    };
  }

  resetTelemetry(): void {
    this.leftStick.reset();
    this.rightStick.reset();

    this.l2Trace.fill(0);
    this.r2Trace.fill(0);
    this.triggerHead = 0;
    this.triggerCount = 0;

    this.scopeThrottle.fill(0);
    this.scopeBrake.fill(0);
    this.scopeClutch.fill(0);
    this.scopeSpikeMask.fill(0);
    this.scopeHead = 0;
    this.scopeCount = 0;
    this.lastScopeSampleMs = 0;

    this.clutchTracker.reset();
    this.brakeTracker.reset();
    this.throttleTracker.reset();

    this.updateTs.fill(0);
    this.updateTsHead = 0;
    this.updateTsCount = 0;
    this.lastPadTimestamp = -1;
    this.lastActiveSignalMs = 0;
    this.lastSimBrakeSpikeTime = -10;

    this.version++;
  }
}
