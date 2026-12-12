import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { PatientView } from './get-patient';
import { GetPatient } from './get-patient';
import type { PatientRepository } from './ports';

export const PATIENT_DEACTIVATED = 'PatientDeactivated.v1';
export const PATIENT_REACTIVATED = 'PatientReactivated.v1';

/**
 * M03: desativar NUNCA apaga — só muda o status (histórico preservado, spec §3).
 * Reativação devolve o paciente ao fluxo de compra/agendamento (que serão guardados
 * por `assertPatientActive` nos módulos de negócio).
 */
export class SetPatientStatus {
  constructor(
    private readonly repo: PatientRepository,
    private readonly getPatient: GetPatient,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  private async transition(
    patientId: string,
    expectedVersion: number,
    target: 'ACTIVE' | 'INACTIVE',
    eventType: string,
    actor?: Actor,
  ): Promise<PatientView> {
    return this.txm.run(async () => {
      const current = await this.repo.findById(patientId);
      if (!current) {
        throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
      }
      if (current.status === target) {
        return this.getPatient.viewOf(current); // idempotente
      }
      const updated = await this.repo.setStatus(
        patientId,
        expectedVersion,
        target,
        this.clock.now(),
      );
      if (!updated) {
        throw new ConflictError(
          'VERSION_CONFLICT',
          'O cadastro foi alterado por outra operação; recarregue e tente de novo.',
        );
      }
      await this.publisher.publish([
        this.events.create(
          eventType,
          { patientId, professionalId: updated.professionalId },
          {
            tenantId: updated.professionalId,
          },
        ),
      ]);
      await this.audit?.record({
        professionalId: updated.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action:
          target === 'INACTIVE' ? 'patients.patient.deactivated' : 'patients.patient.reactivated',
        entityType: 'patient',
        entityId: patientId,
        before: { status: current.status },
        after: { status: target },
      });
      return this.getPatient.viewOf(updated);
    });
  }

  deactivate(patientId: string, expectedVersion: number, actor?: Actor): Promise<PatientView> {
    return this.transition(patientId, expectedVersion, 'INACTIVE', PATIENT_DEACTIVATED, actor);
  }

  reactivate(patientId: string, expectedVersion: number, actor?: Actor): Promise<PatientView> {
    return this.transition(patientId, expectedVersion, 'ACTIVE', PATIENT_REACTIVATED, actor);
  }
}
