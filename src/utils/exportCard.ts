import type {
  ExportSnapshot,
  GamepadControllerExportSnapshot,
  GamepadWheelExportSnapshot,
  KeyboardExportSnapshot,
  MouseExportSnapshot,
  StickExportData,
} from '../engines/exportTypes';

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
const CARD_SCALE = 2; // 2400×1260 backing store for crisp HiDPI exports

const BG_OBSIDIAN = '#090B0E';
const SURFACE = '#11151C';
const SURFACE_PLOT = '#0B0E14';
const BORDER = '#1E2530';
const CYAN = '#22D3EE';
const EMERALD = '#10B981';
const AMBER = '#F59E0B';
const ROSE = '#F43F5E';
const TEXT_PRIMARY = '#F1F5F9';
const TEXT_MUTED = '#94A3B8';
const TEXT_DIM = '#64748B';

const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const FONT_SANS = '"Inter", system-ui, -apple-system, sans-serif';

interface CardKpi {
  label: string;
  value: string;
  unit?: string;
  accent: string;
  sub?: string;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function formatDateStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())} UTC`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  height: number,
  fg: string,
  bg: string,
  stroke: string,
  font = `600 11px ${FONT_MONO}`,
): number {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const pw = tw + 20;
  drawRoundedRect(ctx, x, y, pw, height, 6);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 10, y + height / 2 + 0.5);
  ctx.restore();
  return pw;
}

function drawPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  rightCaption?: string,
  titleAccent = CYAN,
): { px: number; py: number; pw: number; ph: number } {
  drawRoundedRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = SURFACE;
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header divider
  ctx.strokeStyle = BORDER;
  ctx.beginPath();
  ctx.moveTo(x, y + 36);
  ctx.lineTo(x + w, y + 36);
  ctx.stroke();

  // Dot + Title
  ctx.fillStyle = titleAccent;
  ctx.beginPath();
  ctx.arc(x + 16, y + 18, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), x + 28, y + 18.5);

  if (rightCaption) {
    ctx.fillStyle = TEXT_DIM;
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(rightCaption, x + w - 16, y + 18.5);
  }

  // Plot region
  const pad = 12;
  const px = x + pad;
  const py = y + 36 + pad;
  const pw = w - pad * 2;
  const ph = h - 36 - pad * 2;
  drawRoundedRect(ctx, px, py, pw, ph, 6);
  ctx.fillStyle = SURFACE_PLOT;
  ctx.fill();
  ctx.strokeStyle = 'rgba(30, 37, 48, 0.75)';
  ctx.lineWidth = 1;
  ctx.stroke();

  return { px, py, pw, ph };
}

function drawKpiRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kpis: CardKpi[],
): void {
  const gap = 14;
  const cardW = (w - gap * (kpis.length - 1)) / kpis.length;
  for (let i = 0; i < kpis.length; i++) {
    const k = kpis[i];
    const cx = x + i * (cardW + gap);

    drawRoundedRect(ctx, cx, y, cardW, h, 8);
    ctx.fillStyle = SURFACE;
    ctx.fill();
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Left accent bar
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx, y, 3, h, [8, 0, 0, 8]);
    ctx.fillStyle = k.accent;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `600 10px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(k.label.toUpperCase(), cx + 15, y + 15);

    ctx.fillStyle = k.accent === TEXT_MUTED ? TEXT_PRIMARY : k.accent;
    ctx.font = `700 28px ${FONT_MONO}`;
    ctx.textBaseline = 'alphabetic';
    const valStr = k.value;
    ctx.fillText(valStr, cx + 15, y + 66);

    if (k.unit) {
      const vw = ctx.measureText(valStr).width;
      ctx.fillStyle = TEXT_DIM;
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.fillText(k.unit, cx + 15 + vw + 5, y + 65);
    }

    if (k.sub) {
      ctx.fillStyle = TEXT_DIM;
      ctx.font = `500 10px ${FONT_MONO}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(truncateText(ctx, k.sub, cardW - 26), cx + 15, y + h - 12);
    }
  }
}

function getModuleMeta(snapshot: ExportSnapshot): {
  pill: string;
  pillFg: string;
  pillBg: string;
  pillStroke: string;
  envNote: string;
  isSimulated: boolean;
} {
  switch (snapshot.kind) {
    case 'mouse':
      return {
        pill: 'MOUSE TELEMETRY',
        pillFg: CYAN,
        pillBg: 'rgba(34, 211, 238, 0.12)',
        pillStroke: 'rgba(34, 211, 238, 0.4)',
        envNote: `${
          snapshot.captureMode === 'raw' ? 'pointerrawupdate' : 'getCoalescedEvents'
        } • Timer ${snapshot.timerLabel}`,
        isSimulated: false,
      };
    case 'keyboard':
      return {
        pill: 'KEYBOARD TIMING',
        pillFg: EMERALD,
        pillBg: 'rgba(16, 185, 129, 0.12)',
        pillStroke: 'rgba(16, 185, 129, 0.4)',
        envNote: 'KeyboardEvent High-Res Timestamps',
        isSimulated: false,
      };
    case 'gamepad-controller':
      return {
        pill: 'CONTROLLER CIRCULARITY',
        pillFg: CYAN,
        pillBg: 'rgba(34, 211, 238, 0.12)',
        pillStroke: 'rgba(34, 211, 238, 0.4)',
        envNote: snapshot.isSimulated
          ? 'Simulated Signal Generator • Web Gamepad Profile'
          : `Web Gamepad API • ${snapshot.mapping === 'standard' ? 'Standard' : 'Raw HID'} Mapping`,
        isSimulated: snapshot.isSimulated,
      };
    case 'gamepad-wheel':
      return {
        pill: 'SIM-RIG WHEEL & PEDALS',
        pillFg: AMBER,
        pillBg: 'rgba(245, 158, 11, 0.12)',
        pillStroke: 'rgba(245, 158, 11, 0.4)',
        envNote: snapshot.isSimulated
          ? 'Simulated Signal Generator • 900° Telemetry Profile'
          : `Web Gamepad API • ${snapshot.steeringLockDeg}° Lock`,
        isSimulated: snapshot.isSimulated,
      };
  }
}

function drawMouseVisuals(
  ctx: CanvasRenderingContext2D,
  snap: MouseExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const gap = 16;
  const panelW = (w - gap) / 2;

  // Left: Polling Timeline
  const left = drawPanel(
    ctx,
    x,
    y,
    panelW,
    h,
    'Polling Rate Timeline',
    snap.captureMode === 'raw' ? 'Raw Unthrottled' : 'Coalesced Fallback',
    CYAN,
  );
  drawMiniPollingTimeline(ctx, snap.timelineHz, left.px, left.py, left.pw, left.ph);

  // Right: Interval Distribution Histogram
  const right = drawPanel(
    ctx,
    x + panelW + gap,
    y,
    panelW,
    h,
    'Interval Distribution Histogram',
    `${snap.sampleCount} active samples`,
    EMERALD,
  );
  drawMiniHistogram(ctx, snap, right.px, right.py, right.pw, right.ph);
}

function drawMiniPollingTimeline(
  ctx: CanvasRenderingContext2D,
  series: number[],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const padL = 44;
  const padR = 14;
  const padT = 18;
  const padB = 22;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  let maxHz = 0;
  for (const v of series) {
    if (v > maxHz) maxHz = v;
  }
  const scaleMax =
    maxHz <= 200
      ? 250
      : maxHz <= 550
        ? 600
        : maxHz <= 1150
          ? 1200
          : maxHz <= 2200
            ? 2400
            : maxHz <= 4400
              ? 4600
              : 8800;

  const steps = [8000, 4000, 2000, 1000, 500, 125].filter((s) => s <= scaleMax * 0.98);
  ctx.font = `500 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  let lastLabelY = Number.NEGATIVE_INFINITY;
  for (const hz of steps) {
    const gy = bottomY - (hz / scaleMax) * ph;
    ctx.strokeStyle = 'rgba(30, 37, 48, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();

    if (gy - lastLabelY >= 16 && bottomY - gy >= 15) {
      ctx.fillStyle = TEXT_DIM;
      ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x + padL - 8, gy);
      lastLabelY = gy;
    }
  }

  ctx.strokeStyle = BORDER;
  ctx.beginPath();
  ctx.moveTo(x + padL, bottomY);
  ctx.lineTo(x + w - padR, bottomY);
  ctx.stroke();
  ctx.fillStyle = TEXT_DIM;
  ctx.fillText('0', x + padL - 8, bottomY);

  if (series.length < 2) {
    ctx.fillStyle = TEXT_DIM;
    ctx.textAlign = 'center';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText('No polling timeline samples captured', x + padL + pw / 2, y + padT + ph / 2);
    return;
  }

  const stepX = pw / (series.length - 1);
  ctx.beginPath();
  const line = new Path2D();
  for (let i = 0; i < series.length; i++) {
    const px = x + padL + i * stepX;
    const py = bottomY - (Math.min(scaleMax, Math.max(0, series[i])) / scaleMax) * ph;
    if (i === 0) {
      ctx.moveTo(px, py);
      line.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
      line.lineTo(px, py);
    }
  }
  ctx.lineTo(x + w - padR, bottomY);
  ctx.lineTo(x + padL, bottomY);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, y + padT, 0, bottomY);
  grad.addColorStop(0, 'rgba(34, 211, 238, 0.30)');
  grad.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke(line);
}

