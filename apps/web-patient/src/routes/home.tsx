import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Briefcase,
  CalendarCheck2,
  CalendarDays,
  ChevronRight,
  Clock3,
  Feather,
  Sparkles,
} from 'lucide-react';
import { formatBRL, formatDateBR, firstName } from '@serena/contracts';
import { Badge, Button, Card } from '@serena/ui';
import { useAuth } from '../auth';
import { GenerativeGarden } from '../experience/garden';
import { useJournal } from '../experience/journal';
import { useExperience } from '../experience/settings';
import { useLiquidPress } from '../experience/press';
import {
  APPOINTMENT_STATUS_LABEL,
  fetchActivePackages,
  fetchMyAppointments,
  fetchMyCredits,
  formatWhenLocal,
} from '../api';

/** Saudação por período do dia (plano §5 — saudação personalizada). */
function greetingForNow(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return 'Boa madrugada';
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Contagem regressiva amigável para a próxima sessão. */
function countdownFor(iso: string, now: number): string {
  const when = new Date(iso);
  const diffMs = when.getTime() - now;
  if (diffMs <= 0) return 'agora';
  const days = Math.floor(diffMs / 86_400_000);
  if (days === 0) {
    const hours = Math.floor(diffMs / 3_600_000);
    if (hours === 0) {
      const minutes = Math.max(1, Math.floor(diffMs / 60_000));
      return `em ${minutes} min`;
    }
    return `em ${hours} h`;
  }
  if (days === 1) return 'amanhã';
  return `em ${days} dias`;
}

/** Visitas diárias ao app alimentam o jardim (máx. 5 dias contam). */
function countGardenVisits(): number {
  try {
    const key = 'cb:garden-days';
    const today = new Date().toISOString().slice(0, 10);
    const days = new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);
    days.add(today);
    localStorage.setItem(key, JSON.stringify([...days].slice(-30)));
    return Math.min(days.size, 5);
  } catch {
    return 1;
  }
}

/**
 * Home do paciente — experiência Serena (plano de experiência §5):
 * saudação personalizada, próxima sessão em destaque, jardim generativo,
 * espaço de reflexões, atalhos e pacotes — sobre o campo líquido ambiente.
 * Funcionalidades da Fase 2/3 (saldo, próximos, pacotes) permanecem intactas.
 */
