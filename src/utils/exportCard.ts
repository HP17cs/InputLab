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
const CARD_SCALE = 2; // 2400×1260 backing store

// Industrial matte carbon palette
const BG_CANVAS = '#0A0A0B';
const BG_SURFACE = '#111113';
const BG_RECESSED = '#0D0D0F';
const BORDER_HAIRLINE = 'rgba(255, 255, 255, 0.08)';
const BORDER_STRONG = 'rgba(255, 255, 255, 0.16)';
const TEXT_PRIMARY = '#F4F4F5';
const TEXT_SECONDARY = '#A1A1AA';
const TEXT_MUTED = '#52525B';

const SIGNAL_ORANGE = '#FF5500';
const OPTIMAL = '#22C55E';
const WARN = '#EAB308';
const FAULT = '#EF4444';
const SECONDARY = '#38BDF8';

const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const FONT_SANS = '"Inter", system-ui, -apple-system, sans-serif';

interface CardKpi {
  label: string;
  value: string;
  unit?: string;
  color: string;
  sub?: string;
  hero?: boolean;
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

function drawKpiStrip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kpis: CardKpi[],
): void {
  ctx.fillStyle = BG_SURFACE;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = BORDER_HAIRLINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  const weights = kpis.map((k) => (k.hero ? 1.4 : 1));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let cursorX = x;

  kpis.forEach((k, i) => {
    const cw = (w * weights[i]) / totalW;

    if (i > 0) {
      ctx.strokeStyle = BORDER_HAIRLINE;
      ctx.beginPath();
      ctx.moveTo(Math.round(cursorX) + 0.5, y);
      ctx.lineTo(Math.round(cursorX) + 0.5, y + h);
      ctx.stroke();
    }

    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = `500 11px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(k.label, cursorX + 16, y + 16);

    if (k.sub) {
      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `400 10px ${FONT_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText(truncateText(ctx, k.sub, cw * 0.55), cursorX + cw - 14, y + 17);
    }

    ctx.fillStyle = k.color;
    ctx.font = `500 ${k.hero ? 36 : 26}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(k.value, cursorX + 16, y + h - 22);

    if (k.unit) {
      const vw = ctx.measureText(k.value).width;
      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `400 12px ${FONT_MONO}`;
      ctx.fillText(k.unit, cursorX + 16 + vw + 5, y + h - 23);
    }

    cursorX += cw;
  });
}

function drawPanelFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  meta?: string,
): { px: number; py: number; pw: number; ph: number } {
  ctx.fillStyle = BG_SURFACE;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = BORDER_HAIRLINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  ctx.beginPath();
  ctx.moveTo(x, y + 34.5);
  ctx.lineTo(x + w, y + 34.5);
  ctx.stroke();

  ctx.fillStyle = TEXT_PRIMARY;
  ctx.font = `500 11px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 14, y + 17);

  if (meta) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `400 10px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(meta, x + w - 14, y + 17);
  }

  const px = x;
  const py = y + 35;
  const pw = w;
  const ph = h - 35;
  ctx.fillStyle = BG_RECESSED;
  ctx.fillRect(px + 1, py, pw - 2, ph - 1);
  return { px, py, pw, ph };
}

function getModuleMeta(snapshot: ExportSnapshot): {
  tag: string;
  envNote: string;
  isSimulated: boolean;
} {
  switch (snapshot.kind) {
    case 'mouse':
      return {
        tag: 'MOUSE TELEMETRY',
        envNote: `${
          snapshot.captureMode === 'raw' ? 'pointerrawupdate' : 'getCoalescedEvents'
        } · ${snapshot.timerLabel}`,
        isSimulated: false,
      };
    case 'keyboard':
      return {
        tag: 'KEYBOARD TIMING',
        envNote: 'KeyboardEvent · High-Res Timestamps',
        isSimulated: false,
      };
    case 'gamepad-controller':
      return {
        tag: 'CONTROLLER CIRCULARITY',
        envNote: snapshot.isSimulated
          ? 'Simulated Signal Generator · Controller Profile'
          : `Web Gamepad API · ${snapshot.mapping === 'standard' ? 'Standard' : 'Raw HID'}`,
        isSimulated: snapshot.isSimulated,
      };
    case 'gamepad-wheel':
      return {
        tag: 'SIM-RIG WHEEL & PEDALS',
        envNote: snapshot.isSimulated
          ? 'Simulated Signal Generator · 900° Profile'
          : `Web Gamepad API · ${snapshot.steeringLockDeg}° Lock`,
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
  const half = Math.floor(w / 2);

  // Left: Polling Timeline
  const left = drawPanelFrame(
    ctx,
    x,
    y,
    half,
    h,
    'Polling Timeline',
    snap.captureMode === 'raw' ? 'RAW · 4.0s' : 'COALESCED · 4.0s',
  );
  drawMiniPollingTimeline(ctx, snap.timelineHz, left.px, left.py, left.pw, left.ph);

  // Right: Interval Distribution Histogram (flush 1px seam)
  const right = drawPanelFrame(
    ctx,
    x + half - 1,
    y,
    w - half + 1,
    h,
    'Interval Distribution',
    `${snap.sampleCount} samples · idle >100ms filtered`,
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
  const padL = 48;
  const padR = 16;
  const padT = 22;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  let maxHz = 0;
  for (const v of series) if (v > maxHz) maxHz = v;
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
  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  let lastLabelY = Number.NEGATIVE_INFINITY;
  for (const hz of steps) {
    const gy = bottomY - (hz / scaleMax) * ph;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();

    if (gy - lastLabelY >= 16 && bottomY - gy >= 15) {
      ctx.fillStyle = TEXT_MUTED;
      ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, x + padL - 8, gy);
      lastLabelY = gy;
    }
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(x + padL, bottomY);
  ctx.lineTo(x + w - padR, bottomY);
  ctx.stroke();
  ctx.fillStyle = TEXT_MUTED;
  ctx.fillText('0', x + padL - 8, bottomY);

  if (series.length < 2) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillText('NO POLLING SAMPLES CAPTURED', x + padL + pw / 2, y + padT + ph / 2);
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

  const fade = ctx.createLinearGradient(0, y + padT, 0, bottomY);
  fade.addColorStop(0, 'rgba(255, 85, 0, 0.09)');
  fade.addColorStop(1, 'rgba(255, 85, 0, 0)');
  ctx.fillStyle = fade;
  ctx.fill();

  ctx.strokeStyle = SIGNAL_ORANGE;
  ctx.lineWidth = 1.75;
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
  const padL = 20;
  const padR = 20;
  const padT = 26;
  const padB = 28;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const gy = y + padT + (ph * g) / 3;
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();
  }

  if (hist.sampleCount === 0) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillText('NO INTERVAL SAMPLES CAPTURED', x + padL + pw / 2, y + padT + ph / 2);
    return;
  }

  const count = hist.bins.length;
  const slotW = pw / count;
  const barGap = 1.5;
  const barW = Math.max(2, slotW - barGap);
  const binSpanMs = (hist.maxMs - hist.minMs) / count;

  for (let i = 0; i < count; i++) {
    const c = hist.bins[i];
    if (c === 0) continue;
    const center = hist.minMs + (i + 0.5) * binSpanMs;
    const bh = Math.max(2, (c / hist.maxBinCount) * (ph - 4));
    const bx = x + padL + i * slotW;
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

    if (isOutlier) ctx.fillStyle = FAULT;
    else if (isJitter) ctx.fillStyle = WARN;
    else if (c === hist.maxBinCount) ctx.fillStyle = TEXT_PRIMARY;
    else ctx.fillStyle = '#71717A';
    ctx.fillRect(Math.round(bx), Math.round(by), Math.max(1, Math.floor(barW)), Math.ceil(bh));
  }

  if (hist.meanMs >= hist.minMs && hist.meanMs <= hist.maxMs) {
    const mx =
      x + padL + ((hist.meanMs - hist.minMs) / (hist.maxMs - hist.minMs)) * pw;
    ctx.save();
    ctx.strokeStyle = OPTIMAL;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, y + padT);
    ctx.lineTo(mx, bottomY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = OPTIMAL;
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = mx > x + w * 0.72 ? 'right' : 'left';
    ctx.fillText(
      `μ ${hist.meanMs.toFixed(2)}ms`,
      mx > x + w * 0.72 ? mx - 5 : mx + 5,
      y + padT - 4,
    );
  }

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.textBaseline = 'bottom';
  for (let t = 0; t <= 4; t++) {
    const val = hist.minMs + ((hist.maxMs - hist.minMs) * t) / 4;
    const tx = x + padL + (pw * t) / 4;
    ctx.textAlign = t === 0 ? 'left' : t === 4 ? 'right' : 'center';
    ctx.fillText(`${val.toFixed(hist.maxMs < 2 ? 2 : 1)}ms`, tx, y + h - 8);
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
  const half = Math.floor(w / 2);

  const left = drawPanelFrame(
    ctx,
    x,
    y,
    half,
    h,
    'Recent Tap Durations (Last 30)',
    `${snap.totalTaps} taps`,
  );
  drawMiniTapStrip(ctx, snap, left.px, left.py, left.pw, left.ph);

  const right = drawPanelFrame(
    ctx,
    x + half - 1,
    y,
    w - half + 1,
    h,
    `SOCD / Counter-Strafe (${snap.pairALabel} ↔ ${snap.pairBLabel})`,
    snap.socdConsistencyScore !== null ? `Score ${snap.socdConsistencyScore}%` : 'Last 12',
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
  const padR = 16;
  const padT = 26;
  const padB = 28;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const bottomY = y + padT + ph;

  if (snap.taps.length === 0) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillText('NO KEY TAPS RECORDED', x + w / 2, y + h / 2);
    return;
  }

  const maxTap = Math.max(80, ...snap.taps.map((t) => t.durationMs));
  const scaleMax = Math.min(400, Math.max(60, Math.ceil(maxTap / 20) * 20));

  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let g = 0; g <= 3; g++) {
    const val = (scaleMax * g) / 3;
    const gy = bottomY - (val / scaleMax) * ph;
    ctx.strokeStyle = g === 0 ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText(`${Math.round(val)}`, x + padL - 8, gy);
  }

  const slots = 30;
  const slotW = pw / slots;
  const barW = Math.max(4, slotW * 0.72);
  const startOffset = slots - snap.taps.length;

  for (let i = 0; i < snap.taps.length; i++) {
    const t = snap.taps[i];
    const bh = Math.max(3, (Math.min(scaleMax, t.durationMs) / scaleMax) * ph);
    const bx = x + padL + (startOffset + i) * slotW + (slotW - barW) / 2;
    const by = bottomY - bh;
    ctx.fillStyle =
      t.durationMs < 35 ? OPTIMAL : t.durationMs <= 90 ? TEXT_PRIMARY : WARN;
    ctx.fillRect(Math.round(bx), Math.round(by), Math.round(barW), Math.ceil(bh));

    if (i % 2 === snap.taps.length % 2 || snap.taps.length <= 15) {
      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `400 8.5px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(t.label.slice(0, 2), bx + barW / 2, bottomY + 6);
    }
  }

  if (snap.shortestTapMs !== null && snap.shortestTapMs <= scaleMax) {
    const pbY = bottomY - (snap.shortestTapMs / scaleMax) * ph;
    ctx.save();
    ctx.strokeStyle = SIGNAL_ORANGE;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x + padL, pbY);
    ctx.lineTo(x + w - padR, pbY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = SIGNAL_ORANGE;
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      `PB ${snap.shortestTapMs.toFixed(1)}ms`,
      x + padL + 4,
      Math.max(y + padT + 10, pbY - 3),
    );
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

  ctx.fillStyle = 'rgba(34, 197, 94, 0.06)';
  ctx.fillRect(x + padL, midY - bandH, pw, bandH * 2);

  ctx.strokeStyle = OPTIMAL;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + padL, midY);
  ctx.lineTo(x + w - padR, midY);
  ctx.stroke();

  ctx.font = `400 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = WARN;
  ctx.textBaseline = 'top';
  ctx.fillText('OVERLAP +ms', x + padL, y + 8);
  ctx.fillStyle = SECONDARY;
  ctx.textBaseline = 'bottom';
  ctx.fillText('GAP −ms', x + padL, y + h - 8);
  ctx.fillStyle = OPTIMAL;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('0.0ms', x + w - padR, midY - 10);

  if (snap.socdTransitions.length === 0) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillText('NO SOCD TRANSITIONS RECORDED', x + w / 2, midY + 24);
    return;
  }

  const slots = 12;
  const slotW = pw / slots;
  const barW = Math.max(12, Math.min(26, slotW * 0.54));
  const startOffset = slots - snap.socdTransitions.length;

  for (let i = 0; i < snap.socdTransitions.length; i++) {
    const t = snap.socdTransitions[i];
    const cx = x + padL + (startOffset + i + 0.5) * slotW;
    const clamped = Math.max(-maxRangeMs, Math.min(maxRangeMs, t.deltaMs));
    const bh = Math.max(4, Math.abs(clamped) * pxPerMs);
    const by = clamped >= 0 ? midY - bh : midY;

    ctx.fillStyle =
      t.kind === 'clean' ? OPTIMAL : t.kind === 'overlap' ? WARN : SECONDARY;
    ctx.fillRect(Math.round(cx - barW / 2), Math.round(by), Math.round(barW), Math.round(bh));

    ctx.font = `500 10px ${FONT_MONO}`;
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
  const unitR = Math.min(w * 0.27, h * 0.37);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.arc(cx, cy, unitR * f, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Degree ticks
  for (let d = 0; d < 360; d += 90) {
    const a = (d * Math.PI) / 180;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * unitR * 1.04, cy + Math.sin(a) * unitR * 1.04);
    ctx.lineTo(cx + Math.cos(a) * unitR * 1.13, cy + Math.sin(a) * unitR * 1.13);
    ctx.stroke();
  }

  if (stick.deadzonePct > 0) {
    const dzR = (stick.deadzonePct / 100) * unitR;
    ctx.fillStyle = 'rgba(234, 179, 8, 0.1)';
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)';
    ctx.beginPath();
    ctx.arc(cx, cy, dzR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(cx - unitR * 1.08, cy);
  ctx.lineTo(cx + unitR * 1.08, cy);
  ctx.moveTo(cx, cy - unitR * 1.08);
  ctx.lineTo(cx, cy + unitR * 1.08);
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, unitR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const count = 72;
  let sampled = 0;
  for (let i = 0; i < count; i++) if (stick.sectorSampled[i]) sampled++;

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
      } else ctx.lineTo(px, py);
    }
    if (sampled >= 3) ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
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
        ctx.strokeStyle = err <= 0.05 ? TEXT_PRIMARY : err <= 0.12 ? SIGNAL_ORANGE : FAULT;
        ctx.lineWidth = 2;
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
      ctx.strokeStyle = err <= 0.05 ? TEXT_PRIMARY : err <= 0.12 ? SIGNAL_ORANGE : FAULT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a1) * r1 * unitR, cy + Math.sin(a1) * r1 * unitR);
      ctx.lineTo(cx + Math.cos(a2) * r2 * unitR, cy + Math.sin(a2) * r2 * unitR);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `400 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SWEEP GATE', cx, cy + unitR * 0.55);
  }

  // Right stats column
  const sx = x + w * 0.67;
  const rows: Array<[string, string, string]> = [
    [
      'Avg Error',
      stick.sampledSectors > 0 ? `${stick.avgErrorPct.toFixed(1)}%` : '—',
      stick.sampledSectors === 0
        ? TEXT_MUTED
        : stick.avgErrorPct <= 6
          ? OPTIMAL
          : stick.avgErrorPct <= 12
            ? WARN
            : FAULT,
    ],
    ['Coverage', `${stick.sampledSectors}/72`, TEXT_PRIMARY],
    [
      'Rest Offset',
      `${stick.restOffsetPct.toFixed(1)}%`,
      stick.restOffsetPct <= stick.deadzonePct ? OPTIMAL : WARN,
    ],
    ['Deadzone', `${stick.deadzonePct}%`, TEXT_SECONDARY],
  ];

  rows.forEach(([label, val, color], idx) => {
    const ry = y + 48 + idx * 58;
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `500 10px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, sx, ry);
    ctx.fillStyle = color;
    ctx.font = `500 21px ${FONT_MONO}`;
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
  const half = Math.floor(w / 2);

  const left = drawPanelFrame(
    ctx,
    x,
    y,
    half,
    h,
    'Left Stick Circularity',
    `${snap.leftStick.sampledSectors}/72 sectors`,
  );
  drawMiniCircularityRadar(ctx, snap.leftStick, left.px, left.py, left.pw, left.ph);

  const right = drawPanelFrame(
    ctx,
    x + half - 1,
    y,
    w - half + 1,
    h,
    'Right Stick Circularity',
    `${snap.rightStick.sampledSectors}/72 sectors`,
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
  const panel = drawPanelFrame(
    ctx,
    x,
    y,
    w,
    h,
    'Potentiometer Oscilloscope',
    `THR (#22C55E) · BRK (#EF4444) · CLT (#38BDF8) · ${snap.totalSpikes} spikes`,
  );

  const padL = 48;
  const padR = 18;
  const padT = 26;
  const padB = 26;
  const pw = panel.pw - padL - padR;
  const ph = panel.ph - padT - padB;
  const bottomY = panel.py + padT + ph;

  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const pct of [0, 25, 50, 75, 100]) {
    const gy = bottomY - (pct / 100) * ph;
    ctx.strokeStyle =
      pct === 0 || pct === 100 ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(panel.px + padL, gy);
    ctx.lineTo(panel.px + panel.pw - padR, gy);
    ctx.stroke();
    ctx.fillStyle = TEXT_MUTED;
    ctx.fillText(`${pct}%`, panel.px + padL - 8, gy);
  }

  const count = snap.scopeThrottle.length;
  if (count < 2) {
    ctx.fillStyle = TEXT_MUTED;
    ctx.textAlign = 'center';
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillText(
      'NO PEDAL OSCILLOSCOPE TRACE CAPTURED',
      panel.px + padL + pw / 2,
      panel.py + padT + ph / 2,
    );
    return;
  }

  const stepX = pw / Math.max(1, count - 1);

  // Top-edge spike ticks + vertical hairlines
  for (let i = 0; i < count; i++) {
    const mask = snap.scopeSpikeMask[i];
    if (!mask) continue;
    const px = panel.px + padL + i * stepX;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, panel.py + padT);
    ctx.lineTo(px, bottomY);
    ctx.stroke();

    ctx.fillStyle = mask & 2 ? FAULT : WARN;
    ctx.fillRect(px - 1.5, panel.py + padT - 11, 3, 9);
  }

  const drawTrace = (buf: number[], color: string) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    for (let i = 0; i < count; i++) {
      const px = panel.px + padL + i * stepX;
      const py = bottomY - Math.max(0, Math.min(1, buf[i])) * ph;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  drawTrace(snap.scopeClutch, SECONDARY);
  drawTrace(snap.scopeThrottle, OPTIMAL);
  drawTrace(snap.scopeBrake, FAULT);
}

