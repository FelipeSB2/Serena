/**
 * platform (F6.4, §13.1/P-06): janela deslizante em memória por chave
 * (ip|rota). Complementa o bloqueio POR CONTA do identity: distribui o ataque
 * em muitas contas. Sem store externo — reconta a cada chamada (O(n) pequena).
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly windowMs: number,
    private readonly max: number,
    /** Relógio injetado (SystemClock na produção; falso nos testes) — F6.4. */
    private readonly now: () => number,
  ) {}

  /** true = permitido (e registra o hit); false = acima do limite. */
  allow(key: string): boolean {
    const cutoff = this.now() - this.windowMs;
    const stamps = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (stamps.length >= this.max) {
      this.hits.set(key, stamps);
      return false;
    }
    stamps.push(this.now());
    this.hits.set(key, stamps);
    return true;
  }

  /** Segundos até a janela liberar (para Retry-After). */
  retryAfterSec(key: string): number {
    const cutoff = this.now() - this.windowMs;
    const stamps = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (stamps.length < this.max) return 0;
    const oldest = Math.min(...stamps);
    return Math.max(1, Math.ceil((oldest + this.windowMs - this.now()) / 1000));
  }

  get size(): number {
    return this.hits.size;
  }
}
