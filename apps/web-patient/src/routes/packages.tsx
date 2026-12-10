import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, formatBRL, formatDateBR } from '@serena/contracts';
import { Alert, Badge, Card, EmptyState } from '@serena/ui';
import { PackageOpen } from 'lucide-react';
import { fetchActivePackages, fetchMyCredits, fetchMyPurchases, requestPurchase } from '../api';
import type { PackageTemplate } from '@serena/contracts';

const PURCHASE_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'Aguardando pagamento',
  ACTIVE: 'Ativo',
  EXHAUSTED: 'Esgotado',
  EXPIRED: 'Expirado',
  CANCELLED: 'Cancelado',
  REJECTED: 'Recusado',
  REFUNDED: 'Estornado',
};

/** "Meus pacotes": saldo REAL de créditos (F2.2) + catálogo + compra (F2.3/F2.5). */
export function PackagesScreen() {
  const queryClient = useQueryClient();
  const packages = useQuery({ queryKey: ['patient-packages'], queryFn: fetchActivePackages });
  const credits = useQuery({ queryKey: ['my-credits'], queryFn: fetchMyCredits });
  const purchases = useQuery({ queryKey: ['my-purchases'], queryFn: fetchMyPurchases });

  const [bought, setBought] = useState<{
    packageName: string;
    instructions: string;
    amountCents: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buy = useMutation({
    mutationFn: requestPurchase,
    onSuccess: (created) => {
      setError(null);
      setBought({
        packageName: created.purchase.terms.name,
        instructions: created.payment.instructions,
        amountCents: created.payment.amountCents,
      });
      queryClient.invalidateQueries({ queryKey: ['my-purchases'] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'TERMS_CHANGED') {
        setError(
          'As condições do pacote mudaram desde que você abriu esta página. Revise e aceite de novo.',
        );
        queryClient.invalidateQueries({ queryKey: ['patient-packages'] });
      } else {
        setError(err instanceof ApiError ? err.message : 'Não foi possível concluir o pedido.');
      }
    },
  });

  return (
    <div className="flex flex-col gap-4 pt-4">
      <h1 className="font-brand text-2xl font-semibold text-ink">Meus pacotes</h1>

      <section aria-label="Saldo de sessões" className="rounded-card bg-cream p-5 shadow-soft">
        <p className="text-sm font-bold text-ink">Saldo de sessões</p>
        {credits.isLoading ? (
          <p className="mt-2 text-xs text-ink-muted">Carregando…</p>
        ) : (
          <>
            <p className="mt-2 text-3xl font-bold text-primary">
              {credits.data?.balance.available ?? 0}
              <span className="ml-1 text-sm font-semibold text-ink/60">disponíveis</span>
            </p>
            {credits.data && credits.data.balance.available === 0 ? (
              <p className="mt-1 text-xs text-ink-muted">
                Escolha um pacote abaixo para comprar sessões.
              </p>
            ) : null}
            {credits.data?.lots.map((lot) => (
              <p key={lot.id} className="mt-1 text-xs text-ink-muted">
                {lot.total} do pacote
                {lot.expiresAt ? ` · vencem em ${formatDateBR(lot.expiresAt)}` : ''}
              </p>
            ))}
          </>
        )}
      </section>

      {bought ? (
        <Alert tone="success">
          <p className="font-bold">Pedido criado — {bought.packageName}!</p>
          <p className="mt-1">
            {bought.instructions} Valor: {formatBRL(bought.amountCents)}. Acompanhe o status em
            "Meus pedidos" abaixo.
          </p>
        </Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <h2 className="text-base font-bold text-ink">Catálogo da clínica</h2>
      {packages.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando…</p>
        </Card>
      ) : packages.data && packages.data.length > 0 ? (
        packages.data.map((pkg) => (
          <PackageCard
            key={pkg.id}
            pkg={pkg}
            disabled={buy.isPending}
            onBuy={() => {
              setError(null);
              buy.mutate({ templateId: pkg.id, acceptedTemplateVersion: pkg.version });
            }}
          />
        ))
      ) : (
        <EmptyState
          icon={<PackageOpen className="size-6" />}
          title="Nenhum pacote disponível"
          description="A sua psicóloga ainda não publicou pacotes. Volte em breve!"
        />
      )}

      <h2 className="text-base font-bold text-ink">Meus pedidos</h2>
      {purchases.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando…</p>
        </Card>
      ) : purchases.data && purchases.data.length > 0 ? (
        purchases.data.map((purchase) => (
          <Card key={purchase.id} className="flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-ink">{purchase.terms.name}</p>
              <p className="text-xs text-ink-muted">
                {formatBRL(purchase.terms.totalPriceCents)} · pedido de{' '}
                {formatDateBR(purchase.createdAt)}
                {purchase.expiresAt ? ` · válido até ${formatDateBR(purchase.expiresAt)}` : ''}
              </p>
            </div>
            <Badge
              tone={
                purchase.status === 'ACTIVE'
                  ? 'green'
                  : purchase.status === 'PENDING_PAYMENT'
                    ? 'orange'
                    : 'neutral'
              }
            >
              {PURCHASE_STATUS_LABEL[purchase.status] ?? purchase.status}
            </Badge>
          </Card>
        ))
      ) : (
        <Card>
          <p className="text-sm text-ink-muted">Você ainda não fez nenhum pedido.</p>
        </Card>
      )}
    </div>
  );
}

/** Card do pacote com condições comerciais e aceite explícito dos termos. */
function PackageCard({
  pkg,
  onBuy,
  disabled,
}: {
  pkg: PackageTemplate;
  onBuy: () => void;
  disabled: boolean;
}) {
  const [accepted, setAccepted] = useState(false);

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-ink">{pkg.name}</p>
          <p className="text-xs text-ink-muted">
            {pkg.sessions} sessões de {pkg.sessionDurationMin} min · validade de {pkg.validityDays}{' '}
            dias
          </p>
          {pkg.description ? (
            <p className="mt-1 text-xs text-ink-muted">{pkg.description}</p>
          ) : null}
        </div>
        <p className="text-sm font-bold text-primary">{formatBRL(pkg.totalPriceCents)}</p>
      </div>

      <label className="mt-3 flex items-start gap-2 text-xs text-ink">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--color-primary)]"
        />
        <span>
          Aceito as condições acima ({pkg.sessions} sessões de {pkg.sessionDurationMin} min por{' '}
          {formatBRL(pkg.totalPriceCents)}, validade de {pkg.validityDays} dias após a confirmação
          do pagamento).
        </span>
      </label>

      <button
        type="button"
        disabled={!accepted || disabled}
        onClick={onBuy}
        className="mt-3 h-11 w-full rounded-pill bg-primary px-5 text-sm font-semibold text-white shadow-soft disabled:opacity-40"
      >
        {disabled ? 'Enviando…' : 'Pedir este pacote'}
      </button>
    </Card>
  );
}
