import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS, type JobRegistry } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventPublisher,
  IdempotencyService,
  IdGenerator,
  TransactionManager,
} from '../shared-kernel/public-api';
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import { PgProfessionalsRepository } from '../professionals/public-api';
import type {
  AvailabilityRepository,
  ProfessionalTimezoneDirectory,
} from '../availability/public-api';
import { PgAvailabilityRepository } from '../availability/public-api';
import type { CancellationPolicyRepository } from '../cancellation-policy/public-api';
import { PgCancellationPolicyRepository } from '../cancellation-policy/public-api';
import {
  CompensateCredits,
  ConsumeCredits,
  PgCreditsRepository,
  ReleaseCredits,
  ReserveCredits,
} from '../credits/public-api';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import { BookAppointment } from './application/book-appointment';
import { RescheduleAppointment } from './application/reschedule-appointment';
import { CancelAppointment } from './application/cancel-appointment';
import { ResolveAppointment } from './application/resolve-appointment';
import { AwaitReschedule } from './application/awaiting-reschedule';
import { AutoCloseOverdueSessions } from './application/auto-close-overdue';
import { CorrectStatus } from './application/correct-status';
import { PreviewCancellation } from './application/preview-cancellation';
import { GetAppointments } from './application/get-appointments';
import type { SchedulingRepository } from './application/ports';
import { PgSchedulingRepository } from './infrastructure/pg-scheduling-repository';
import { SchedulingController } from './interface/scheduling.controller';
import { SCHEDULING_TOKENS } from './interface/tokens';

export interface SchedulingModuleOptions {
  /** Carência em dias para devolução em lote vencido (§9.4.3 — default 7). */
  graceDays?: number;
  /** F6.1 (ADR-0006): horas após o término antes do fechamento automático (default 72). */
  autoCloseGraceHours?: number;
  /** F6.1: período de varredura do job em ms (default 15 min). */
  autoClosePollMs?: number;
}

/** Registro do job de auto-close (efeito colateral na criação do provider). */
const SCHEDULING_JOB_REGISTRATION = Symbol('SchedulingJobRegistration');

/**
 * scheduling (M09, F3.3): agendamento atômico com EXCLUDE (§8.2), remarcação
 * (§9.3), cancelamento por política (§9.4) e correção administrativa (D-08).
 * F6.1: job de fechamento automático de sessões vencidas (ADR-0006).
 * Dependências estruturais chegam por repositórios EXPORTADOS dos módulos
 * donos (patients, professionals, availability, cancellation-policy, credits)
 * — sempre via public-api, zero SQL cruzado. Os casos de uso de crédito
 * (Reserve/Release/Consume/Compensate) participam da MESMA transação via
 * TransactionManager aninhado (AsyncLocalStorage) — §9.2 passo 2.
 */
