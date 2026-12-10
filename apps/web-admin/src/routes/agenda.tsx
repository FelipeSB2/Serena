import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { fixtureAgendaFor } from '@serena/contracts';
import { Badge, DemoBadge } from '@serena/ui';

type View = 'Dia' | 'Semana' | 'Mês';

const DAY_START = 8; // 08:00
const DAY_END = 18; // 18:00

/** Referência "Minha Agenda": barra de data, toggles Dia/Semana/Mês e timeline. */
export function AgendaScreen() {
  const [view, setView] = useState<View>('Dia');
  const [date, setDate] = useState(() => new Date('2026-12-15T12:00:00'));

  const appointments = useMemo(() => fixtureAgendaFor(date.toISOString().slice(0, 10)), [date]);

  const dateLabel = date.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  // pt-BR devolve minúsculo ("terça-feira, …"); capitaliza só a primeira letra.
  const dateLabelCapitalized = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);

  const hours = Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i);

  function moveDate(deltaDays: number): void {
    setDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, 12));
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Minha Agenda</h1>
        <DemoBadge />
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
              onClick={() => setView(v)}
              className={`rounded-pill px-4 py-1.5 text-sm font-bold transition-colors ${
                view === v ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {view === 'Dia' ? (
        <div className="rounded-card bg-card p-6 shadow-soft">
          <ol className="relative flex flex-col gap-0">
            <span aria-hidden="true" className="absolute bottom-2 left-12 top-2 w-px bg-ink/10" />
            {hours.map((hour) => {
              const appt = appointments.find(
                (a) => a.startsAt.slice(11, 13) === String(hour).padStart(2, '0'),
              );
              return (
                <li key={hour} className="flex min-h-14 items-center gap-4">
                  <span className="w-10 text-right text-xs font-bold text-ink-muted">
                    {String(hour).padStart(2, '0')}:00
                  </span>
                  {appt ? (
                    <div
                      className={`my-0.5 flex flex-1 items-center justify-between rounded-2xl px-4 py-2.5 ${
                        appt.tone === 'green' ? 'bg-block-green' : 'bg-block-blue'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-ink">{appt.patientName}</p>
                        <p className="text-xs text-ink/70">Consulta Individual</p>
                      </div>
                      {appt.locked ? (
                        <Lock className="size-4 text-ink/50" aria-label="Registro bloqueado" />
                      ) : null}
                    </div>
                  ) : (
                    <span className="flex-1" />
                  )}
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-xs text-ink-muted">
            Blocos de demonstração — o módulo <code>scheduling</code> entra na Fase 3 do plano.
          </p>
        </div>
      ) : (
        <div className="rounded-card bg-card p-6 shadow-soft">
          <div className="flex items-center gap-3">
            <Badge tone="orange">Em construção</Badge>
            <p className="text-sm text-ink-muted">
              A visão por {view.toLowerCase()} chega com o módulo de agendamento (Fase 3). Por
              agora, use a visão por dia.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
