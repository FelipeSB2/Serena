import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { TemplateTermsReader, CatalogRepository } from '../../catalog/public-api';
import type { CreatePayment } from '../../payments/public-api';
import { DEFAULT_MANUAL_INSTRUCTIONS } from '../../payments/public-api';
import type { Purchase, PurchaseTermsSnapshot } from '../domain/purchase';
import type { PurchasesRepository } from './ports';

export const PURCHASE_REQUESTED = 'PurchaseRequested.v1';

export interface PurchaseRequestedPayload {
  purchaseId: string;
  professionalId: string;
  patientId: string;
  templateId: string;
  packageName: string;
  paymentId: string;
  amountCents: number;
  /** ISO da data-limite para pagamento (D-13) — para avisos futuros. */
  paymentDeadline: string;
}

/**
 * M05 (F2.3): o paciente aceita as condições de um modelo e a compra nasce.
 * Tudo em UMA transação (§9.1 passo 1): snapshot imutável dos termos + pagamento
 * PENDING (M06) + eventos PurchaseRequested/PaymentChanged{created} no outbox.
 *
 * Aceite informado: o cliente envia a `templateVersion` que o paciente viu; se o
 * modelo mudou desde a exibição, 409 TERMS_CHANGED — o front reexibe as condições
 * novas e pede aceite de novo (nunca compra silenciosamente sob condições outras).
 */
export class RequestPurchase {
  constructor(
    private readonly repo: PurchasesRepository,
    private readonly patients: PatientRepository,
    private readonly catalog: CatalogRepository,
    private readonly terms: TemplateTermsReader,
    private readonly createPayment: CreatePayment,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly pendingExpiryDays: number,
  ) {}

  async execute(input: {
    userId: string;
    templateId: string;
    acceptedTemplateVersion: number;
  }): Promise<{
    purchase: Purchase;
    paymentId: string;
    paymentInstructions: string;
    amountCents: number;
  }> {
    if (!Number.isInteger(input.acceptedTemplateVersion) || input.acceptedTemplateVersion < 1) {
      throw new ValidationError('INVALID_TEMPLATE_VERSION', 'Versão do modelo inválida.');
    }

    return this.txm.run(async () => {
      // Tenant do paciente = profissional do cadastro mais recente (D-09).
      const patient = await this.patients.findLatestByUser(input.userId);
      if (!patient) {
        throw new NotFoundError(
          'PATIENT_PROFILE_NOT_FOUND',
          'Cadastro de paciente não encontrado.',
        );
      }
      if (patient.status !== 'ACTIVE') {
        throw new ValidationError('PATIENT_INACTIVE', 'Paciente inativo não pode comprar.');
      }

      // O modelo tem que ser do MESMO tenant e estar ativo.
      const template = await this.catalog.findById(input.templateId);
      if (!template || template.professionalId !== patient.professionalId) {
        throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
      }
      if (template.status !== 'ACTIVE') {
        throw new ValidationError(
          'TEMPLATE_INACTIVE',
          'Modelo de pacote não está mais disponível.',
        );
      }
      if (template.version !== input.acceptedTemplateVersion) {
        throw new ConflictError(
          'TERMS_CHANGED',
          'As condições do pacote mudaram desde a exibição — revise e aceite de novo.',
        );
      }

      // Snapshot atual (issuedAt de agora): o que o paciente contratou.
      const snapshot = await this.terms.getTemplateTerms(template.id);
      if (!snapshot) {
        throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
      }
      const termsSnapshot: PurchaseTermsSnapshot = {
        templateId: snapshot.templateId,
        templateVersion: snapshot.templateVersion,
        name: snapshot.name,
        sessions: snapshot.sessions,
        sessionDurationMin: snapshot.sessionDurationMin,
        totalPriceCents: snapshot.totalPriceCents,
        validityDays: snapshot.validityDays,
        issuedAt: snapshot.issuedAt,
      };

      const now = this.clock.now();
      const purchaseId = this.ids.next();
      await this.repo.insert(
        {
          id: purchaseId,
          professionalId: patient.professionalId,
          patientId: patient.id,
          templateId: template.id,
          termsSnapshot,
          termsAcceptedAt: now,
        },
        now,
      );

      // Pagamento na MESMA transação: cobrança única por compra (UNIQUE do M06).
      const { paymentId } = await this.createPayment.execute({
        professionalId: patient.professionalId,
        patientId: patient.id,
        reference: { type: 'purchase', id: purchaseId },
        amountCents: termsSnapshot.totalPriceCents,
      });

      const deadline = new Date(now.getTime() + this.pendingExpiryDays * 24 * 60 * 60 * 1000);
      await this.publisher.publish([
        this.events.create(
          PURCHASE_REQUESTED,
          {
            purchaseId,
            professionalId: patient.professionalId,
            patientId: patient.id,
            templateId: template.id,
            packageName: termsSnapshot.name,
            paymentId,
            amountCents: termsSnapshot.totalPriceCents,
            paymentDeadline: deadline.toISOString(),
          } satisfies PurchaseRequestedPayload,
          { tenantId: patient.professionalId },
        ),
      ]);

      const purchase = await this.repo.findById(purchaseId);
      if (!purchase) throw new ValidationError('PURCHASE_NOT_FOUND', 'Compra não encontrada.');

      return {
        purchase,
        paymentId,
        paymentInstructions: DEFAULT_MANUAL_INSTRUCTIONS,
        amountCents: termsSnapshot.totalPriceCents,
      };
    });
  }
}
