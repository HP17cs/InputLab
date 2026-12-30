import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Gamepad2, Keyboard, Mouse, RotateCcw } from 'lucide-react';
import { MouseLab } from './modules/MouseLab';
import { KeyboardLab } from './modules/KeyboardLab';
import { GamepadLab } from './modules/GamepadLab';
import { ExportCardModal } from './components/ExportCardModal';
import type { ExportSnapshot } from './engines/exportTypes';

type LabTab = 'mouse' | 'keyboard' | 'gamepad';

export interface StatusIndicator {
  label: string;
  tone: 'signal' | 'optimal' | 'warn' | 'muted';
}

const TABS: readonly {
  id: LabTab;
  label: string;
  icon: typeof Mouse;
}[] = [
  { id: 'mouse', label: 'Mouse', icon: Mouse },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard },
  { id: 'gamepad', label: 'Gamepad & Rig', icon: Gamepad2 },
] as const;

const LED_CLASS: Record<StatusIndicator['tone'], string> = {
  signal: 'bg-[#FF5500]',
  optimal: 'bg-[#22C55E]',
  warn: 'bg-[#EAB308]',
  muted: 'bg-[#52525B]',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<LabTab>('mouse');
  const [status, setStatus] = useState<StatusIndicator>({
    label: 'READY',
    tone: 'optimal',
  });
  const resetHandlerRef = useRef<(() => void) | null>(null);
  const exportHandlerRef = useRef<(() => ExportSnapshot) | null>(null);
  const [exportSnapshot, setExportSnapshot] = useState<ExportSnapshot | null>(null);

  const handleReset = useCallback(() => {
    resetHandlerRef.current?.();
  }, []);

  const handleExport = useCallback(() => {
    const snap = exportHandlerRef.current?.();
    if (snap) {
      setExportSnapshot(snap);
    }
  }, []);

  const handleStatusChange = useCallback((next: StatusIndicator) => {
    setStatus((prev) =>
      prev.label === next.label && prev.tone === next.tone ? prev : next,
    );
  }, []);

  // Global Alt+R reset shortcut (disabled while export modal / dialog is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exportSnapshot || document.querySelector('dialog[open]')) return;
      if (e.altKey && e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        resetHandlerRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [exportSnapshot]);

  return (
    <div className="flex min-h-screen flex-col bg-[#0A0A0B] text-[#F4F4F5]">
      {/* 48px Ultra-Clean Top Instrument Bar */}
      <header className="sticky top-0 z-30 h-12 border-b border-white/[0.08] bg-[#0A0A0B]">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4">
          <div className="flex h-full items-center gap-5">
            {/* Minimal Wordmark */}
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-[1px] bg-[#FF5500]"
              />
              <span className="text-xs font-semibold tracking-[0.12em] text-[#F4F4F5]">
                INPUTLAB
              </span>
            </div>

            <span aria-hidden="true" className="h-4 w-px bg-white/[0.08]" />

            {/* Flat Underline Navigation Tabs */}
            <nav
              role="tablist"
              aria-label="Diagnostic instruments"
              className="flex h-full items-center gap-1 sm:gap-2"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    id={`tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`panel-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative inline-flex h-full items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-[#FF5500] sm:px-3 ${
                      selected
                        ? 'text-[#F4F4F5]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        selected ? 'text-[#FF5500]' : 'text-[#52525B]'
                      }`}
                    />
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{tab.label.split(' ')[0]}</span>
                    {selected ? (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#FF5500]"
                      />
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Status LED + Monochrome Utility Buttons */}
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 lg:flex">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${LED_CLASS[status.tone]}`}
              />
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#A1A1AA]">
                {status.label}
              </span>
            </div>

            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-white/[0.08] lg:block"
            />

            <button
              type="button"
              onClick={handleExport}
              title="Export 1200×630 PNG benchmark card"
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-white/[0.12] bg-[#111113] px-2.5 text-[11px] font-medium text-[#F4F4F5] transition-colors hover:border-white/[0.24] hover:bg-[#18181B] focus-visible:outline focus-visible:outline-[#FF5500]"
            >
              <Download className="h-3 w-3 text-[#A1A1AA]" />
              <span className="hidden sm:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Reset current lab telemetry (Alt+R)"
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-white/[0.12] bg-[#111113] px-2.5 text-[11px] font-medium text-[#F4F4F5] transition-colors hover:border-[#EF4444]/60 hover:text-[#EF4444] focus-visible:outline focus-visible:outline-[#FF5500]"
            >
              <RotateCcw className="h-3 w-3 text-[#A1A1AA]" />
              <span>Reset</span>
              <kbd className="hidden font-mono text-[9px] text-[#52525B] sm:inline">
                Alt+R
              </kbd>
            </button>
          </div>
        </div>
      </header>

      {/* Main Instrument Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-3">
        <div
          role="tabpanel"
          id={`panel-${activeTab}`}
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === 'mouse' ? (
            <MouseLab
              resetHandlerRef={resetHandlerRef}
              exportHandlerRef={exportHandlerRef}
              onStatusChange={handleStatusChange}
            />
          ) : activeTab === 'keyboard' ? (
            <KeyboardLab
              resetHandlerRef={resetHandlerRef}
              exportHandlerRef={exportHandlerRef}
              onStatusChange={handleStatusChange}
            />
          ) : (
            <GamepadLab
              resetHandlerRef={resetHandlerRef}
              exportHandlerRef={exportHandlerRef}
              onStatusChange={handleStatusChange}
            />
          )}
        </div>
      </main>

      {/* Compact 28px Bottom Telemetry Status Bar */}
      <footer className="h-7 border-t border-white/[0.08] bg-[#0A0A0B]">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 font-mono text-[10px] text-[#52525B]">
          <span className="truncate">
            INPUTLAB 1.0 · CLIENT-SIDE · ZERO TELEMETRY · MIT
          </span>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden sm:inline">ALT+R RESET</span>
            <a
              href="https://github.com/HP17cs/InputLab"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
            >
              GITHUB
            </a>
          </div>
        </div>
      </footer>

      <ExportCardModal
        snapshot={exportSnapshot}
        onClose={() => setExportSnapshot(null)}
      />
    </div>
  );
}
