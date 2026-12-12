import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { Feather, Lock, Trash2 } from 'lucide-react';
import { Button, Card } from '@serena/ui';
import { addJournalEntry, removeJournalEntry, useJournal } from '../experience/journal';
import { useLiquidPress } from '../experience/press';
import { feedback } from '../experience/feedback';
import { formatDateBR } from '@serena/contracts';

const MAX_CHARS = 2000;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${formatDateBR(iso)} · ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * Reflexões do paciente (plano de experiência §5 — registros pessoais).
 * Privacidade por design: texto livre, armazenado SOMENTE neste dispositivo,
 * sem campos de humor/avaliação (§4 — nada aqui alimenta métrica clínica).
 */
export function ReflectionsScreen() {
  const { entries, count } = useJournal();
  const [text, setText] = useState('');
  const entryPress = useLiquidPress();

  function save(event: FormEvent): void {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    addJournalEntry(trimmed);
    setText('');
    feedback('success');
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-brand text-2xl font-semibold text-ink">Reflexões</h1>
        <p className="text-sm text-ink-muted">Um espaço seu, no seu ritmo.</p>
      </div>

      <div
        className="flex items-start gap-2.5 rounded-card bg-lavender-soft/60 p-4 text-xs leading-relaxed text-ink/75"
        role="note"
      >
        <Lock className="mt-0.5 size-4 shrink-0 text-primary-soft" aria-hidden="true" />
        <p>
          Suas anotações ficam <strong>somente neste dispositivo</strong> — não vão para o servidor,
          não fazem parte do prontuário e a sua psicóloga não as vê. Escreva livremente.
        </p>
      </div>

      <Card className="bg-glass-strong ring-glass">
        <form onSubmit={save} className="flex flex-col gap-3">
          <label htmlFor="reflection-text" className="text-sm font-semibold text-ink">
            O que está pensando hoje?
          </label>
          <textarea
            id="reflection-text"
            value={text}
            onChange={(event) => setText(event.target.value.slice(0, MAX_CHARS))}
            rows={4}
            placeholder="Antes ou depois da sessão, um pensamento, uma percepção…"
            className="w-full resize-none rounded-card border border-ink/10 bg-white/80 p-4 text-sm leading-relaxed text-ink shadow-soft transition-colors placeholder:text-ink-muted/70 focus:border-primary"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-ink-muted">
              {text.length}/{MAX_CHARS}
            </span>
            <Button type="submit" disabled={text.trim().length === 0}>
              <Feather className="size-4" aria-hidden="true" />
              Guardar reflexão
            </Button>
          </div>
        </form>
      </Card>

      <section aria-label="Suas reflexões" className="flex flex-col gap-3">
        <h2 className="text-base font-bold text-ink">
          Suas reflexões {count > 0 ? <span className="text-ink-muted">({count})</span> : null}
        </h2>
        {entries.length === 0 ? (
          <Card className="bg-glass-strong ring-glass">
            <p className="text-sm leading-relaxed text-ink-muted">
              Nada escrito ainda. Cada reflexão também faz nascer uma lavanda no seu jardim da
              página inicial.
            </p>
          </Card>
        ) : (
          entries.map((entry) => (
            <Card
              key={entry.id}
              {...entryPress}
              className="ripple-host bg-glass-strong ring-glass"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">
                    {formatTimestamp(entry.createdAt)}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                    {entry.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeJournalEntry(entry.id)}
                  aria-label={`Apagar reflexão de ${formatTimestamp(entry.createdAt)}`}
                  className="press-spring grid size-8 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-alert/10 hover:text-alert"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            </Card>
          ))
        )}
      </section>

      <p className="pb-2 text-center text-xs text-ink-muted">
        Quer cuidar do seu jardim?{' '}
        <Link to="/" className="font-bold text-primary underline">
          Volte para o início
        </Link>
        .
      </p>
    </div>
  );
}
