import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError } from '../../shared-kernel/public-api';
import {
  assertValidDisplayName,
  assertValidTimezone,
  normalizeRegistryCode,
} from '../domain/professional';
import type { ProfessionalRepository } from './ports';

export const PROFESSIONAL_TIMEZONE_CHANGED = 'ProfessionalTimezoneChanged.v1';

/**
 * Edita o próprio perfil do tenant (nome de exibição, registro, fuso — D-14). A mudança
 * de fuso publica `ProfessionalTimezoneChanged` (consumidores futuros re-expandem regras
 * semanais de disponibilidade, M08). Conflito de versão → 409 (bloqueio otimista, §8.3).
 * Transação única: UPDATE + evento no outbox.
 */
export class UpdateOwnProfessional {
  constructor(
    private readonly repo: ProfessionalRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    /** Tenant resolvido PELO ATOR (superfície /me — anti-IDOR). */
    professionalId: string;
    expectedVersion?: number;
    patch: { displayName?: string; registryCode?: string | null; timezone?: string };
  }): Promise<{
    professionalId: string;
    displayName: string;
    registryCode: string | null;
    timezone: string;
    status: string;
    version: number;
  }> {
    const patch: {
      displayName?: string;
      registryCode?: string | null;
      registrySet?: boolean;
      timezone?: string;
    } = {};
    if (input.patch.displayName !== undefined) {
      patch.displayName = assertValidDisplayName(input.patch.displayName);
    }
    if (input.patch.registryCode !== undefined) {
      // Presença explícita do campo = intenção de escrever (inclusive limpar com "").
      patch.registryCode = normalizeRegistryCode(input.patch.registryCode);
      patch.registrySet = true;
    }
    if (input.patch.timezone !== undefined) {
      assertValidTimezone(input.patch.timezone);
      patch.timezone = input.patch.timezone;
    }

    return this.txm.run(async () => {
      const current = await this.repo.findById(input.professionalId);
      if (!current) {
        throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Profissional não encontrado.');
      }

      const now = this.clock.now();
      const updated = await this.repo.updateProfile(
        input.professionalId,
        input.expectedVersion ?? current.version,
        patch,
        now,
      );
      if (!updated) {
        throw new ConflictError(
          'VERSION_CONFLICT',
          'O perfil foi alterado por outra operação; recarregue e tente de novo.',
        );
      }

      if (patch.timezone !== undefined && patch.timezone !== current.timezone) {
        await this.publisher.publish([
          this.events.create(
            PROFESSIONAL_TIMEZONE_CHANGED,
            {
              professionalId: updated.id,
              fromTimezone: current.timezone,
              toTimezone: updated.timezone,
            },
            { tenantId: updated.id },
          ),
        ]);
      }

      return {
        professionalId: updated.id,
        displayName: updated.displayName,
        registryCode: updated.registryCode,
        timezone: updated.timezone,
        status: updated.status,
        version: updated.version,
      };
    });
  }
}
