import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventPublisher,
  IdGenerator,
  JobRegistry,
  Logger,
  TransactionManager,
} from '../shared-kernel/public-api';
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import { GrantCredits } from './application/grant-credits';
import { RevokeCredits } from './application/revoke-credits';
import { ReserveCredits } from './application/reserve-credits';
import { ReleaseCredits } from './application/release-credits';
import { ConsumeCredits } from './application/consume-credits';
import { CompensateCredits } from './application/compensate-credits';
import { GetBalance, GetHistory } from './application/get-balance';
import { ManualAdjust } from './application/manual-adjust';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import { ExpireDueLots } from './application/expire-due-lots';
import type { CreditsRepository } from './application/ports';
import { PgCreditsRepository } from './infrastructure/pg-credits-repository';
import { CreditsController } from './interface/credits.controller';
import { CREDITS_TOKENS } from './interface/tokens';

const JOB_REGISTRATION = Symbol('CreditsJobRegistration');

/**
 * credits (M07, F2.2): lotes de créditos com validade (D-03) + ledger
 * append-only com conservação. Depende de professionals (@Global) e patients
 * (validação do ajuste manual e /me) — sempre via public-api.
 * O job `credits.expire-due` é registrado aqui; o scheduler do platform executa.
 */
@Module({})
export class CreditsModule {
  static register(options: { expirePollMs?: number } = {}): DynamicModule {
    const providers: Provider[] = [
      {
        provide: CREDITS_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database) => new PgCreditsRepository(db),
      },
      {
        provide: 'CREDITS_PATIENTS',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): PatientRepository => new PgPatientsRepository(db),
      },
      {
        provide: CREDITS_TOKENS.GRANT,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new GrantCredits(repo, ids, clock, txm, publisher, events),
      },
      {
        provide: CREDITS_TOKENS.REVOKE,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new RevokeCredits(repo, ids, txm, clock, publisher, events),
      },
      {
        provide: CREDITS_TOKENS.BALANCE,
        inject: [CREDITS_TOKENS.REPOSITORY],
        useFactory: (repo: CreditsRepository) => new GetBalance(repo),
      },
      {
        provide: CREDITS_TOKENS.HISTORY,
        inject: [CREDITS_TOKENS.REPOSITORY],
        useFactory: (repo: CreditsRepository) => new GetHistory(repo),
      },
      {
        provide: CREDITS_TOKENS.ADJUST,
        inject: [
          CREDITS_TOKENS.GRANT,
          CREDITS_TOKENS.REPOSITORY,
          'CREDITS_PATIENTS',
          TOKENS.TRANSACTION_MANAGER,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          grant: GrantCredits,
          repo: CreditsRepository,
          patients: PatientRepository,
          txm: TransactionManager,
          audit: AuditRecorder,
        ) => new ManualAdjust(grant, repo, patients, txm, audit),
      },
      {
        provide: CREDITS_TOKENS.EXPIRE_DUE,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          TOKENS.LOGGER,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
          logger: Logger,
        ) => new ExpireDueLots(repo, ids, txm, clock, publisher, events, logger),
      },
      {
        // F3.3 — §9.2 passo 2: reserva na MESMA transação do INSERT do agendamento
        // (chamadas aninhadas do txm entram na transação corrente).
        provide: CREDITS_TOKENS.RESERVE,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
        ) => new ReserveCredits(repo, ids, clock, txm),
      },
      {
        provide: CREDITS_TOKENS.RELEASE,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
        ) => new ReleaseCredits(repo, ids, clock, txm),
      },
      {
        provide: CREDITS_TOKENS.CONSUME,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
        ) => new ConsumeCredits(repo, ids, clock, txm),
      },
      {
        provide: CREDITS_TOKENS.COMPENSATE,
        inject: [
          CREDITS_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
        ],
        useFactory: (
          repo: CreditsRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
        ) => new CompensateCredits(repo, ids, clock, txm),
      },
      {
        // Registro do job de expiração (efeito colateral na criação do provider).
        provide: JOB_REGISTRATION,
        inject: [TOKENS.JOB_REGISTRY, CREDITS_TOKENS.EXPIRE_DUE],
        useFactory: (jobs: JobRegistry, expireDue: ExpireDueLots) => {
          jobs.register({
            name: 'credits.expire-due',
            intervalMs: options.expirePollMs ?? 60_000,
            run: async () => void (await expireDue.execute()),
          });
          return true;
        },
      },
    ];

    return {
      module: CreditsModule,
      controllers: [CreditsController],
      providers,
      exports: [
        CREDITS_TOKENS.REPOSITORY,
        CREDITS_TOKENS.GRANT,
        CREDITS_TOKENS.REVOKE,
        CREDITS_TOKENS.BALANCE,
        CREDITS_TOKENS.HISTORY,
        CREDITS_TOKENS.RESERVE,
        CREDITS_TOKENS.RELEASE,
        CREDITS_TOKENS.CONSUME,
        CREDITS_TOKENS.COMPENSATE,
        JOB_REGISTRATION,
      ],
    };
  }
}
