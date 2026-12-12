import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ForbiddenError, RuleViolationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { ConsumeCredits, ReleaseCredits } from '../../credits/public-api';
import type { CancellationPolicyRepository } from '../../cancellation-policy/public-api';
import { defaultPolicyFor, evaluate } from '../../cancellation-policy/public-api';
import type { Appointment } from '../domain/appointment';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

export const APPOINTMENT_COMPLETED = 'AppointmentCompleted.v1';
export const APPOINTMENT_NO_SHOW = 'AppointmentNoShow.v1';

export interface AppointmentOutcomePayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
  creditOutcome: 'RETURN' | 'CONSUME';
  policyVersion: number | null;
}

/**
 * M09 (F3.3) — fechamento da sessão pela profissional (§9.5): COMPLETED
 * (consume o crédito reservado) ou NO_SHOW (falta — o desfecho vem da
 * política `noShowOutcome`, default CONSUME; §9.4 tabela). Exclusivo da
 * profissional em ambos os casos.
 */
export class ResolveAppointment {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly policyRepo: CancellationPolicyRepository,
    private readonly consume: ConsumeCredits,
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
    kind: 'COMPLETE' | 'NO_SHOW';
  }): Promise<{ appointment: Appointment; creditOutcome: 'RETURN' | 'CONSUME' }> {
    if (input.actor.role !== 'PROFESSIONAL') {
      throw new ForbiddenError(
        'PROFESSIONAL_ONLY',
        'Apenas a profissional registra o desfecho da sessão.',
      );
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
        `Estado ${appointment.status} não pode ser fechado.`,
      );
    }

    let creditOutcome: 'RETURN' | 'CONSUME';
    let policyVersion: number | null = null;
    if (input.kind === 'COMPLETE') {
      creditOutcome = 'CONSUME'; // §9.4: sessão realizada consome
    } else {
      const policyRow = await this.policyRepo.find(appointment.professionalId);
      const policy = policyRow ?? defaultPolicyFor(appointment.professionalId);
      const decision = evaluate(policy, {
        initiator: 'PROFESSIONAL',
        kind: 'NO_SHOW',
        sessionStart: appointment.startsAt,
        now,
      });
      policyVersion = decision.policyVersion;
      creditOutcome = decision.creditOutcome ?? 'CONSUME';
    }

    const updated = await this.txm.run(async () => {
      const toStatus = input.kind === 'COMPLETE' ? 'COMPLETED' : 'NO_SHOW';
      const row = await this.repo.updateStatus(
        appointment.id,
        'SCHEDULED',
        toStatus,
        actorLabel,
        now,
      );
      if (!row) {
        throw new ConflictError(
          'APPOINTMENT_STATE_CHANGED',
          'O agendamento mudou de estado — recarregue e tente de novo.',
        );
      }
      if (creditOutcome === 'CONSUME') {
        await this.consume.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason:
            input.kind === 'COMPLETE'
              ? 'Sessão realizada'
              : `Falta registrada (política v${policyVersion ?? 0})`,
        });
      } else {
        await this.release.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason: `Falta registrada — política devolve o crédito (v${policyVersion ?? 0})`,
          graceDays: this.graceDays,
        });
      }
      await this.repo.insertHistory({
        id: this.ids.next(),
        appointmentId: appointment.id,
        transition: input.kind === 'COMPLETE' ? 'COMPLETED' : 'NO_SHOW',
        fromStatus: 'SCHEDULED',
        toStatus,
        actor: actorLabel,
        reason: null,
        policyVersion,
        creditOutcome,
        startsAt: appointment.startsAt,
        occurredAt: now,
      });
      await this.publisher.publish([
        this.events.create(
          input.kind === 'COMPLETE' ? APPOINTMENT_COMPLETED : APPOINTMENT_NO_SHOW,
          {
            appointmentId: appointment.id,
            professionalId: appointment.professionalId,
            patientId: appointment.patientId,
            startsAt: appointment.startsAt.toISOString(),
            creditOutcome,
            policyVersion,
          } satisfies AppointmentOutcomePayload,
          { tenantId: appointment.professionalId },
        ),
      ]);
      return row;
    });
    return { appointment: updated, creditOutcome };
  }
}
