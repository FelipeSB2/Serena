import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Payment } from '../domain/payment';
import type { PaymentsRepository } from './ports';
import { PAYMENT_CHANGED } from './create-payment';
import type { PaymentChangedPayload } from './create-payment';

/**
 * Carrega o pagamento e garante que pertence ao tenant do ator (anti-IDOR, 404 neutro).
 * Mesma racional do `loadOwnTemplate` (M04).
 */
export async function loadOwnPayment(
  repo: PaymentsRepository,
  actor: Actor,
  paymentId: string,
): Promise<Payment> {
  if (!actor.professionalId) {
    throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
  }
  const payment = await repo.findById(paymentId);
  if (!payment || payment.professionalId !== actor.professionalId) {
    throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
  }
  return payment;
}

/**
 * M06 (F2.1): confirmação MANUAL pela psicóloga (§9.1 passo 3).
 * A corrida "dupla confirmação concorrente" é resolvida no banco: o UPDATE é
 * condicional (`WHERE status='PENDING'`); quem chega segundo vê `null` e, se o
 * pagamento já está CONFIRMED, responde como **no-op** — sem reemitir evento.
 * Exatamente 1 evento `PaymentChanged.v1{change:'confirmed'}` por pagamento.
 */
export class ConfirmPayment {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional — chamadas existentes seguem válidas). */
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
      const updated = await this.repo.confirmIfPending(
        current.id,
        current.professionalId,
        input.actor.userId,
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
              change: 'confirmed',
              amountCents: updated.amountCents,
            } satisfies PaymentChangedPayload,
            { tenantId: updated.professionalId },
          ),
        ]);
        await this.audit?.record({
          professionalId: updated.professionalId,
          actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
          action: 'payments.payment.confirmed',
          entityType: 'payment',
          entityId: updated.id,
          before: { status: current.status, amountCents: current.amountCents },
          after: { status: updated.status, amountCents: updated.amountCents },
        });
        return { payment: updated, changed: true };
      }
      // Nenhuma linha mudou: ou já foi confirmado (no-op idempotente), ou perdeu
      // a corrida para rejeitar/cancelar.
      const after = await this.repo.findById(current.id);
      if (after && after.status === 'CONFIRMED') {
        return { payment: after, changed: false };
      }
      throw new ConflictError(
        'PAYMENT_NOT_PENDING',
        'Só pagamentos pendentes podem ser confirmados.',
      );
    });
  }
}
