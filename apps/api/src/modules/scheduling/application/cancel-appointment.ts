import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, RuleViolationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { ConsumeCredits, ReleaseCredits } from '../../credits/public-api';
import type { CancellationPolicyRepository } from '../../cancellation-policy/public-api';
import { defaultPolicyFor, evaluate } from '../../cancellation-policy/public-api';
import type { Appointment } from '../domain/appointment';
import type { ReleaseOutcome } from '../../credits/public-api';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

export const APPOINTMENT_CANCELLED = 'AppointmentCancelled.v1';

export interface AppointmentCancelledPayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
  initiator: 'PATIENT' | 'PROFESSIONAL';
  creditOutcome: 'RETURN' | 'CONSUME' | null;
  creditReleaseKind: ReleaseOutcome | null;
  policyVersion: number;
  reasonCode: string;
}

/**
 * M09 (F3.3) — cancelamento com política (§9.4): `evaluate` decide RETURN |
 * CONSUME (a MESMA função do preview — o cliente nunca decide política); a
 * transição grava a versão da política e o desfecho no histórico. Cancelar um
 * AWAITING_RESCHEDULE encerra sem mexer no crédito (já devolvido na entrada).
 */
export class CancelAppointment {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly policyRepo: CancellationPolicyRepository,
    private readonly release: ReleaseCredits,
    private readonly consume: ConsumeCredits,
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
    reason?: string;
  }): Promise<{ appointment: Appointment; creditOutcome: 'RETURN' | 'CONSUME' | null }> {
    const now = this.clock.now();
    const { appointment, initiator, actorLabel } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      input.actor,
      input.appointmentId,
    );

    if (appointment.status === 'AWAITING_RESCHEDULE') {
      // Encerramento sem novo horário: crédito já foi devolvido (§9.5).
      const updated = await this.txm.run(async () => {
        const row = await this.repo.updateStatus(
          appointment.id,
          'AWAITING_RESCHEDULE',
          'CANCELLED',
          actorLabel,
          now,
        );
        if (!row) {
          throw new ConflictError(
            'APPOINTMENT_STATE_CHANGED',
            'O agendamento mudou de estado — recarregue e tente de novo.',
          );
        }
        await this.repo.insertHistory({
          id: this.ids.next(),
          appointmentId: appointment.id,
          transition: 'CANCELLED',
          fromStatus: 'AWAITING_RESCHEDULE',
          toStatus: 'CANCELLED',
          actor: actorLabel,
          reason: input.reason?.trim() || null,
          policyVersion: null,
          creditOutcome: null,
          startsAt: appointment.startsAt,
          occurredAt: now,
        });
        await this.publisher.publish([
          this.events.create(
            APPOINTMENT_CANCELLED,
            {
              appointmentId: appointment.id,
              professionalId: appointment.professionalId,
              patientId: appointment.patientId,
              startsAt: appointment.startsAt.toISOString(),
              initiator,
              creditOutcome: null,
              creditReleaseKind: null,
              policyVersion: 0,
              reasonCode: 'AWAITING_CLOSED',
            } satisfies AppointmentCancelledPayload,
            { tenantId: appointment.professionalId },
          ),
        ]);
        return row;
      });
      return { appointment: updated, creditOutcome: null };
    }

    if (appointment.status !== 'SCHEDULED') {
      throw new RuleViolationError(
        'INVALID_TRANSITION',
        `Não é possível cancelar um agendamento ${appointment.status}.`,
      );
    }

    const policyRow = await this.policyRepo.find(appointment.professionalId);
    const policy = policyRow ?? defaultPolicyFor(appointment.professionalId);
    const decision = evaluate(policy, {
      initiator,
      kind: 'CANCEL',
      sessionStart: appointment.startsAt,
      now,
    });
    if (!decision.permitted) {
      // Hoje evaluate permite todo CANCEL — guarda defensiva (mesma função do preview).
      throw new RuleViolationError('CANCEL_FORBIDDEN', 'Cancelamento não permitido.');
    }

    const updated = await this.txm.run(async () => {
      const row = await this.repo.updateStatus(
        appointment.id,
        'SCHEDULED',
        'CANCELLED',
        actorLabel,
        now,
      );
      if (!row) {
        throw new ConflictError(
          'APPOINTMENT_STATE_CHANGED',
          'O agendamento mudou de estado — recarregue e tente de novo.',
        );
      }

      let releaseKind: ReleaseOutcome | null = null;
      if (decision.creditOutcome === 'RETURN') {
        const releaseResult = await this.release.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason:
            input.reason?.trim() ||
            `Cancelamento — ${decision.reasonCode} (política v${decision.policyVersion})`,
          graceDays: this.graceDays,
        });
        releaseKind = releaseResult.outcome;
      } else if (decision.creditOutcome === 'CONSUME') {
        await this.consume.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason:
            input.reason?.trim() ||
            `Cancelamento tardio — ${decision.reasonCode} (política v${decision.policyVersion})`,
        });
      }

      await this.repo.insertHistory({
        id: this.ids.next(),
        appointmentId: appointment.id,
        transition: 'CANCELLED',
        fromStatus: 'SCHEDULED',
        toStatus: 'CANCELLED',
        actor: actorLabel,
        reason: input.reason?.trim() || null,
        policyVersion: decision.policyVersion,
        creditOutcome: decision.creditOutcome,
        startsAt: appointment.startsAt,
        occurredAt: now,
      });
      await this.publisher.publish([
        this.events.create(
          APPOINTMENT_CANCELLED,
          {
            appointmentId: appointment.id,
            professionalId: appointment.professionalId,
            patientId: appointment.patientId,
            startsAt: appointment.startsAt.toISOString(),
            initiator,
            creditOutcome: decision.creditOutcome,
            creditReleaseKind: releaseKind,
            policyVersion: decision.policyVersion,
            reasonCode: decision.reasonCode,
          } satisfies AppointmentCancelledPayload,
          { tenantId: appointment.professionalId },
        ),
      ]);
      return row;
    });
    return { appointment: updated, creditOutcome: decision.creditOutcome };
  }
}
