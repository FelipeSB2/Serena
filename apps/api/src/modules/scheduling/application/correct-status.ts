import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import {
  ConflictError,
  ForbiddenError,
  RuleViolationError,
  ValidationError,
} from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { CompensateCredits, ConsumeCredits, ReleaseCredits } from '../../credits/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Appointment, AppointmentStatus } from '../domain/appointment';
import { APPOINTMENT_CORRECTED } from './events';
import type { AppointmentCorrectedPayload } from './events';
export { APPOINTMENT_CORRECTED };
export type { AppointmentCorrectedPayload };
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

/** Estados-fim que uma correção pode atribuir (voltar a SCHEDULED exige remarcação). */
export const CORRECTABLE_STATUSES: readonly AppointmentStatus[] = [
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
];

/** Situação do crédito a partir do estado + último histórico (nunca adivinhada). */
type CreditState = 'RESERVED' | 'CONSUMED' | 'RETURNED';

function creditStateOf(appointment: Appointment, lastOutcome: string | null): CreditState {
  if (appointment.status === 'SCHEDULED') return 'RESERVED';
  if (appointment.status === 'AWAITING_RESCHEDULE') return 'RETURNED';
  if (appointment.status === 'CANCELLED')
    return lastOutcome === 'CONSUME' ? 'CONSUMED' : 'RETURNED';
  return 'CONSUMED'; // COMPLETED | NO_SHOW
}

/**
 * M09 (F3.3) — `AdminCorrectStatus` (§9.5 + D-08): correção administrativa de
 * estado com MOTIVO obrigatório e lançamentos COMPENSATÓRIOS no ledger — o
 * histórico nunca é editado, só acrescido. O desfecho do crédito é derivado do
 * estado ATUAL (incluindo a última transição gravada) vs. o estado-alvo:
 * consumido↔devolvido é compensado; reservado é consumido/devolvido direto;
 * já gasto ⇒ CREDIT_ALREADY_SPENT (nunca saldo negativo).
 */
export class CorrectStatus {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly consume: ConsumeCredits,
    private readonly release: ReleaseCredits,
    private readonly compensate: CompensateCredits,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly graceDays: number,
    /** F4.1: trilha de auditoria da correção administrativa (D-08). */
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: {
    actor: SchedulingActor;
    appointmentId: string;
    toStatus: AppointmentStatus;
    reason: string;
  }): Promise<{ appointment: Appointment; creditOutcome: 'RETURN' | 'CONSUME' | null }> {
    if (input.actor.role !== 'PROFESSIONAL') {
      throw new ForbiddenError('PROFESSIONAL_ONLY', 'Correções são exclusivas da profissional.');
    }
    if (!CORRECTABLE_STATUSES.includes(input.toStatus)) {
      throw new ValidationError(
        'INVALID_TARGET_STATUS',
        'Alvo da correção deve ser COMPLETED, NO_SHOW ou CANCELLED (voltar a agendar usa a remarcação).',
      );
    }
    const reason = input.reason?.trim();
    if (!reason || reason.length < 3 || reason.length > 200) {
      throw new RuleViolationError('INVALID_REASON', 'Motivo deve ter 3 a 200 caracteres.');
    }

    const now = this.clock.now();
    const { appointment, actorLabel } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      input.actor,
      input.appointmentId,
    );
    if (appointment.status === input.toStatus) {
      throw new RuleViolationError('NO_OP_CORRECTION', 'O agendamento já está no estado-alvo.');
    }

    const history = await this.repo.listHistory(appointment.id);
    const lastOutcome = history.length
      ? (history[history.length - 1]?.creditOutcome ?? null)
      : null;
    const current = creditStateOf(appointment, lastOutcome);
    const target: CreditState = input.toStatus === 'CANCELLED' ? 'RETURNED' : 'CONSUMED';
    const sequence = history.length + 1;

    const updated = await this.txm.run(async () => {
      const row = await this.repo.updateStatus(
        appointment.id,
        appointment.status,
        input.toStatus,
        actorLabel,
        now,
      );
      if (!row) {
        throw new ConflictError(
          'APPOINTMENT_STATE_CHANGED',
          'O agendamento mudou de estado — recarregue e tente de novo.',
        );
      }

      let creditOutcome: 'RETURN' | 'CONSUME' | null = null;
      if (current === 'RESERVED' && target === 'CONSUMED') {
        await this.consume.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason: `Correção de estado — ${reason}`,
        });
        creditOutcome = 'CONSUME';
      } else if (current === 'RESERVED' && target === 'RETURNED') {
        await this.release.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason: `Correção de estado — ${reason}`,
          graceDays: this.graceDays,
        });
        creditOutcome = 'RETURN';
      } else if (current === 'CONSUMED' && target === 'RETURNED') {
        await this.compensate.execute({
          kind: 'RETURN_CONSUMED',
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason: `Correção de estado — ${reason}`,
          graceDays: this.graceDays,
          sequence,
        });
        creditOutcome = 'RETURN';
      } else if (current === 'RETURNED' && target === 'CONSUMED') {
        await this.compensate.execute({
          kind: 'CONSUME_AVAILABLE',
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: actorLabel,
          reason: `Correção de estado — ${reason}`,
          graceDays: this.graceDays,
          sequence,
        });
        creditOutcome = 'CONSUME';
      }
      // CONSUMED→CONSUMED e RETURNED→RETURNED: sem movimentação (creditOutcome null).

      await this.repo.insertHistory({
        id: this.ids.next(),
        appointmentId: appointment.id,
        transition: 'CORRECTED',
        fromStatus: appointment.status,
        toStatus: input.toStatus,
        actor: actorLabel,
        reason,
        policyVersion: null,
        creditOutcome,
        startsAt: appointment.startsAt,
        occurredAt: now,
      });
      await this.publisher.publish([
        this.events.create(
          APPOINTMENT_CORRECTED,
          {
            appointmentId: appointment.id,
            professionalId: appointment.professionalId,
            patientId: appointment.patientId,
            fromStatus: appointment.status,
            toStatus: input.toStatus,
            creditOutcome,
            reason,
          } satisfies AppointmentCorrectedPayload,
          { tenantId: appointment.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: appointment.professionalId,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action: 'scheduling.appointment.corrected',
        entityType: 'appointment',
        entityId: appointment.id,
        before: { status: appointment.status, creditState: current },
        after: { status: input.toStatus, creditOutcome },
        reason,
      });
      return row;
    });
    return { appointment: updated, creditOutcome: null };
  }
}
