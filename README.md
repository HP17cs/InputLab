# InputLab

**100% client-side, zero-backend browser diagnostics and telemetry suite for gaming peripherals.**

![React 19](https://img.shields.io/badge/React-19-22D3EE?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)

InputLab benchmarks gaming mice (up to 8,000 Hz), mechanical keyboards, controllers, and sim-racing wheels/pedals directly in your browser—with zero telemetry upload, zero dependencies on DOM-to-image screenshot libraries, and full transparency around browser timing limits.

---

## Features

### 1. Mouse Lab
- **Unthrottled Capture Engine:** Prefers `pointerrawupdate` on Chromium browsers and automatically falls back to `pointermove` + `getCoalescedEvents()`, showing a transparent Capture Mode and empirical timer-resolution badge.
- **Pointer Lock Sweep Arena:** Click the arena or press `Space` (`Esc` to exit) for continuous circular sweeps at >1,000 Hz without hitting screen edges, complete with a fade-out vector trail.
- **Real-Time Telemetry & Charts:** Live / Peak / Average Hz (with `>100 ms` idle gap filtering), Mean Interval, Jitter Std Dev, P99 Interval, auto-scaling `125–8000 Hz` polling timeline, and interval distribution histogram.
- **5-Button Switch Chatter & Double-Click Tester:** Tracks `LMB`, `RMB`, `MMB`, `Side 4`, and `Side 5` hold durations and inter-click gaps with a configurable chatter threshold (`15–100 ms`, default `45 ms`) and last-10 click event log.

### 2. Keyboard Lab
- **87-Key ANSI TKL Visualizer:** Direct-DOM keycap updates (`data-held` / `data-tested` / `data-socd`) bypassing React reconciliation per keystroke, tracking live held keys, true **Max NKRO**, and dead-switch coverage.
- **Shortcut Guard:** Captures browser-hijack keys (`Tab`, `Space`, `Alt`, `F1–F12`, arrow keys, etc.) while preserving `Alt+R` reset and form/modal input.
- **Rapid Trigger & Shortest-Tap Bench:** Measures `keydown` → `keyup` hold durations across the last 30 taps with shortest-tap PB tracking and a **Scan Interval Quantization Estimator**.
- **Counter-Strafe / SOCD Overlap Analyzer:** Configurable key pair (`A / D`, `W / S`, `← / →`, or custom click-to-rebind) plotting exact overlap (`+ms`), gap (`−ms`), and clean `<10 ms` transitions with a consistency score.

### 3. Gamepad & Sim-Rig Lab
- **Controller Mode:**
  - **72-Sector Dual-Stick Circularity Analyzer:** Computes outer-gate radial error (`mean(|r - 1.0|) * 100`), sector coverage (`X/72`), overshoot/undershoot, and 200-point center-return drift scatter.
  - **Virtual Deadzone Preview:** Adjustable `0–25%` deadzone ring per stick with live rest-offset status.
  - **Analog Triggers & Raw Input Matrix:** `L2`/`R2` fill bars + 3-second linearity traces and collapsible `B0..BN` / `Axis 0..N` matrix.
- **Wheel & Pedals Mode:**
  - **Steering Angle Gauge:** Configurable rotation lock (`270°` to `1080°`, default `900°`) with live degree readout and lock-to-lock arc fill.
  - **Auto-Bind, Invert & Calibrate Travel:** Click-to-bind axis auto-detection (`|Δ| > 0.18`), manual dropdowns, per-channel axis inversion, min/max physical travel capture, and `localStorage` persistence keyed by device ID.
  - **3-Channel Pedal Oscilloscope & Spike Detector:** 60 fps scrolling waveforms for Clutch, Brake, and Throttle with rebound-spike detection (`>4%` transient reversal), noise-floor %, and `Clean` / `Noisy` / `Spiking` health status.
- **Built-In Simulated Signal Generator:** Test every analyzer without plugging in hardware using deterministic `Sim: Gamepad` and `Sim: Wheel & Pedals` profiles (clearly badged `SIMULATED SIGNAL`).

### 4. Shareable PNG Benchmark Cards
- Zero-dependency pure-Canvas exporter rendering crisp **`1200×630` (`2x` HiDPI / `2400×1260`)** dark telemetry cards directly from frozen engine snapshots for all four views.
- Editable device label (persisted per tab in `localStorage` for Mouse/Keyboard, pre-filled with hardware ID for Gamepad/Wheel).
- One-click **`Download PNG`** and **`Copy Image`** (with graceful permission/API fallback).

---

## Architecture & Browser Timing Honesty

- **Zero-React-Per-Event Pipeline:** High-frequency pointer, keyboard, and gamepad events write exclusively into pre-allocated typed-array ring buffers (`Float64Array`, `Float32Array`, `Uint8Array`) inside standalone TypeScript engine classes (`src/engines/`).
- **Decoupled Rendering:** Visualizations render directly onto `devicePixelRatio`-scaled `<canvas>` elements inside `requestAnimationFrame` loops that automatically pause when hidden or off-screen (`visibilitychange` and `contentvisibilityautostatechange`). Summary KPIs sync to React UI at ~18 Hz.
- **Timing Honesty:** Without cross-origin isolation (`COOP`/`COEP`) headers, browsers intentionally clamp `performance.now()` to ~`0.10 ms` to mitigate timing side-channels. InputLab probes and displays actual clock granularity and uses a 250 ms sliding window plus burst de-quantization so 2,000–8,000 Hz average polling rates remain accurate.

---

## Local Development

```bash
npm install
npm run dev      # Start Vite dev server at http://localhost:5173
npm run build    # Type-check and build production bundle to ./dist
npm run preview  # Preview the built static site locally
```

## Deploy to GitHub Pages

1. Push this repository to GitHub (`main` or `master`).
2. Open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included `.github/workflows/deploy.yml` automatically runs `npm ci`, `npx tsc --noEmit`, and `npm run build` (with `base: './'` for subpath hosting) and publishes `./dist` to GitHub Pages.

---

## License

Released under the [MIT License](./LICENSE).
