import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck2, CalendarDays, ChevronRight, Clock3, Briefcase } from 'lucide-react';
import { formatBRL, formatDateBR, firstName } from '@serena/contracts';
import { Badge, Button, Card } from '@serena/ui';
import { useAuth } from '../auth';
import {
  APPOINTMENT_STATUS_LABEL,
  fetchActivePackages,
  fetchMyAppointments,
  fetchMyCredits,
  formatWhenLocal,
} from '../api';

/** Home do paciente — referência "Olá, Maria!" (saldo + agendar + próximos + atalhos). */
export function HomeScreen() {
  const { user } = useAuth();
  const packages = useQuery({
    queryKey: ['patient-packages'],
    queryFn: fetchActivePackages,
  });
  // Saldo REAL de créditos (F2.2); enquanto não há créditos, mostramos 0.
  const credits = useQuery({ queryKey: ['my-credits'], queryFn: fetchMyCredits });
  const sessionsLeft = credits.data?.balance.available ?? 0;
  const nextExpiry = credits.data?.lots.find((l) => l.expiresAt)?.expiresAt ?? null;

  // Próximos atendimentos REAIS (F3.4): SCHEDULED/AWAITING a partir de agora
  // (instante capturado uma vez por montagem — render puro).
  const [loadedAtMs] = useState(() => Date.now());
  const appointments = useQuery({ queryKey: ['my-appointments'], queryFn: fetchMyAppointments });
  const upcoming = (appointments.data ?? [])
    .filter((a) => ['SCHEDULED', 'AWAITING_RESCHEDULE'].includes(a.status))
    .filter((a) => new Date(a.startsAt).getTime() >= loadedAtMs - 3_600_000)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 3);

  const name = user ? firstName(user.name) : '';

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">Olá, {name}!</h1>
        <p className="text-sm text-ink-muted">Que bom ter você aqui.</p>
      </div>

      <section
        aria-label="Saldo de sessões"
        className="relative overflow-hidden rounded-card bg-cream p-5 shadow-soft"
      >
        <p className="text-xs font-bold uppercase tracking-wide text-ink/60">Seu saldo</p>
        <div className="mt-1 flex items-end justify-between">
          <p className="font-brand text-4xl font-semibold text-ink">
            {sessionsLeft}{' '}
            <span className="text-lg font-normal">{sessionsLeft === 1 ? 'sessão' : 'sessões'}</span>
          </p>
          <CalendarDays className="size-8 text-primary" aria-hidden="true" />
        </div>
        <p className="mt-1 text-xs font-semibold text-ink/60">
          {nextExpiry
            ? `válidas até ${formatDateBR(nextExpiry)}`
            : 'compre um pacote para ganhar sessões'}
        </p>
      </section>

      <Link to="/agendar" className="block">
        <Button size="lg" className="w-full">
          Agendar atendimento
        </Button>
      </Link>

      <section aria-label="Próximos atendimentos">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">Seus próximos atendimentos</h2>
          <Link to="/historico" className="text-xs font-bold text-primary">
            Ver todos &gt;
          </Link>
        </div>
        {appointments.isLoading ? (
          <Card>
            <p className="text-sm text-ink-muted">Carregando…</p>
          </Card>
        ) : upcoming.length === 0 ? (
          <Card>
            <p className="text-sm text-ink-muted">
              Nenhum atendimento agendado — escolha um dia para a sua próxima sessão.
            </p>
          </Card>
        ) : (
          upcoming.map((appt) => (
            <Card key={appt.appointmentId} className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-block-green text-primary">
                  <CalendarCheck2 className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-ink">{formatWhenLocal(appt.startsAt)}</p>
                  <p className="text-xs text-ink-muted">
                    {appt.sessionDurationMin} min ·{' '}
                    {APPOINTMENT_STATUS_LABEL[appt.status] ?? appt.status}
                  </p>
                </div>
              </div>
              <ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />
            </Card>
          ))
        )}
      </section>

      <section aria-label="Atalhos" className="grid grid-cols-3 gap-3">
        {[
          { to: '/pacotes', label: 'Meus pacotes', icon: Briefcase },
          { to: '/historico', label: 'Histórico', icon: Clock3 },
          { to: '/agendar', label: 'Cancelar / Remarcar', icon: CalendarDays },
        ].map(({ to, label, icon: Icon }) => (
          <Link
            key={label}
            to={to}
            className="flex flex-col items-center gap-2 rounded-card bg-card p-4 text-center shadow-soft transition-shadow hover:shadow-lift"
          >
            <span className="grid size-10 place-items-center rounded-full bg-primary/8 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-bold leading-tight text-ink">{label}</span>
          </Link>
        ))}
      </section>

      <section aria-label="Pacotes disponíveis">
        <h2 className="mb-2 text-base font-bold text-ink">Pacotes da clínica</h2>
        {packages.isLoading ? (
          <Card>
            <p className="text-sm text-ink-muted">Carregando catálogo…</p>
          </Card>
        ) : packages.data && packages.data.length > 0 ? (
          packages.data.map((pkg) => (
            <Card key={pkg.id} className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-ink">{pkg.name}</p>
                <p className="text-xs text-ink-muted">
                  {pkg.sessions} sessões · {pkg.sessionDurationMin} min · válidos por{' '}
                  {pkg.validityDays} dias
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-primary">{formatBRL(pkg.totalPriceCents)}</p>
                <Badge tone={pkg.status === 'ACTIVE' ? 'green' : 'neutral'}>
                  {pkg.status === 'ACTIVE' ? 'Disponível' : 'Indisponível'}
                </Badge>
              </div>
            </Card>
          ))
        ) : (
          <Card>
            <p className="text-sm text-ink-muted">
              Nenhum pacote disponível no momento — fale com a sua psicóloga.
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}
