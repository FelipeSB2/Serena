import { cn } from '../lib/utils';

export interface ProgressProps {
  value: number;
  max: number;
  label: string;
  className?: string;
}

export function Progress({ value, max, label, className }: ProgressProps) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-label={label}
      className={cn('h-2.5 w-full overflow-hidden rounded-pill bg-ink/8', className)}
    >
      <div className="h-full rounded-pill bg-success transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}
