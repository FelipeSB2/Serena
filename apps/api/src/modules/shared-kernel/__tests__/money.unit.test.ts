import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Money } from '../domain/money';

describe('Money', () => {
  it('trabalha em centavos inteiros', () => {
    expect(Money.fromCents(15000).cents).toBe(15000);
    expect(() => Money.fromCents(10.5)).toThrowError(/inteiro/);
    expect(() => Money.fromCents(Number.NaN)).toThrow();
  });

  it('não admite valores negativos', () => {
    expect(() => Money.fromCents(-1)).toThrowError(/negativo/);
    expect(() => Money.fromCents(100).subtract(Money.fromCents(101))).toThrow();
  });

  it('parse decimal textual sem passar por float', () => {
    expect(Money.parse('1234,56').cents).toBe(123456);
    expect(Money.parse('0.1').cents).toBe(10);
    expect(Money.parse('19.99').cents).toBe(1999);
    expect(Money.parse('7').cents).toBe(700);
    expect(() => Money.parse('1,234')).toThrow();
    expect(() => Money.parse('abc')).toThrow();
  });

  it('formata em pt-BR', () => {
    expect(Money.fromCents(123456).format().replace(/\s/g, ' ')).toBe('R$ 1.234,56');
  });

  it('allocate soma exatamente o total (sem perder centavos)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 1, max: 50 }),
        (cents, parts) => {
          const pieces = Money.fromCents(cents).allocate(parts);
          expect(pieces).toHaveLength(parts);
          expect(pieces.reduce((s, p) => s + p.cents, 0)).toBe(cents);
          const values = pieces.map((p) => p.cents);
          expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
        },
      ),
    );
  });

  it('adição é comutativa e compare é consistente', () => {
    fc.assert(
      fc.property(fc.nat(1_000_000), fc.nat(1_000_000), (a, b) => {
        const x = Money.fromCents(a);
        const y = Money.fromCents(b);
        expect(x.add(y).equals(y.add(x))).toBe(true);
        expect(x.compare(y)).toBe(-y.compare(x) === 0 ? 0 : -y.compare(x));
      }),
    );
  });
});
