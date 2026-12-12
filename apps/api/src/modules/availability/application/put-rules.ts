import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { WeeklyRule } from '../domain/availability';
import { validateWeeklyRules } from '../domain/availability';
import type { AvailabilityRepository } from './ports';

export const AVAILABILITY_CHANGED = 'AvailabilityChanged.v1';

export interface AvailabilityChangedPayload {
  professionalId: string;
  ruleCount: number;
}

/**
 * F3.1 — PUT /v1/availability/rules: substitui ATOMICAMENTE o conjunto de
 * regras semanais (validação de sobreposição antes de tocar o banco) e publica
 * `AvailabilityChanged.v1` na mesma transação.
 */
export class PutRules {
  constructor(
    private readonly repo: AvailabilityRepository,
    private readonly ids: IdGenerator,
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
      rules: ReadonlyArray<{ weekday: number; startMinute: number; endMinute: number }>;
    },
    actor?: Actor,
  ): Promise<WeeklyRule[]> {
    if (input.rules.length > 70) {
      // 7 dias × 10 janelas — teto generoso contra payloads abusivos.
      throw new ValidationError('TOO_MANY_RULES', 'Conjunto de regras grande demais.');
    }
    validateWeeklyRules(input.rules);
    const withIds = input.rules.map((r) => ({ id: this.ids.next(), ...r }));
    return this.txm.run(async () => {
      const saved = await this.repo.replaceRules(input.professionalId, withIds, this.clock.now());
      await this.publisher.publish([
        this.events.create(
          AVAILABILITY_CHANGED,
          {
            professionalId: input.professionalId,
            ruleCount: saved.length,
          } satisfies AvailabilityChangedPayload,
          { tenantId: input.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: input.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action: 'availability.rules.replaced',
        entityType: 'availability_rules',
        entityId: input.professionalId,
        before: { ruleCount: withIds.length },
        after: { ruleCount: saved.length },
      });
      return saved;
    });
  }
}
