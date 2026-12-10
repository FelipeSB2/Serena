import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { PaymentsRepository } from '../../payments/public-api';
import { paymentDeadline } from '../domain/purchase';
import type { PurchasesRepository } from './ports';

export const PURCHASE_EXPIRED_EVENT = 'PurchaseExpired.v1';

export interface PurchaseExpiredPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  templateId: string;
  packageName: string;
}

/**
 * M05 (D-13, F2.3): job `purchases.expire-due` — compras pendentes de pagamento
 * cujo prazo (aceite + dias configuráveis, default 7) venceu são EXPIRED e o
 * pagamento pendente é CANCELLED (a psicóloga não vê zumbis na tela de pagamentos).
 *
 * Corrida com a confirmação: o cancelamento do pagamento é um UPDATE condicional
 * como a confirmação — exatamente um dos dois vence na linha do banco. Só
 * expiramos a compra quando o pagamento foi cancelado POR NÓS; se ele já estava
 * confirmado/rejeitado, o evento PaymentChanged é dono do desfecho da compra.
 * Idempotente: 2ª execução não encontra linhas (condicionais de status).
 */
export class ExpireDuePurchases {
  constructor(
    private readonly repo: PurchasesRepository,
    private readonly payments: PaymentsRepository,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly pendingExpiryDays: number,
  ) {}

  async execute(batchSize = 200): Promise<{ expired: number }> {
    const now = this.clock.now();
    // Aceites cuja data-limite (aceite + dias) já passou.
    const deadline = paymentDeadline(now, -this.pendingExpiryDays);
    const due = await this.repo.findPendingDue(deadline, batchSize);

    let expired = 0;
    for (const purchase of due) {
      const done = await this.txm.run(async () => {
        // Cancela o pagamento pendente PRIMEIRO. Se não veio linha, ele já foi
        // confirmado/rejeitado/cancelado — o evento PaymentChanged cuida da
        // compra e nós NÃO expiramos por cima de um desfecho alheio.
        const payment = await this.payments.findByReference('purchase', purchase.id);
        if (!payment || payment.professionalId !== purchase.professionalId) return false;
        if (payment.status !== 'PENDING') return false;
        const cancelled = await this.payments.cancelIfPending(
          payment.id,
          purchase.professionalId,
          now,
        );
        if (!cancelled) return false;

        const expiredPurchase = await this.repo.expireIfPending(purchase.id, now);
        if (!expiredPurchase) return false; // alguém ativou/rejeitou antes de nós

        await this.publisher.publish([
          this.events.create(
            PURCHASE_EXPIRED_EVENT,
            {
              purchaseId: purchase.id,
              professionalId: purchase.professionalId,
              patientId: purchase.patientId,
              templateId: purchase.templateId,
              packageName: purchase.termsSnapshot.name,
            } satisfies PurchaseExpiredPayload,
            { tenantId: purchase.professionalId },
          ),
        ]);
        return true;
      });
      if (done) expired += 1;
    }
    return { expired };
  }
}
