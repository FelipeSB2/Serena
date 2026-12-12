/**
 * Tokens de injeção (DI). Ficam aqui, sem dependência de framework, para que qualquer módulo
 * declare o que precisa sem importar o container.
 */
export const TOKENS = {
  DATABASE: Symbol('Database'),
  TRANSACTION_MANAGER: Symbol('TransactionManager'),
  CLOCK: Symbol('Clock'),
  ID_GENERATOR: Symbol('IdGenerator'),
  LOGGER: Symbol('Logger'),
  EVENT_PUBLISHER: Symbol('EventPublisher'),
  EVENT_FACTORY: Symbol('EventFactory'),
  EVENT_HANDLER_REGISTRY: Symbol('EventHandlerRegistry'),
  IDEMPOTENCY: Symbol('IdempotencyService'),
  JOB_REGISTRY: Symbol('JobRegistry'),
  REQUEST_ID_CONTEXT: Symbol('RequestIdContext'),
} as const;
