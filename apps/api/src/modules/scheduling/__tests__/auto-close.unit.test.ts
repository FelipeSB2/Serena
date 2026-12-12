import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared-kernel/public-api';
import { defaultPolicyFor } from '../../cancellation-policy/public-api';
import type { Appointment } from '../domain/appointment';
import { AUTO_CLOSE_ACTOR, AutoCloseOverdueSessions } from '../application/auto-close-overdue';
import type { SchedulingRepository } from '../application/ports';

/**
 * F6.1 (ADR-0006) — fechamento automático: regras puras com relógio fixo e
 * portas de mentira (o banco real e a corrida contra a profissional estão no
 * int `scheduling.int.test.ts`).
 */

const clock = new FixedClock('2026-12-12T12:00:00Z');

function overdueAppointment(endsAt: string): Appointment {
  const start = new Date(new Date(endsAt).getTime() - 50 * 60_000);
  return {
    id: 'apt-1',
    professionalId: 'pro-1',
    patientId: 'pat-1',
    creditLotId: 'lot-1',
    startsAt: start,
    endsAt: new Date(endsAt),
    blockedEnd: new Date(endsAt),
    gapMin: 10,
    sessionDurationMin: 50,
    status: 'SCHEDULED',
    origin: 'PATIENT',
    rescheduledFrom: null,
    createdBy: 'patient:pat-1',
    updatedBy: 'patient:pat-1',
    createdAt: start,
    updatedAt: start,
  };
}

class FakeRepo implements Partial<SchedulingRepository> {
  public overdue: Appointment[] = [];
  public updateResult: Appointment | null = null;
  public readonly cutoffSeen: Date[] = [];
  public readonly statusCalls: unknown[][] = [];
  public readonly history: unknown[] = [];
  findOverdueForAutoClose = async (cutoff: Date, limit: number) => {
    this.cutoffSeen.push(cutoff);
    expect(limit).toBeGreaterThan(0);
    return this.overdue;
  };
  updateStatus = async (...args: unknown[]) => {
    this.statusCalls.push(args);
    return this.updateResult;
  };
  insertHistory = async (entry: unknown) => {
    this.history.push(entry);
  };
}

class FakePolicyRepo {
  public row: ReturnType<typeof defaultPolicyFor> | null = null;
  find = async () => this.row;
}

class FakeConsume {
  public readonly calls: unknown[] = [];
  execute = async (input: unknown) => {
    this.calls.push(input);
    return { ledgerEntryId: 'led-1' } as never;
  };
}

class FakeRelease {
  public readonly calls: unknown[] = [];
  execute = async (input: unknown) => {
    this.calls.push(input);
    return { ledgerEntryId: 'led-1' } as never;
  };
}

class FakePublisher {
  public readonly published: unknown[][] = [];
  publish = async (events: unknown[]) => {
    this.published.push(events);
  };
}

class FakeEvents {
  public seq = 0;
  create = (type: string, payload: unknown, meta: { tenantId?: string }) => {
    this.seq += 1;
    return {
      id: `evt-${this.seq}`,
      type,
      payload,
      occurredAt: clock.now(),
      tenantId: meta.tenantId ?? null,
    };
  };
}

class FakeAudit {
  public readonly records: unknown[] = [];
  record = async (input: unknown) => {
    this.records.push(input);
  };
}

const fakeTxm = { run: <T>(fn: () => Promise<T>) => fn() };
const fakeIds = { next: () => 'id-hist-1' };

function build(
  repo: FakeRepo,
  policy: FakePolicyRepo,
  consume: FakeConsume,
  release: FakeRelease,
  opts?: { graceHours?: number },
) {
  const publisher = new FakePublisher();
  const events = new FakeEvents();
  const audit = new FakeAudit();
  const useCase = new AutoCloseOverdueSessions(
    repo as unknown as SchedulingRepository,
    policy as never,
    consume as never,
    release as never,
    fakeIds as never,
    clock,
    fakeTxm as never,
    publisher as never,
    events as never,
    7,
    audit as never,
    { graceHours: opts?.graceHours ?? 72, limit: 100 },
  );
  return { useCase, publisher, events, audit };
}

