import { describe, expect, it } from 'vitest';
import { renderTemplate } from '../domain/notification';
import { OnPatientRegistered } from '../application/on-patient-registered';
import type {
  EnqueueNotification,
  EnqueueNotificationInput,
} from '../application/enqueue-notification';
import type { DomainEvent } from '../../shared-kernel/public-api';

/**
 * F1.5 (resto D-F1.5-12) — convite ao paciente offline: handler filtra `hasUser`,
 * resolve o destinatário pela porta e deduplica por paciente; template neutro (§12).
 */

type Captured = EnqueueNotificationInput | undefined;

function fakeEnqueue(): { enqueue: EnqueueNotification; captured: () => Captured } {
  let captured: Captured;
  return {
    // O handler só usa .execute — o cast existe porque a classe real carrega
    // dependências de infra (repo/ids/clock) que um teste unitário não constrói.
    enqueue: {
      execute: async (input: EnqueueNotificationInput) => {
        captured = input;
        return { created: true };
      },
    } as unknown as EnqueueNotification,
    captured: () => captured,
  };
}

function event(payload: unknown): DomainEvent {
  return {
    id: 'evt-1',
    type: 'PatientRegistered.v1',
    occurredAt: new Date('2026-12-11T00:00:00Z'),
    tenantId: 'pro-1',
    payload,
  } as DomainEvent;
}

describe('notifications — convite ao paciente offline (D-F1.5-12)', () => {
  it('linha sem conta (hasUser=false) → convite com link, dedupe por paciente', async () => {
    const f = fakeEnqueue();
    const handler = new OnPatientRegistered(
      f.enqueue,
      { getPatientContactEmail: async () => 'maria@exemplo.com' },
      () => 'http://front.local/criar-conta',
    );
    await handler.handle(event({ patientId: 'p1', professionalId: 'pro-1', hasUser: false }));
    const call = f.captured()!;
    expect(call.recipient).toBe('maria@exemplo.com');
    expect(call.templateKey).toBe('patients.invite');
    expect(call.payload).toEqual({ link: 'http://front.local/criar-conta' });
    expect(call.dedupeKey).toBe('patient-invite:p1');
  });

  it('autocadastro/claim (hasUser=true) NÃO gera convite — a pessoa já tem conta', async () => {
    const f = fakeEnqueue();
    const handler = new OnPatientRegistered(
      f.enqueue,
      { getPatientContactEmail: async () => 'maria@exemplo.com' },
      () => 'http://front.local/criar-conta',
    );
    await handler.handle(event({ patientId: 'p1', professionalId: 'pro-1', hasUser: true }));
    expect(f.captured()).toBeUndefined();
  });

  it('sem e-mail resolvível → não enfileira (evento permanece consumido)', async () => {
    const f = fakeEnqueue();
    const handler = new OnPatientRegistered(
      f.enqueue,
      { getPatientContactEmail: async () => null },
      () => 'http://front.local/criar-conta',
    );
    await handler.handle(event({ patientId: 'p1', professionalId: 'pro-1', hasUser: false }));
    expect(f.captured()).toBeUndefined();
  });

  it('payload sem patientId → erro explícito (contrato do evento quebrado)', async () => {
    const f = fakeEnqueue();
    const handler = new OnPatientRegistered(
      f.enqueue,
      { getPatientContactEmail: async () => 'maria@exemplo.com' },
      () => 'http://front.local/criar-conta',
    );
    await expect(
      handler.handle(event({ professionalId: 'pro-1', hasUser: false })),
    ).rejects.toThrow('Payload inválido');
  });

  it('template: neutro, com link e orientação de usar o MESMO e-mail (claim)', () => {
    const m = renderTemplate('patients.invite', { link: 'http://front.local/criar-conta' });
    expect(m.subject).toBe('Serena — convite para criar sua conta');
    expect(m.text).toContain('http://front.local/criar-conta');
    expect(m.text).toContain('EXATAMENTE este endereço de e-mail');
    expect(m.text).toContain('não contém nenhum dado clínico');
  });
});
