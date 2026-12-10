import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ValidationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import {
  DEFAULT_MANUAL_INSTRUCTIONS,
  assertPaymentKind,
  assertPaymentMethod,
  assertPaymentReferenceType,
  assertValidAmount,
  assertValidInstructions,
} from '../domain/payment';
import type { PaymentsRepository } from './ports';

export const PAYMENT_CHANGED = 'PaymentChanged.v1';

export type PaymentChange = 'created' | 'confirmed' | 'rejected' | 'cancelled' | 'refunded';

export interface PaymentChangedPayload {
  paymentId: string;
  professionalId: string;
  patientId: string;
  referenceId: string;
  change: PaymentChange;
  amountCents: number;
  reason?: string;
}

/**
 * M06 (F2.1): registra a cobrança de uma compra. Chamado pelo `purchases` (F2.3)
 * dentro da transação do RequestPurchase — não há rota HTTP de criação: o pagamento
 * só nasce junto com a compra (§9.1). O valor guardado é o **efetivamente
 * contratado** no momento da criação, congelado na chamada (independe de mudanças
 * futuras no catálogo — o snapshot de termos é responsabilidade do purchases).
 */
export class CreatePayment {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly patients: PatientRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    professionalId: string;
    patientId: string;
    reference: { type: string; id: string };
    amountCents: number;
    method?: string;
    instructions?: string;
  }): Promise<{ paymentId: string }> {
    const referenceType = assertPaymentReferenceType(input.reference.type);
    const kind = assertPaymentKind('CHARGE');
    const amountCents = assertValidAmount(input.amountCents);
    const method = assertPaymentMethod(input.method ?? 'MANUAL');
    const instructions = assertValidInstructions(input.instructions) || DEFAULT_MANUAL_INSTRUCTIONS;

    return this.txm.run(async () => {
      // Paciente tem que existir, pertencer ao tenant e estar ATIVO. O guard oficial
      // do fluxo vive no purchases (F2.3); aqui recusamos lixo de dado cedo
      // (defesa em profundidade — M03 "paciente inativo não compra").
      const patient = await this.patients.findById(input.patientId);
      if (!patient || patient.professionalId !== input.professionalId) {
        throw new ValidationError(
          'PATIENT_NOT_FOUND',
          'Paciente não encontrado para este profissional.',
        );
      }
      if (patient.status !== 'ACTIVE') {
        throw new ValidationError('PATIENT_INACTIVE', 'Paciente inativo não pode comprar.');
      }

      const now = this.clock.now();
      const paymentId = this.ids.next();
      const inserted = await this.repo.insert(
        {
          id: paymentId,
          professionalId: input.professionalId,
          patientId: input.patientId,
          referenceType,
          referenceId: input.reference.id,
          kind,
          amountCents,
          currency: 'BRL',
          method,
          instructions,
          requestedAt: now,
        },
        now,
      );
      if (!inserted) {
        throw new ConflictError(
          'PAYMENT_ALREADY_EXISTS',
          'Já existe uma cobrança para esta compra.',
        );
      }
      await this.publisher.publish([
        this.events.create(
          PAYMENT_CHANGED,
          {
            paymentId,
            professionalId: input.professionalId,
            patientId: input.patientId,
            referenceId: input.reference.id,
            change: 'created',
            amountCents,
          } satisfies PaymentChangedPayload,
          { tenantId: input.professionalId },
        ),
      ]);
      return { paymentId };
    });
  }
}
