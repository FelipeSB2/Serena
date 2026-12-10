import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { paymentDeadline } from '../domain/purchase';
import type { PurchasesRepository } from './ports';

export const PURCHASE_PENDING_EXPIRY_WARNING = 'PurchasePendingExpiryWarning.v1';

export interface PurchasePendingExpiryWarningPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  packageName: string;
  paymentDeadline: string;
}

/**
 * M05 (D-13, F2.4): job `purchases.warn-due-soon` — aviso PRÉVIO de expiração:
 * compras pendentes cujo prazo termina em até `warnLeadDays` dias disparam um
 * evento para o paciente se desfazer (pagar) antes do corte.
 *
 * Idempotente: o aviso é marcado na própria linha (UPDATE condicional em
 * `expiry_warned_at IS NULL`) — rodar 2× ou em 2 processos avisa UMA vez.
 */
export class WarnDuePurchases {
  constructor(
    private readonly repo: PurchasesRepository,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly pendingExpiryDays: number,
    private readonly warnLeadDays: number,
  ) {}

  async execute(batchSize = 200): Promise<{ warned: number }> {
    const now = this.clock.now();
    // Avisar quem vence em até warnLeadDays: aceite <= agora - (prazo - antecedência).
    const warnFrom = paymentDeadline(now, -(this.pendingExpiryDays - this.warnLeadDays));
    const due = await this.repo.findPendingToWarn(warnFrom, batchSize);

    let warned = 0;
    for (const purchase of due) {
      const done = await this.txm.run(async () => {
        const claimed = await this.repo.markExpiryWarned(purchase.id, now);
        if (!claimed) return false; // alguém avisou antes (condicional)

        const deadline = paymentDeadline(purchase.createdAt, this.pendingExpiryDays);
        await this.publisher.publish([
          this.events.create(
            PURCHASE_PENDING_EXPIRY_WARNING,
            {
              purchaseId: purchase.id,
              professionalId: purchase.professionalId,
              patientId: purchase.patientId,
              packageName: purchase.termsSnapshot.name,
              paymentDeadline: deadline.toISOString(),
            } satisfies PurchasePendingExpiryWarningPayload,
            { tenantId: purchase.professionalId },
          ),
        ]);
        return true;
      });
      if (done) warned += 1;
    }
    return { warned };
  }
}