function drawMiniHistogram(
  ctx: CanvasRenderingContext2D,
  snap: MouseExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const hist = snap.histogram;
  const padL = 18;
  const padR = 18;
  const padT = 22;
  const padB = 28;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  ctx.strokeStyle = 'rgba(30, 37, 48, 0.7)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const gy = y + padT + (ph * g) / 3;
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();
  }

  if (hist.sampleCount === 0) {
    ctx.fillStyle = TEXT_DIM;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText('No interval samples captured', x + padL + pw / 2, y + padT + ph / 2);
    return;
  }

  const count = hist.bins.length;
  const slotW = pw / count;
  const barGap = 2.5;
  const barW = Math.max(2, slotW - barGap);
  const binSpanMs = (hist.maxMs - hist.minMs) / count;

  for (let i = 0; i < count; i++) {
    const c = hist.bins[i];
    if (c === 0) continue;
    const center = hist.minMs + (i + 0.5) * binSpanMs;
    const bh = Math.max(3, (c / hist.maxBinCount) * (ph - 4));
    const bx = x + padL + i * slotW + barGap / 2;
    const by = bottomY - bh;

    const isOutlier =
      hist.meanMs > 0 &&
      (center > hist.meanMs * 2.1 ||
        (hist.stdDevMs > 0.05 && center > hist.meanMs + hist.stdDevMs * 3));
    const isJitter =
      hist.meanMs > 0 &&
      !isOutlier &&
      (center > hist.meanMs * 1.4 ||
        (hist.stdDevMs > 0.05 && Math.abs(center - hist.meanMs) > hist.stdDevMs * 1.6));

    if (isOutlier) ctx.fillStyle = ROSE;
    else if (isJitter) ctx.fillStyle = AMBER;
    else if (Math.abs(center - hist.meanMs) <= binSpanMs * 1.1) ctx.fillStyle = EMERALD;
    else ctx.fillStyle = 'rgba(34, 211, 238, 0.78)';
    ctx.fillRect(bx, by, barW, bh);
  }

  // Mean marker
  if (hist.meanMs >= hist.minMs && hist.meanMs <= hist.maxMs) {
    const mx =
      x + padL + ((hist.meanMs - hist.minMs) / (hist.maxMs - hist.minMs)) * pw;
    ctx.save();
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, y + padT);
    ctx.lineTo(mx, bottomY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = EMERALD;
    ctx.font = `600 10px ${FONT_MONO}`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = mx > x + w * 0.7 ? 'right' : 'left';
    ctx.fillText(
      `μ ${hist.meanMs.toFixed(2)} ms`,
      mx > x + w * 0.7 ? mx - 5 : mx + 5,
      y + padT - 4,
    );
  }

  // X ticks
  ctx.fillStyle = TEXT_DIM;
  ctx.font = `500 10px ${FONT_MONO}`;
  ctx.textBaseline = 'bottom';
  for (let t = 0; t <= 4; t++) {
    const val = hist.minMs + ((hist.maxMs - hist.minMs) * t) / 4;
    const tx = x + padL + (pw * t) / 4;
    ctx.textAlign = t === 0 ? 'left' : t === 4 ? 'right' : 'center';
    ctx.fillText(`${val.toFixed(hist.maxMs < 2 ? 2 : 1)}ms`, tx, y + h - 6);
  }
}

