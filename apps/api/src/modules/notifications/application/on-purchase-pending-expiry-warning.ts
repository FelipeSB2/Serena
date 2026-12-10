import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory } from './ports';

/** Consome `PurchasePendingExpiryWarning.v1` (purchases, job D-13 aviso prévio). */
export const PURCHASE_PENDING_EXPIRY_WARNING_EVENT = 'PurchasePendingExpiryWarning.v1';

/**
 * F2.4 (D-13): aviso prévio de expiração — a compra pendente expira em ~2 dias.
 * O job emite o evento UMA vez por compra (UPDATE condicional em expiry_warned_at),
 * e o dedupeKey reforça: reentregas nunca duplicam o e-mail.
 */
export class OnPurchasePendingExpiryWarning {
  static readonly HANDLER_NAME = 'notifications.pending-expiry-warning-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as {
      purchaseId: string;
      patientId: string;
      packageName: string;
      paymentDeadline: string;
    };
    if (typeof p.purchaseId !== 'string' || typeof p.patientId !== 'string') {
      throw new Error('Payload inválido para PurchasePendingExpiryWarning.v1');
    }
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;

    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.pending-expiry-warning',
      payload: { packageName: p.packageName, paymentDeadline: p.paymentDeadline },
      dedupeKey: `pending-expiry-warning:${p.purchaseId}`,
    });
  }
}
