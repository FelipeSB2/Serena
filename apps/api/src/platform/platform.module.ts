import { Global, Inject, Module } from '@nestjs/common';
import type { DynamicModule, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import {
  EventFactory,
  EventHandlerRegistry,
  IdempotencyService,
  JobRegistry,
  OutboxDispatcher,
  PgOutbox,
  PgUnitOfWork,
  RequestIdContext,
  SystemClock,
  TOKENS,
  UuidV7Generator,
} from '../modules/shared-kernel/public-api';
import type {
  Clock,
  Database,
  IdGenerator,
  Logger,
  TransactionManager,
} from '../modules/shared-kernel/public-api';
import type { AppConfig } from './config/config';
import { HealthController } from './http/health.controller';
import { SandboxToolsController } from './http/sandbox-tools.controller';
import { StatusController } from './http/status.controller';
import { JobScheduler } from './jobs/job-scheduler';
import { RetainEvents } from './jobs/retain-events';
import { createLogger } from './logger';
import { PLATFORM_TOKENS } from './tokens';

// Re-export para compatibilidade (testes importam daqui); a definição vive em ./tokens
// para que controllers de http/ injetem a config sem ciclo de import com este módulo.
export { PLATFORM_TOKENS };

class PlatformLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(
    @Inject(PLATFORM_TOKENS.CONFIG) private readonly config: AppConfig,
    @Inject(PLATFORM_TOKENS.JOB_SCHEDULER) private readonly scheduler: JobScheduler,
    @Inject(PLATFORM_TOKENS.POOL) private readonly pool: Pool,
    @Inject(TOKENS.LOGGER) private readonly logger: Logger,
  ) {}

  onApplicationBootstrap(): void {
    // Todos os módulos já registraram jobs e consumidores em seus providers.
    if (this.config.jobsEnabled) this.scheduler.start();
    else this.logger.info('jobs.disabled');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.scheduler.stop(); // primeiro os jobs…
    await this.pool.end(); // …depois o pool
  }
}

/** Infra compartilhada (M17 `platform`): banco, relógio, ids, outbox, idempotência, jobs, health. */
@Global()
@Module({})
export class PlatformModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: PlatformModule,
      controllers: [
        HealthController,
        StatusController,
        // Ferramentas de desenvolvimento: rotas nem existem a menos que explicitamente ligadas.
        ...(config.sandboxToolsEnabled ? [SandboxToolsController] : []),
      ],
      providers: [
        { provide: PLATFORM_TOKENS.CONFIG, useValue: config },
        { provide: TOKENS.LOGGER, useFactory: () => createLogger(config.logLevel) },
        {
          provide: PLATFORM_TOKENS.POOL,
          inject: [TOKENS.LOGGER],
          useFactory: (logger: Logger) => {
            const pool = new Pool({ connectionString: config.databaseUrl, max: 20 });
            pool.on('error', (e) => logger.error('pg.pool_error', { error: e.message }));
            return pool;
          },
        },
        { provide: TOKENS.CLOCK, useFactory: () => new SystemClock() },
        {
          provide: TOKENS.ID_GENERATOR,
          inject: [TOKENS.CLOCK],
          useFactory: (c: Clock) => new UuidV7Generator(c),
        },
        {
          provide: TOKENS.DATABASE,
          inject: [PLATFORM_TOKENS.POOL],
          useFactory: (p: Pool) => new PgUnitOfWork(p),
        },
        { provide: TOKENS.TRANSACTION_MANAGER, useExisting: TOKENS.DATABASE },
        {
          provide: TOKENS.EVENT_PUBLISHER,
          inject: [TOKENS.DATABASE, TOKENS.TRANSACTION_MANAGER, TOKENS.CLOCK],
          useFactory: (db: Database, txm: TransactionManager, clock: Clock) =>
            new PgOutbox(db, txm, clock),
        },
        {
          provide: TOKENS.EVENT_FACTORY,
          inject: [TOKENS.ID_GENERATOR, TOKENS.CLOCK],
          useFactory: (ids: IdGenerator, clock: Clock) => new EventFactory(ids, clock),
        },
        { provide: TOKENS.EVENT_HANDLER_REGISTRY, useFactory: () => new EventHandlerRegistry() },
        {
          provide: TOKENS.IDEMPOTENCY,
          inject: [TOKENS.DATABASE, TOKENS.TRANSACTION_MANAGER, TOKENS.CLOCK],
          useFactory: (db: Database, txm: TransactionManager, clock: Clock) =>
            new IdempotencyService(db, txm, clock),
        },
        { provide: TOKENS.JOB_REGISTRY, useFactory: () => new JobRegistry() },
        { provide: TOKENS.REQUEST_ID_CONTEXT, useFactory: () => new RequestIdContext() },
        {
          // F6.4 (P-05): retenção do outbox PUBLISHED, processed_events e envios SENT.
          provide: PLATFORM_TOKENS.RETENTION_JOB,
          inject: [TOKENS.JOB_REGISTRY, TOKENS.DATABASE, PLATFORM_TOKENS.CONFIG, TOKENS.LOGGER],
          useFactory: (jobs: JobRegistry, db: Database, config: AppConfig, logger: Logger) => {
            jobs.register({
              name: 'platform.retain-events',
              intervalMs: 15 * 60_000,
              run: async () => {
                await new RetainEvents(
                  db,
                  {
                    outboxRetentionDays: config.outboxRetentionDays,
                    processedEventsRetentionDays: config.processedEventsRetentionDays,
                    notificationsRetentionDays: config.notificationsRetentionDays,
                  },
                  logger,
                ).execute();
              },
            });
            return true;
          },
        },
        {
          provide: PLATFORM_TOKENS.OUTBOX_DISPATCHER,
          inject: [
            TOKENS.DATABASE,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_HANDLER_REGISTRY,
            TOKENS.CLOCK,
            TOKENS.LOGGER,
            TOKENS.JOB_REGISTRY,
          ],
          useFactory: (
            db: Database,
            txm: TransactionManager,
            registry: EventHandlerRegistry,
            clock: Clock,
            logger: Logger,
            jobs: JobRegistry,
          ) => {
            const dispatcher = new OutboxDispatcher(db, txm, registry, clock, logger);
            jobs.register({
              name: 'platform.outbox-dispatch',
              intervalMs: config.outboxPollMs,
              run: async () => void (await dispatcher.dispatchBatch()),
            });
            return dispatcher;
          },
        },
        {
          provide: PLATFORM_TOKENS.JOB_SCHEDULER,
          // depende do dispatcher só para garantir que o job do outbox já foi registrado
          inject: [TOKENS.JOB_REGISTRY, TOKENS.LOGGER, PLATFORM_TOKENS.OUTBOX_DISPATCHER],
          useFactory: (jobs: JobRegistry, logger: Logger) => new JobScheduler(jobs, logger),
        },
        PlatformLifecycle,
      ],
      exports: Object.values(TOKENS)
        .map((t) => t as symbol)
        .concat([
          PLATFORM_TOKENS.CONFIG,
          PLATFORM_TOKENS.POOL,
          PLATFORM_TOKENS.OUTBOX_DISPATCHER,
          PLATFORM_TOKENS.JOB_SCHEDULER,
        ]),
    };
  }
}
