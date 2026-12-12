import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MONTH_LABELS, WEEKDAY_LABELS, monthGrid } from '@serena/contracts';
import { AlertCircle, CalendarDays } from 'lucide-react';
import { Button, Card } from '@serena/ui';
import { ApiError } from '@serena/contracts';
import {
  bookAppointment,
  fetchAvailabilitySlots,
  fetchMyCredits,
  fetchMyPurchases,
  formatWhenLocal,
} from '../api';

/**
 * F3.4 — agendamento REAL: grade do dia via `GET /v1/availability/slots`
 * (duração do pacote ativo — D-01), confirmação por `POST /v1/appointments`
 * (idempotente) e saldo consultado antes de habilitar.
 */
const SLOT_REASON_LABEL: Record<string, string> = {
  PAST: 'No passado',
  MIN_LEAD: 'Antecedência mínima',
  MAX_LEAD: 'Muito à frente',
  TIME_OFF: 'Afastamento',
  BLOCKED: 'Bloqueado',
  BUSY: 'Ocupado',
};

const BOOK_ERROR_LABEL: Record<string, string> = {
  SLOT_TAKEN: 'Este horário acabou de ser ocupado — escolha outro.',
  NO_CREDITS: 'Você está sem créditos. Veja os pacotes da clínica.',
  OUTSIDE_AVAILABILITY: 'Este horário está fora da grade da sua psicóloga.',
  OUTSIDE_LEAD_WINDOW: 'Antecedência mínima não atingida para este horário.',
  BEYOND_MAX_LEAD: 'Este horário está além do prazo máximo de agendamento.',
  SLOT_IN_PAST: 'Não é possível agendar no passado.',
};

