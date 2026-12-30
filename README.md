# InputLab

**100% client-side, zero-backend browser diagnostics and telemetry suite for gaming peripherals.**

[**Launch Live App →**](https://hp17cs.github.io/InputLab/)

![React 19](https://img.shields.io/badge/React-19-18181B?style=flat-square&logo=react&logoColor=FF5500)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-18181B?style=flat-square&logo=typescript&logoColor=FF5500)
![Vite](https://img.shields.io/badge/Vite-6-18181B?style=flat-square&logo=vite&logoColor=FF5500)
![License: MIT](https://img.shields.io/badge/License-MIT-FF5500?style=flat-square)

InputLab benchmarks gaming mice (up to 8,000 Hz), mechanical keyboards, controllers, and sim-racing wheels/pedals directly in your browser—styled as a matte-carbon hardware diagnostic instrument with Signal Orange (`#FF5500`) accents, zero telemetry upload, zero DOM-to-image screenshot libraries, and full honesty around browser timing limits.

![InputLab Workbench](./docs/workbench.png)

---

## Features

### 1. Mouse Lab
- **Unthrottled Capture Engine:** Prefers `pointerrawupdate` on Chromium browsers and automatically falls back to `pointermove` + `getCoalescedEvents()`, with a live status LED and empirical timer-resolution readout.
- **Pointer Lock Sweep Arena:** Click the calibrated dot-grid arena or press `Space` (`Esc` to exit) for continuous circular sweeps at >1,000 Hz without hitting screen edges, rendering a crisp tapered `#FF5500` vector trace and white reticle dot.
- **Real-Time Telemetry & Charts:** Live / Peak / Average Hz (with `>100 ms` idle gap filtering), Mean Interval, Jitter `σ`, P99 Interval, auto-scaling `125–8000 Hz` polling timeline, and crisp interval distribution histogram.
- **5-Button Switch Chatter Bench:** Tracks `LMB`, `RMB`, `MMB`, `M4`, and `M5` hold durations and inter-click gaps with a configurable hairline chatter threshold slider (`15–100 ms`, default `45 ms`) and dense last-10 click event table.

### 2. Keyboard Lab
- **Sculpted 87-Key ANSI TKL Matrix:** Direct-DOM keycap updates (`data-held` / `data-tested` / `data-socd`) bypassing React reconciliation per keystroke, tracking live held keys, true **Max NKRO**, and dead-switch coverage with physical keycap depression.
- **Shortcut Guard:** Captures browser-hijack keys (`Tab`, `Space`, `Alt`, `F1–F12`, arrow keys, etc.) while preserving `Alt+R` reset and modal/form typing.
- **Rapid Trigger & Tap Bench:** Measures `keydown` → `keyup` hold durations across the last 30 taps with shortest-tap PB tracking and a **Scan Interval Quantization Estimator**.
- **SOCD / Counter-Strafe Analyzer:** Configurable key pair (`A/D`, `W/S`, `←/→`, or custom click-to-rebind) with zero-centered divergence bars plotting overlap (`+ms`), gap (`−ms`), and clean `<10 ms` transitions plus consistency score.

### 3. Gamepad & Sim-Rig Lab
- **Controller Mode:**
  - **72-Sector Dual-Stick Circularity Scopes:** Polar scopes with degree ticks (`0° / 90° / 180° / 270°`), outer-gate radial error (`mean(|r - 1.0|) * 100`), sector coverage (`X/72`), overshoot/undershoot, and 200-point center-return drift scatter.
  - **Virtual Deadzone Preview:** Adjustable `0–25%` deadzone ring per stick with live center/active status.
  - **Analog Triggers & Raw Input Pinout:** `L2`/`R2` horizontal linearity bars + 3-second traces and collapsible `B0..BN` / `AX 0..N` pinout grid.
- **Wheel & Pedals Mode:**
  - **Steering Gauge:** Configurable rotation lock (`270°` to `1080°`, default `900°`) with matte dial, `#FF5500` sweep arc, `#22C55E` `0°` TDC notch, and centered degree readout.
  - **Auto-Bind, Invert & Calibrate Travel:** Click-to-bind axis auto-detection (`|Δ| > 0.18`), manual dropdowns, per-channel axis inversion, min/max physical travel capture, and `localStorage` persistence keyed by device ID.
  - **3-Channel Potentiometer Oscilloscope:** Tick-marked vertical meters for `CLUTCH`, `BRAKE`, and `THROTTLE` paired with a 60 fps scrolling waveform, rebound-spike detection (`>4%` transient reversal) with top-edge tick markers, steady-state noise-floor %, and `Clean` / `Noisy` / `Spiking` health status.
- **Built-In Simulated Signal Generator:** Test every analyzer without plugging in hardware using deterministic `Sim: Gamepad` and `Sim: Wheel & Pedals` profiles (marked with a crisp amber `[SIMULATED]` indicator and top hairline).

### 4. Shareable PNG Benchmark Cards
- Zero-dependency pure-Canvas exporter rendering crisp **`1200×630` (`2×` HiDPI / `2400×1260`)** matte-carbon telemetry reports directly from frozen engine snapshots for all four views.
- Editable device label (persisted per tab in `localStorage` for Mouse/Keyboard, pre-filled with hardware ID for Gamepad/Wheel).
- One-click **`Download PNG`** and **`Copy Image`** (with graceful permission/API fallback).

![InputLab Benchmark Card](./docs/benchmark-card.png)

---

## Architecture & Browser Timing Honesty

- **Zero-React-Per-Event Pipeline:** High-frequency pointer, keyboard, and gamepad events write exclusively into pre-allocated typed-array ring buffers (`Float64Array`, `Float32Array`, `Uint8Array`) inside standalone TypeScript engine classes (`src/engines/`).
- **Decoupled Rendering:** Visualizations render directly onto `devicePixelRatio`-scaled, `absolute inset-0` `<canvas>` elements inside `requestAnimationFrame` loops that automatically pause when hidden or off-screen (`visibilitychange` and `contentvisibilityautostatechange`). Summary KPIs sync to React UI at ~18 Hz.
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

Released under the [MIT License](./LICENSE). Copyright (c) 2026 HP17cs.
