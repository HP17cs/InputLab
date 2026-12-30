import { useEffect, useRef } from 'react';

export interface CanvasChartProps {
  className?: string;
  ariaLabel: string;
  /**
   * Called once per animation frame with CSS pixel dimensions (context is already
   * scaled by `window.devicePixelRatio` so drawing coordinates match CSS pixels).
   */
  onDraw: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
  ) => void;
  onResize?: (width: number, height: number, dpr: number) => void;
  active?: boolean;
}

export function CanvasChart({
  className = '',
  ariaLabel,
  onDraw,
  onResize,
  active = true,
}: CanvasChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(onDraw);
  const resizeRef = useRef(onResize);
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });

  useEffect(() => {
    drawRef.current = onDraw;
  }, [onDraw]);

  useEffect(() => {
    resizeRef.current = onResize;
  }, [onResize]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      const prev = sizeRef.current;
      if (prev.width !== width || prev.height !== height || prev.dpr !== dpr) {
        sizeRef.current = { width, height, dpr };
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        resizeRef.current?.(width, height, dpr);
      }
    };

    syncSize();

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(container);

    let rafId: number | null = null;
    let isSkipped = false;

    const renderFrame = (now: number) => {
      rafId = null;
      if (!active || document.hidden || isSkipped) return;
      const { width, height } = sizeRef.current;
      if (width > 0 && height > 0) {
        drawRef.current(ctx, width, height, now);
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const startLoop = () => {
      if (rafId === null && active && !document.hidden && !isSkipped) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleContentVisibility = (event: Event) => {
      const cvEvent = event as Event & { skipped?: boolean };
      isSkipped = Boolean(cvEvent.skipped);
      if (isSkipped) stopLoop();
      else startLoop();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    container.addEventListener(
      'contentvisibilityautostatechange',
      handleContentVisibility,
    );

    // Fallback pausing on older engines without content-visibility support
    let io: IntersectionObserver | null = null;
    if (!('contentVisibility' in document.documentElement.style)) {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          isSkipped = !visible;
          if (isSkipped) stopLoop();
          else startLoop();
        },
        { rootMargin: '200px' },
      );
      io.observe(container);
    }

    startLoop();

    return () => {
      stopLoop();
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      container.removeEventListener(
        'contentvisibilityautostatechange',
        handleContentVisibility,
      );
    };
  }, [active]);

  return (
    <div ref={containerRef} className={`relative w-full h-full min-h-0 min-w-0 overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={ariaLabel}
        className="absolute inset-0 block w-full h-full"
      />
    </div>
  );
}
