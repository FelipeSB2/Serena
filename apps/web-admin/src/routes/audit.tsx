import { useEffect, useState } from 'react';
import {
  fetchAuditChain,
  fetchAuditTrail,
  type AuditChainResponse,
  type AuditEntryView,
} from '../api';
import { Card, CardTitle } from '@serena/ui';
import { ShieldCheck, ShieldAlert } from 'lucide-react';

/**
 * F4.1/F4.3 — Auditoria REAL: trilha imutável "quem, o quê, quando" com
 * verificação da cadeia de hash e paginação por cursor.
 */
const ACTOR_LABEL: Record<AuditEntryView['actorKind'], string> = {
  professional: 'Profissional',
  patient: 'Paciente',
  system: 'Sistema',
};

const ACTION_LABEL: Record<string, string> = {
  'payments.payment.confirmed': 'Pagamento confirmado',
  'payments.payment.rejected': 'Pagamento rejeitado',
  'payments.payment.cancelled': 'Pagamento cancelado',
  'payments.payment.refunded': 'Pagamento estornado',
  'credits.lot.adjusted': 'Créditos ajustados (cortesia)',
  'credits.lot.expired': 'Lote de créditos expirado',
  'scheduling.appointment.corrected': 'Agendamento corrigido',
  'patients.patient.deactivated': 'Paciente desativado',
  'patients.patient.reactivated': 'Paciente reativado',
  'catalog.template.created': 'Pacote criado',
  'catalog.template.updated': 'Pacote editado',
  'catalog.template.activated': 'Pacote ativado',
  'catalog.template.deactivated': 'Pacote desativado',
  'availability.rules.replaced': 'Grade de horários atualizada',
  'availability.settings.changed': 'Ajustes da grade alterados',
  'availability.time-off.created': 'Afastamento criado',
  'availability.block.created': 'Bloqueio criado',
  'cancellation-policy.updated': 'Política de cancelamento atualizada',
  'purchases.purchase.expired': 'Compra expirada (prazo)',
  'purchases.purchase.expiry-warned': 'Aviso de expiração enviado',
};

function actionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action;
}

function whenLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(d)
    .replace(', ', ' ');
}

export function AuditScreen() {
  const [entries, setEntries] = useState<AuditEntryView[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [chain, setChain] = useState<AuditChainResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [trail, ch] = await Promise.all([fetchAuditTrail({ limit: 30 }), fetchAuditChain()]);
        if (!cancelled) {
          setEntries(trail.items);
          setNextBefore(trail.nextBefore);
          setChain(ch);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Falha ao carregar.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadMore() {
    if (!nextBefore) return;
    try {
      const more = await fetchAuditTrail({ limit: 30, before: nextBefore });
      setEntries((prev) => [...(prev ?? []), ...more.items]);
      setNextBefore(more.nextBefore);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar mais.');
    }
  }

  if (error) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-brand text-3xl font-semibold text-ink">Auditoria</h1>
        <Card className="text-sm font-semibold text-ink-muted">{error}</Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Auditoria</h1>
        {chain &&
          (chain.ok ? (
            <span className="flex items-center gap-2 rounded-pill border border-block-green bg-white px-4 py-2 text-sm font-bold text-primary">
              <ShieldCheck className="size-4" aria-hidden="true" />
              Cadeia íntegra ({chain.checked} registros)
            </span>
          ) : (
            <span className="flex items-center gap-2 rounded-pill border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-800">
              <ShieldAlert className="size-4" aria-hidden="true" />
              Cadeia quebrada em {chain.brokenAt?.slice(0, 8)} — {chain.brokenWhy}
            </span>
          ))}
      </div>

      <Card>
        <CardTitle>Ações administrativas</CardTitle>
        <p className="mt-1 text-xs font-semibold text-ink-muted">
          Trilha imutável — quem, o quê, quando. Sem edição nem exclusão (append-only).
        </p>
        {entries === null ? (
          <p className="mt-4 text-sm font-semibold text-ink-muted">Carregando…</p>
        ) : entries.length === 0 ? (
          <p className="mt-4 text-sm font-semibold text-ink-muted">
            Nenhum registro ainda — a trilha nasce com a primeira ação administrativa.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink/10 text-xs font-bold uppercase tracking-wide text-ink-muted">
                  <th className="px-3 py-2">Quando</th>
                  <th className="px-3 py-2">Ator</th>
                  <th className="px-3 py-2">Ação</th>
                  <th className="px-3 py-2">Entidade</th>
                  <th className="px-3 py-2">Motivo / detalhe</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-ink/5 last:border-0">
                    <td className="px-3 py-2 font-semibold text-ink">{whenLocal(e.occurredAt)}</td>
                    <td className="px-3 py-2 text-ink-muted">{ACTOR_LABEL[e.actorKind]}</td>
                    <td className="px-3 py-2 font-semibold text-ink">{actionLabel(e.action)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-ink-muted">
                      {e.entityType === 'availability_rules' ||
                      e.entityType === 'availability_settings'
                        ? 'grade'
                        : e.entityId.slice(0, 8)}
                    </td>
                    <td className="px-3 py-2 text-ink-muted">
                      {e.reason ??
                        (typeof e.after === 'object' &&
                        e.after !== null &&
                        'status' in (e.after as object)
                          ? String((e.after as { status: unknown }).status)
                          : e.source === 'job'
                            ? 'automático (job)'
                            : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {nextBefore && (
          <button
            type="button"
            onClick={() => void loadMore()}
            className="mt-4 rounded-pill border border-ink/10 bg-white px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-primary/40 hover:text-primary"
          >
            Carregar mais
          </button>
        )}
      </Card>
    </div>
  );
}
