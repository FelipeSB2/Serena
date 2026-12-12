import type { DomainEvent } from '../../shared-kernel/public-api';
import type { AuditRecorder } from './ports';

/**
 * audit (M12, F4.1) — consumidores dos eventos de JOB com efeito financeiro
 * (rede de segurança: transições automáticas sem caso de uso para instrumentar;
 * ator `system`, source `job`). Nomes LITERAIS espelhando os publicadores
 * (mesma disciplina de ADR-0005 §7: audit não importa credits/purchases).
 * Rodam dentro da transação do dispatcher (idempotência via processed_events).
 */
export const CREDITS_EXPIRED_EVENT = 'CreditsExpired.v1';
export const PURCHASE_EXPIRED_EVENT = 'PurchaseExpired.v1';
export const PURCHASE_PENDING_EXPIRY_WARNING_EVENT = 'PurchasePendingExpiryWarning.v1';

interface JobEventShape {
  professionalId: string;
  patientId: string;
}

function parseJobEvent(event: DomainEvent, entityField: 'lotId' | 'purchaseId'): string {
  const p = event.payload as Partial<JobEventShape> & Record<string, unknown>;
  if (typeof p.professionalId !== 'string' || typeof p[entityField] !== 'string') {
    throw new Error(`Payload inválido para ${event.type}`);
  }
  return p[entityField] as string;
}

/** Registra os três consumidores no registry (chamado pelo composition root). */
export function registerAuditJobEventHandlers(
  registry: {
    register(eventType: string, name: string, handle: (e: DomainEvent) => Promise<void>): void;
  },
  audit: AuditRecorder,
): void {
  registry.register(CREDITS_EXPIRED_EVENT, 'audit.on-credits-expired', async (event) => {
    const lotId = parseJobEvent(event, 'lotId');
    const p = event.payload as JobEventShape & { quantity: number };
    await audit.record({
      professionalId: p.professionalId,
      actor: { kind: 'system' },
      occurredAt: event.occurredAt,
      action: 'credits.lot.expired',
      entityType: 'credit_lot',
      entityId: lotId,
      after: { quantity: p.quantity, patientId: p.patientId },
      source: 'job',
    });
  });

  registry.register(PURCHASE_EXPIRED_EVENT, 'audit.on-purchase-expired', async (event) => {
    const purchaseId = parseJobEvent(event, 'purchaseId');
    const p = event.payload as JobEventShape & { packageName: string; templateId: string };
    await audit.record({
      professionalId: p.professionalId,
      actor: { kind: 'system' },
      occurredAt: event.occurredAt,
      action: 'purchases.purchase.expired',
      entityType: 'purchase',
      entityId: purchaseId,
      after: { packageName: p.packageName, templateId: p.templateId, patientId: p.patientId },
      source: 'job',
    });
  });

  registry.register(
    PURCHASE_PENDING_EXPIRY_WARNING_EVENT,
    'audit.on-purchase-pending-expiry-warning',
    async (event) => {
      const purchaseId = parseJobEvent(event, 'purchaseId');
      const p = event.payload as JobEventShape & {
        packageName: string;
        paymentDeadline: string;
      };
      await audit.record({
        professionalId: p.professionalId,
        actor: { kind: 'system' },
        occurredAt: event.occurredAt,
        action: 'purchases.purchase.expiry-warned',
        entityType: 'purchase',
        entityId: purchaseId,
        after: { packageName: p.packageName, paymentDeadline: p.paymentDeadline },
        source: 'job',
      });
    },
  );
}
