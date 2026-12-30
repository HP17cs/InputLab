export type KpiAccent = 'cyan' | 'emerald' | 'amber' | 'rose' | 'neutral';

export interface KpiCardProps {
  label: string;
  value: string;
  unit?: string;
  accent?: KpiAccent;
  subtitle?: string;
  compact?: boolean;
}

const VALUE_ACCENT_CLASS: Record<KpiAccent, string> = {
  cyan: 'text-[#22D3EE]',
  emerald: 'text-[#10B981]',
  amber: 'text-[#F59E0B]',
  rose: 'text-[#F43F5E]',
  neutral: 'text-slate-100',
};

const BAR_ACCENT_CLASS: Record<KpiAccent, string> = {
  cyan: 'bg-[#22D3EE]/70',
  emerald: 'bg-[#10B981]/70',
  amber: 'bg-[#F59E0B]/70',
  rose: 'bg-[#F43F5E]/70',
  neutral: 'bg-slate-600/50',
};

export function KpiCard({
  label,
  value,
  unit,
  accent = 'neutral',
  subtitle,
  compact = false,
}: KpiCardProps) {
  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-[#1E2530] bg-[#11151C] ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-0 top-0 bottom-0 w-[2px] ${BAR_ACCENT_CLASS[accent]}`}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-slate-400">
          {label}
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span
          className={`font-mono font-semibold tabular-nums leading-none tracking-tight ${
            compact ? 'text-xl' : 'text-2xl'
          } ${VALUE_ACCENT_CLASS[accent]}`}
        >
          {value}
        </span>
        {unit ? (
          <span className="font-mono text-[11px] font-medium text-slate-500">
            {unit}
          </span>
        ) : null}
      </div>
      {subtitle ? (
        <p className="mt-1.5 truncate font-mono text-[10px] text-slate-500">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}
