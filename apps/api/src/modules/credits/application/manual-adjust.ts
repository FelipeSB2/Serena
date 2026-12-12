import { ValidationError } from '../../shared-kernel/public-api';
import type { TransactionManager } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { PatientRepository } from '../../patients/public-api';
import { assertValidQuantity, assertValidReason, professionalActor } from '../domain/credit';
import type { CreditLot } from '../domain/credit';
import type { CreditsRepository } from './ports';
import type { GrantCredits } from './grant-credits';

/**
 * M07 (F2.2): ajuste MANUAL pela psicóloga — concessão de cortesia/bônus com
 * motivo auditável (origem ADJUSTMENT). O MVP é aditivo: REMOVER créditos é
 * fluxo de estorno (D-04, F2.3) — ajuste negativo não existe para nunca gerar
 * saldo negativo nem lotes "devendo".
 */
export class ManualAdjust {
  constructor(
    private readonly grant: GrantCredits,
    private readonly repo: CreditsRepository,
    private readonly patients: PatientRepository,
    /** F4.1: a concessão e a trilha nascem na MESMA transação (aninhada junta). */
    private readonly txm?: TransactionManager,
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: {
    actor: Actor;
    patientId: string;
    quantity: number;
    reason: string;
    expiresAt?: Date | null;
  }): Promise<{ lot: CreditLot }> {
    if (input.actor.role !== 'PROFESSIONAL' || !input.actor.professionalId) {
      throw new ValidationError('PROFESSIONAL_REQUIRED', 'Operação exige perfil de profissional.');
    }
    const quantity = assertValidQuantity(input.quantity);
    assertValidReason(input.reason);

    const patient = await this.patients.findById(input.patientId);
    if (!patient || patient.professionalId !== input.actor.professionalId) {
      throw new ValidationError(
        'PATIENT_NOT_FOUND',
        'Paciente não encontrado para este profissional.',
      );
    }

    // Captura ANTES da closure: o narrowing de `professionalId` não atravessa callbacks.
    const professionalId = input.actor.professionalId;
    const run = async (): Promise<{ lot: CreditLot }> => {
      const { lotId } = await this.grant.execute({
        professionalId,
        patientId: input.patientId,
        origin: 'ADJUSTMENT',
        quantity,
        reason: input.reason,
        actor: professionalActor(professionalId),
        expiresAt: input.expiresAt ?? null,
      });

      const lot = await this.repo.findLotById(lotId);
      if (!lot) throw new ValidationError('LOT_NOT_FOUND', 'Lote não encontrado após concessão.');

      await this.audit?.record({
        professionalId,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action: 'credits.lot.adjusted',
        entityType: 'credit_lot',
        entityId: lot.id,
        after: {
          quantity,
          reason: input.reason,
          expiresAt: input.expiresAt?.toISOString() ?? null,
          patientId: input.patientId,
        },
      });
      return { lot };
    };
    return this.txm ? this.txm.run(run, { tenantId: professionalId }) : run();
  }
}
