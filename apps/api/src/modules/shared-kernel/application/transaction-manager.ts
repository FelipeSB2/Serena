export interface TransactionOptions {
  /** Define `app.professional_id` na transação (base do Row-Level Security, seção 3.6). */
  tenantId?: string;
  /**
   * F5.2: abre uma transação INDEPENDENTE mesmo com uma ativa (padrão: participa
   * da corrente). Uso legítimo e raro: registrar um efeito que deve SOBREVIVER ao
   * rollback da transação corrente — ex.: aviso `PatientOutOfCredits` publicado no
   * catch de um agendamento que falhou por saldo (o agendamento rolou back, o
   * aviso não). A transação externa NÃO é afetada (commit/rollback próprios).
   */
  independent?: boolean;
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