function drawKeyboardVisuals(
  ctx: CanvasRenderingContext2D,
  snap: KeyboardExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const gap = 16;
  const panelW = (w - gap) / 2;

  // Left: Recent Tap Bar Strip
  const left = drawPanel(
    ctx,
    x,
    y,
    panelW,
    h,
    'Recent Tap Durations (Last 30)',
    `${snap.totalTaps} total taps`,
    CYAN,
  );
  drawMiniTapStrip(ctx, snap, left.px, left.py, left.pw, left.ph);

  // Right: SOCD / Counter-Strafe Strip
  const right = drawPanel(
    ctx,
    x + panelW + gap,
    y,
    panelW,
    h,
    `SOCD / Counter-Strafe (${snap.pairALabel} ↔ ${snap.pairBLabel})`,
    snap.socdConsistencyScore !== null ? `Score ${snap.socdConsistencyScore}%` : 'Last 12',
    AMBER,
  );
  drawMiniSocdStrip(ctx, snap, right.px, right.py, right.pw, right.ph);
}

function drawMiniTapStrip(
  ctx: CanvasRenderingContext2D,
  snap: KeyboardExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const padL = 42;
  const padR = 14;
  const padT = 22;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  if (snap.taps.length === 0) {
    ctx.fillStyle = TEXT_DIM;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText('No key taps recorded yet', x + w / 2, y + h / 2);
    return;
  }

  const maxTap = Math.max(80, ...snap.taps.map((t) => t.durationMs));
  const scaleMax = Math.min(400, Math.max(60, Math.ceil(maxTap / 20) * 20));

  ctx.font = `500 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let g = 0; g <= 3; g++) {
    const val = (scaleMax * g) / 3;
    const gy = bottomY - (val / scaleMax) * ph;
    ctx.strokeStyle = g === 0 ? BORDER : 'rgba(30, 37, 48, 0.7)';
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`${Math.round(val)}`, x + padL - 8, gy);
  }

  const slots = 30;
  const slotW = pw / slots;
  const barW = Math.max(4, slotW * 0.74);
  const startOffset = slots - snap.taps.length;

  for (let i = 0; i < snap.taps.length; i++) {
    const t = snap.taps[i];
    const bh = Math.max(4, (Math.min(scaleMax, t.durationMs) / scaleMax) * ph);
    const bx = x + padL + (startOffset + i) * slotW + (slotW - barW) / 2;
    const by = bottomY - bh;
    ctx.fillStyle =
      t.durationMs < 35 ? EMERALD : t.durationMs <= 90 ? CYAN : AMBER;
    ctx.fillRect(bx, by, barW, bh);

    if (i % 2 === snap.taps.length % 2 || snap.taps.length <= 15) {
      ctx.fillStyle = TEXT_DIM;
      ctx.font = `500 8.5px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(t.label.slice(0, 2), bx + barW / 2, bottomY + 6);
    }
  }

  if (snap.shortestTapMs !== null && snap.shortestTapMs <= scaleMax) {
    const pbY = bottomY - (snap.shortestTapMs / scaleMax) * ph;
    ctx.save();
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x + padL, pbY);
    ctx.lineTo(x + w - padR, pbY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = EMERALD;
    ctx.font = `600 10px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`PB ${snap.shortestTapMs.toFixed(1)} ms`, x + padL + 4, Math.max(y + padT + 10, pbY - 3));
  }
}

function drawMiniSocdStrip(
  ctx: CanvasRenderingContext2D,
  snap: KeyboardExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const padL = 20;
  const padR = 20;
  const padT = 26;
  const padB = 28;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const midY = y + padT + ph / 2;

  const maxRangeMs = Math.max(
    60,
    ...snap.socdTransitions.map((t) => Math.min(200, Math.abs(t.deltaMs) * 1.25)),
  );
  const pxPerMs = (ph / 2 - 14) / maxRangeMs;
  const bandH = Math.max(8, 10 * pxPerMs);

  ctx.fillStyle = 'rgba(16, 185, 129, 0.09)';
  ctx.fillRect(x + padL, midY - bandH, pw, bandH * 2);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + padL, midY);
  ctx.lineTo(x + w - padR, midY);
  ctx.stroke();

  ctx.font = `600 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(245, 158, 11, 0.8)';
  ctx.textBaseline = 'top';
  ctx.fillText('▲ OVERLAP (+ms)', x + padL, y + 8);
  ctx.fillStyle = 'rgba(34, 211, 238, 0.8)';
  ctx.textBaseline = 'bottom';
  ctx.fillText('▼ GAP / DEAD-TIME (−ms)', x + padL, y + h - 8);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.9)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('0.0 ms', x + w - padR, midY - 10);

  if (snap.socdTransitions.length === 0) {
    ctx.fillStyle = TEXT_DIM;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText('No SOCD transitions recorded yet', x + w / 2, midY + 24);
    return;
  }

  const slots = 12;
  const slotW = pw / slots;
  const barW = Math.max(12, Math.min(26, slotW * 0.56));
  const startOffset = slots - snap.socdTransitions.length;

  for (let i = 0; i < snap.socdTransitions.length; i++) {
    const t = snap.socdTransitions[i];
    const cx = x + padL + (startOffset + i + 0.5) * slotW;
    const clamped = Math.max(-maxRangeMs, Math.min(maxRangeMs, t.deltaMs));
    const bh = Math.max(5, Math.abs(clamped) * pxPerMs);
    const by = clamped >= 0 ? midY - bh : midY;

    ctx.fillStyle =
      t.kind === 'clean' ? EMERALD : t.kind === 'overlap' ? AMBER : CYAN;
    ctx.fillRect(cx - barW / 2, by, barW, bh);

    ctx.font = `600 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    const sign = t.deltaMs > 0 ? '+' : t.deltaMs < 0 ? '−' : '';
    const txt = `${sign}${Math.abs(t.deltaMs).toFixed(0)}`;
    if (clamped >= 0) {
      ctx.textBaseline = 'bottom';
      ctx.fillText(txt, cx, Math.max(y + padT + 10, by - 4));
    } else {
      ctx.textBaseline = 'top';
      ctx.fillText(txt, cx, Math.min(y + padT + ph - 10, by + bh + 4));
    }
  }
}

function drawMiniCircularityRadar(
  ctx: CanvasRenderingContext2D,
  stick: StickExportData,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const cx = x + w * 0.36;
  const cy = y + h * 0.5;
  const unitR = Math.min(w * 0.28, h * 0.39);

  // Concentric rings
  ctx.strokeStyle = 'rgba(30, 37, 48, 0.85)';
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, unitR * f, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Deadzone ring
  if (stick.deadzonePct > 0) {
    const dzR = (stick.deadzonePct / 100) * unitR;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
    ctx.beginPath();
    ctx.arc(cx, cy, dzR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Crosshair
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.65)';
  ctx.beginPath();
  ctx.moveTo(cx - unitR * 1.15, cy);
  ctx.lineTo(cx + unitR * 1.15, cy);
  ctx.moveTo(cx, cy - unitR * 1.15);
  ctx.lineTo(cx, cy + unitR * 1.15);
  ctx.stroke();

  // Ideal r = 1.0 circle
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, unitR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 72-sector polygon
  const count = 72;
  let sampled = 0;
  for (let i = 0; i < count; i++) {
    if (stick.sectorSampled[i]) sampled++;
  }

  if (sampled > 0) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < count; i++) {
      if (!stick.sectorSampled[i]) continue;
      const a = ((i + 0.5) * 5 * Math.PI) / 180;
      const r = Math.min(1.22, stick.sectorMax[i]) * unitR;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    if (sampled >= 3) ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.1)';
    ctx.fill();

    let prev = -1;
    let first = -1;
    for (let i = 0; i < count; i++) {
      if (!stick.sectorSampled[i]) continue;
      if (first === -1) first = i;
      if (prev !== -1 && i - prev <= 4) {
        const a1 = ((prev + 0.5) * 5 * Math.PI) / 180;
        const r1 = Math.min(1.22, stick.sectorMax[prev]);
        const a2 = ((i + 0.5) * 5 * Math.PI) / 180;
        const r2 = Math.min(1.22, stick.sectorMax[i]);
        const err = Math.max(Math.abs(r1 - 1), Math.abs(r2 - 1));
        ctx.strokeStyle = err <= 0.05 ? EMERALD : err <= 0.12 ? AMBER : ROSE;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
        ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
        ctx.stroke();
      }
      prev = i;
    }
    if (first !== -1 && prev !== -1 && first !== prev && count - prev + first <= 4) {
      const a1 = ((prev + 0.5) * 5 * Math.PI) / 180;
      const r1 = Math.min(1.22, stick.sectorMax[prev]);
      const a2 = ((first + 0.5) * 5 * Math.PI) / 180;
      const r2 = Math.min(1.22, stick.sectorMax[first]);
      const err = Math.max(Math.abs(r1 - 1), Math.abs(r2 - 1));
      ctx.strokeStyle = err <= 0.05 ? EMERALD : err <= 0.12 ? AMBER : ROSE;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
      ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = TEXT_DIM;
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sweep gate', cx, cy + unitR * 0.55);
  }

  // Right-side compact stats column inside panel
  const sx = x + w * 0.67;
  const rows: Array<[string, string, string]> = [
    [
      'AVG ERROR',
      stick.sampledSectors > 0 ? `${stick.avgErrorPct.toFixed(1)}%` : '—',
      stick.sampledSectors === 0
        ? TEXT_DIM
        : stick.avgErrorPct <= 6
          ? EMERALD
          : stick.avgErrorPct <= 12
            ? AMBER
            : ROSE,
    ],
    ['COVERAGE', `${stick.sampledSectors}/72`, CYAN],
    [
      'REST OFFSET',
      `${stick.restOffsetPct.toFixed(1)}%`,
      stick.restOffsetPct <= stick.deadzonePct ? EMERALD : AMBER,
    ],
    ['DEADZONE', `${stick.deadzonePct}%`, AMBER],
  ];

  rows.forEach(([label, val, color], idx) => {
    const ry = y + 36 + idx * 54;
    ctx.fillStyle = TEXT_DIM;
    ctx.font = `600 9.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, sx, ry);
    ctx.fillStyle = color;
    ctx.font = `700 20px ${FONT_MONO}`;
    ctx.fillText(val, sx, ry + 15);
  });
}

