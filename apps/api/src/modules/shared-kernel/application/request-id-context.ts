import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Contexto de requisição via ALS (F6.4): o middleware HTTP abre o escopo com o
 * `request_id` e qualquer camada abaixo (casos de uso, audit) lê sem acoplamento
 * a express. Mesma disciplina do TransactionManager (ALS como infra invisível).
 */
export interface RequestScope {
  requestId: string;
}

export class RequestIdContext {
  private readonly storage = new AsyncLocalStorage<RequestScope>();

  /** Envelopa o handler da requisição (platform/http). */
  run<T>(scope: RequestScope, handler: () => T): T {
    return this.storage.run(scope, handler);
  }

  /** Lê o request_id corrente (audit) — null fora de uma requisição (jobs). */
  getRequestId(): string | null {
    return this.storage.getStore()?.requestId ?? null;
  }
}
