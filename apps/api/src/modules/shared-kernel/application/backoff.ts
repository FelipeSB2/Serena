/** Backoff exponencial com teto, usado por outbox e notificações (retentativas, seção 7/M11). */
export function backoffDelayMs(attempt: number, baseMs = 1_000, maxMs = 15 * 60_000): number {
  if (attempt < 1) return 0;
  return Math.min(maxMs, baseMs * 2 ** (attempt - 1));
}