function buildKpis(snapshot: ExportSnapshot): CardKpi[] {
  switch (snapshot.kind) {
    case 'mouse':
      return [
        {
          label: 'Peak Polling',
          value: `${Math.round(snapshot.peakHz)}`,
          unit: 'Hz',
          color: snapshot.peakHz > 0 ? TEXT_PRIMARY : TEXT_MUTED,
          hero: true,
        },
        {
          label: 'Average',
          value: snapshot.sampleCount > 0 ? `${Math.round(snapshot.avgHz)}` : '—',
          unit: snapshot.sampleCount > 0 ? 'Hz' : undefined,
          color: snapshot.sampleCount > 0 ? TEXT_PRIMARY : TEXT_MUTED,
        },
        {
          label: 'Mean Interval',
          value: snapshot.sampleCount > 0 ? snapshot.meanIntervalMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
          color: snapshot.sampleCount > 0 ? TEXT_PRIMARY : TEXT_MUTED,
        },
        {
          label: 'Jitter σ',
          value: snapshot.sampleCount > 1 ? snapshot.stdDevMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 1 ? 'ms' : undefined,
          color:
            snapshot.sampleCount <= 1
              ? TEXT_MUTED
              : snapshot.stdDevMs < 0.35
                ? OPTIMAL
                : snapshot.stdDevMs < 1.0
                  ? WARN
                  : FAULT,
        },
        {
          label: 'P99',
          value: snapshot.sampleCount > 0 ? snapshot.p99IntervalMs.toFixed(2) : '—',
          unit: snapshot.sampleCount > 0 ? 'ms' : undefined,
          color: snapshot.sampleCount > 0 ? TEXT_PRIMARY : TEXT_MUTED,
        },
        {
          label: 'Chatter',
          value: `${snapshot.totalChatter}`,
          color: snapshot.totalChatter > 0 ? FAULT : OPTIMAL,
          sub: `${snapshot.totalClicks} clicks`,
        },
      ];
    case 'keyboard':
      return [
        {
          label: 'Shortest Tap',
          value: snapshot.shortestTapMs !== null ? snapshot.shortestTapMs.toFixed(1) : '—',
          unit: snapshot.shortestTapMs !== null ? 'ms' : undefined,
          color: snapshot.shortestTapMs !== null ? TEXT_PRIMARY : TEXT_MUTED,
          hero: true,
        },
        {
          label: 'Avg Tap',
          value: snapshot.avgTapMs !== null ? snapshot.avgTapMs.toFixed(1) : '—',
          unit: snapshot.avgTapMs !== null ? 'ms' : undefined,
          color: snapshot.avgTapMs !== null ? TEXT_PRIMARY : TEXT_MUTED,
          sub: `${snapshot.totalTaps} taps`,
        },
        {
          label: 'Max NKRO',
          value: `${snapshot.maxNkro}`,
          unit: 'keys',
          color: snapshot.maxNkro > 0 ? TEXT_PRIMARY : TEXT_MUTED,
          sub: `${snapshot.testedCount}/87`,
        },
        {
          label: 'Scan Est.',
          value:
            snapshot.scanMinDeltaMs !== null ? snapshot.scanMinDeltaMs.toFixed(2) : '—',
          unit: snapshot.scanMinDeltaMs !== null ? 'ms' : undefined,
          color: snapshot.scanMinDeltaMs !== null ? WARN : TEXT_MUTED,
          sub:
            snapshot.scanEstimatedHz !== null ? `~${snapshot.scanEstimatedHz}Hz` : undefined,
        },
        {
          label: 'SOCD Clean',
          value:
            snapshot.socdCleanRatePct !== null
              ? `${Math.round(snapshot.socdCleanRatePct)}`
              : '—',
          unit: snapshot.socdCleanRatePct !== null ? '%' : undefined,
          color: snapshot.socdCleanRatePct !== null ? OPTIMAL : TEXT_MUTED,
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
          color:
            snapshot.socdAvgOffsetMs === null
              ? TEXT_MUTED
              : Math.abs(snapshot.socdAvgOffsetMs) < 10
                ? OPTIMAL
                : snapshot.socdAvgOffsetMs > 0
                  ? WARN
                  : SECONDARY,
        },
      ];
    case 'gamepad-controller':
      return [
        {
          label: 'L-Stick Error',
          value:
            snapshot.leftStick.sampledSectors > 0
              ? snapshot.leftStick.avgErrorPct.toFixed(1)
              : '—',
          unit: snapshot.leftStick.sampledSectors > 0 ? '%' : undefined,
          color:
            snapshot.leftStick.sampledSectors === 0
              ? TEXT_MUTED
              : snapshot.leftStick.avgErrorPct <= 6
                ? OPTIMAL
                : snapshot.leftStick.avgErrorPct <= 12
                  ? WARN
                  : FAULT,
          sub: `${snapshot.leftStick.sampledSectors}/72`,
          hero: true,
        },
        {
          label: 'R-Stick Error',
          value:
            snapshot.rightStick.sampledSectors > 0
              ? snapshot.rightStick.avgErrorPct.toFixed(1)
              : '—',
          unit: snapshot.rightStick.sampledSectors > 0 ? '%' : undefined,
          color:
            snapshot.rightStick.sampledSectors === 0
              ? TEXT_MUTED
              : snapshot.rightStick.avgErrorPct <= 6
                ? OPTIMAL
                : snapshot.rightStick.avgErrorPct <= 12
                  ? WARN
                  : FAULT,
          sub: `${snapshot.rightStick.sampledSectors}/72`,
        },
        {
          label: 'Effective Rate',
          value: `${Math.round(snapshot.effectiveHz)}`,
          unit: 'Hz',
          color: snapshot.effectiveHz > 0 ? TEXT_PRIMARY : TEXT_MUTED,
        },
        {
          label: 'Rest Offset',
          value: `${snapshot.leftStick.restOffsetPct.toFixed(1)}/${snapshot.rightStick.restOffsetPct.toFixed(1)}`,
          unit: '%',
          color:
            snapshot.leftStick.restOffsetPct <= snapshot.leftStick.deadzonePct &&
            snapshot.rightStick.restOffsetPct <= snapshot.rightStick.deadzonePct
              ? OPTIMAL
              : WARN,
        },
      ];
    case 'gamepad-wheel':
      return [
        {
          label: 'Steering Lock',
          value: `${snapshot.steeringLockDeg}`,
          unit: '°',
          color: TEXT_PRIMARY,
          sub: `${snapshot.steeringAngleDeg >= 0 ? '+' : ''}${snapshot.steeringAngleDeg.toFixed(1)}°`,
          hero: true,
        },
        {
          label: 'Signal Health',
          value: snapshot.signalHealth,
          color:
            snapshot.signalHealth === 'Spiking'
              ? FAULT
              : snapshot.signalHealth === 'Noisy'
                ? WARN
                : OPTIMAL,
        },
        {
          label: 'Peak Noise',
          value: snapshot.peakNoisePct.toFixed(2),
          unit: '%',
          color: snapshot.peakNoisePct > 0.8 ? WARN : TEXT_PRIMARY,
        },
        {
          label: 'Total Spikes',
          value: `${snapshot.totalSpikes}`,
          color: snapshot.totalSpikes > 0 ? FAULT : OPTIMAL,
          sub: `Brake ${snapshot.brakeSpikes}`,
        },
        {
          label: 'Effective Rate',
          value: `${Math.round(snapshot.effectiveHz)}`,
          unit: 'Hz',
          color: snapshot.effectiveHz > 0 ? TEXT_PRIMARY : TEXT_MUTED,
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
  ctx.fillStyle = BG_CANVAS;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle top 2px Signal Orange hairline bar
  ctx.fillStyle = SIGNAL_ORANGE;
  ctx.fillRect(0, 0, CARD_WIDTH, 2);

  // Crisp outer 1px border
  ctx.strokeStyle = BORDER_STRONG;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, CARD_WIDTH - 1, CARD_HEIGHT - 1);

  const meta = getModuleMeta(snapshot);
  const padX = 28;

  // --- Header Band (y = 0..64) ---
  ctx.fillStyle = SIGNAL_ORANGE;
  ctx.fillRect(padX, 27, 8, 8);

  ctx.fillStyle = TEXT_PRIMARY;
  ctx.font = `600 15px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('INPUTLAB', padX + 18, 31.5);

  const sepX = padX + 114;
  ctx.strokeStyle = BORDER_HAIRLINE;
  ctx.beginPath();
  ctx.moveTo(sepX, 22);
  ctx.lineTo(sepX, 41);
  ctx.stroke();

  ctx.fillStyle = TEXT_SECONDARY;
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.fillText(meta.tag, sepX + 14, 31.5);

  let leftEnd = sepX + 14 + ctx.measureText(meta.tag).width + 14;
  if (meta.isSimulated) {
    ctx.fillStyle = WARN;
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillText('[SIMULATED]', leftEnd, 31.5);
    leftEnd += ctx.measureText('[SIMULATED]').width + 14;
  }

  // Right-aligned Device Name + Timestamp
  const maxLabelW = Math.max(180, CARD_WIDTH - padX - leftEnd - 12);
  const cleanLabel = deviceLabel.trim() || 'Unnamed Peripheral';
  ctx.fillStyle = TEXT_PRIMARY;
  ctx.font = `500 15px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(truncateText(ctx, cleanLabel, maxLabelW), CARD_WIDTH - padX, 30);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.fillText(formatDateStamp(snapshot.capturedAt), CARD_WIDTH - padX, 47);

  // Header bottom hairline
  ctx.strokeStyle = BORDER_HAIRLINE;
  ctx.beginPath();
  ctx.moveTo(0, 62.5);
  ctx.lineTo(CARD_WIDTH, 62.5);
  ctx.stroke();

  // --- Flush KPI Strip ---
  drawKpiStrip(ctx, padX, 80, CARD_WIDTH - padX * 2, 98, buildKpis(snapshot));

  // --- Primary Visuals ---
  const visY = 194;
  const visH = 380;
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

  // --- Footer Strip ---
  ctx.strokeStyle = BORDER_HAIRLINE;
  ctx.beginPath();
  ctx.moveTo(0, 592.5);
  ctx.lineTo(CARD_WIDTH, 592.5);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `400 10px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('INPUTLAB 1.0 · CLIENT-SIDE DIAGNOSTICS · ZERO TELEMETRY', padX, 611);

  ctx.textAlign = 'right';
  ctx.fillStyle = TEXT_SECONDARY;
  ctx.fillText(meta.envNote, CARD_WIDTH - padX, 611);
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
