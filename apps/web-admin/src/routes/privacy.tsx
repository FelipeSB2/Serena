import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck, UsersRound } from 'lucide-react';
import { ApiError } from '@serena/contracts';
import type { Patient } from '@serena/contracts';
import { Alert, Badge, Button, Card, CardTitle, EmptyState } from '@serena/ui';
import { createPrivacyRequest, listPatients, listPrivacyConsents } from '../api';

/**
 * F6.3 (M14, LGPD) — Privacidade no /admin: direitos do titular (exportação/
 * anonimização) com resultado completo, e o consentimento versionado do
 * cadastro. A anonimização é dois-passos (sem window.confirm — determinístico).
 */

const DOC_LABEL: Record<string, string> = {
  'terms-of-use': 'Termos de uso',
  'privacy-policy': 'Política de privacidade',
};

const ORIGIN_LABEL: Record<string, string> = {
  SELF_SIGNUP: 'Autocadastro',
  INVITE: 'Convite',
  ADMIN: 'Registro manual',
};

interface Outcome {
  patient: Patient;
  kind: 'EXPORT' | 'ANONYMIZE';
  ok: boolean;
  message: string;
  requestId?: string;
  sections?: string[];
  providers?: Array<{ key: string; changed: number; detail: string }>;
}

export function PrivacyScreen() {
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const patients = useQuery({
    queryKey: ['patients', search],
    queryFn: () => listPatients({ q: search || undefined }),
  });

  const consents = useQuery({
    queryKey: ['privacy-consents', outcome?.patient.id],
    queryFn: () => listPrivacyConsents(outcome!.patient.id),
    enabled: outcome !== null,
  });

  const exportMutation = useMutation({
    mutationFn: (p: Patient) => createPrivacyRequest(p.id, 'EXPORT'),
    onSuccess: (created, p) => {
      const sections = Object.keys(
        (created.result as { sections?: Record<string, unknown> }).sections ?? {},
      );
      setOutcome({
        patient: p,
        kind: 'EXPORT',
        ok: true,
        message: 'Exportação concluída — dados de todos os módulos.',
        requestId: created.requestId,
        sections,
      });
    },
    onError: (err, p) =>
      setOutcome({
        patient: p,
        kind: 'EXPORT',
        ok: false,
        message: err instanceof ApiError ? err.message : 'Não foi possível exportar.',
      }),
  });

  const anonymizeMutation = useMutation({
    mutationFn: (p: Patient) => createPrivacyRequest(p.id, 'ANONYMIZE'),
    onSuccess: (created, p) =>
      setOutcome({
        patient: p,
        kind: 'ANONYMIZE',
        ok: true,
        message:
          'Titular anonimizado — identificadores removidos; financeiro e atendimento preservados.',
        requestId: created.requestId,
        providers: (created.result as { providers?: Outcome['providers'] }).providers ?? [],
      }),
    onError: (err, p) =>
      setOutcome({
        patient: p,
        kind: 'ANONYMIZE',
        ok: false,
        message: err instanceof ApiError ? err.message : 'Não foi possível anonimizar.',
      }),
    onSettled: () => setConfirmingId(null),
  });

  const items = patients.data?.items ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-brand text-3xl font-semibold text-ink">Privacidade (LGPD)</h1>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="search"
            placeholder="Buscar titular por nome ou e-mail"
            aria-label="Buscar titulares"
            className="h-11 w-72 rounded-pill border border-ink/10 bg-white pl-11 pr-4 text-sm shadow-soft focus:border-primary"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Card className="p-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
          <p className="text-sm text-ink-muted">
            Exportação agrega os dados do titular em todos os módulos; anonimização remove
            identificadores preservando registros financeiros e de atendimento (obrigação legal).
            Ambas ficam registradas com a trilha de auditoria.
          </p>
        </div>
      </Card>

      {outcome ? (
        <Card className="p-6">
          <CardTitle>
            {outcome.kind === 'EXPORT' ? 'Exportação' : 'Anonimização'} — {outcome.patient.fullName}
          </CardTitle>
          {outcome.ok ? (
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="green">{outcome.message}</Badge>
                <span className="text-xs text-ink-muted">
                  requisição {outcome.requestId?.slice(0, 8)}
                </span>
              </div>
              {outcome.sections ? (
                <div className="flex flex-wrap gap-2">
                  {outcome.sections.map((key) => (
                    <Badge key={key} tone="teal">
                      {key}
                    </Badge>
                  ))}
                </div>
              ) : null}
              {outcome.providers ? (
                <ul className="mt-1 flex flex-col gap-1 text-sm text-ink-muted">
                  {outcome.providers.map((r) => (
                    <li key={r.key}>
                      <strong className="text-ink">{r.key}</strong> — {r.changed} alteração(ões);{' '}
                      {r.detail}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <div className="mt-3">
              <Alert tone="error">{outcome.message}</Alert>
            </div>
          )}

          {consents.data ? (
            <div className="mt-6 border-t border-ink/10 pt-4">
              <p className="text-sm font-semibold text-ink">
                Consentimentos de {outcome.patient.fullName}
              </p>
              {consents.data.consents.length === 0 ? (
                <p className="mt-1 text-sm text-ink-muted">Nenhum aceite registrado.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1 text-sm text-ink-muted">
                  {consents.data.consents.map((c, i) => (
                    <li key={i}>
                      {DOC_LABEL[c.document] ?? c.document} v{c.version} —{' '}
                      {ORIGIN_LABEL[c.origin] ?? c.origin}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card className="p-0">
        {items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<UsersRound className="size-6" />}
              title="Nenhum titular encontrado"
              description="Ajuste a busca ou cadastre o paciente primeiro."
            />
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink/10 text-left text-ink-muted">
                <th className="px-6 py-3 font-medium">Titular</th>
                <th className="px-6 py-3 font-medium">Situação</th>
                <th className="px-6 py-3 text-right font-medium">Direitos do titular</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-b border-ink/5 last:border-0">
                  <td className="px-6 py-3">
                    <p className="font-medium text-ink">{p.fullName}</p>
                    <p className="text-xs text-ink-muted">{p.email}</p>
                  </td>
                  <td className="px-6 py-3">
                    <Badge tone={p.status === 'ACTIVE' ? 'green' : 'neutral'}>
                      {p.status === 'ACTIVE' ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </td>
                  <td className="px-6 py-3">
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={exportMutation.isPending}
                        onClick={() => exportMutation.mutate(p)}
                      >
                        Exportar dados
                      </Button>
                      {confirmingId === p.id ? (
                        <Button
                          size="sm"
                          disabled={anonymizeMutation.isPending}
                          onClick={() => anonymizeMutation.mutate(p)}
                        >
                          Confirmar anonimização
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={anonymizeMutation.isPending}
                          onClick={() => setConfirmingId(p.id)}
                        >
                          Anonimizar
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
