import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ForbiddenError, RuleViolationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { ReleaseCredits } from '../../credits/public-api';
import type { Appointment } from '../domain/appointment';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

export const APPOINTMENT_AWAITING_RESCHEDULE = 'AppointmentAwaitingReschedule.v1';

export interface AppointmentAwaitingReschedulePayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  previousStartsAt: string;
  reason: string | null;
}

/**
 * M09 (F3.3) — a profissional cancela e EXIGE novo horário (§9.5, D-07):
 * SCHEDULED → AWAITING_RESCHEDULE com o crédito DEVOLVIDO (tabela §9.4 —
 * cancelamento pela profissional nunca penaliza). O novo horário é definido
 * depois via `RescheduleAppointment`, que reserva crédito de novo.
 * Exclusivo da profissional — o paciente não força esse estado.
 */
export class AwaitReschedule {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly release: ReleaseCredits,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly graceDays: number,
  ) {}

  async execute(input: {
    actor: SchedulingActor;
    appointmentId: string;
    reason: string;
  }): Promise<{ appointment: Appointment }> {
    if (input.actor.role !== 'PROFESSIONAL') {
      throw new ForbiddenError('PROFESSIONAL_ONLY', 'Apenas a profissional pode exigir remaração.');
    }
    const now = this.clock.now();
    const { appointment, actorLabel } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      input.actor,
      input.appointmentId,
    );
    if (appointment.status !== 'SCHEDULED') {
      throw new RuleViolationError(
        'INVALID_TRANSITION',
        `Estado ${appointment.status} não pode migrar para AWAITING_RESCHEDULE.`,
      );
    }
    const reason = input.reason?.trim();
    if (!reason || reason.length < 3 || reason.length > 200) {
      throw new RuleViolationError('INVALID_REASON', 'Motivo deve ter 3 a 200 caracteres.');
    }

    const previousStartsAt = appointment.startsAt;
    const updated = await this.txm.run(async () => {
      const row = await this.repo.updateStatus(
        appointment.id,
        'SCHEDULED',
        'AWAITING_RESCHEDULE',
        actorLabel,
        now,
      );
      if (!row) {
        throw new ConflictError(
          'APPOINTMENT_STATE_CHANGED',
          'O agendamento mudou de estado — recarregue e tente de novo.',
        );
      }
      await this.release.execute({
        lotId: appointment.creditLotId,
        professionalId: appointment.professionalId,
        patientId: appointment.patientId,
        appointmentId: appointment.id,
        actor: actorLabel,
        reason: `Remarcação exigida pela profissional — ${reason}`,
        graceDays: this.graceDays,
      });
      await this.repo.insertHistory({
        id: this.ids.next(),
        appointmentId: appointment.id,
        transition: 'AWAITING_RESCHEDULE',
        fromStatus: 'SCHEDULED',
        toStatus: 'AWAITING_RESCHEDULE',
        actor: actorLabel,
        reason,
        policyVersion: null,
        creditOutcome: 'RETURN',
        startsAt: appointment.startsAt,
        occurredAt: now,
      });
      await this.publisher.publish([
        this.events.create(
          APPOINTMENT_AWAITING_RESCHEDULE,
          {
            appointmentId: appointment.id,
            professionalId: appointment.professionalId,
            patientId: appointment.patientId,
            previousStartsAt: previousStartsAt.toISOString(),
            reason,
          } satisfies AppointmentAwaitingReschedulePayload,
          { tenantId: appointment.professionalId },
        ),
      ]);
      return row;
    });
    return { appointment: updated };
  }
}
