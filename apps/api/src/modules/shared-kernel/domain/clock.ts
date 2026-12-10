/**
 * Única fonte de "agora" do sistema (P5). Este é o ÚNICO arquivo autorizado a ler o relógio
 * do sistema — o ESLint proíbe `new Date()` e `Date.now()` em qualquer outro lugar.
 */
export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Relógio controlável para testes (bordas de 24h, expiração, fuso). */
export class FixedClock implements Clock {
  private current: Date;
  constructor(initial: Date | string) {
    this.current = new Date(initial);
  }
  now(): Date {
    return new Date(this.current);
  }
  set(instant: Date | string): void {
    this.current = new Date(instant);
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
