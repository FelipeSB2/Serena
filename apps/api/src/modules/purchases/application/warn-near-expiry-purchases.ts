import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { PurchasesRepository } from './ports';

export const PACKAGE_NEAR_EXPIRY = 'PackageNearExpiry.v1';

export interface PackageNearExpiryPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  packageName: string;
  expiresAt: string;
}

/**
 * F5.2 — job `purchases.warn-active-near-expiry` (§9.6 passo 5, spec §10
 * "pacote perto de vencer"/"expiração próxima"): compras ATIVAS cujos créditos
 * vencem em até `leadDays` dias disparam `PackageNearExpiry.v1` para o paciente
 * e a profissional.
 *
 * Idempotência: no ENQUEUE das notificações (`near-expiry:${purchaseId}` /
 * `near-expiry-prof:${purchaseId}`) — reexecutar o job (ou rodar 2×) reemite o
 * evento, mas o dedupe das notificações barra o segundo e-mail. Trade-off
 * consciente (≤ leadDays eventos por compra) contra uma coluna marcadora.
 */
export class WarnNearExpiryPurchases {
  constructor(
    private readonly repo: PurchasesRepository,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly leadDays: number,
  ) {}

  async execute(batchSize = 200): Promise<{ warned: number }> {
    const now = this.clock.now();
    const upto = new Date(now.getTime() + this.leadDays * 86_400_000);
    const due = await this.repo.findActiveExpiring(upto, batchSize);

    for (const purchase of due) {
      const expiresAt = purchase.expiresAt;
      if (!expiresAt) continue;
      await this.txm.run(async () => {
        await this.publisher.publish([
          this.events.create(
            PACKAGE_NEAR_EXPIRY,
            {
              purchaseId: purchase.id,
              professionalId: purchase.professionalId,
              patientId: purchase.patientId,
              packageName: purchase.termsSnapshot.name,
              expiresAt: expiresAt.toISOString(),
            } satisfies PackageNearExpiryPayload,
            { tenantId: purchase.professionalId },
          ),
        ]);
      });
    }
    return { warned: due.length };
  }
}
