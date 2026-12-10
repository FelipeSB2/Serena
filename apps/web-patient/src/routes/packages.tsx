import { useQuery } from '@tanstack/react-query';
import { formatBRL, formatDateBR } from '@serena/contracts';
import { Badge, Card, DemoBadge, EmptyState, Progress } from '@serena/ui';
import { PackageOpen } from 'lucide-react';
import { fetchActivePackages } from '../api';
import { fixtureBalance } from '@serena/contracts';

/** "Meus pacotes": saldo (demo, Fase 4) + catálogo real da clínica (F1.6). */
export function PackagesScreen() {
  const packages = useQuery({ queryKey: ['patient-packages'], queryFn: fetchActivePackages });

  return (
    <div className="flex flex-col gap-4 pt-4">
      <h1 className="font-brand text-2xl font-semibold text-ink">Meus pacotes</h1>

      <section aria-label="Pacote ativo" className="rounded-card bg-cream p-5 shadow-soft">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-bold text-ink">{fixtureBalance.packageName}</p>
          <DemoBadge />
        </div>
        <p className="mb-2 text-xs font-semibold text-ink/60">
          Válido até {formatDateBR(fixtureBalance.validUntil)}
        </p>
        <Progress
          value={fixtureBalance.sessionsTotal - fixtureBalance.sessionsLeft}
          max={fixtureBalance.sessionsTotal}
          label="Sessões utilizadas do pacote"
        />
        <p className="mt-2 text-right text-xs font-bold text-primary">
          {fixtureBalance.sessionsLeft} / {fixtureBalance.sessionsTotal} restantes
        </p>
      </section>

      <h2 className="text-base font-bold text-ink">Catálogo da clínica</h2>
      {packages.isLoading ? (
        <Card>
          <p className="text-sm text-ink-muted">Carregando…</p>
        </Card>
      ) : packages.data && packages.data.length > 0 ? (
        packages.data.map((pkg) => (
          <Card key={pkg.id} className="flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-ink">{pkg.name}</p>
              <p className="text-xs text-ink-muted">
                {pkg.sessions} sessões de {pkg.sessionDurationMin} min · validade de{' '}
                {pkg.validityDays} dias
              </p>
              {pkg.description ? (
                <p className="mt-1 text-xs text-ink-muted">{pkg.description}</p>
              ) : null}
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
        <EmptyState
          icon={<PackageOpen className="size-6" />}
          title="Nenhum pacote disponível"
          description="A sua psicóloga ainda não publicou pacotes. Volte em breve!"
        />
      )}
    </div>
  );
}
