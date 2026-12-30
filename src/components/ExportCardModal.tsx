import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import type { ExportSnapshot } from '../engines/exportTypes';
import {
  buildExportFilename,
  exportCardToBlob,
  renderBenchmarkCard,
} from '../utils/exportCard';

export interface ExportCardModalProps {
  snapshot: ExportSnapshot | null;
  onClose: () => void;
}

function getStorageKey(snapshot: ExportSnapshot): string | null {
  if (snapshot.kind === 'mouse') return 'inputlab:device-label:mouse';
  if (snapshot.kind === 'keyboard') return 'inputlab:device-label:keyboard';
  return null;
}

function getInitialLabel(snapshot: ExportSnapshot): string {
  if (
    snapshot.kind === 'gamepad-controller' ||
    snapshot.kind === 'gamepad-wheel'
  ) {
    return snapshot.deviceName;
  }
  const key = getStorageKey(snapshot);
  if (key) {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved && saved.trim().length > 0) return saved;
    } catch {
      // Ignore storage access errors
    }
  }
  return snapshot.kind === 'mouse' ? 'Gaming Mouse' : 'Mechanical Keyboard';
}

export function ExportCardModal({ snapshot, onClose }: ExportCardModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const titleId = useId();
  const inputId = useId();

  const [deviceLabel, setDeviceLabel] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [copyMessage, setCopyMessage] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);

  // Sync dialog open/close and seed label when a new snapshot arrives
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (snapshot) {
      setDeviceLabel(getInitialLabel(snapshot));
      setCopyState('idle');
      setCopyMessage('');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [snapshot]);

  // Fallback light-dismiss for browsers without native `closedby="any"` support (e.g., Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, []);

  // Re-render live 1200×630 (2x HiDPI) preview whenever snapshot or device label changes
  useEffect(() => {
    if (!snapshot || !canvasRef.current) return;
    renderBenchmarkCard(canvasRef.current, snapshot, deviceLabel);
  }, [snapshot, deviceLabel]);

  const handleLabelChange = useCallback(
    (value: string) => {
      setDeviceLabel(value);
      if (snapshot) {
        const key = getStorageKey(snapshot);
        if (key) {
          try {
            window.localStorage.setItem(key, value);
          } catch {
            // Ignore storage errors
          }
        }
      }
    },
    [snapshot],
  );

  const handleDownload = useCallback(async () => {
    if (!snapshot) return;
    setIsDownloading(true);
    try {
      const blob = await exportCardToBlob(snapshot, deviceLabel);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildExportFilename(snapshot);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIsDownloading(false);
    }
  }, [snapshot, deviceLabel]);

  const handleCopyImage = useCallback(async () => {
    if (!snapshot) return;
    setCopyState('idle');
    setCopyMessage('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== 'function' ||
      typeof ClipboardItem === 'undefined'
    ) {
      setCopyState('error');
      setCopyMessage('Clipboard image copy is unsupported here — use Download PNG.');
      return;
    }

    try {
      const blob = await exportCardToBlob(snapshot, deviceLabel);
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ]);
      setCopyState('copied');
      window.setTimeout(() => {
        setCopyState('idle');
      }, 2000);
    } catch {
      setCopyState('error');
      setCopyMessage('Clipboard permission blocked — use Download PNG instead.');
    }
  }, [snapshot, deviceLabel]);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={onClose}
      className="telemetry-dialog m-auto w-[min(96vw,1000px)] overflow-hidden rounded-xl border border-[#1E2530] bg-[#11151C] p-0 text-slate-100 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[#1E2530] px-5 py-3.5">
        <div>
          <h2 id={titleId} className="text-sm font-semibold text-white">
            Export Benchmark Card
          </h2>
          <p className="font-mono text-[10px] text-slate-400">
            Pure-Canvas PNG • 1200×630 logical (2400×1260 HiDPI)
          </p>
        </div>

        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close export modal"
          className="rounded-md border border-[#1E2530] bg-[#090B0E] p-1.5 text-slate-400 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline focus-visible:outline-cyan-400"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        {/* Editable Device Label */}
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor={inputId}
            className="font-mono text-[11px] font-medium uppercase tracking-wider text-slate-400"
          >
            Hardware / Device Label
          </label>
          <input
            id={inputId}
            type="text"
            maxLength={64}
            value={deviceLabel}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="e.g., Custom 8K Mouse or Logitech G29"
            className="min-w-[240px] flex-1 rounded-md border border-[#2A3444] bg-[#090B0E] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500/70 focus:outline-none"
          />
        </div>

        {/* Live 1200×630 Card Preview */}
        <div className="overflow-hidden rounded-lg border border-[#1E2530] bg-[#090B0E]">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Preview of the shareable InputLab PNG benchmark card"
            className="block aspect-[1200/630] w-full h-auto"
          />
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-h-[18px] font-mono text-[11px] text-amber-300">
            {copyState === 'error' ? copyMessage : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyImage}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-cyan-400 ${
                copyState === 'copied'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-[#2A3444] bg-[#090B0E] text-slate-200 hover:border-cyan-500/50 hover:text-cyan-100'
              }`}
            >
              {copyState === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Image</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25 focus-visible:outline focus-visible:outline-cyan-400 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isDownloading ? 'Encoding…' : 'Download PNG'}</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
