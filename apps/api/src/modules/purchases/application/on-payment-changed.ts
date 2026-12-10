import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { DomainEvent } from '../../shared-kernel/public-api';
import type { GrantCredits } from '../../credits/public-api';
import type { PaymentChangedPayload } from '../../payments/public-api';
import { PAYMENT_CHANGED } from '../../payments/public-api';
import { packageExpiry } from '../domain/purchase';
import type { PurchasesRepository } from './ports';

export const PURCHASE_ACTIVATED = 'PurchaseActivated.v1';
export const PURCHASE_CLOSED = 'PurchaseClosed.v1';

export interface PurchaseActivatedPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  templateId: string;
  packageName: string;
  sessions: number;
  expiresAt: string | null;
  lotId: string;
}

export interface PurchaseClosedPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  to: 'REJECTED' | 'CANCELLED' | 'EXPIRED';
  reason?: string;
}

/**
 * M05 (F2.3): reage a `PaymentChanged.v1` — o elo compra → pagamento → créditos
 * do fluxo §9.1. Registrado no dispatcher com idempotência dupla:
 * `processed_events` (reentrega do evento) + UPDATE condicional na compra +
 * idempotency_key `grant:<purchaseId>` no ledger (corrida real de confirmações).
 *
 * - confirmed → ativa a compra (expires_at = confirmação + validityDays) e
 *   concede os créditos do snapshot (lote origin PURCHASE);
 * - rejected  → compra REJECTED (motivo do pagamento);
 * - cancelled → compra CANCELLED.
 * O estorno (refunded) tem lógica própria (D-04) no `HandleRefund`.
 */
export class OnPaymentChanged {
  static readonly HANDLER_NAME = 'purchases.on-payment-changed';
  static readonly handles = PAYMENT_CHANGED;

  constructor(
    private readonly repo: PurchasesRepository,
    private readonly grant: GrantCredits,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  handle(ev: DomainEvent): Promise<void> {
    const p = ev.payload as PaymentChangedPayload;
    switch (p.change) {
      case 'confirmed':
        return this.onConfirmed(p);
      case 'rejected':
        return this.onClosed(p, 'REJECTED', p.reason);
      case 'cancelled':
        return this.onClosed(p, 'CANCELLED');
      default:
        return Promise.resolve(); // created/refunded: sem efeito aqui
    }
  }

  private async onConfirmed(p: PaymentChangedPayload): Promise<void> {
    await this.txm.run(async () => {
      const purchase = await this.repo.findById(p.referenceId);
      if (!purchase) return; // evento de pagamento de outra referência (futuro)

      const now = this.clock.now();
      const expiresAt = packageExpiry(now, purchase.termsSnapshot);
      const activated = await this.repo.activateIfPending(purchase.id, now, expiresAt);

      if (!activated) {
        // Compra não estava pendente: se já ACTIVE é reentrega (o grant abaixo é
        // replay pelo grant:<purchaseId>); se EXPIRED/REJECTED/CANCELLED/REFUNDED
        // o pagamento confirmado não concede nada (ex.: corrida com o job D-13).
        const after = await this.repo.findById(purchase.id);
        if (!after || after.status !== 'ACTIVE') return;
      }

      const { lotId } = await this.grant.execute({
        professionalId: purchase.professionalId,
        patientId: purchase.patientId,
        purchaseId: purchase.id,
        origin: 'PURCHASE',
        quantity: purchase.termsSnapshot.sessions,
        reason: `Compra do pacote "${purchase.termsSnapshot.name}" confirmada`,
        actor: `purchase:${purchase.id}`,
        expiresAt,
      });

      if (activated) {
        await this.publisher.publish([
          this.events.create(
            PURCHASE_ACTIVATED,
            {
              purchaseId: purchase.id,
              professionalId: purchase.professionalId,
              patientId: purchase.patientId,
              templateId: purchase.templateId,
              packageName: purchase.termsSnapshot.name,
              sessions: purchase.termsSnapshot.sessions,
              expiresAt: activated.expiresAt?.toISOString() ?? null,
              lotId,
            } satisfies PurchaseActivatedPayload,
            { tenantId: purchase.professionalId },
          ),
        ]);
      }
    });
  }

  private async onClosed(
    p: PaymentChangedPayload,
    to: 'REJECTED' | 'CANCELLED',
    reason?: string,
  ): Promise<void> {
    await this.txm.run(async () => {
      const purchase = await this.repo.findById(p.referenceId);
      if (!purchase || purchase.status !== 'PENDING_PAYMENT') return;

      const now = this.clock.now();
      const closed =
        to === 'REJECTED'
          ? await this.repo.rejectIfPending(purchase.id, now)
          : await this.repo.cancelIfPending(purchase.id, now);
      if (closed) {
        await this.publisher.publish([
          this.events.create(
            PURCHASE_CLOSED,
            {
              purchaseId: purchase.id,
              professionalId: purchase.professionalId,
              patientId: purchase.patientId,
              to,
              reason,
            } satisfies PurchaseClosedPayload,
            { tenantId: purchase.professionalId },
          ),
        ]);
      }
    });
  }
}
