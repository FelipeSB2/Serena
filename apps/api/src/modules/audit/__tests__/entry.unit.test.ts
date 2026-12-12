import { describe, expect, it } from 'vitest';
import { canonicalJson, computeRowHash, redactForAudit } from '../domain/entry';

/** F4.1 — domínio do audit: redação, JSON canônico e encadeamento por hash. */
describe('AUDIT F4.1 — domínio puro (M12)', () => {
  it('redige e-mails e campos sensíveis; preserva valores comerciais', () => {
    const out = redactForAudit({
      patientEmail: 'maria@conexao.bem',
      contact_email: 'joana.silva@exemplo.com',
      cpf: '123.456.789-00',
      password: 'x',
      reason: 'Cortesia por indisponibilidade da sala',
      amountCents: 80000,
      nested: { token: 'abc', email: 'a@b.c', keep: 42 },
    }) as Record<string, unknown>;
    expect(out.patientEmail).toBe('m***@conexao.bem');
    expect(out.contact_email).toBe('j***@exemplo.com');
    expect(out.cpf).toBe('[REDACTED]');
    expect(out.password).toBe('[REDACTED]');
    expect(out.reason).toBe('Cortesia por indisponibilidade da sala');
    expect(out.amountCents).toBe(80000);
    const nested = out.nested as Record<string, unknown>;
    expect(nested.token).toBe('[REDACTED]');
    expect(nested.email).toBe('a***@b.c');
    expect(nested.keep).toBe(42);
  });

  it('mascara e-mail sem arroba sem vazar o valor', () => {
    expect(redactForAudit({ email: 'sem-arroba' })).toEqual({ email: '[REDACTED]' });
  });

  it('canonicalJson é determinístico (chaves ordenadas, sem espaços)', () => {
    const a = canonicalJson({ z: 1, a: { y: [3, 1], x: 'k' } });
    const b = canonicalJson({ a: { x: 'k', y: [3, 1] }, z: 1 });
    expect(a).toBe(b);
    expect(a).not.toContain(' ');
  });

  it('encadeia hashes: linha seguinte depende da anterior', () => {
    const base = {
      occurredAt: new Date('2026-12-12T10:00:00Z'),
      actorKind: 'professional',
      actorId: '00000000-0000-0000-0000-000000000001',
      role: 'PROFESSIONAL',
      action: 'payments.payment.confirmed',
      entityType: 'payment',
      entityId: '00000000-0000-0000-0000-000000000002',
      before: { status: 'PENDING' },
      after: { status: 'CONFIRMED' },
      reason: null,
      requestId: null,
    };
    const h1 = computeRowHash({ ...base, prevHash: '' });
    const h2 = computeRowHash({ ...base, prevHash: h1 });
    // Mudar o prev_hash muda o row_hash (encadeamento real).
    const h2b = computeRowHash({ ...base, prevHash: 'outra-coisa' });
    expect(h2).not.toBe(h2b);
    expect(h2).not.toBe(h1);
    // Conteúdo diferente ⇒ hash diferente (detecção de adulteração).
    const h2c = computeRowHash({ ...base, prevHash: h1, after: { status: 'REJECTED' } });
    expect(h2c).not.toBe(h2);
    // O hash cobre o conteúdo REDIGIDO gravado: e-mail mascarado entra assim.
    const hRedacted = computeRowHash({ ...base, prevHash: h1, after: { email: 'm***@x.y' } });
    const hRaw = computeRowHash({ ...base, prevHash: h1, after: { email: 'maria@x.y' } });
    expect(hRedacted).not.toBe(hRaw);
  });
});
