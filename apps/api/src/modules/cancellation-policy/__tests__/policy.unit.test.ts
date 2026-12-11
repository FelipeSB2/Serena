import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../shared-kernel/public-api';
import { defaultPolicyFor, evaluate, validatePolicyUpdate } from '../domain/policy';
import type { CancellationPolicy } from '../domain/policy';

/**
 * F3.2 — tabela exaustiva da política (M10): iniciador × antecedência × tipo
 * com as bordas da spec (23 h 59 / 24 h 00 / 24 h 01 — exatamente 24 h conta
 * como DENTRO do prazo) e a invariante "pela profissional nunca penaliza".
 */

const policy: CancellationPolicy = { ...defaultPolicyFor('pro-1'), version: 3 };

/** Sessão que começa em `hoursFromNow`. */
function sessionIn(hours: number, from: Date): Date {
  return new Date(from.getTime() + hours * 3_600_000);
}

const NOW = new Date('2026-12-14T12:00:00.000Z');

describe('evaluate — CANCEL pelo paciente (bordas da janela de 24 h)', () => {
  const cases: Array<[string, number, 'RETURN' | 'CONSUME', string]> = [
    ['23 h 59 antes → tardio (CONSUME)', 23 + 59 / 60, 'CONSUME', 'LATE_BY_PATIENT'],
    ['exatamente 24 h antes → livre (≥ conta como dentro)', 24, 'RETURN', 'FREE_WINDOW'],
    ['24 h 01 antes → livre', 24 + 1 / 60, 'RETURN', 'FREE_WINDOW'],
    ['48 h antes → livre', 48, 'RETURN', 'FREE_WINDOW'],
    ['1 h antes → tardio', 1, 'CONSUME', 'LATE_BY_PATIENT'],
    ['depois do início (sessão passou) → tardio', -1, 'CONSUME', 'LATE_BY_PATIENT'],
  ];
  for (const [name, hours, outcome, reason] of cases) {
    it(name, () => {
      const d = evaluate(policy, {
        initiator: 'PATIENT',
        kind: 'CANCEL',
        sessionStart: sessionIn(hours, NOW),
        now: NOW,
      });
      expect(d.permitted).toBe(true);
      expect(d.creditOutcome).toBe(outcome);
      expect(d.reasonCode).toBe(reason);
      expect(d.policyVersion).toBe(3);
    });
  }

  it('janela customizada (48 h): 24 h antes vira tardio', () => {
    const custom = { ...policy, windowHours: 48 };
    const d = evaluate(custom, {
      initiator: 'PATIENT',
      kind: 'CANCEL',
      sessionStart: sessionIn(24, NOW),
      now: NOW,
    });
    expect(d.creditOutcome).toBe('CONSUME');
    expect(d.reasonCode).toBe('LATE_BY_PATIENT');
  });

  it('lateCancelOutcome=RETURN: tardio devolve (política da própria profissional)', () => {
    const lenient = { ...policy, lateCancelOutcome: 'RETURN' as const };
    const d = evaluate(lenient, {
      initiator: 'PATIENT',
      kind: 'CANCEL',
      sessionStart: sessionIn(2, NOW),
      now: NOW,
    });
    expect(d.creditOutcome).toBe('RETURN');
  });
});

describe('evaluate — CANCEL pela profissional (invariante: nunca penaliza)', () => {
  it('devolve o crédito mesmo faltando 1 minuto, mesmo com late=CONSUME', () => {
    const d = evaluate(policy, {
      initiator: 'PROFESSIONAL',
      kind: 'CANCEL',
      sessionStart: sessionIn(1 / 60, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(true);
    expect(d.creditOutcome).toBe('RETURN');
    expect(d.reasonCode).toBe('PROFESSIONAL_CANCELLED');
  });
});

describe('evaluate — NO_SHOW', () => {
  it('pela profissional → noShowOutcome (CONSUME default)', () => {
    const d = evaluate(policy, {
      initiator: 'PROFESSIONAL',
      kind: 'NO_SHOW',
      sessionStart: sessionIn(-1, NOW),
      now: NOW,
    });
    expect(d.creditOutcome).toBe('CONSUME');
    expect(d.reasonCode).toBe('NO_SHOW');
  });

  it('pelo PACIENTE é proibido (marcar a própria falta)', () => {
    const d = evaluate(policy, {
      initiator: 'PATIENT',
      kind: 'NO_SHOW',
      sessionStart: sessionIn(-1, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(false);
    expect(d.reasonCode).toBe('NO_SHOW_SELF_FORBIDDEN');
  });
});

describe('evaluate — RESCHEDULE (D-02 + D-05)', () => {
  it('paciente dentro da janela → permitido, crédito intocado', () => {
    const d = evaluate(policy, {
      initiator: 'PATIENT',
      kind: 'RESCHEDULE',
      sessionStart: sessionIn(24, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(true);
    expect(d.creditOutcome).toBeNull();
    expect(d.reasonCode).toBe('RESCHEDULE_IN_TIME');
  });

  it('paciente fora da janela → proibido (falar com a profissional)', () => {
    const d = evaluate(policy, {
      initiator: 'PATIENT',
      kind: 'RESCHEDULE',
      sessionStart: sessionIn(23 + 59 / 60, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(false);
    expect(d.reasonCode).toBe('RESCHEDULE_TOO_LATE');
  });

  it('profissional remarca a qualquer momento (D-05), crédito intocado', () => {
    const d = evaluate(policy, {
      initiator: 'PROFESSIONAL',
      kind: 'RESCHEDULE',
      sessionStart: sessionIn(0.5, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(true);
    expect(d.creditOutcome).toBeNull();
    expect(d.reasonCode).toBe('RESCHEDULE_BY_PROFESSIONAL');
  });

  it('rescheduleWindowHours=0: paciente remarca até a hora (S10-like)', () => {
    const flexible = { ...policy, rescheduleWindowHours: 0 };
    const d = evaluate(flexible, {
      initiator: 'PATIENT',
      kind: 'RESCHEDULE',
      sessionStart: sessionIn(0.1, NOW),
      now: NOW,
    });
    expect(d.permitted).toBe(true);
    expect(d.reasonCode).toBe('RESCHEDULE_IN_TIME');
  });
});

describe('validatePolicyUpdate', () => {
  it('merge parcial sobre a vigente e mantém admin=RETURN', () => {
    const effective = validatePolicyUpdate(policy, { windowHours: 48 });
    expect(effective).toEqual({
      windowHours: 48,
      lateCancelOutcome: 'CONSUME',
      noShowOutcome: 'CONSUME',
      adminCancelOutcome: 'RETURN',
      rescheduleWindowHours: 24,
    });
  });

  it('rejeita admin_cancel=CONSUME (invariante)', () => {
    expect(() => validatePolicyUpdate(policy, { adminCancelOutcome: 'CONSUME' })).toThrow(
      ValidationError,
    );
  });

  it('rejeita janelas fora dos limites', () => {
    expect(() => validatePolicyUpdate(policy, { windowHours: 0 })).toThrow(ValidationError);
    expect(() => validatePolicyUpdate(policy, { windowHours: 169 })).toThrow(ValidationError);
    expect(() => validatePolicyUpdate(policy, { rescheduleWindowHours: -1 })).toThrow(
      ValidationError,
    );
  });
});
