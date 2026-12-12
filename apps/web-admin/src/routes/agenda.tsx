import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MONTH_LABELS, WEEKDAY_LABELS, monthGrid } from '@serena/contracts';
import { AlertCircle, CalendarCheck2, Check, UserX, X, RotateCcw } from 'lucide-react';
import { Badge, Button, Card } from '@serena/ui';
import {
  APPOINTMENT_STATUS_LABEL,
  awaitReschedule,
  cancelAppointment,
  completeAppointment,
  fetchAgenda,
  fetchCancellationPreview,
  formatWhenLocal,
  listPatients,
  markNoShow,
} from '../api';
import type { AppointmentView } from '@serena/contracts';

type View = 'Dia' | 'Semana' | 'Mês';

const DAY_START = 8; // 08:00
const DAY_END = 20; // 20:00

const STATUS_TONE: Record<AppointmentView['status'], 'green' | 'orange' | 'neutral'> = {
  SCHEDULED: 'green',
  AWAITING_RESCHEDULE: 'orange',
  COMPLETED: 'green',
  NO_SHOW: 'orange',
  CANCELLED: 'neutral',
};

const PREVIEW_REASON_LABEL: Record<string, string> = {
  FREE_WINDOW: 'Dentro da janela gratuita — crédito devolvido.',
  LATE_BY_PATIENT: 'Cancelamento tardio pelo paciente — crédito consumido.',
  PROFESSIONAL_CANCELLED: 'Cancelamento seu — crédito sempre devolvido.',
};

/** Data local (SP) 'YYYY-MM-DD' de um instante. */
function localDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * F3.4 — agenda REAL: Dia (timeline), Semana (7 colunas) e Mês (grade com
 * contagem), dados de `GET /v1/agenda`; o card do agendamento abre ações de
 * desfecho (realizar, falta, cancelar com preview da política, exigir
 * remarcação).
 */