export function ScheduleScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ start: string; time: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);

  // Duração vem do pacote ativo (D-01); sem pacote ativo usamos o default da clínica.
  const purchases = useQuery({ queryKey: ['my-purchases'], queryFn: fetchMyPurchases });
  const credits = useQuery({ queryKey: ['my-credits'], queryFn: fetchMyCredits });
  const activePurchase = purchases.data?.find((p) => p.status === 'ACTIVE');
  const durationMin = activePurchase?.terms.sessionDurationMin ?? 50;
  const available = credits.data?.balance.available ?? 0;

  const selectedDate = useMemo(() => {
    if (selectedDay === null) return null;
    return `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
  }, [cursor, selectedDay]);

  const slots = useQuery({
    queryKey: ['availability-slots', selectedDate, durationMin],
    queryFn: () => fetchAvailabilitySlots(selectedDate!, durationMin),
    enabled: selectedDate !== null && available > 0,
  });

  const weeks = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);

  function moveMonth(delta: number): void {
    setSelectedDay(null);
    setSelectedSlot(null);
    setError(null);
    setCursor((c) => {
      const next = new Date(Date.UTC(c.year, c.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  }

  function pickDay(day: number): void {
    setSelectedDay(day);
    setSelectedSlot(null);
    setError(null);
  }

  async function confirm(): Promise<void> {
    if (!selectedSlot) return;
    setBooking(true);
    setError(null);
    try {
      const created = await bookAppointment({
        startsAt: selectedSlot.start,
        durationMin,
      });
      await queryClient.invalidateQueries({ queryKey: ['my-credits'] });
      await queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      await navigate({
        to: '/agendamento-confirmado',
        search: { when: formatWhenLocal(created.appointment.startsAt) },
      });
    } catch (e) {
      if (e instanceof ApiError) {
        setError(
          BOOK_ERROR_LABEL[e.code ?? ''] ??
            (e.status === 422 ? 'Não foi possível agendar este horário.' : e.message),
        );
        // A grade pode ter mudado (alguém ocupou o slot) — recarrega.
        await queryClient.invalidateQueries({
          queryKey: ['availability-slots', selectedDate, durationMin],
        });
        setSelectedSlot(null);
      } else {
        setError('Falha de conexão — tente de novo.');
      }
    } finally {
      setBooking(false);
    }
  }

  const isPast = (day: number): boolean =>
    new Date(cursor.year, cursor.month, day) < new Date(today.toDateString());

  if (available === 0 && credits.isSuccess) {
    return (
      <div className="flex flex-col gap-5 pt-4">
        <h1 className="font-brand text-2xl font-semibold text-ink">Escolha um dia</h1>
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-block-green text-primary">
            <CalendarDays className="size-7" aria-hidden="true" />
          </span>
          <p className="text-sm font-bold text-ink">Sem créditos para agendar</p>
          <p className="text-xs text-ink-muted">
            Compre um pacote da clínica — após a confirmação do pagamento suas sessões ficam
            disponíveis aqui.
          </p>
          <Button onClick={() => void navigate({ to: '/pacotes' })}>Ver pacotes</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="font-brand text-2xl font-semibold text-ink">Escolha um dia</h1>
        <p className="text-xs font-bold text-ink-muted">
          {available} {available === 1 ? 'sessão disponível' : 'sessões disponíveis'}
        </p>
      </div>

      <div className="rounded-card bg-card p-5 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => moveMonth(-1)}
            className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-ink/5"
          >
            &lt;
          </button>
          <p className="font-bold text-ink">
            {MONTH_LABELS[cursor.month]} {cursor.year}
          </p>
          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => moveMonth(1)}
            className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-ink/5"
          >
            &gt;
          </button>
        </div>

        <table className="w-full border-separate border-spacing-y-1 text-center text-sm">
          <thead>
            <tr>
              {WEEKDAY_LABELS.map((label) => (
                <th key={label} scope="col" className="pb-2 text-xs font-bold text-ink-muted">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, wi) => (
              <tr key={wi}>
                {week.map((day, di) => {
                  if (day === null) return <td key={di} />;
                  const disabled = isPast(day);
                  const selected = selectedDay === day;
                  return (
                    <td key={di} className="p-0.5">
                      <button
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        aria-label={`Dia ${day} de ${MONTH_LABELS[cursor.month]}`}
                        onClick={() => pickDay(day)}
                        className={`grid size-10 place-items-center rounded-full font-semibold transition-colors ${
                          selected
                            ? 'bg-primary text-white'
                            : disabled
                              ? 'text-ink-muted/70'
                              : 'text-ink hover:bg-primary/8'
                        }`}
                      >
                        {day}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedDay !== null ? (
        <section aria-label="Horários disponíveis" className="rounded-card bg-card p-5 shadow-soft">
          <h2 className="mb-3 text-base font-bold text-ink">
            Horários de {selectedDay} de {MONTH_LABELS[cursor.month]} · {durationMin} min
          </h2>
          {slots.isLoading ? (
            <p className="text-sm text-ink-muted" role="status">
              Carregando horários…
            </p>
          ) : slots.data ? (
            slots.data.slots.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Sua psicóloga não atende neste dia — escolha outro.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {slots.data.slots.map((slot) =>
                  slot.available ? (
                    <button
                      key={slot.time}
                      type="button"
                      aria-pressed={selectedSlot?.start === slot.start}
                      onClick={() => {
                        setSelectedSlot({ start: slot.start, time: slot.time });
                        setError(null);
                      }}
                      className={`rounded-pill border px-5 py-2.5 text-sm font-bold transition-colors ${
                        selectedSlot?.start === slot.start
                          ? 'border-primary bg-primary text-white'
                          : 'border-primary/30 text-primary hover:bg-primary/5'
                      }`}
                    >
                      {slot.time}
                    </button>
                  ) : (
                    <span
                      key={slot.time}
                      aria-disabled="true"
                      title={SLOT_REASON_LABEL[slot.reason] ?? 'Indisponível'}
                      className="rounded-pill border border-ink/10 px-5 py-2.5 text-sm font-bold text-ink-muted/40 line-through"
                    >
                      {slot.time}
                    </span>
                  ),
                )}
              </div>
            )
          ) : (
            <p className="text-sm text-ink-muted">Não foi possível carregar os horários.</p>
          )}
        </section>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-card border border-danger/30 bg-danger/5 px-4 py-3 text-sm font-semibold text-danger"
        >
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <Button
        size="lg"
        className="w-full"
        disabled={selectedSlot === null || booking}
        onClick={() => void confirm()}
      >
        {booking ? 'Agendando…' : 'Confirmar agendamento'}
      </Button>
      <p className="text-center text-xs text-ink-muted">
        Sessão de {durationMin} minutos conforme o seu pacote ativo. Cancelamentos seguem a política
        da clínica (janela de 24 h).
      </p>
    </div>
  );
}
