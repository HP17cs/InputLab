export type TelemetryTone =
  | 'default'
  | 'signal'
  | 'optimal'
  | 'warn'
  | 'fault'
  | 'secondary'
  | 'muted';

export interface TelemetryCell {
  label: string;
  value: string;
  unit?: string;
  subtitle?: string;
  tone?: TelemetryTone;
  hero?: boolean;
}

export interface TelemetryStripProps {
  cells: TelemetryCell[];
  className?: string;
}

const VALUE_TONE_CLASS: Record<TelemetryTone, string> = {
  default: 'text-[#F4F4F5]',
  signal: 'text-[#FF5500]',
  optimal: 'text-[#22C55E]',
  warn: 'text-[#EAB308]',
  fault: 'text-[#EF4444]',
  secondary: 'text-[#38BDF8]',
  muted: 'text-[#52525B]',
};

export function TelemetryStrip({ cells, className = '' }: TelemetryStripProps) {
  const desktopCols = cells
    .map((c) => (c.hero ? '1.45fr' : '1fr'))
    .join(' ');

  return (
    <div
      className={`grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-3 lg:[grid-template-columns:var(--strip-cols)] ${className}`}
      style={{ '--strip-cols': desktopCols } as React.CSSProperties}
    >
      {cells.map((cell) => {
        const tone = cell.tone ?? 'default';
        return (
          <div
            key={cell.label}
            className={`flex min-w-0 flex-col justify-between bg-[#111113] ${
              cell.hero ? 'col-span-2 px-4 py-3 sm:col-span-1' : 'px-3.5 py-2.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium text-[#A1A1AA]">
                {cell.label}
              </span>
              {cell.subtitle ? (
                <span className="hidden truncate font-mono text-[10px] text-[#52525B] sm:inline">
                  {cell.subtitle}
                </span>
              ) : null}
            </div>

            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span
                className={`font-mono font-medium leading-none tracking-tight tabular-nums ${
                  cell.hero ? 'text-3xl sm:text-[34px]' : 'text-xl'
                } ${VALUE_TONE_CLASS[tone]}`}
              >
                {cell.value}
              </span>
              {cell.unit ? (
                <span className="font-mono text-[11px] font-normal text-[#52525B]">
                  {cell.unit}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
