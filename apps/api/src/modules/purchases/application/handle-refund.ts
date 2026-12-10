import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { DomainEvent } from '../../shared-kernel/public-api';
import type { PaymentChangedPayload } from '../../payments/public-api';
import type { RevokeCredits } from '../../credits/public-api';
import type { PurchasesRepository } from './ports';

export const PURCHASE_REFUNDED = 'PurchaseRefunded.v1';

export interface PurchaseRefundedPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  paymentId: string;
  /** Créditos devolvidos (REVERSE) — 0 quando tudo já tinha sido consumido. */
  reversedQuantity: number;
}

/**
 * M05 (D-04, F2.3): reage a `PaymentChanged.v1{refunded}` — estorno do pagamento.
 * ACTIVE→REFUNDED condicional + revogação dos créditos DISPONÍVEIS da compra
 * (créditos do credits.RevokeCredits: REVERSE só no que não foi usado; nunca
 * negativo). Total sem uso ⇒ devolve tudo; parcialmente consumido ⇒ devolve o
 * restante (a Fase 3 trará reserve/consume; a guard já nasceu aqui).
 */
export class HandleRefund {
  static readonly HANDLER_NAME = 'purchases.handle-refund';
  static readonly handles = 'PaymentChanged.v1';

  constructor(
    private readonly repo: PurchasesRepository,
    private readonly revoke: RevokeCredits,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async handle(ev: DomainEvent): Promise<void> {
    const p = ev.payload as PaymentChangedPayload;
    if (p.change !== 'refunded') return;

    await this.txm.run(async () => {
      const purchase = await this.repo.findById(p.referenceId);
      if (!purchase || purchase.status !== 'ACTIVE') return;

      const now = this.clock.now();
      const refunded = await this.repo.refundIfActive(purchase.id, now);
      if (!refunded) return; // reentrega: já estornada

      const { quantity } = await this.revoke.execute({
        professionalId: purchase.professionalId,
        patientId: purchase.patientId,
        purchaseId: purchase.id,
        reason: 'Estorno do pagamento da compra',
      });

      await this.publisher.publish([
        this.events.create(
          PURCHASE_REFUNDED,
          {
            purchaseId: purchase.id,
            professionalId: purchase.professionalId,
            patientId: purchase.patientId,
            paymentId: p.paymentId,
            reversedQuantity: quantity,
          } satisfies PurchaseRefundedPayload,
          { tenantId: purchase.professionalId },
        ),
      ]);
    });
  }
}
