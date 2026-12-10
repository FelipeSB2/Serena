import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory } from './ports';

/** Consome `PurchaseExpired.v1` (purchases, job D-13). */
export const PURCHASE_EXPIRED_EVENT = 'PurchaseExpired.v1';

/** F2.4 (D-13): informa que o pedido pendente expirou por falta de pagamento. */
export class OnPurchaseExpired {
  static readonly HANDLER_NAME = 'notifications.purchase-expired-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as {
      purchaseId: string;
      patientId: string;
      packageName: string;
    };
    if (typeof p.purchaseId !== 'string' || typeof p.patientId !== 'string') {
      throw new Error('Payload inválido para PurchaseExpired.v1');
    }
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;

    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.expired',
      payload: { packageName: p.packageName },
      dedupeKey: `purchase-expired:${p.purchaseId}`,
    });
  }
}