export function AgendaScreen() {
  const [view, setView] = useState<View>('Dia');
  const [date, setDate] = useState(() => new Date());
  const [selected, setSelected] = useState<AppointmentView | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Janela consultada: dia (00:00→+1d), semana (dom→sáb) ou mês inteiro.
  const [rangeFrom, rangeTo] = useMemo(() => {
    const from = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (view === 'Dia') return [from, new Date(from.getTime() + 86_400_000)] as const;
    if (view === 'Semana') {
      const start = new Date(from.getTime() - from.getDay() * 86_400_000);
      return [start, new Date(start.getTime() + 7 * 86_400_000)] as const;
    }
    return [
      new Date(date.getFullYear(), date.getMonth(), 1),
      new Date(date.getFullYear(), date.getMonth() + 1, 1),
    ] as const;
  }, [date, view]);

  const agenda = useQuery({
    queryKey: ['agenda', rangeFrom.toISOString(), rangeTo.toISOString()],
    queryFn: () => fetchAgenda(rangeFrom, rangeTo),
  });
  const patients = useQuery({ queryKey: ['admin-patients'], queryFn: () => listPatients() });

  const patientName = (patientId: string): string =>
    patients.data?.items.find((p) => p.id === patientId)?.fullName ?? 'Paciente';

  const preview = useQuery({
    queryKey: ['cancellation-preview', selected?.appointmentId],
    queryFn: () => fetchCancellationPreview(selected!.appointmentId),
    enabled: selected !== null && selected.status === 'SCHEDULED',
  });

  async function run(action: () => Promise<void>): Promise<void> {
    setActionError(null);
    try {
      await action();
      setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ['agenda'] });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Falha na operação — tente de novo.');
    }
  }

  const dateLabel = date.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const dateLabelCapitalized = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);

  const byLocalDay = useMemo(() => {
    const map = new Map<string, AppointmentView[]>();
    for (const a of agenda.data ?? []) {
      const key = localDate(new Date(a.startsAt));
      const list = map.get(key) ?? [];
      list.push(a);
      map.set(key, list);
    }
    return map;
  }, [agenda.data]);

  const todayAppts = byLocalDay.get(localDate(date)) ?? [];
  const hours = Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i);

  function moveDate(deltaDays: number): void {
    setSelected(null);
    setActionError(null);
    setDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, 12));
  }

  const weekDays = useMemo(() => {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { date: d, key: localDate(d) };
    });
  }, [date]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Minha Agenda</h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Dia anterior"
            onClick={() => moveDate(-1)}
            className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-ink/5"
          >
            &lt;
          </button>
          <p className="min-w-56 text-center text-sm font-bold text-ink">{dateLabelCapitalized}</p>
          <button
            type="button"
            aria-label="Próximo dia"
            onClick={() => moveDate(1)}
            className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-ink/5"
          >
            &gt;
          </button>
        </div>

        <div
          role="group"
          aria-label="Modo de visualização"
          className="flex rounded-pill bg-ink/5 p-1"
        >
          {(['Dia', 'Semana', 'Mês'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => {
                setView(v);
                setSelected(null);
              }}
              className={`rounded-pill px-4 py-1.5 text-sm font-bold transition-colors ${
                view === v ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {agenda.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted" role="status">
            Carregando agenda…
          </p>
        </Card>
      ) : view === 'Dia' ? (
        <div className="rounded-card bg-card p-6 shadow-soft">
          {todayAppts.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">Nenhum atendimento neste dia.</p>
          ) : (
            <ol className="relative flex flex-col gap-0">
              <span aria-hidden="true" className="absolute bottom-2 left-12 top-2 w-px bg-ink/10" />
              {hours.map((hour) => {
                const appts = todayAppts.filter(
                  (a) =>
                    new Intl.DateTimeFormat('en-GB', {
                      timeZone: 'America/Sao_Paulo',
                      hour: '2-digit',
                      hour12: false,
                    }).format(new Date(a.startsAt)) === String(hour).padStart(2, '0'),
                );
                return (
                  <li key={hour} className="flex min-h-14 items-center gap-4">
                    <span className="w-10 text-right text-xs font-bold text-ink-muted">
                      {String(hour).padStart(2, '0')}:00
                    </span>
                    <div className="flex flex-1 flex-col gap-1">
                      {appts.map((a) => (
                        <button
                          key={a.appointmentId}
                          type="button"
                          onClick={() => {
                            setSelected(a);
                            setActionError(null);
                          }}
                          className={`flex flex-1 items-center justify-between rounded-2xl px-4 py-2.5 text-left transition-shadow hover:shadow-lift ${
                            a.status === 'COMPLETED'
                              ? 'bg-block-green'
                              : a.status === 'CANCELLED'
                                ? 'bg-ink/5 opacity-70'
                                : a.status === 'AWAITING_RESCHEDULE'
                                  ? 'bg-gold/20'
                                  : 'bg-block-blue'
                          }`}
                        >
                          <div>
                            <p className="text-sm font-bold text-ink">{patientName(a.patientId)}</p>
                            <p className="text-xs text-ink/70">
                              {a.sessionDurationMin} min ·{' '}
                              {APPOINTMENT_STATUS_LABEL[a.status] ?? a.status}
                            </p>
                          </div>
                          <Badge tone={STATUS_TONE[a.status] ?? 'neutral'}>
                            {APPOINTMENT_STATUS_LABEL[a.status] ?? a.status}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : view === 'Semana' ? (
        <div className="grid grid-cols-7 gap-2">
          {weekDays.map(({ date: d, key }) => (
            <div key={key} className="rounded-card bg-card p-3 shadow-soft">
              <p className="mb-2 text-center text-xs font-bold text-ink-muted">
                {WEEKDAY_LABELS[d.getDay()]?.slice(0, 3)} {d.getDate()}
              </p>
              {(byLocalDay.get(key) ?? []).length === 0 ? (
                <p className="text-center text-[11px] text-ink-muted/60">—</p>
              ) : (
                (byLocalDay.get(key) ?? []).map((a) => (
                  <button
                    key={a.appointmentId}
                    type="button"
                    onClick={() => {
                      setSelected(a);
                      setActionError(null);
                    }}
                    className="mb-1 w-full rounded-xl bg-block-blue px-2 py-1.5 text-left"
                  >
                    <p className="truncate text-[11px] font-bold text-ink">
                      {patientName(a.patientId)}
                    </p>
                    <p className="text-[10px] text-ink/70">
                      {new Intl.DateTimeFormat('pt-BR', {
                        timeZone: 'America/Sao_Paulo',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(a.startsAt))}
                    </p>
                  </button>
                ))
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-card bg-card p-6 shadow-soft">
          <p className="mb-3 text-center text-sm font-bold text-ink">
            {MONTH_LABELS[date.getMonth()]} {date.getFullYear()}
          </p>
          <div className="mb-2 grid grid-cols-7 text-center">
            {WEEKDAY_LABELS.map((label) => (
              <span key={label} className="text-xs font-bold text-ink-muted">
                {label.slice(0, 3)}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {monthGrid(date.getFullYear(), date.getMonth()).flatMap((week, wi) =>
              week.map((day, di) => {
                if (day === null) return <span key={`${wi}-${di}`} />;
                const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const count = (byLocalDay.get(key) ?? []).length;
                return (
                  <button
                    key={`${wi}-${di}`}
                    type="button"
                    onClick={() => {
                      setDate(new Date(date.getFullYear(), date.getMonth(), day, 12));
                      setView('Dia');
                    }}
                    className="flex aspect-square flex-col items-center justify-center rounded-full text-sm font-semibold text-ink hover:bg-primary/8"
                  >
                    {day}
                    {count > 0 ? (
                      <span className="mt-0.5 rounded-full bg-primary px-1.5 text-[10px] font-bold text-white">
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      )}

      {/* Detalhe + ações (§9.5): realizar, falta, cancelar com preview, exigir remarcação. */}
      {selected ? (
        <Card className="flex flex-col gap-4 border-2 border-primary/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-base font-bold text-ink">{patientName(selected.patientId)}</p>
              <p className="text-xs text-ink-muted">{formatWhenLocal(selected.startsAt)}</p>
            </div>
            <Badge tone={STATUS_TONE[selected.status] ?? 'neutral'}>
              {APPOINTMENT_STATUS_LABEL[selected.status] ?? selected.status}
            </Badge>
          </div>

          {selected.status === 'SCHEDULED' ? (
            <>
              {preview.data ? (
                <p
                  className="rounded-card bg-cream px-4 py-3 text-xs font-semibold text-ink/80"
                  role="note"
                >
                  Cancelamento agora:{' '}
                  {PREVIEW_REASON_LABEL[preview.data.reasonCode] ?? preview.data.reasonCode}{' '}
                  (política v{preview.data.policyVersion})
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button
                  variant="primary"
                  onClick={() => void run(() => completeAppointment(selected.appointmentId))}
                >
                  <span className="flex items-center gap-1.5">
                    <Check className="size-4" aria-hidden="true" /> Realizar
                  </span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void run(() => markNoShow(selected.appointmentId))}
                >
                  <span className="flex items-center gap-1.5">
                    <UserX className="size-4" aria-hidden="true" /> Falta
                  </span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    void run(() =>
                      cancelAppointment(selected.appointmentId, 'Cancelado pela psicóloga'),
                    )
                  }
                >
                  <span className="flex items-center gap-1.5">
                    <X className="size-4" aria-hidden="true" /> Cancelar
                  </span>
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    void run(() =>
                      awaitReschedule(
                        selected.appointmentId,
                        'Remarcação combinada com o paciente',
                      ),
                    )
                  }
                >
                  <span className="flex items-center gap-1.5">
                    <RotateCcw className="size-4" aria-hidden="true" /> Exigir remarcação
                  </span>
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-ink-muted">
              Atendimento{' '}
              {APPOINTMENT_STATUS_LABEL[selected.status]?.toLowerCase() ??
                selected.status.toLowerCase()}{' '}
              — sem ações disponíveis.
            </p>
          )}

          {actionError ? (
            <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-danger">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              {actionError}
            </p>
          ) : null}
        </Card>
      ) : null}

      <p className="text-xs text-ink-muted">
        <CalendarCheck2 className="mr-1 inline size-3.5" aria-hidden="true" />
        Dados reais de <code>GET /v1/agenda</code> — clique em um atendimento para registrar o
        desfecho (realizar, falta, cancelar ou exigir remarcação).
      </p>
    </div>
  );
}
