/**
 * Bloqueio progressivo por conta após tentativas falhas de login (regra PURA, tabelada —
 * ADR-0005 §5). Retorna a duração do bloqueio em ms, ou null quando não há bloqueio.
 *
 * | tentativas falhas | bloqueio |
 * |-------------------|----------|
 * | 1–4               | —        |
 * | 5–9               | 15 min   |
 * | 10–14             | 60 min   |
 * | 15+               | 24 h     |
 */
export const LOCKOUT_STEPS: readonly { atAttempts: number; durationMs: number }[] = [
  { atAttempts: 15, durationMs: 24 * 60 * 60 * 1000 },
  { atAttempts: 10, durationMs: 60 * 60 * 1000 },
  { atAttempts: 5, durationMs: 15 * 60 * 1000 },
];

export function lockDurationFor(failedAttempts: number): number | null {
  for (const step of LOCKOUT_STEPS) {
    if (failedAttempts >= step.atAttempts) return step.durationMs;
  }
  return null;
}