function drawControllerVisuals(
  ctx: CanvasRenderingContext2D,
  snap: GamepadControllerExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const gap = 16;
  const panelW = (w - gap) / 2;

  const left = drawPanel(
    ctx,
    x,
    y,
    panelW,
    h,
    'Left Stick Circularity Radar',
    `${snap.leftStick.sampledSectors}/72 sectors`,
    CYAN,
  );
  drawMiniCircularityRadar(ctx, snap.leftStick, left.px, left.py, left.pw, left.ph);

  const right = drawPanel(
    ctx,
    x + panelW + gap,
    y,
    panelW,
    h,
    'Right Stick Circularity Radar',
    `${snap.rightStick.sampledSectors}/72 sectors`,
    CYAN,
  );
  drawMiniCircularityRadar(ctx, snap.rightStick, right.px, right.py, right.pw, right.ph);
}

function drawWheelVisuals(
  ctx: CanvasRenderingContext2D,
  snap: GamepadWheelExportSnapshot,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const panel = drawPanel(
    ctx,
    x,
    y,
    w,
    h,
    '3-Channel Pedal Potentiometer Oscilloscope',
    `Throttle (Emerald) • Brake (Rose) • Clutch (Cyan) • ${snap.totalSpikes} spikes`,
    ROSE,
  );

  const padL = 48;
  const padR = 18;
  const padT = 20;
  const padB = 26;
  const pw = panel.pw - padL - padR;
  const ph = panel.ph - padT - padB;
  const bottomY = panel.py + padT + ph;

  ctx.font = `500 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const pct of [0, 25, 50, 75, 100]) {
    const gy = bottomY - (pct / 100) * ph;
    ctx.strokeStyle =
      pct === 0 || pct === 100 ? 'rgba(51, 65, 85, 0.7)' : 'rgba(30, 37, 48, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(panel.px + padL, gy);
    ctx.lineTo(panel.px + panel.pw - padR, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT_DIM;
    ctx.fillText(`${pct}%`, panel.px + padL - 8, gy);
  }

  const count = snap.scopeThrottle.length;
  if (count < 2) {
    ctx.fillStyle = TEXT_DIM;
    ctx.textAlign = 'center';
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText('No pedal oscilloscope trace captured', panel.px + padL + pw / 2, panel.py + padT + ph / 2);
    return;
  }

  const stepX = pw / Math.max(1, count - 1);
  const drawTrace = (buf: number[], color: string) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    for (let i = 0; i < count; i++) {
      const px = panel.px + padL + i * stepX;
      const py = bottomY - Math.max(0, Math.min(1, buf[i])) * ph;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  drawTrace(snap.scopeClutch, CYAN);
  drawTrace(snap.scopeThrottle, EMERALD);
  drawTrace(snap.scopeBrake, ROSE);

  for (let i = 0; i < count; i++) {
    const mask = snap.scopeSpikeMask[i];
    if (!mask) continue;
    const px = panel.px + padL + i * stepX;
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, panel.py + padT);
    ctx.lineTo(px, bottomY);
    ctx.stroke();

    const drawDiamond = (val: number, color: string) => {
      const py = bottomY - Math.max(0, Math.min(1, val)) * ph;
      ctx.fillStyle = color;
      ctx.strokeStyle = BG_OBSIDIAN;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py - 6);
      ctx.lineTo(px + 5, py);
      ctx.lineTo(px, py + 6);
      ctx.lineTo(px - 5, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    if (mask & 1) drawDiamond(snap.scopeThrottle[i], AMBER);
    if (mask & 2) drawDiamond(snap.scopeBrake[i], ROSE);
    if (mask & 4) drawDiamond(snap.scopeClutch[i], CYAN);
  }
}

function buildKpis(snapshot: ExportSnapshot): CardKpi[] {
  switch (snapshot.kind) {
    case 'mouse':
      return [
        {
          label: 'Peak Polling',
          value: `${Math.round(snapshot.peakHz)}`,
          unit: 'Hz',
          accent: snapshot.peakHz > 0 ? EMERALD : TEXT_MUTED,
        },
        {
          label: 'Avg Polling',
          value: snapshot.sampleCount > 0 ? `${Math.round(snapshot.avgHz)}` : '—',
          unit: snapshot.sampleCount > 0 ? 'Hz' : undefined,
          accent: snapshot.sampleCount > 0 ? CYAN : TEXT_MUTED,
        },
        {
          label: 'Mean Interval',
          value: snapshot.sampleCount > 0 ? snapshot.meanIntervalMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
          accent: TEXT_PRIMARY,
        },
        {
          label: 'Jitter StdDev',
          value: snapshot.sampleCount > 1 ? snapshot.stdDevMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 1 ? 'ms' : undefined,
          accent:
            snapshot.sampleCount <= 1
              ? TEXT_MUTED
              : snapshot.stdDevMs < 0.35
                ? EMERALD
                : snapshot.stdDevMs < 1.0
                  ? AMBER
                  : ROSE,
        },
        {
          label: 'P99 Interval',
          value: snapshot.sampleCount > 0 ? snapshot.p99IntervalMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
          accent: snapshot.sampleCount > 0 ? AMBER : TEXT_MUTED,
        },
        {
          label: 'Chatter Events',
          value: `${snapshot.totalChatter}`,
          accent: snapshot.totalChatter > 0 ? ROSE : EMERALD,
          sub: `${snapshot.totalClicks} clicks tested`,
        },
      ];
    case 'keyboard':
      return [
        {
          label: 'Shortest Tap',
          value: snapshot.shortestTapMs !== null ? snapshot.shortestTapMs.toFixed(1) : '—',
          unit: snapshot.shortestTapMs !== null ? 'ms' : undefined,
          accent: snapshot.shortestTapMs !== null ? EMERALD : TEXT_MUTED,
        },
        {
          label: 'Avg Tap',
          value: snapshot.avgTapMs !== null ? snapshot.avgTapMs.toFixed(1) : '—',
          unit: snapshot.avgTapMs !== null ? 'ms' : undefined,
          accent: snapshot.avgTapMs !== null ? CYAN : TEXT_MUTED,
          sub: `${snapshot.totalTaps} taps`,
        },
        {
          label: 'Max NKRO',
          value: `${snapshot.maxNkro}`,
          unit: 'keys',
          accent: snapshot.maxNkro > 0 ? CYAN : TEXT_MUTED,
          sub: `${snapshot.testedCount}/87 tested`,
        },
        {
          label: 'Scan Est.',
          value:
            snapshot.scanMinDeltaMs !== null ? snapshot.scanMinDeltaMs.toFixed(2) : '—',
          unit: snapshot.scanMinDeltaMs !== null ? 'ms' : undefined,
          accent: snapshot.scanMinDeltaMs !== null ? AMBER : TEXT_MUTED,
          sub:
            snapshot.scanEstimatedHz !== null ? `~${snapshot.scanEstimatedHz} Hz` : undefined,
        },
        {
          label: 'SOCD Clean',
          value:
            snapshot.socdCleanRatePct !== null
              ? `${Math.round(snapshot.socdCleanRatePct)}`
              : '—',
          unit: snapshot.socdCleanRatePct !== null ? '%' : undefined,
          accent: snapshot.socdCleanRatePct !== null ? EMERALD : TEXT_MUTED,
          sub: '<10 ms handoff',
        },
        {
          label: 'Avg Offset',
          value:
            snapshot.socdAvgOffsetMs !== null
              ? `${snapshot.socdAvgOffsetMs > 0 ? '+' : snapshot.socdAvgOffsetMs < 0 ? '−' : ''}${Math.abs(
                  snapshot.socdAvgOffsetMs,
                ).toFixed(1)}`
              : '—',
          unit: snapshot.socdAvgOffsetMs !== null ? 'ms' : undefined,
          accent:
            snapshot.socdAvgOffsetMs === null
              ? TEXT_MUTED
              : Math.abs(snapshot.socdAvgOffsetMs) < 10
                ? EMERALD
                : snapshot.socdAvgOffsetMs > 0
                  ? AMBER
                  : CYAN,
          sub: `${snapshot.pairALabel} ↔ ${snapshot.pairBLabel}`,
        },
      ];
    case 'gamepad-controller':
      return [
        {
          label: 'Effective Rate',
          value: `${Math.round(snapshot.effectiveHz)}`,
          unit: 'Hz',
          accent: snapshot.effectiveHz > 0 ? CYAN : TEXT_MUTED,
          sub: snapshot.mapping === 'standard' ? 'Standard mapping' : 'Raw HID',
        },
        {
          label: 'L-Stick Error',
          value:
            snapshot.leftStick.sampledSectors > 0
              ? snapshot.leftStick.avgErrorPct.toFixed(1)
              : '—',
          unit: snapshot.leftStick.sampledSectors > 0 ? '%' : undefined,
          accent:
            snapshot.leftStick.sampledSectors === 0
              ? TEXT_MUTED
              : snapshot.leftStick.avgErrorPct <= 6
                ? EMERALD
                : snapshot.leftStick.avgErrorPct <= 12
                  ? AMBER
                  : ROSE,
          sub: `${snapshot.leftStick.sampledSectors}/72 sectors`,
        },
        {
          label: 'R-Stick Error',
          value:
            snapshot.rightStick.sampledSectors > 0
              ? snapshot.rightStick.avgErrorPct.toFixed(1)
              : '—',
          unit: snapshot.rightStick.sampledSectors > 0 ? '%' : undefined,
          accent:
            snapshot.rightStick.sampledSectors === 0
              ? TEXT_MUTED
              : snapshot.rightStick.avgErrorPct <= 6
                ? EMERALD
                : snapshot.rightStick.avgErrorPct <= 12
                  ? AMBER
                  : ROSE,
          sub: `${snapshot.rightStick.sampledSectors}/72 sectors`,
        },
        {
          label: 'L / R Rest Offset',
          value: `${snapshot.leftStick.restOffsetPct.toFixed(1)} / ${snapshot.rightStick.restOffsetPct.toFixed(1)}`,
          unit: '%',
          accent:
            snapshot.leftStick.restOffsetPct <= snapshot.leftStick.deadzonePct &&
            snapshot.rightStick.restOffsetPct <= snapshot.rightStick.deadzonePct
              ? EMERALD
              : AMBER,
          sub: `Deadzone ${snapshot.leftStick.deadzonePct}% / ${snapshot.rightStick.deadzonePct}%`,
        },
      ];
    case 'gamepad-wheel':
      return [
        {
          label: 'Steering Lock',
          value: `${snapshot.steeringLockDeg}`,
          unit: '°',
          accent: CYAN,
          sub: `Angle ${snapshot.steeringAngleDeg >= 0 ? '+' : ''}${snapshot.steeringAngleDeg.toFixed(1)}°`,
        },
        {
          label: 'Effective Rate',
          value: `${Math.round(snapshot.effectiveHz)}`,
          unit: 'Hz',
          accent: snapshot.effectiveHz > 0 ? CYAN : TEXT_MUTED,
        },
        {
          label: 'Signal Health',
          value: snapshot.signalHealth,
          accent:
            snapshot.signalHealth === 'Spiking'
              ? ROSE
              : snapshot.signalHealth === 'Noisy'
                ? AMBER
                : EMERALD,
        },
        {
          label: 'Peak Noise',
          value: snapshot.peakNoisePct.toFixed(2),
          unit: '%',
          accent: snapshot.peakNoisePct > 0.8 ? AMBER : EMERALD,
        },
        {
          label: 'Total Spikes',
          value: `${snapshot.totalSpikes}`,
          accent: snapshot.totalSpikes > 0 ? ROSE : EMERALD,
          sub: `Brake spikes: ${snapshot.brakeSpikes}`,
        },
      ];
  }
}

export function renderBenchmarkCard(
  canvas: HTMLCanvasElement,
  snapshot: ExportSnapshot,
  deviceLabel: string,
): void {
  canvas.width = CARD_WIDTH * CARD_SCALE;
  canvas.height = CARD_HEIGHT * CARD_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(CARD_SCALE, 0, 0, CARD_SCALE, 0, 0);
  ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Obsidian background
  ctx.fillStyle = BG_OBSIDIAN;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle technical grid
  ctx.strokeStyle = 'rgba(30, 37, 48, 0.28)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= CARD_WIDTH; gx += 30) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 0; gy <= CARD_HEIGHT; gy += 30) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }

  // Soft top-right radial cyan vignette
  const glow = ctx.createRadialGradient(
    CARD_WIDTH - 120,
    -40,
    20,
    CARD_WIDTH - 120,
    -40,
    460,
  );
  glow.addColorStop(0, 'rgba(34, 211, 238, 0.09)');
  glow.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Top 3px accent bar
  const topGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, 0);
  topGrad.addColorStop(0, CYAN);
  topGrad.addColorStop(0.55, EMERALD);
  topGrad.addColorStop(1, 'rgba(34, 211, 238, 0.15)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, 3);

  // Hairline outer frame
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, CARD_WIDTH - 1.5, CARD_HEIGHT - 1.5);

  const meta = getModuleMeta(snapshot);
  const padX = 34;

  // --- Header Band ---
  // Emblem icon
  drawRoundedRect(ctx, padX, 24, 38, 38, 8);
  ctx.fillStyle = 'rgba(34, 211, 238, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(padX + 7, 43);
  ctx.lineTo(padX + 13, 43);
  ctx.lineTo(padX + 17, 32);
  ctx.lineTo(padX + 21, 54);
  ctx.lineTo(padX + 25, 38);
  ctx.lineTo(padX + 28, 43);
  ctx.lineTo(padX + 31, 43);
  ctx.stroke();

  // Wordmark
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('INPUT', padX + 50, 38);
  const inputW = ctx.measureText('INPUT').width;
  ctx.fillStyle = CYAN;
  ctx.fillText('LAB', padX + 50 + inputW, 38);
  const labW = ctx.measureText('LAB').width;

  const pillX = padX + 50 + inputW + labW + 16;
  const pillW = drawPill(
    ctx,
    meta.pill,
    pillX,
    26,
    24,
    meta.pillFg,
    meta.pillBg,
    meta.pillStroke,
  );

  let leftHeaderEnd = pillX + pillW + 12;
  if (meta.isSimulated) {
    const simW = drawPill(
      ctx,
      'SIMULATED SIGNAL',
      leftHeaderEnd,
      26,
      24,
      AMBER,
      'rgba(245, 158, 11, 0.14)',
      'rgba(245, 158, 11, 0.5)',
      `700 10px ${FONT_MONO}`,
    );
    leftHeaderEnd += simW + 12;
  }

  ctx.fillStyle = TEXT_DIM;
  ctx.font = `500 10.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('PERIPHERAL DIAGNOSTICS & TELEMETRY REPORT', padX + 50, 53);

  // Right-aligned Device Name & Date Stamp
  const maxDeviceW = Math.max(180, CARD_WIDTH - padX - leftHeaderEnd - 8);
  const cleanLabel = deviceLabel.trim() || 'Unnamed Peripheral';
  ctx.fillStyle = TEXT_PRIMARY;
  ctx.font = `600 16px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(truncateText(ctx, cleanLabel, maxDeviceW), CARD_WIDTH - padX, 24);

  ctx.fillStyle = TEXT_DIM;
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.fillText(formatDateStamp(snapshot.capturedAt), CARD_WIDTH - padX, 49);

  // Header divider
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 82);
  ctx.lineTo(CARD_WIDTH - padX, 82);
  ctx.stroke();

  // --- KPI Band ---
  const kpis = buildKpis(snapshot);
  drawKpiRow(ctx, padX, 98, CARD_WIDTH - padX * 2, 102, kpis);

  // --- Embedded Primary Visuals Band ---
  const visY = 216;
  const visH = 352;
  const visW = CARD_WIDTH - padX * 2;
  if (snapshot.kind === 'mouse') {
    drawMouseVisuals(ctx, snapshot, padX, visY, visW, visH);
  } else if (snapshot.kind === 'keyboard') {
    drawKeyboardVisuals(ctx, snapshot, padX, visY, visW, visH);
  } else if (snapshot.kind === 'gamepad-controller') {
    drawControllerVisuals(ctx, snapshot, padX, visY, visW, visH);
  } else {
    drawWheelVisuals(ctx, snapshot, padX, visY, visW, visH);
  }

  // --- Bottom Footer Strip ---
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 584);
  ctx.lineTo(CARD_WIDTH - padX, 584);
  ctx.stroke();

  ctx.fillStyle = TEXT_DIM;
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('100% Client-Side Browser Diagnostics • InputLab v1.0', padX, 607);

  ctx.textAlign = 'right';
  ctx.fillStyle = TEXT_MUTED;
  ctx.fillText(meta.envNote, CARD_WIDTH - padX, 607);
}

export function buildExportFilename(snapshot: ExportSnapshot): string {
  const datePart = snapshot.capturedAt.slice(0, 10) || 'report';
  const moduleSlug =
    snapshot.kind === 'mouse'
      ? 'mouse'
      : snapshot.kind === 'keyboard'
        ? 'keyboard'
        : 'gamepad';
  return `inputlab-${moduleSlug}-${datePart}.png`;
}

export async function exportCardToBlob(
  snapshot: ExportSnapshot,
  deviceLabel: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  renderBenchmarkCard(canvas, snapshot, deviceLabel);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PNG image.'));
      },
      'image/png',
      1,
    );
  });
}