describe('AUTO-CLOSE F6.1 — fechamento automático (ADR-0006)', () => {
  it('corte embute a carência: cutoff = now − graceHours', async () => {
    const repo = new FakeRepo();
    const { useCase } = build(repo, new FakePolicyRepo(), new FakeConsume(), new FakeRelease());
    await useCase.execute();
    expect(repo.cutoffSeen[0]).toEqual(new Date('2026-12-09T12:00:00Z'));
  });

  it('vencida além da carência vira NO_SHOW: consome, historia, publica evento e audita', async () => {
    const repo = new FakeRepo();
    const apt = overdueAppointment('2026-12-09T00:00:00Z'); // 84 h atrás
    repo.overdue = [apt];
    repo.updateResult = { ...apt, status: 'NO_SHOW' };
    const policy = new FakePolicyRepo();
    const consume = new FakeConsume();
    const release = new FakeRelease();
    const { useCase, publisher, audit } = build(repo, policy, consume, release);

    const result = await useCase.execute();
    expect(result).toMatchObject({ closed: 1, skipped: 0 });

    // Transição condicional com actor do sistema.
    expect(repo.statusCalls[0]?.slice(0, 4)).toEqual([
      'apt-1',
      'SCHEDULED',
      'NO_SHOW',
      AUTO_CLOSE_ACTOR,
    ]);

    // Política default: falta consome (nunca release).
    expect(consume.calls).toHaveLength(1);
    expect(consume.calls[0]).toMatchObject({ lotId: 'lot-1', actor: AUTO_CLOSE_ACTOR });
    expect(release.calls).toHaveLength(0);

    // Histórico com motivo do fechamento automático.
    expect(repo.history[0]).toMatchObject({
      appointmentId: 'apt-1',
      transition: 'NO_SHOW',
      fromStatus: 'SCHEDULED',
      toStatus: 'NO_SHOW',
      actor: AUTO_CLOSE_ACTOR,
      creditOutcome: 'CONSUME',
    });
    expect(String((repo.history[0] as { reason: string }).reason)).toContain(
      'Fechamento automático',
    );

    // Evento de desfecho (dispara o e-mail do mapa §10).
    const evt = publisher.published[0]?.[0] as { type: string; payload: unknown };
    expect(evt.type).toBe('AppointmentNoShow.v1');
    expect(evt.payload).toMatchObject({
      appointmentId: 'apt-1',
      creditOutcome: 'CONSUME',
    });

    // Trilha de audit com ator system e origem job.
    expect(audit.records[0]).toMatchObject({
      action: 'scheduling.appointment.auto-closed',
      entityId: 'apt-1',
      source: 'job',
    });
    expect((audit.records[0] as { actor: { kind: string } }).actor).toMatchObject({
      kind: 'system',
    });
  });

  it('política com noShowOutcome RETURN devolve o crédito com carência de lote', async () => {
    const repo = new FakeRepo();
    repo.overdue = [overdueAppointment('2026-12-09T00:00:00Z')];
    repo.updateResult = { ...repo.overdue[0]!, status: 'NO_SHOW' };
    const policy = new FakePolicyRepo();
    policy.row = { ...defaultPolicyFor('pro-1'), version: 3, noShowOutcome: 'RETURN' };
    const consume = new FakeConsume();
    const release = new FakeRelease();
    const { useCase } = build(repo, policy, consume, release);

    const result = await useCase.execute();
    expect(result.closed).toBe(1);
    expect(consume.calls).toHaveLength(0);
    expect(release.calls).toHaveLength(1);
    expect(release.calls[0]).toMatchObject({
      lotId: 'lot-1',
      graceDays: 7,
      actor: AUTO_CLOSE_ACTOR,
    });
    expect((repo.history[0] as { creditOutcome: string }).creditOutcome).toBe('RETURN');
  });

  it('perdeu a corrida (updateStatus 0 linhas): pula SEM consumir/publicar/auditar', async () => {
    const repo = new FakeRepo();
    repo.overdue = [overdueAppointment('2026-12-09T00:00:00Z')];
    repo.updateResult = null; // profissional fechou primeiro
    const policy = new FakePolicyRepo();
    const consume = new FakeConsume();
    const release = new FakeRelease();
    const { useCase, publisher, audit } = build(repo, policy, consume, release);

    const result = await useCase.execute();
    expect(result).toMatchObject({ closed: 0, skipped: 1 });
    expect(repo.history).toHaveLength(0);
    expect(consume.calls).toHaveLength(0);
    expect(release.calls).toHaveLength(0);
    expect(publisher.published).toHaveLength(0);
    expect(audit.records).toHaveLength(0);
  });

  it('nada vencido: no-op com contadores zerados', async () => {
    const repo = new FakeRepo();
    const { useCase } = build(repo, new FakePolicyRepo(), new FakeConsume(), new FakeRelease());
    const result = await useCase.execute();
    expect(result).toMatchObject({ closed: 0, skipped: 0 });
  });
});
