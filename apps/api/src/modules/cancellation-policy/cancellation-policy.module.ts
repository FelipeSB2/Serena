import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../shared-kernel/public-api';
import { UpdatePolicy } from './application/update-policy';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import type { CancellationPolicyRepository } from './application/ports';
import { PgCancellationPolicyRepository } from './infrastructure/pg-cancellation-policy-repository';
import { CancellationPolicyController } from './interface/cancellation-policy.controller';
import { CANCELLATION_POLICY_TOKENS } from './interface/tokens';

/**
 * cancellation-policy (M10, F3.2): política versionada por profissional.
 * Módulo de POLÍTICA PURA — não conhece agendamentos nem créditos; o
 * scheduling pergunta (`evaluate`) e executa. Sem dependências de outros
 * módulos de domínio (só shared-kernel).
 */
@Module({})
export class CancellationPolicyModule {
  static register(): DynamicModule {
    const providers: Provider[] = [
      {
        provide: CANCELLATION_POLICY_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database) => new PgCancellationPolicyRepository(db),
      },
      {
        provide: CANCELLATION_POLICY_TOKENS.UPDATE,
        inject: [
          CANCELLATION_POLICY_TOKENS.REPOSITORY,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: CancellationPolicyRepository,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) => new UpdatePolicy(repo, clock, txm, publisher, events, audit),
      },
    ];

    return {
      module: CancellationPolicyModule,
      controllers: [CancellationPolicyController],
      providers,
      exports: [CANCELLATION_POLICY_TOKENS.REPOSITORY],
    };
  }
}
