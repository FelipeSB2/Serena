import { Link, useNavigate } from '@tanstack/react-router';
import { Check, CalendarDays } from 'lucide-react';
import { Avatar, Button, Card, DemoBadge } from '@serena/ui';
import { fixtureUpcoming } from '@serena/contracts';

/** Referência "Agendamento realizado!" — confirmação pós-agendamento (demo, Fase 3). */
export function ConfirmedScreen() {
  const navigate = useNavigate();
  const appt = fixtureUpcoming[0]!;

  return (
    <div className="relative mx-auto flex min-h-[70vh] w-full max-w-lg flex-col items-center justify-center gap-6 overflow-hidden rounded-card bg-gradient-to-b from-block-green/50 via-surface to-surface p-8 text-center">
      <span
        aria-hidden="true"
        className="absolute -left-6 -top-6 size-24 rounded-full bg-leaf/20 blur-xl"
      />
      <span
        aria-hidden="true"
        className="absolute -bottom-8 -right-4 size-28 rounded-full bg-gold/20 blur-xl"
      />

      <span className="grid size-20 place-items-center rounded-full bg-primary text-white shadow-lift">
        <Check className="size-10" strokeWidth={3} aria-hidden="true" />
      </span>

      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">Agendamento realizado!</h1>
        <p className="mt-1 text-sm text-ink-muted">Seu atendimento foi agendado com sucesso.</p>
        <DemoBadge className="mt-3" />
      </div>

      <Card className="flex w-full items-center justify-between bg-cream">
        <div className="flex items-center gap-3">
          <CalendarDays className="size-6 text-primary" aria-hidden="true" />
          <p className="text-sm font-bold text-ink">{appt.when}</p>
        </div>
        <div className="flex items-center gap-2">
          <Avatar name={appt.professionalName} size="sm" />
          <div className="text-left">
            <p className="text-xs font-bold text-ink">Com {appt.professionalName}</p>
            <p className="text-[11px] text-ink-muted">Psicóloga</p>
          </div>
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
