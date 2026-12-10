import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ValidationError } from '../../shared-kernel/public-api';
import {
  DEFAULT_TIMEZONE,
  assertValidDisplayName,
  assertValidTimezone,
  normalizeRegistryCode,
} from '../domain/professional';
import type { UserDirectory, ProfessionalRepository } from './ports';

export const PROFESSIONAL_CREATED = 'ProfessionalCreated.v1';

/**
 * Cria o tenant do profissional (M02). Só aceita usuários PROFESSIONAL ativos (a conta
 * nasce por seed/convite — o autocadastro público cria PATIENT, ver `Register` no identity).
 * Transação única: linha + evento `ProfessionalCreated` no outbox.
 */
export class CreateProfessional {
  constructor(
    private readonly repo: ProfessionalRepository,
    private readonly users: UserDirectory,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    userId: string;
    displayName: string;
    registryCode?: string | null;
    timezone?: string;
  }): Promise<{ professionalId: string }> {
    const displayName = assertValidDisplayName(input.displayName);
    const registryCode = normalizeRegistryCode(input.registryCode);
    const timezone = input.timezone ?? DEFAULT_TIMEZONE;
    assertValidTimezone(timezone);

    return this.txm.run(async () => {
      const user = await this.users.getUserForProfessional(input.userId);
      if (!user) {
        throw new ValidationError('USER_NOT_FOUND', 'Usuário informado não existe.');
      }
      if (user.role !== 'PROFESSIONAL') {
        throw new ValidationError('USER_NOT_PROFESSIONAL', 'Usuário não é um profissional.');
      }
      if (user.status !== 'ACTIVE') {
        throw new ValidationError('USER_INACTIVE', 'Usuário não está ativo.');
      }

      const now = this.clock.now();
      const professionalId = this.ids.next();
      const inserted = await this.repo.insert(
        {
          id: professionalId,
          userId: user.id,
          displayName,
          registryCode,
          timezone,
          status: 'ACTIVE',
        },
        now,
      );
      if (!inserted) {
        throw new ConflictError(
          'PROFESSIONAL_ALREADY_EXISTS',
          'Este usuário já possui um tenant de profissional.',
        );
      }

      await this.publisher.publish([
        this.events.create(
          PROFESSIONAL_CREATED,
          { professionalId, userId: user.id, displayName, timezone },
          { tenantId: professionalId },
        ),
      ]);
      return { professionalId };
    });
  }
}
