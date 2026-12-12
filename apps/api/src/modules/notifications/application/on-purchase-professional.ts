import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type {
  PatientContactDirectory,
  PatientNameDirectory,
  ProfessionalContactDirectory,
} from './ports';

/**
 * F5.2 — avisos de COMPRA à profissional (spec §10: "pacote adquirido",
 * "pagamento pendente/confirmado") e pacote ATIVO perto de vencer
 * (§9.6 passo 5 — paciente e profissional). Conteúdo administrativo neutro.
 */

interface PurchaseShape {
  purchaseId: string;
  professionalId: string;
  patientId: string;
}

function parsePurchase(event: DomainEvent): PurchaseShape {
  const p = event.payload as Partial<PurchaseShape>;
  if (
    typeof p.purchaseId !== 'string' ||
    typeof p.professionalId !== 'string' ||
    typeof p.patientId !== 'string'
  ) {
    throw new Error(`Payload inválido para ${event.type}`);
  }
  return { purchaseId: p.purchaseId, professionalId: p.professionalId, patientId: p.patientId };
}

/** "Pacote adquirido" + "pagamento pendente" — um e-mail (Pedido cria pagamento PENDING). */
export class OnProfessionalPurchaseRequested {
  static readonly HANDLER_NAME = 'notifications.professional.purchase-requested-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parsePurchase(event);
    const payload = event.payload as Partial<{
      packageName: string;
      amountCents: number;
    }>;
    const email = await this.professionals.getProfessionalContactEmail(p.professionalId);
    if (!email) return;
    const patientName = (await this.names.getPatientName(p.patientId)) ?? '—';
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.professional.requested',
      payload: {
        patientName,
        packageName: payload.packageName ?? '—',
        amountCents: typeof payload.amountCents === 'number' ? payload.amountCents : 0,
      },
      dedupeKey: `purchase-prof-requested:${p.purchaseId}`,
    });
  }
}

/** "Pagamento confirmado" — compra ativada e créditos liberados. */
export class OnProfessionalPurchaseActivated {
  static readonly HANDLER_NAME = 'notifications.professional.purchase-activated-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parsePurchase(event);
    const payload = event.payload as Partial<{ packageName: string; sessions: number }>;
    const email = await this.professionals.getProfessionalContactEmail(p.professionalId);
    if (!email) return;
    const patientName = (await this.names.getPatientName(p.patientId)) ?? '—';
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.professional.activated',
      payload: {
        patientName,
        packageName: payload.packageName ?? '—',
        sessions: typeof payload.sessions === 'number' ? payload.sessions : 0,
      },
      dedupeKey: `purchase-prof-activated:${p.purchaseId}`,
    });
  }
}

/** Pacote ATIVO perto de vencer: paciente ("expiração próxima") e profissional. */
export class OnPackageNearExpiry {
  static readonly PATIENT_HANDLER_NAME = 'notifications.package-near-expiry-patient-email';
  static readonly PROFESSIONAL_HANDLER_NAME =
    'notifications.package-near-expiry-professional-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
  ) {}

  /** Fábrica dos dois handlers (mesma classe, destinos distintos). */
  static handlers(
    enqueue: EnqueueNotification,
    patients: PatientContactDirectory,
    professionals: ProfessionalContactDirectory,
    names: PatientNameDirectory,
  ) {
    const self = new OnPackageNearExpiry(enqueue, patients, professionals, names);
    return {
      patient: {
        name: OnPackageNearExpiry.PATIENT_HANDLER_NAME,
        handle: (e: DomainEvent) => self.handlePatient(e),
      },
      professional: {
        name: OnPackageNearExpiry.PROFESSIONAL_HANDLER_NAME,
        handle: (e: DomainEvent) => self.handleProfessional(e),
      },
    };
  }

  async handlePatient(event: DomainEvent): Promise<void> {
    const p = parsePurchase(event);
    const payload = event.payload as Partial<{ packageName: string; expiresAt: string }>;
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.credits-near-expiry',
      payload: { packageName: payload.packageName ?? '—', expiresAt: payload.expiresAt ?? null },
      // Dedupe no ENQUEUE (não no evento): o job reemite diário, o e-mail sai 1×.
      dedupeKey: `near-expiry:${p.purchaseId}`,
    });
  }

  async handleProfessional(event: DomainEvent): Promise<void> {
    const p = parsePurchase(event);
    const payload = event.payload as Partial<{ packageName: string; expiresAt: string }>;
    const email = await this.professionals.getProfessionalContactEmail(p.professionalId);
    if (!email) return;
    const patientName = (await this.names.getPatientName(p.patientId)) ?? '—';
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'purchases.professional.package-near-expiry',
      payload: {
        patientName,
        packageName: payload.packageName ?? '—',
        expiresAt: payload.expiresAt ?? null,
      },
      dedupeKey: `near-expiry-prof:${p.purchaseId}`,
    });
  }
}
