/**
 * Tokens de DI da plataforma. Arquivo separado para que controllers de `platform/http`
 * injetem a config SEM criar ciclo de import com `platform.module.ts` (que os registra).
 */
export const PLATFORM_TOKENS = {
  CONFIG: Symbol('AppConfig'),
  POOL: Symbol('PgPool'),
  OUTBOX_DISPATCHER: Symbol('OutboxDispatcher'),
  JOB_SCHEDULER: Symbol('JobScheduler'),
  RETENTION_JOB: Symbol('RetainEventsJob'),
} as const;
