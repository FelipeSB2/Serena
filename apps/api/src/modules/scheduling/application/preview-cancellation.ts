import { NotFoundError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { CancellationPolicyRepository } from '../../cancellation-policy/public-api';
import { defaultPolicyFor, evaluate } from '../../cancellation-policy/public-api';
import type { PolicyDecision } from '../../cancellation-policy/public-api';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

/**
 * M09 (F3.3) — `previewOutcome` (§8): a UI mostra a MESMA decisão que o
 * servidor aplicaria — a função `evaluate` pura do cancellation-policy. O
 * cliente nunca decide política (regra de ouro §13).
 */
export class PreviewCancellation {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly policyRepo: CancellationPolicyRepository,
  ) {}

  async execute(input: {
    actor: SchedulingActor;
    appointmentId: string;
    now: Date;
  }): Promise<PolicyDecision & { startsAt: string; status: string }> {
    const { appointment, initiator } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      input.actor,
      input.appointmentId,
    );
    if (appointment.status !== 'SCHEDULED') {
      throw new NotFoundError(
        'APPOINTMENT_NOT_PREVIEWABLE',
        'Só agendamentos SCHEDULED têm preview de cancelamento.',
      );
    }
    const policyRow = await this.policyRepo.find(appointment.professionalId);
    const policy = policyRow ?? defaultPolicyFor(appointment.professionalId);
    const decision = evaluate(policy, {
      initiator,
      kind: 'CANCEL',
      sessionStart: appointment.startsAt,
      now: input.now,
    });
    return {
      ...decision,
      startsAt: appointment.startsAt.toISOString(),
      status: appointment.status,
    };
  }
}
