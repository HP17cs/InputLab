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

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (snapshot) {
      setDeviceLabel(getInitialLabel(snapshot));
      setCopyState('idle');
      setCopyMessage('');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [snapshot]);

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
      if (!inside) dialog.close();
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, []);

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
      setCopyMessage('Clipboard image copy unsupported — use Download PNG.');
      return;
    }

    try {
      const blob = await exportCardToBlob(snapshot, deviceLabel);
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ]);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setCopyMessage('Clipboard permission blocked — use Download PNG.');
    }
  }, [snapshot, deviceLabel]);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={onClose}
      className="telemetry-dialog m-auto w-[min(96vw,1000px)] overflow-hidden rounded-[6px] border border-white/[0.14] bg-[#111113] p-0 text-[#F4F4F5]"
    >
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-[1px] bg-[#FF5500]" />
          <h2 id={titleId} className="text-xs font-semibold tracking-[0.06em] uppercase text-[#F4F4F5]">
            Export Benchmark Card
          </h2>
          <span className="text-[#52525B]">·</span>
          <span className="font-mono text-[10px] text-[#52525B]">
            1200×630 PNG (2× HiDPI)
          </span>
        </div>

        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close export modal"
          className="rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] p-1 text-[#A1A1AA] transition-colors hover:border-white/[0.24] hover:text-[#F4F4F5] focus-visible:outline focus-visible:outline-[#FF5500]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3.5 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor={inputId}
            className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#A1A1AA]"
          >
            Device Label
          </label>
          <input
            id={inputId}
            type="text"
            maxLength={64}
            value={deviceLabel}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="e.g., Custom 8K Mouse or Logitech G29"
            className="h-8 min-w-[240px] flex-1 rounded-[3px] border border-white/[0.12] bg-[#0D0D0F] px-2.5 font-mono text-xs text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#FF5500] focus:outline-none"
          />
        </div>

        <div className="overflow-hidden rounded-[4px] border border-white/[0.08] bg-[#0A0A0B]">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Preview of the shareable InputLab PNG benchmark card"
            className="block aspect-[1200/630] w-full h-auto"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="min-h-[16px] font-mono text-[10.5px] text-[#EAB308]">
            {copyState === 'error' ? copyMessage : null}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyImage}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[3px] border px-3 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-[#FF5500] ${
                copyState === 'copied'
                  ? 'border-[#22C55E] bg-[#22C55E]/10 text-[#22C55E]'
                  : 'border-white/[0.14] bg-[#0D0D0F] text-[#F4F4F5] hover:border-white/[0.28] hover:bg-[#18181B]'
              }`}
            >
              {copyState === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  <span>Copy Image</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#FF5500] bg-[#FF5500] px-3 text-[11px] font-semibold text-[#0A0A0B] transition-colors hover:bg-[#FF6A1A] focus-visible:outline focus-visible:outline-[#F4F4F5] disabled:opacity-50"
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
