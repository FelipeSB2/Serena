import type { HTMLAttributes } from 'react';
import { cn } from '../lib/utils';

type Tone = 'green' | 'neutral' | 'orange' | 'purple' | 'teal';

const tones: Record<Tone, string> = {
  green: 'bg-block-green text-primary',
  neutral: 'bg-ink/5 text-ink-muted',
  orange: 'bg-alert/15 text-alert',
  purple: 'bg-purple/15 text-purple',
  teal: 'bg-teal/15 text-teal',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
}

export function Badge({ tone = 'neutral', className, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-pill px-3 py-1 text-xs font-semibold',
        tones[tone],
        className,
      )}
      {...rest}
    />
  );
}

/** Sinaliza dado de demonstração (fixture das Fases 2–6) — nunca esconder. */
export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      title="Módulo em construção (Fases 2–6 do plano) — dados de demonstração"
      className={cn(
        'inline-flex items-center gap-1 rounded-pill border border-gold/40 bg-cream/60 px-2.5 py-0.5 text-[11px] font-bold text-ink/70',
        className,
      )}
    >
      Demonstração
    </span>
  );
}