export function HomeScreen() {
  const { user } = useAuth();
  const { effectiveAnimations } = useExperience();
  const journal = useJournal();
  const cardPress = useLiquidPress();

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
  const nextSession = upcoming[0] ?? null;
  const rest = upcoming.slice(1);

  const name = user ? firstName(user.name) : '';

  // Jardim (plano §4): cresce com interações REAIS na plataforma — sessões
  // realizadas, agendamentos e visitas diárias. Nunca com métricas emocionais.
  const gardenSeed = user?.id ?? 'anon';
  const gardenGrowth = useMemo(() => {
    const all = appointments.data ?? [];
    const completed = all.filter((a) => a.status === 'COMPLETED').length;
    const scheduled = all.filter(
      (a) =>
        ['SCHEDULED', 'AWAITING_RESCHEDULE'].includes(a.status) &&
        new Date(a.startsAt).getTime() >= loadedAtMs - 3_600_000,
    ).length;
    const visits = countGardenVisits();
    return Math.min(2 + completed + Math.min(scheduled, 3) + visits, 12);
  }, [appointments.data, loadedAtMs]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">
          Olá, {name}!
        </h1>
        <p className="text-sm text-ink-muted">
          {greetingForNow(new Date(loadedAtMs))} — que bom ter você aqui.
        </p>
      </div>

      {nextSession ? (
        <section
          aria-label="Próxima sessão"
          {...cardPress}
          className="press-spring ripple-host relative overflow-hidden rounded-card bg-gradient-ocean p-5 text-white shadow-float"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white/70">
                <Sparkles className="size-3.5" aria-hidden="true" /> Próxima sessão
              </p>
              <p className="mt-1 font-brand text-xl font-semibold leading-tight">
                {formatWhenLocal(nextSession.startsAt)}
              </p>
              <p className="mt-1 text-xs text-white/75">
                {nextSession.sessionDurationMin} min ·{' '}
                {APPOINTMENT_STATUS_LABEL[nextSession.status] ?? nextSession.status}
              </p>
            </div>
            <span className="rounded-pill bg-white/20 px-3 py-1 text-xs font-bold text-white shadow-soft backdrop-blur-sm">
              {countdownFor(nextSession.startsAt, loadedAtMs)}
            </span>
          </div>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -right-8 -top-10 size-36 rounded-full bg-white/10 ${
              effectiveAnimations ? 'animate-breathe' : ''
            }`}
          />
        </section>
      ) : null}

      <section
        aria-label="Saldo de sessões"
        {...cardPress}
        className="press-spring ripple-host relative overflow-hidden rounded-card bg-glass-strong p-5 ring-glass"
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

      <section aria-label="Seu jardim" className="overflow-hidden rounded-card bg-glass-strong ring-glass">
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="text-base font-bold text-ink">Seu jardim</h2>
          <span className="rounded-pill bg-sage-soft/70 px-2.5 py-0.5 text-[11px] font-bold text-sage-deep">
            cresce com você
          </span>
        </div>
        <GenerativeGarden
          seed={gardenSeed}
          growth={gardenGrowth}
          reflections={journal.count}
          className="h-auto w-full"
        />
        <p className="px-5 pb-4 text-xs leading-relaxed text-ink-muted">
          Cada sessão, agendamento e reflexão faz o seu jardim florescer — só isso, sem metas nem
          pontuações.
        </p>
      </section>

      <section aria-label="Reflexões">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">Reflexões</h2>
          <Link to="/reflexoes" className="text-xs font-bold text-primary">
            Ver todas &gt;
          </Link>
        </div>
        <Card className="bg-glass-strong ring-glass">
          <p className="text-xs leading-relaxed text-ink-muted">
            Um espaço seu para pensar, antes ou depois das sessões. Fica somente neste dispositivo.
          </p>
          {journal.entries.length > 0 ? (
            <blockquote className="mt-3 rounded-2xl bg-sage-soft/50 p-3 text-sm italic leading-relaxed text-ink/80">
              “{journal.entries[0]!.text}”
            </blockquote>
          ) : null}
          <Link
            to="/reflexoes"
            className="press-spring mt-4 flex items-center justify-center gap-2 rounded-pill border border-primary/25 bg-white/60 px-4 py-2.5 text-sm font-bold text-primary hover:bg-white"
          >
            <Feather className="size-4" aria-hidden="true" />
            Escrever uma reflexão
          </Link>
        </Card>
      </section>

      <section aria-label="Próximos atendimentos">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">
            {nextSession ? 'Outros atendimentos' : 'Seus próximos atendimentos'}
          </h2>
          <Link to="/historico" className="text-xs font-bold text-primary">
            Ver todos &gt;
          </Link>
        </div>
        {appointments.isLoading ? (
          <Card className="bg-glass-strong ring-glass">
            <p className="text-sm text-ink-muted">Carregando…</p>
          </Card>
        ) : rest.length === 0 ? (
          <Card className="bg-glass-strong ring-glass">
            <p className="text-sm text-ink-muted">
              {nextSession
                ? 'Nenhum outro atendimento agendado.'
                : 'Nenhum atendimento agendado — escolha um dia para a sua próxima sessão.'}
            </p>
          </Card>
        ) : (
          rest.map((appt) => (
            <Card
              key={appt.appointmentId}
              {...cardPress}
              className="ripple-host mb-3 flex items-center justify-between bg-glass-strong ring-glass"
            >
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

      <section aria-label="Atalhos" className="grid grid-cols-2 gap-3">
        {[
          { to: '/pacotes', label: 'Meus pacotes', icon: Briefcase },
          { to: '/historico', label: 'Histórico', icon: Clock3 },
          { to: '/agendar', label: 'Cancelar / Remarcar', icon: CalendarDays },
          { to: '/reflexoes', label: 'Reflexões', icon: Feather },
        ].map(({ to, label, icon: Icon }) => (
          <Link
            key={label}
            to={to}
            {...cardPress}
            className="press-spring ripple-host flex items-center gap-3 rounded-card bg-glass-strong p-4 ring-glass hover:shadow-lift"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className="text-[12px] font-bold leading-tight text-ink">{label}</span>
          </Link>
        ))}
      </section>

      <section aria-label="Pacotes disponíveis">
        <h2 className="mb-2 text-base font-bold text-ink">Pacotes da clínica</h2>
        {packages.isLoading ? (
          <Card className="bg-glass-strong ring-glass">
            <p className="text-sm text-ink-muted">Carregando catálogo…</p>
          </Card>
        ) : packages.data && packages.data.length > 0 ? (
          packages.data.map((pkg) => (
            <Card
              key={pkg.id}
              {...cardPress}
              className="ripple-host mb-3 flex items-center justify-between bg-glass-strong ring-glass"
            >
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
          <Card className="bg-glass-strong ring-glass">
            <p className="text-sm text-ink-muted">
              Nenhum pacote disponível no momento — fale com a sua psicóloga.
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}
