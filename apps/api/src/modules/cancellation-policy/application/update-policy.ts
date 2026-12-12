import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { CancellationPolicy, PolicyUpdateInput } from '../domain/policy';
import { defaultPolicyFor, validatePolicyUpdate } from '../domain/policy';
import type { CancellationPolicyRepository } from './ports';

export const CANCELLATION_POLICY_CHANGED = 'CancellationPolicyChanged.v1';

/**
 * F3.2 — PUT /v1/cancellation-policy: upsert com bump de versão (rastreável —
 * cada decisão grava a versão aplicada). Invariante admin=RETURN validada no
 * domínio ANTES de tocar o banco.
 */
export class UpdatePolicy {
  constructor(
    private readonly repo: CancellationPolicyRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(
    input: {
      professionalId: string;
      patch: PolicyUpdateInput;
    },
    actor?: Actor,
  ): Promise<CancellationPolicy> {
    return this.txm.run(async () => {
      const current =
        (await this.repo.find(input.professionalId)) ?? defaultPolicyFor(input.professionalId);
      const effective = validatePolicyUpdate(current, input.patch);
      const saved = await this.repo.upsert(input.professionalId, effective, this.clock.now());
      await this.publisher.publish([
        this.events.create(
          CANCELLATION_POLICY_CHANGED,
          { ...saved },
          { tenantId: input.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: input.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action: 'cancellation-policy.updated',
        entityType: 'cancellation_policy',
        entityId: input.professionalId,
        before: {
          version: current.version,
          windowHours: current.windowHours,
          lateCancelOutcome: current.lateCancelOutcome,
          noShowOutcome: current.noShowOutcome,
          adminCancelOutcome: current.adminCancelOutcome,
          rescheduleWindowHours: current.rescheduleWindowHours,
        },
        after: {
          version: saved.version,
          windowHours: saved.windowHours,
          lateCancelOutcome: saved.lateCancelOutcome,
          noShowOutcome: saved.noShowOutcome,
          adminCancelOutcome: saved.adminCancelOutcome,
          rescheduleWindowHours: saved.rescheduleWindowHours,
        },
      });
      return saved;
    });
  }
}
