/**
 * scheduling (M09, F6.1) — fechamento automático de sessões vencidas (ADR-0006).
 *
 * Sessão SCHEDULED cujo término passou da carência (AUTO_CLOSE_GRACE_HOURS,
 * default 72 h) vira NO_SHOW: nunca COMPLETED — só a profissional atesta a
 * realização. O desfecho do crédito vem da política `noShowOutcome` (mesma
 * decisão do `ResolveAppointment`); a válvula de correção é o AdminCorrectStatus
 * (motivo + lançamentos compensatórios, D-08).
 *
 * Idempotência/concorrência: `updateStatus` guarda `fromStatus='SCHEDULED'`
 * (otimista) — quem perder a corrida (profissional fechou primeiro, segunda
 * execução do job) vê 0 linhas e conta como `skipped`; nada mais é feito.
 * Uma transação POR sessão: falha em uma não derruba o lote (limit 100/run).
 */
import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { ConsumeCredits, ReleaseCredits } from '../../credits/public-api';
import type { CancellationPolicyRepository } from '../../cancellation-policy/public-api';
import { defaultPolicyFor, evaluate } from '../../cancellation-policy/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Appointment } from '../domain/appointment';
import type { SchedulingRepository } from './ports';
import { APPOINTMENT_NO_SHOW, type AppointmentOutcomePayload } from './resolve-appointment';

/** Rótulo do ator automático no histórico e no ledger (convenção `system:*`). */
export const AUTO_CLOSE_ACTOR = 'system:auto-close';

export interface AutoCloseOptions {
  /** Carência em horas após `ends_at` (default 72). */
  graceHours: number;
  /** Máximo de sessões por execução (default 100). */
  limit: number;
}

export interface AutoCloseResult {
  closed: number;
  skipped: number;
  cutoff: Date;
}

const DEFAULTS: AutoCloseOptions = { graceHours: 72, limit: 100 };

export class AutoCloseOverdueSessions {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly policyRepo: CancellationPolicyRepository,
    private readonly consume: ConsumeCredits,
    private readonly release: ReleaseCredits,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly graceDays: number,
    private readonly audit?: AuditRecorder,
    private readonly options: AutoCloseOptions = DEFAULTS,
  ) {}

  async execute(): Promise<AutoCloseResult> {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - this.options.graceHours * 3_600_000);
    const overdue = await this.repo.findOverdueForAutoClose(cutoff, this.options.limit);
    let closed = 0;
    let skipped = 0;
    for (const appointment of overdue) {
      const outcome = await this.closeOne(appointment, now);
      if (outcome === 'CLOSED') closed += 1;
      else skipped += 1;
    }
    return { closed, skipped, cutoff };
  }

  private async closeOne(appointment: Appointment, now: Date): Promise<'CLOSED' | 'SKIPPED'> {
    const policyRow = await this.policyRepo.find(appointment.professionalId);
    const policy = policyRow ?? defaultPolicyFor(appointment.professionalId);
    const decision = evaluate(policy, {
      initiator: 'PROFESSIONAL', // o desfecho de falta não depende do iniciador (§9.4)
      kind: 'NO_SHOW',
      sessionStart: appointment.startsAt,
      now,
    });
    const policyVersion = decision.policyVersion;
    const creditOutcome = decision.creditOutcome ?? 'CONSUME';
    const reason = `Fechamento automático: sem desfecho ${this.options.graceHours}h após o término`;

    const result = await this.txm.run(async () => {
      const row = await this.repo.updateStatus(
        appointment.id,
        'SCHEDULED',
        'NO_SHOW',
        AUTO_CLOSE_ACTOR,
        now,
      );
      if (!row) return null; // perdeu a corrida: profissional fechou primeiro / já fechado

      if (creditOutcome === 'CONSUME') {
        await this.consume.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: AUTO_CLOSE_ACTOR,
          reason: `Falta declarada automaticamente (política v${policyVersion ?? 0})`,
        });
      } else {
        await this.release.execute({
          lotId: appointment.creditLotId,
          professionalId: appointment.professionalId,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          actor: AUTO_CLOSE_ACTOR,
          reason: `Falta automática — política devolve o crédito (v${policyVersion ?? 0})`,
          graceDays: this.graceDays,
        });
      }

      await this.repo.insertHistory({
        id: this.ids.next(),
        appointmentId: appointment.id,
        transition: 'NO_SHOW',
        fromStatus: 'SCHEDULED',
        toStatus: 'NO_SHOW',
        actor: AUTO_CLOSE_ACTOR,
        reason,
        policyVersion,
        creditOutcome,
        startsAt: appointment.startsAt,
        occurredAt: now,
      });

      await this.publisher.publish([
        this.events.create(
          APPOINTMENT_NO_SHOW,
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

      await this.audit?.record({
        professionalId: appointment.professionalId,
        actor: { kind: 'system' },
        action: 'scheduling.appointment.auto-closed',
        entityType: 'appointment',
        entityId: appointment.id,
        before: { status: 'SCHEDULED' },
        after: { status: 'NO_SHOW', creditOutcome, policyVersion },
        reason,
        occurredAt: now,
        source: 'job',
      });

      return row;
    });

    return result ? 'CLOSED' : 'SKIPPED';
  }
}
