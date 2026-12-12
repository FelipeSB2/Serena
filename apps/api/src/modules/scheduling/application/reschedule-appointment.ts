import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, RuleViolationError, ValidationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { ReserveCredits } from '../../credits/public-api';
import type { CancellationPolicyRepository } from '../../cancellation-policy/public-api';
import { defaultPolicyFor, evaluate } from '../../cancellation-policy/public-api';
import type { Appointment } from '../domain/appointment';
import { isExclusionViolation } from './book-appointment';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

export const APPOINTMENT_RESCHEDULED = 'AppointmentRescheduled.v1';

export interface AppointmentRescheduledPayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  previousStartsAt: string;
  startsAt: string;
  endsAt: string;
  creditLotId: string;
}

/**
 * M09 (F3.3) — remarcação atômica (§9.3):
 * - `SCHEDULED` → novo horário: `evaluate(RESCHEDULE)` (paciente respeita a
 *   janela própria; profissional remarca livremente — D-05), UPDATE condicional
 *   `WHERE status='SCHEDULED'`; a EXCLUDE valida o NOVO horário — se ocupado,
 *   rollback e o ORIGINAL permanece intacto. Crédito NÃO se move.
 * - `AWAITING_RESCHEDULE` → novo horário (rebook): reserva crédito NOVAMENTE
 *   (o lote pode até ser outro) e o UPDATE condicional promove para
 *   SCHEDULED. Sem crédito ⇒ NO_CREDITS (D-05: nem a profissional agendaria).
 */
export class RescheduleAppointment {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly policyRepo: CancellationPolicyRepository,
    private readonly reserve: ReserveCredits,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    actor: SchedulingActor;
    appointmentId: string;
    startsAt: Date;
  }): Promise<{ appointment: Appointment }> {
    const now = this.clock.now();
    const { appointment, initiator, actorLabel } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      input.actor,
      input.appointmentId,
    );

    if (Number.isNaN(input.startsAt.getTime())) {
      throw new ValidationError('INVALID_STARTS_AT', 'Horário de início inválido.');
    }

    if (appointment.status === 'SCHEDULED') {
      // --- §9.3: mudança de horário, crédito intocado ---
      const policyRow = await this.policyRepo.find(appointment.professionalId);
      const policy = policyRow ?? defaultPolicyFor(appointment.professionalId);
      const decision = evaluate(policy, {
        initiator,
        kind: 'RESCHEDULE',
        sessionStart: appointment.startsAt,
        now,
      });
      if (!decision.permitted) {
        throw new RuleViolationError(
          'RESCHEDULE_TOO_LATE',
          `Remarcação pelo paciente exige ${policy.rescheduleWindowHours} h de antecedência.`,
        );
      }
      if (input.startsAt.getTime() <= now.getTime()) {
        throw new RuleViolationError('SLOT_IN_PAST', 'Não é possível remarcar para o passado.');
      }

      const previousStartsAt = appointment.startsAt;
      const endsAt = new Date(input.startsAt.getTime() + appointment.sessionDurationMin * 60_000);
      const blockedEnd = new Date(endsAt.getTime() + appointment.gapMin * 60_000);

      try {
        const updated = await this.txm.run(async () => {
          const row = await this.repo.updateSchedule(appointment.id, 'SCHEDULED', {
            startsAt: input.startsAt,
            endsAt,
            blockedEnd,
            gapMin: appointment.gapMin,
            actor: actorLabel,
            now,
          });
          if (!row) {
            throw new ConflictError(
              'APPOINTMENT_STATE_CHANGED',
              'O agendamento mudou de estado — recarregue e tente de novo.',
            );
          }
          await this.repo.insertHistory({
            id: this.ids.next(),
            appointmentId: appointment.id,
            transition: 'RESCHEDULED',
            fromStatus: 'SCHEDULED',
            toStatus: 'SCHEDULED',
            actor: actorLabel,
            reason: null,
            policyVersion: decision.policyVersion,
            creditOutcome: null,
            startsAt: input.startsAt,
            occurredAt: now,
          });
          await this.publisher.publish([
            this.events.create(
              APPOINTMENT_RESCHEDULED,
              {
                appointmentId: appointment.id,
                professionalId: appointment.professionalId,
                patientId: appointment.patientId,
                previousStartsAt: previousStartsAt.toISOString(),
                startsAt: input.startsAt.toISOString(),
                endsAt: endsAt.toISOString(),
                creditLotId: appointment.creditLotId,
              } satisfies AppointmentRescheduledPayload,
              { tenantId: appointment.professionalId },
            ),
          ]);
          return row;
        });
        return { appointment: updated };
      } catch (error) {
        if (isExclusionViolation(error)) {
          throw new ConflictError(
            'SLOT_TAKEN',
            'O novo horário acabou de ser ocupado — o agendamento original permanece.',
          );
        }
        throw error;
      }
    }

    if (appointment.status === 'AWAITING_RESCHEDULE') {
      // --- Rebook: reserva NOVAMENTE e volta a SCHEDULED (§9.5) ---
      if (input.startsAt.getTime() <= now.getTime()) {
        throw new RuleViolationError('SLOT_IN_PAST', 'Não é possível remarcar para o passado.');
      }
      const endsAt = new Date(input.startsAt.getTime() + appointment.sessionDurationMin * 60_000);
      const blockedEnd = new Date(endsAt.getTime() + appointment.gapMin * 60_000);

      try {
        const updated = await this.txm.run(async () => {
          const { lotId } = await this.reserve.execute({
            professionalId: appointment.professionalId,
            patientId: appointment.patientId,
            appointmentId: appointment.id,
            actor: actorLabel,
            reason: 'Remarcação de sessão pendente',
          });
          const row = await this.repo.updateSchedule(appointment.id, 'AWAITING_RESCHEDULE', {
            startsAt: input.startsAt,
            endsAt,
            blockedEnd,
            gapMin: appointment.gapMin,
            creditLotId: lotId,
            newStatus: 'SCHEDULED',
            actor: actorLabel,
            now,
          });
          if (!row) {
            throw new ConflictError(
              'APPOINTMENT_STATE_CHANGED',
              'O agendamento mudou de estado — recarregue e tente de novo.',
            );
          }
          await this.repo.insertHistory({
            id: this.ids.next(),
            appointmentId: appointment.id,
            transition: 'RESCHEDULED',
            fromStatus: 'AWAITING_RESCHEDULE',
            toStatus: 'SCHEDULED',
            actor: actorLabel,
            reason: 'Novo horário definido',
            policyVersion: null,
            creditOutcome: null,
            startsAt: input.startsAt,
            occurredAt: now,
          });
          await this.publisher.publish([
            this.events.create(
              APPOINTMENT_RESCHEDULED,
              {
                appointmentId: appointment.id,
                professionalId: appointment.professionalId,
                patientId: appointment.patientId,
                previousStartsAt: appointment.startsAt.toISOString(),
                startsAt: input.startsAt.toISOString(),
                endsAt: endsAt.toISOString(),
                creditLotId: lotId,
              } satisfies AppointmentRescheduledPayload,
              { tenantId: appointment.professionalId },
            ),
          ]);
          return row;
        });
        return { appointment: updated };
      } catch (error) {
        if (isExclusionViolation(error)) {
          throw new ConflictError(
            'SLOT_TAKEN',
            'O novo horário acabou de ser ocupado — escolha outro.',
          );
        }
        throw error;
      }
    }

    throw new RuleViolationError(
      'INVALID_TRANSITION',
      `Não é possível remarcar um agendamento ${appointment.status}.`,
    );
  }
}
