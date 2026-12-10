import { ValidationError } from './errors';

/**
 * Dinheiro em BRL, sempre como inteiro em centavos — nunca ponto flutuante (invariante do M00).
 * Imutável. Valores negativos não existem no domínio: a subtração que ficaria negativa falha.
 */
export class Money {
  private constructor(readonly cents: number) {}

  static fromCents(cents: number): Money {
    if (!Number.isSafeInteger(cents)) {
      throw new ValidationError(
        'MONEY_INVALID',
        'Valor monetário deve ser um inteiro em centavos.',
        { cents },
      );
    }
    if (cents < 0) {
      throw new ValidationError('MONEY_NEGATIVE', 'Valor monetário não pode ser negativo.', {
        cents,
      });
    }
    return new Money(cents);
  }

  static zero(): Money {
    return new Money(0);
  }

  /** Converte "123.45" / "123,45" (decimal textual) em centavos sem passar por float. */
  static parse(text: string): Money {
    const normalized = text.trim().replace(',', '.');
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
    if (!m) throw new ValidationError('MONEY_INVALID', 'Formato de valor inválido.', { text });
    const reais = Number(m[1]);
    const centavos = Number((m[2] ?? '').padEnd(2, '0'));
    return Money.fromCents(reais * 100 + centavos);
  }

  add(other: Money): Money {
    return Money.fromCents(this.cents + other.cents);
  }

  subtract(other: Money): Money {
    return Money.fromCents(this.cents - other.cents);
  }

  multiply(factor: number): Money {
    if (!Number.isInteger(factor) || factor < 0) {
      throw new ValidationError(
        'MONEY_INVALID_FACTOR',
        'Multiplicador deve ser inteiro não negativo.',
        { factor },
      );
    }
    return Money.fromCents(this.cents * factor);
  }

  /**
   * Divide em `parts` partes inteiras que somam exatamente o total (o resto vai às primeiras partes).
   * Útil para parcelamento/estorno parcial sem perder centavos.
   */
  allocate(parts: number): Money[] {
    if (!Number.isInteger(parts) || parts <= 0) {
      throw new ValidationError('MONEY_INVALID_PARTS', 'Número de partes inválido.', { parts });
    }
    const base = Math.floor(this.cents / parts);
    const remainder = this.cents % parts;
    return Array.from({ length: parts }, (_, i) => Money.fromCents(base + (i < remainder ? 1 : 0)));
  }

  isZero(): boolean {
    return this.cents === 0;
  }
  equals(other: Money): boolean {
    return this.cents === other.cents;
  }
  compare(other: Money): -1 | 0 | 1 {
    return this.cents < other.cents ? -1 : this.cents > other.cents ? 1 : 0;
  }

  /** "R$ 1.234,56" — apenas exibição; nunca use para cálculos. */
  format(): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      this.cents / 100,
    );
  }

  toJSON(): { cents: number; currency: 'BRL' } {
    return { cents: this.cents, currency: 'BRL' };
  }
}
