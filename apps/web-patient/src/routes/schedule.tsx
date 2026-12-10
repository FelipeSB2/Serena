import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { MONTH_LABELS, WEEKDAY_LABELS, monthGrid } from '@serena/contracts';
import { fixtureTimeSlots } from '@serena/contracts';
import { Button, DemoBadge } from '@serena/ui';

/** Referência "Escolha um dia": calendário mensal + chips de horário (Fase 3 = demo). */
export function ScheduleScreen() {
  const navigate = useNavigate();
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);

  const weeks = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);

  function moveMonth(delta: number): void {
    setSelectedDay(null);
    setSelectedTime(null);
    setCursor((c) => {
      const next = new Date(Date.UTC(c.year, c.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  }

  const isPast = (day: number): boolean =>
    new Date(cursor.year, cursor.month, day) < new Date(today.toDateString());

  return (
    <div className="flex flex-col gap-5 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="font-brand text-2xl font-semibold text-ink">Escolha um dia</h1>
        <DemoBadge />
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
                        onClick={() => {
                          setSelectedDay(day);
                          setSelectedTime(null);
                        }}
                        className={`grid size-10 place-items-center rounded-full font-semibold transition-colors ${
                          selected
                            ? 'bg-primary text-white'
                            : disabled
                              ? 'text-ink-muted/40'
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
          <h2 className="mb-3 text-base font-bold text-ink">Horários disponíveis</h2>
          <div className="flex flex-wrap gap-2">
            {fixtureTimeSlots.map((slot) =>
              slot.available ? (
                <button
                  key={slot.time}
                  type="button"
                  aria-pressed={selectedTime === slot.time}
                  onClick={() => setSelectedTime(slot.time)}
                  className={`rounded-pill border px-5 py-2.5 text-sm font-bold transition-colors ${
                    selectedTime === slot.time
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
                  title="Indisponível"
                  className="rounded-pill border border-ink/10 px-5 py-2.5 text-sm font-bold text-ink-muted/40 line-through"
                >
                  {slot.time}
                </span>
              ),
            )}
          </div>
        </section>
      ) : null}

      <Button
        size="lg"
        className="w-full"
        disabled={selectedDay === null || selectedTime === null}
        onClick={() => void navigate({ to: '/agendamento-confirmado' })}
      >
        Confirmar agendamento
      </Button>
      <p className="text-center text-xs text-ink-muted">
        Agendamentos entram em produção na Fase 3 do plano (módulo <code>scheduling</code>) — esta
        tela demonstra a experiência.
      </p>
    </div>
  );
}