@Module({})
export class SchedulingModule {
  static register(options: SchedulingModuleOptions = {}): DynamicModule {
    const graceDays = options.graceDays ?? 7;
    const autoCloseGraceHours = options.autoCloseGraceHours ?? 72;
    const autoClosePollMs = options.autoClosePollMs ?? 900_000;
    const providers: Provider[] = [
      {
        provide: SCHEDULING_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database) => new PgSchedulingRepository(db),
      },
      {
        provide: 'SCHEDULING_PATIENTS',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): PatientRepository => new PgPatientsRepository(db),
      },
      {
        provide: 'SCHEDULING_AVAILABILITY',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): AvailabilityRepository => new PgAvailabilityRepository(db),
      },
      {
        provide: 'SCHEDULING_TIMEZONE',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): ProfessionalTimezoneDirectory => {
          const repo = new PgProfessionalsRepository(db);
          return {
            getTimezone: async (professionalId) =>
              (await repo.findById(professionalId))?.timezone ?? null,
          };
        },
      },
      {
        provide: 'SCHEDULING_POLICY',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): CancellationPolicyRepository =>
          new PgCancellationPolicyRepository(db),
      },
      {
        provide: 'SCHEDULING_RESERVE',
        inject: [TOKENS.DATABASE, TOKENS.ID_GENERATOR, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
        useFactory: (db: Database, ids: IdGenerator, clock: Clock, txm: TransactionManager) =>
          new ReserveCredits(new PgCreditsRepository(db), ids, clock, txm),
      },
      {
        provide: 'SCHEDULING_RELEASE',
        inject: [TOKENS.DATABASE, TOKENS.ID_GENERATOR, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
        useFactory: (db: Database, ids: IdGenerator, clock: Clock, txm: TransactionManager) =>
          new ReleaseCredits(new PgCreditsRepository(db), ids, clock, txm),
      },
      {
        provide: 'SCHEDULING_CONSUME',
        inject: [TOKENS.DATABASE, TOKENS.ID_GENERATOR, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
        useFactory: (db: Database, ids: IdGenerator, clock: Clock, txm: TransactionManager) =>
          new ConsumeCredits(new PgCreditsRepository(db), ids, clock, txm),
      },
      {
        provide: 'SCHEDULING_COMPENSATE',
        inject: [TOKENS.DATABASE, TOKENS.ID_GENERATOR, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
        useFactory: (db: Database, ids: IdGenerator, clock: Clock, txm: TransactionManager) =>
          new CompensateCredits(new PgCreditsRepository(db), ids, clock, txm),
      },
      {
        provide: SCHEDULING_TOKENS.IDEMPOTENCY,
        inject: [TOKENS.IDEMPOTENCY],
        useFactory: (idempotency: IdempotencyService) => idempotency,
      },
      {
        provide: SCHEDULING_TOKENS.BOOK,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_AVAILABILITY',
          'SCHEDULING_TIMEZONE',
          'SCHEDULING_RESERVE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          availability: AvailabilityRepository,
          timezoneDirectory: ProfessionalTimezoneDirectory,
          reserve: ReserveCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new BookAppointment(
            repo,
            patients,
            availability,
            timezoneDirectory,
            reserve,
            ids,
            clock,
            txm,
            publisher,
            events,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.RESCHEDULE,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_POLICY',
          'SCHEDULING_RESERVE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          policy: CancellationPolicyRepository,
          reserve: ReserveCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new RescheduleAppointment(
            repo,
            patients,
            policy,
            reserve,
            ids,
            clock,
            txm,
            publisher,
            events,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.CANCEL,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_POLICY',
          'SCHEDULING_RELEASE',
          'SCHEDULING_CONSUME',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          policy: CancellationPolicyRepository,
          release: ReleaseCredits,
          consume: ConsumeCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new CancelAppointment(
            repo,
            patients,
            policy,
            release,
            consume,
            ids,
            clock,
            txm,
            publisher,
            events,
            graceDays,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.RESOLVE,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_POLICY',
          'SCHEDULING_CONSUME',
          'SCHEDULING_RELEASE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          policy: CancellationPolicyRepository,
          consume: ConsumeCredits,
          release: ReleaseCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new ResolveAppointment(
            repo,
            patients,
            policy,
            consume,
            release,
            ids,
            clock,
            txm,
            publisher,
            events,
            graceDays,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.AWAITING,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_RELEASE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          release: ReleaseCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new AwaitReschedule(
            repo,
            patients,
            release,
            ids,
            clock,
            txm,
            publisher,
            events,
            graceDays,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.CORRECT,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_PATIENTS',
          'SCHEDULING_CONSUME',
          'SCHEDULING_RELEASE',
          'SCHEDULING_COMPENSATE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          consume: ConsumeCredits,
          release: ReleaseCredits,
          compensate: CompensateCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) =>
          new CorrectStatus(
            repo,
            patients,
            consume,
            release,
            compensate,
            ids,
            clock,
            txm,
            publisher,
            events,
            graceDays,
            audit,
          ),
      },
      {
        provide: SCHEDULING_TOKENS.AUTO_CLOSE,
        inject: [
          SCHEDULING_TOKENS.REPOSITORY,
          'SCHEDULING_POLICY',
          'SCHEDULING_CONSUME',
          'SCHEDULING_RELEASE',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: SchedulingRepository,
          policy: CancellationPolicyRepository,
          consume: ConsumeCredits,
          release: ReleaseCredits,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) =>
          new AutoCloseOverdueSessions(
            repo,
            policy,
            consume,
            release,
            ids,
            clock,
            txm,
            publisher,
            events,
            graceDays,
            audit,
            { graceHours: autoCloseGraceHours, limit: 100 },
          ),
      },
      {
        // Registro do job de auto-close no JobRegistry (efeito colateral intencional).
        provide: SCHEDULING_JOB_REGISTRATION,
        inject: [TOKENS.JOB_REGISTRY, SCHEDULING_TOKENS.AUTO_CLOSE],
        useFactory: (jobs: JobRegistry, autoClose: AutoCloseOverdueSessions) => {
          jobs.register({
            name: 'scheduling.auto-close-overdue',
            intervalMs: autoClosePollMs,
            run: async () => void (await autoClose.execute()),
          });
          return true;
        },
      },
      {
        provide: SCHEDULING_TOKENS.PREVIEW,
        inject: [SCHEDULING_TOKENS.REPOSITORY, 'SCHEDULING_PATIENTS', 'SCHEDULING_POLICY'],
        useFactory: (
          repo: SchedulingRepository,
          patients: PatientRepository,
          policy: CancellationPolicyRepository,
        ) => new PreviewCancellation(repo, patients, policy),
      },
      {
        provide: SCHEDULING_TOKENS.QUERIES,
        inject: [SCHEDULING_TOKENS.REPOSITORY, 'SCHEDULING_PATIENTS'],
        useFactory: (repo: SchedulingRepository, patients: PatientRepository) =>
          new GetAppointments(repo, patients),
      },
    ];

    return {
      module: SchedulingModule,
      controllers: [SchedulingController],
      providers,
      exports: [SCHEDULING_TOKENS.REPOSITORY, SCHEDULING_JOB_REGISTRATION],
    };
  }
}
