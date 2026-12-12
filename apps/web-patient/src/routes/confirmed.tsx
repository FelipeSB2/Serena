import { useEffect } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Check, CalendarDays } from 'lucide-react';
import { Button, Card } from '@serena/ui';
import { useExperience } from '../experience/settings';
import { feedback } from '../experience/feedback';

/** Folha orgânica que flutua na celebração (referência visual: "confete" de folhas). */
function FloatingLeaf({
  className,
  delay,
  color,
}: {
  className: string;
  delay: number;
  color: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`absolute size-4 ${className}`}
      style={{ animationDelay: `${delay}s` }}
    >
      <path
        d="M12 2C7 6 4 10 4 14a8 8 0 0 0 16 0c0-4-3-8-8-12Z"
        fill={color}
        opacity="0.65"
      />
    </svg>
  );
}

/**
 * F3.4 — confirmação pós-agendamento REAL (horário vem do agendamento criado).
 * Experiência Serena: celebração com folhas orgânicas (não confete geométrico),
 * anel que "brotá" com física de mola e som/tátil de sucesso quando habilitados.
 */
export function ConfirmedScreen() {
  const navigate = useNavigate();
  const { when } = useSearch({ from: '/agendamento-confirmado' });
  const { effectiveAnimations } = useExperience();

  // Suporte sensorial opcional (plano §3): o momento merece um acorde suave.
  useEffect(() => {
    feedback('success');
  }, []);

  return (
    <div className="relative mx-auto flex min-h-[70vh] w-full max-w-lg flex-col items-center justify-center gap-6 overflow-hidden rounded-card p-8 text-center">
      {/* Aurora local atrás da celebração */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-aurora opacity-60" />

      {/* Folhas orgânicas flutuando (sem confete geométrico) */}
      {effectiveAnimations ? (
        <>
          <FloatingLeaf className="left-8 top-14 animate-drift" delay={0} color="#5F7D68" />
          <FloatingLeaf className="right-10 top-20 animate-drift" delay={1.4} color="#B4A3D6" />
          <FloatingLeaf className="bottom-24 left-14 animate-drift" delay={2.6} color="#EFBD9E" />
          <FloatingLeaf className="bottom-32 right-16 animate-drift" delay={0.8} color="#7B9CC4" />
          <FloatingLeaf className="left-1/2 top-10 animate-drift" delay={3.4} color="#5F7D68" />
        </>
      ) : null}

      <span
        className={`grid size-20 place-items-center rounded-full bg-gradient-ocean text-white shadow-lift ${
          effectiveAnimations ? 'animate-bloom' : ''
        }`}
      >
        <Check className="size-10" strokeWidth={3} aria-hidden="true" />
      </span>

      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">Agendamento realizado!</h1>
        <p className="mt-1 text-sm text-ink-muted">Seu atendimento foi agendado com sucesso.</p>
      </div>

      <Card className="flex w-full items-center justify-center bg-glass-strong ring-glass">
        <div className="flex items-center gap-3">
          <CalendarDays className="size-6 text-primary" aria-hidden="true" />
          <p className="text-sm font-bold text-ink">{when ?? 'Sessão confirmada'}</p>
        </div>
      </Card>

      <div className="flex w-full flex-col items-center gap-3">
        <Button size="lg" className="w-full" onClick={() => void navigate({ to: '/historico' })}>
          Ver meus atendimentos
        </Button>
        <Link to="/" className="text-sm font-bold text-primary underline">
          Voltar para o início
        </Link>
      </div>
    </div>
  );
}
