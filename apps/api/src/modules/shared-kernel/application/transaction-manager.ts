export interface TransactionOptions {
  /** Define `app.professional_id` na transação (base do Row-Level Security, seção 3.6). */
  tenantId?: string;
}

/**
 * Unit of Work (seção 3.5): um caso de uso = uma transação.
 * - Chamadas aninhadas ENTRAM na transação corrente (não abrem outra).
 * - Nenhuma chamada externa (e-mail, HTTP) deve ocorrer dentro de `run`: use outbox/jobs.
 */
export interface TransactionManager {
  run<T>(fn: () => Promise<T>, options?: TransactionOptions): Promise<T>;
  isActive(): boolean;
}
