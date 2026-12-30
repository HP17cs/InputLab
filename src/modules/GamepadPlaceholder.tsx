import { useEffect, useState } from 'react';
import {
  CircleDot,
  Compass,
  Gauge,
  Gamepad2,
  SlidersHorizontal,
} from 'lucide-react';

interface DetectedGamepad {
  index: number;
  id: string;
  axes: number;
  buttons: number;
}

const PLANNED_MODULES = [
  {
    icon: CircleDot,
    title: 'Analog Stick Circularity',
    description:
      'Radial sweep capture plotting raw XY trajectories against an ideal unit circle with average & peak radial error percentage.',
  },
  {
    icon: Compass,
    title: 'Deadzone & Drift Telemetry',
    description:
      'Resting noise-floor histogram and center-return variance analyzer for Hall-effect, TMR, and potentiometer sticks.',
  },
  {
    icon: Gauge,
    title: 'Sim-Racing Wheel & Pedals',
    description:
      'Steer-angle linearity plots, load-cell brake modulation curves, and throttle/clutch deadband calibration.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Axis Resolution Probe',
    description:
      'Estimates effective bit depth (8-bit to 16-bit) by measuring minimum non-zero delta quantization across each axis.',
  },
] as const;

export function GamepadPlaceholder() {
  const [gamepads, setGamepads] = useState<DetectedGamepad[]>([]);

  useEffect(() => {
    const scan = () => {
      if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
      const list = navigator.getGamepads();
      const detected: DetectedGamepad[] = [];
      for (const pad of list) {
        if (!pad) continue;
        detected.push({
          index: pad.index,
          id: pad.id,
          axes: pad.axes.length,
          buttons: pad.buttons.length,
        });
      }
      setGamepads(detected);
    };

    scan();
    window.addEventListener('gamepadconnected', scan);
    window.addEventListener('gamepaddisconnected', scan);
    return () => {
      window.removeEventListener('gamepadconnected', scan);
      window.removeEventListener('gamepaddisconnected', scan);
    };
  }, []);

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-[#1E2530] bg-[#11151C] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-slate-100">
                  Gamepad &amp; Sim-Racing Wheel Lab
                </h1>
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  Phase 2 Planned
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
                Dedicated Web Gamepad API diagnostics suite for controllers, arcade
                sticks, direct-drive wheelbases, and load-cell pedal sets. Passive device
                detection is already active below.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] ${
              gamepads.length > 0
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-[#1E2530] bg-[#090B0E] text-slate-400'
            }`}
          >
            <i
              className={`h-2 w-2 rounded-full ${
                gamepads.length > 0 ? 'bg-emerald-400' : 'bg-slate-600'
              }`}
            />
            {gamepads.length > 0
              ? `${gamepads.length} Device${gamepads.length > 1 ? 's' : ''} Detected`
              : 'No Controller Connected'}
          </span>
        </div>

        <div className="mt-5 rounded-md border border-[#1E2530] bg-[#0C1016] p-4">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Connected HID / Gamepad Slots
          </div>
          {gamepads.length === 0 ? (
            <p className="mt-2 font-mono text-xs text-slate-500">
              Plug in a USB/Bluetooth controller or wheel and press any button so the
              browser exposes it to <code className="text-slate-400">navigator.getGamepads()</code>.
            </p>
          ) : (
            <ul className="mt-2.5 divide-y divide-[#1E2530]">
              {gamepads.map((pad) => (
                <li
                  key={pad.index}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 font-mono text-xs"
                >
                  <span className="text-slate-200">
                    <span className="mr-2 text-cyan-400">#{pad.index}</span>
                    {pad.id}
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {pad.axes} axes · {pad.buttons} buttons
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PLANNED_MODULES.map((mod) => {
          const Icon = mod.icon;
          return (
            <div
              key={mod.title}
              className="rounded-lg border border-[#1E2530] bg-[#11151C] p-4"
            >
              <div className="flex items-center gap-2 text-slate-200">
                <Icon className="h-4 w-4 text-cyan-400/80" />
                <h2 className="text-xs font-semibold uppercase tracking-wider">
                  {mod.title}
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {mod.description}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
