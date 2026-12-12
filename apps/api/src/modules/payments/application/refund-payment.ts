import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Payment } from '../domain/payment';
import type { PaymentsRepository } from './ports';
import { PAYMENT_CHANGED } from './create-payment';
import type { PaymentChangedPayload } from './create-payment';
import { loadOwnPayment } from './confirm-payment';

/**
 * M06 (F2.1): estorno — CONFIRMED→REFUNDED (transição condicional).
 * A regra D-04 (estorno total só sem créditos reservados/consumidos; parcial com
 * lançamentos REVERSE; nunca saldo negativo) é decidida no `purchases` (F2.3),
 * consumidor de `PaymentRefunded` — aqui fica a transição e o evento.
 */
export class RefundPayment {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: {
    actor: Actor;
    paymentId: string;
  }): Promise<{ payment: Payment; changed: boolean }> {
    if (input.actor.role !== 'PROFESSIONAL' || !input.actor.professionalId) {
      throw new ValidationError('PROFESSIONAL_REQUIRED', 'Operação exige perfil de profissional.');
    }
    const current = await loadOwnPayment(this.repo, input.actor, input.paymentId);

    return this.txm.run(async () => {
      const updated = await this.repo.refundIfConfirmed(
        current.id,
        current.professionalId,
        this.clock.now(),
      );
      if (updated) {
        await this.publisher.publish([
          this.events.create(
            PAYMENT_CHANGED,
            {
              paymentId: updated.id,
              professionalId: updated.professionalId,
              patientId: updated.patientId,
              referenceId: updated.referenceId,
              change: 'refunded',
              amountCents: updated.amountCents,
            } satisfies PaymentChangedPayload,
            { tenantId: updated.professionalId },
          ),
        ]);
        await this.audit?.record({
          professionalId: updated.professionalId,
          actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
          action: 'payments.payment.refunded',
          entityType: 'payment',
          entityId: updated.id,
          before: { status: current.status, amountCents: current.amountCents },
          after: { status: updated.status, amountCents: updated.amountCents },
        });
        return { payment: updated, changed: true };
      }
      const after = await this.repo.findById(current.id);
      if (after && after.status === 'REFUNDED') {
        return { payment: after, changed: false };
      }
      throw new ConflictError(
        'PAYMENT_NOT_CONFIRMED',
        'Só pagamentos confirmados podem ser estornados.',
      );
    });
  }
}
