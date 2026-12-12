import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared-kernel/public-api';
import type { DomainEvent } from '../../shared-kernel/public-api';
import type { PrivacyRepository } from '../application/ports';
import { OnPatientRegistered, parsePatientRegistered } from '../application/record-consent';

/**
 * F6.2 — unit do consumidor de PatientRegistered: payload sem aceite é no-op;
 * versões inválidas são ignoradas; payload inválido lança (disciplina do
 * dispatcher). O banco real está no privacy.int.test.ts.
 */

const clock = new FixedClock('2026-12-12T12:00:00Z');

function event(payload: unknown): DomainEvent {
  return {
    id: 'evt-1',
    type: 'PatientRegistered.v1',
    occurredAt: clock.now(),
    payload,
    tenantId: 'pro-1',
  } as unknown as DomainEvent;
}

class FakeRepo {
  public readonly inserted: unknown[] = [];
  insertConsent = async (input: unknown) => {
    this.inserted.push(input);
    return {
      id: 'consent-1',
      patientId: 'pat-1',
      document: 'terms-of-use',
      version: 1,
      origin: 'SELF_SIGNUP',
      acceptedAt: new Date('2026-12-12T12:00:00Z'),
    };
  };
}

describe('PRIVACY F6.2 — OnPatientRegistered (consentimento no cadastro)', () => {
  it('payload com aceite registra os dois documentos (SELF_SIGNUP)', async () => {
    const repo = new FakeRepo();
    const handler = new OnPatientRegistered(repo as unknown as PrivacyRepository, clock);
    await handler.handle(
      event({
        patientId: 'pat-1',
        professionalId: 'pro-1',
        hasUser: true,
        privacyConsent: { termsVersion: 1, privacyPolicyVersion: 2 },
      }),
    );
    expect(repo.inserted).toHaveLength(2);
    expect(repo.inserted[0]).toMatchObject({ document: 'terms-of-use', version: 1 });
    expect(repo.inserted[1]).toMatchObject({ document: 'privacy-policy', version: 2 });
  });

  it('sem privacyConsent (cadastro offline) ou versões inválidas: no-op', async () => {
    const repo = new FakeRepo();
    const handler = new OnPatientRegistered(repo as unknown as PrivacyRepository, clock);
    await handler.handle(event({ patientId: 'pat-1', professionalId: 'pro-1', hasUser: true }));
    await handler.handle(
      event({
        patientId: 'pat-1',
        professionalId: 'pro-1',
        hasUser: true,
        privacyConsent: { termsVersion: 0, privacyPolicyVersion: 1 },
      }),
    );
    expect(repo.inserted).toHaveLength(0);
  });

  it('payload sem patientId lança (erro explícito no dispatcher)', () => {
    expect(() => parsePatientRegistered(event({ hasUser: true }))).toThrow(/Payload inválido/);
  });
});
