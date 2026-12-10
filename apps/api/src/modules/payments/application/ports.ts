/** Portas do módulo `payments` (M06, F2.1). */
import type { Payment, PaymentStatus } from '../domain/payment';

export interface PaymentListFilters {
  status?: PaymentStatus;
  patientId?: string;
}

export interface PaymentsRepository {
  /**
   * `false` quando a UNIQUE (reference_type, reference_id, kind) vence — cobrança
   * duplicada para a mesma compra (o INSERT idempotente do fluxo §9.1).
   */
  insert(
    p: {
      id: string;
      professionalId: string;
      patientId: string;
      referenceType: string;
      referenceId: string;
      kind: string;
      amountCents: number;
      currency: string;
      method: string;
      instructions: string;
      requestedAt: Date;
    },
    now: Date,
  ): Promise<boolean>;

  findById(id: string): Promise<Payment | null>;

  /** Pagamento da referência (ex.: cobrança da compra `reference_id`) — usado pelo job D-13. */
  findByReference(referenceType: string, referenceId: string): Promise<Payment | null>;

  /**
   * UPDATE condicional PENDING→CONFIRMED (§7/M06): retorna o pagamento atualizado,
   * ou `null` se nenhuma linha mudou (já confirmado por outra chamada concorrente,
   * ou perdido a corrida para rejeitar/cancelar).
   */
  confirmIfPending(
    id: string,
    professionalId: string,
    confirmedBy: string,
    now: Date,
  ): Promise<Payment | null>;

  rejectIfPending(
    id: string,
    professionalId: string,
    reason: string,
    now: Date,
  ): Promise<Payment | null>;

  cancelIfPending(id: string, professionalId: string, now: Date): Promise<Payment | null>;

  /** UPDATE condicional CONFIRMED→REFUNDED. `null` se não mudou nenhuma linha. */
  refundIfConfirmed(id: string, professionalId: string, now: Date): Promise<Payment | null>;

  listByTenant(professionalId: string, filters: PaymentListFilters): Promise<Payment[]>;
}
