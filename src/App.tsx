import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Gamepad2,
  Keyboard,
  Mouse,
  RotateCcw,
} from 'lucide-react';
import { MouseLab } from './modules/MouseLab';
import { KeyboardLab } from './modules/KeyboardLab';
import { GamepadLab } from './modules/GamepadLab';
import { ExportCardModal } from './components/ExportCardModal';
import type { ExportSnapshot } from './engines/exportTypes';

type LabTab = 'mouse' | 'keyboard' | 'gamepad';

interface StatusIndicator {
  label: string;
  tone: 'cyan' | 'emerald' | 'amber';
}

const TABS: readonly {
  id: LabTab;
  label: string;
  badge?: string;
  icon: typeof Mouse;
}[] = [
  { id: 'mouse', label: 'Mouse Lab', icon: Mouse },
  { id: 'keyboard', label: 'Keyboard Lab', icon: Keyboard },
  { id: 'gamepad', label: 'Gamepad & Wheel', icon: Gamepad2 },
] as const;

const STATUS_DOT_CLASS: Record<StatusIndicator['tone'], string> = {
  cyan: 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.75)]',
  emerald: 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.75)]',
  amber: 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.75)]',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<LabTab>('mouse');
  const [status, setStatus] = useState<StatusIndicator>({
    label: 'LIVE TELEMETRY',
    tone: 'cyan',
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

  // Global Alt+R reset shortcut (disabled while a modal dialog is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.altKey && e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        resetHandlerRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#090B0E] text-slate-100">
      {/* Top Telemetry Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1E2530] bg-[#090B0E]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/10 text-cyan-300">
              <Activity className="h-4 w-4" />
            </div>
            <div className="leading-none">
              <div className="flex items-baseline gap-1.5">
                <span className="text-sm font-bold tracking-tight text-white">
                  Input<span className="text-cyan-400">Lab</span>
                </span>
                <span className="hidden rounded border border-[#1E2530] bg-[#11151C] px-1 py-0.5 font-mono text-[9px] text-slate-400 sm:inline">
                  v1.0
                </span>
              </div>
              <span className="hidden font-mono text-[9px] uppercase tracking-[0.14em] text-slate-500 sm:block">
                Peripheral Telemetry
              </span>
            </div>
          </div>

          {/* Primary Module Tabs */}
          <nav
            role="tablist"
            aria-label="Diagnostic labs"
            className="flex items-center gap-1 rounded-lg border border-[#1E2530] bg-[#11151C] p-1"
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
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-cyan-400 sm:px-3 ${
                    selected
                      ? 'bg-[#192230] text-white shadow-[inset_0_0_0_1px_rgba(34,211,238,0.35)]'
                      : 'text-slate-400 hover:bg-[#161C26] hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      selected ? 'text-cyan-400' : 'text-slate-500'
                    }`}
                  />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.label.split(' ')[0]}</span>
                  {tab.badge ? (
                    <span className="rounded bg-amber-500/15 px-1 py-0.2 font-mono text-[9px] font-semibold text-amber-300">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Session Status + Reset Shortcut */}
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-[#1E2530] bg-[#11151C] px-2.5 py-1 lg:flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASS[status.tone]}`}
              />
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-300">
                {status.label}
              </span>
            </div>

            <button
              type="button"
              onClick={handleExport}
              title="Export shareable 1200×630 PNG benchmark card"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/20 focus-visible:outline focus-visible:outline-cyan-400"
            >
              <Camera className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export Card</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Reset current lab telemetry (Alt+R)"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#1E2530] bg-[#11151C] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 focus-visible:outline focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
              <kbd className="hidden rounded border border-[#2A3444] bg-[#090B0E] px-1 py-0.5 font-mono text-[9px] text-slate-400 sm:inline">
                Alt+R
              </kbd>
            </button>
          </div>
        </div>
      </header>

      {/* Active Diagnostic Workspace */}
      <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-4 sm:px-6 sm:py-5">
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

      {/* Minimal Technical Footer */}
      <footer className="border-t border-[#1E2530]/80 bg-[#090B0E]">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-2 px-4 py-3 font-mono text-[10px] text-slate-500 sm:px-6">
          <span>
            InputLab v1.0 • 100% Client-Side — Zero Data Leaves Your Browser • MIT License
          </span>
          <a
            href="https://github.com/inputlab/inputlab"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-400 transition-colors hover:text-cyan-300"
          >
            GitHub
          </a>
        </div>
      </footer>

      <ExportCardModal
        snapshot={exportSnapshot}
        onClose={() => setExportSnapshot(null)}
      />
    </div>
  );
}
