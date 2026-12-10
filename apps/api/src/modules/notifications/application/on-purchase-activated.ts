import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory } from './ports';

/** Consome `PurchaseActivated.v1` (purchases) — nome declarado aqui (ADR-0005 §7). */
export const PURCHASE_ACTIVATED_EVENT = 'PurchaseActivated.v1';

/**
 * F2.4: e-mail CONSOLIDADO de confirmação (plano §4: pagamento confirmado +
 * créditos concedidos num só e-mail) — dispara na ativação da compra, que só
 * acontece quando pagamento e concessão foram concluídos.
 */
export class OnPurchaseActivated {
  static readonly HANDLER_NAME = 'notifications.payment-confirmed-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as {
      purchaseId: string;
      patientId: string;
      packageName: string;
      sessions: number;
      expiresAt: string | null;
    };
    if (typeof p.purchaseId !== 'string' || typeof p.patientId !== 'string') {
      throw new Error('Payload inválido para PurchaseActivated.v1');
    }
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;

    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.payment-confirmed',
      payload: {
        packageName: p.packageName,
        sessions: p.sessions,
        expiresAt: p.expiresAt,
      },
      dedupeKey: `payment-confirmed:${p.purchaseId}`,
    });
  }
}
