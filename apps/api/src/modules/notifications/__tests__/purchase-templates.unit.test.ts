import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../domain/notification';

/**
 * F2.4 — templates de pagamento/compra: conteúdo NEUTRO (spec §12), dinheiro
 * formatado em BRL (§8.3) e datas legíveis.
 */
describe('notifications — templates do fluxo de compra (F2.4)', () => {
  it('payment-instructions: pacote, valor BRL e prazo; sem dados clínicos', () => {
    const m = renderTemplate('purchases.payment-instructions', {
      packageName: 'Essencial',
      amountCents: 80000,
      paymentDeadline: '2026-12-17T12:00:00.000Z',
    });
    expect(m.subject).toContain('pagar');
    expect(m.text).toContain('Essencial');
    expect(m.text).toContain('R$ 800,00');
    expect(m.text).toContain('17/12/2026');
    expect(m.text).toContain('não contém nenhum dado clínico');
  });

  it('payment-confirmed: consolidado com créditos e validade', () => {
    const m = renderTemplate('purchases.payment-confirmed', {
      packageName: 'Completo',
      sessions: 8,
      expiresAt: '2027-03-10T12:00:00.000Z',
    });
    expect(m.text).toContain('Completo');
    expect(m.text).toContain('8 sessões');
    expect(m.text).toContain('10/03/2027');
  });

  it('pending-expiry-warning e expired: prazos e recomendação neutra', () => {
    const warn = renderTemplate('purchases.pending-expiry-warning', {
      packageName: 'Essencial',
      paymentDeadline: '2026-12-17T12:00:00.000Z',
    });
    expect(warn.subject).toContain('expira em breve');
    expect(warn.text).toContain('17/12/2026');

    const expired = renderTemplate('purchases.expired', { packageName: 'Essencial' });
    expect(expired.subject).toContain('expirado');
    expect(expired.text).toContain('novo pedido');
  });

  it('valores inválidos degradam sem quebrar (— e R$ 0,00)', () => {
    const m = renderTemplate('purchases.payment-instructions', {
      packageName: 'X',
      amountCents: undefined,
      paymentDeadline: 'não-data',
    });
    expect(m.text).toContain('R$ 0,00');
    expect(m.text).toContain('—');
  });

  it('template desconhecido é erro explícito', () => {
    expect(() => renderTemplate('purchases.nao-existe', {})).toThrow(/desconhecido/);
  });
});
