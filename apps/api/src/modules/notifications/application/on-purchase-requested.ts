import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory } from './ports';

/** Consome `PurchaseRequested.v1` (purchases) — nome declarado aqui (ADR-0005 §7). */
export const PURCHASE_REQUESTED_EVENT = 'PurchaseRequested.v1';

/**
 * F2.4: e-mail com as instruções de pagamento ao criar a compra (§9.1 passo 1).
 * Neutro: nome do pacote, valor e prazo — nada de dados clínicos (spec §12).
 */
export class OnPurchaseRequested {
  static readonly HANDLER_NAME = 'notifications.payment-instructions-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as {
      purchaseId: string;
      patientId: string;
      packageName: string;
      amountCents: number;
      paymentDeadline: string;
    };
    if (typeof p.purchaseId !== 'string' || typeof p.patientId !== 'string') {
      throw new Error('Payload inválido para PurchaseRequested.v1');
    }
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;

    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.payment-instructions',
      payload: {
        packageName: p.packageName,
        amountCents: p.amountCents,
        paymentDeadline: p.paymentDeadline,
      },
      dedupeKey: `payment-instructions:${p.purchaseId}`,
    });
  }
}
