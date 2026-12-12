import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { AvailabilitySettings } from '../domain/availability';
import { resolveSettings } from '../domain/availability';
import type { AvailabilityRepository } from './ports';

export const AVAILABILITY_SETTINGS_CHANGED = 'AvailabilitySettingsChanged.v1';

/**
 * F3.1 — PUT /v1/availability/settings: upsert dos ajustes da grade (passo,
 * intervalo entre sessões, antecedência mín./máx.). A validação dos limites
 * vive no domínio (`resolveSettings`) — as mesmas regras espelhadas no CHECK
 * do banco (0017).
 */
export class PutSettings {
  constructor(
    private readonly repo: AvailabilityRepository,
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
      settings: Partial<AvailabilitySettings>;
    },
    actor?: Actor,
  ): Promise<AvailabilitySettings> {
    const resolved = resolveSettings(input.settings);
    return this.txm.run(async () => {
      const saved = await this.repo.upsertSettings(
        input.professionalId,
        resolved,
        this.clock.now(),
      );
      await this.publisher.publish([
        this.events.create(
          AVAILABILITY_SETTINGS_CHANGED,
          { professionalId: input.professionalId, ...saved },
          { tenantId: input.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: input.professionalId,
        actor: actor
          ? { kind: 'professional', id: actor.userId, role: actor.role }
          : { kind: 'system' },
        action: 'availability.settings.changed',
        entityType: 'availability_settings',
        entityId: input.professionalId,
        after: { ...saved },
      });
      return saved;
    });
  }
}
