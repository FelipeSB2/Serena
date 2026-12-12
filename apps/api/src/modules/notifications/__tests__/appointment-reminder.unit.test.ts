import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared-kernel/public-api';
import {
  OnCancelAppointmentReminder,
  OnRescheduleAppointmentReminder,
  OnScheduleAppointmentReminder,
  parseReminderEvent,
  reminderDedupeKey,
  reminderDedupePrefix,
} from '../application/on-appointment-reminder';
import { GetNotificationPreferences } from '../application/notification-preferences';
import { UpdateNotificationPreferences } from '../application/notification-preferences';
import type { NotificationRepository } from '../application/ports';
import type { EnqueueNotification } from '../application/enqueue-notification';
import type { DomainEvent } from '../../shared-kernel/public-api';

/**
 * F5.1 — lembretes (M11 timers, D-12): regras puras de agendamento/cancelamento
 * com relógio fixo e portas de mentira (sem banco — a fila real é testada no int).
 */

const booked = (startsAt: string): DomainEvent =>
  ({
    id: 'evt-1',
    type: 'AppointmentBooked.v1',
    occurredAt: new Date('2026-12-12T10:00:00Z'),
    payload: {
      appointmentId: 'apt-1',
      professionalId: 'pro-1',
      patientId: 'pat-1',
      startsAt,
    },
    tenantId: 'pro-1',
  }) as unknown as DomainEvent;

class FakeRepo implements Partial<NotificationRepository> {
  public readonly cancelled: string[] = [];
  public prefs: { remindersEnabled: boolean } | null = null;
  cancelPendingByDedupePrefix = async (prefix: string) => {
    this.cancelled.push(prefix);
    return 1;
  };
  getPreferences = async () =>
    this.prefs
      ? { patientId: 'pat-1', ...this.prefs, updatedAt: new Date(0), updatedBy: '' }
      : null;
}

class FakeEnqueue implements Partial<EnqueueNotification> {
  public readonly calls: { dedupeKey: string; sendAt?: Date }[] = [];
  execute = async (input: { dedupeKey: string; sendAt?: Date }) => {
    this.calls.push({ dedupeKey: input.dedupeKey, sendAt: input.sendAt });
    return { created: true };
  };
}

const dirs = {
  patients: { getPatientContactEmail: async () => 'paciente@exemplo.com' },
  timezones: { getTimezone: async () => 'America/Sao_Paulo' },
};

const clock = new FixedClock('2026-12-12T12:00:00Z');

function handlers(repo: FakeRepo, enqueue: FakeEnqueue, leadHours = 24) {
  return {
    schedule: new OnScheduleAppointmentReminder(
      repo as unknown as NotificationRepository,
      enqueue as unknown as EnqueueNotification,
      dirs.patients,
      dirs.timezones,
      clock,
      leadHours,
    ),
    resched: new OnRescheduleAppointmentReminder(
      repo as unknown as NotificationRepository,
      enqueue as unknown as EnqueueNotification,
      dirs.patients,
      dirs.timezones,
      clock,
      leadHours,
    ),
    cancel: new OnCancelAppointmentReminder(repo as unknown as NotificationRepository),
  };
}

describe('lembretes (F5.1)', () => {
  it('agenda com sendAt = início − lead (D-12: 24 h default) e dedupe por horário', async () => {
    const repo = new FakeRepo();
    const eq = new FakeEnqueue();
    await handlers(repo, eq).schedule.handle(booked('2026-12-15T09:00:00Z'));
    expect(eq.calls).toHaveLength(1);
    expect(eq.calls[0]!.dedupeKey).toBe('apt-reminder:apt-1:2026-12-15T09:00:00Z');
    // 14/12 09:00Z = início (15/12 09:00Z) − 24 h — antes de agora (12/12 12:00Z).
    expect(eq.calls[0]!.sendAt?.toISOString()).toBe('2026-12-14T09:00:00.000Z');
  });

  it('agendamento DENTRO da janela do lembrete não agenda (confirmação já avisou)', async () => {
    const repo = new FakeRepo();
    const eq = new FakeEnqueue();
    // Sessão em 3 h — dentro das 24 h de antecedência.
    await handlers(repo, eq).schedule.handle(booked('2026-12-12T15:00:00Z'));
    expect(eq.calls).toHaveLength(0);
  });

  it('sendAt exatamente AGORA (24 h em ponto) conta como dentro da janela — sem lembrete', async () => {
    const repo = new FakeRepo();
    const eq = new FakeEnqueue();
    // agora + 24 h exatos: sendAt == now ⇒ no-op (borda).
    await handlers(repo, eq).schedule.handle(booked('2026-12-13T12:00:00Z'));
    expect(eq.calls).toHaveLength(0);
  });

  it('preferência com lembretes desativados ⇒ nada é agendado (D-12)', async () => {
    const repo = new FakeRepo();
    repo.prefs = { remindersEnabled: false };
    const eq = new FakeEnqueue();
    await handlers(repo, eq).schedule.handle(booked('2026-12-15T09:00:00Z'));
    expect(eq.calls).toHaveLength(0);
  });

  it('remarcação cancela o lembrete do agendamento e agenda o do NOVO horário', async () => {
    const repo = new FakeRepo();
    const eq = new FakeEnqueue();
    const event = {
      ...booked('2026-12-16T14:00:00Z'),
      payload: {
        appointmentId: 'apt-1',
        professionalId: 'pro-1',
        patientId: 'pat-1',
        previousStartsAt: '2026-12-15T09:00:00Z',
        startsAt: '2026-12-16T14:00:00Z',
      },
    } as unknown as DomainEvent;
    await handlers(repo, eq).resched.handle(event);
    expect(repo.cancelled).toEqual(['apt-reminder:apt-1:']);
    expect(eq.calls).toHaveLength(1);
    expect(eq.calls[0]!.dedupeKey).toBe('apt-reminder:apt-1:2026-12-16T14:00:00Z');
  });

  it('cancelamento (e aguardando-remarcação) cancelam por prefixo, sem agendar nada', async () => {
    const repo = new FakeRepo();
    const eq = new FakeEnqueue();
    await handlers(repo, eq).cancel.handle(booked('2026-12-15T09:00:00Z'));
    expect(repo.cancelled).toEqual(['apt-reminder:apt-1:']);
    expect(eq.calls).toHaveLength(0);
  });

  it('payload do evento aguardando-remarcação usa previousStartsAt; inválido lança', () => {
    const ev = {
      type: 'AppointmentAwaitingReschedule.v1',
      payload: { appointmentId: 'a', professionalId: 'p', patientId: 'q', previousStartsAt: 'x' },
    } as unknown as DomainEvent;
    expect(parseReminderEvent(ev).startsAt).toBe('x');
    expect(() => parseReminderEvent({ type: 'X', payload: {} } as unknown as DomainEvent)).toThrow(
      /Payload inválido/,
    );
  });

  it('chaves de dedupe: prefixo alcança qualquer horário do agendamento', () => {
    expect(reminderDedupeKey('apt-9', '2026-12-15T09:00:00.000Z')).toBe(
      'apt-reminder:apt-9:2026-12-15T09:00:00.000Z',
    );
    expect(reminderDedupePrefix('apt-9')).toBe('apt-reminder:apt-9:');
    expect(reminderDedupeKey('apt-9', 'z').startsWith(reminderDedupePrefix('apt-9'))).toBe(true);
    // Prefixo do agendamento apt-9 NÃO é alcançado por um prefixo de id menor —
    // o sufixo ':' delimita o id.
    expect(reminderDedupePrefix('apt-9').startsWith(reminderDedupePrefix('apt-'))).toBe(false);
  });
});

describe('preferências (F5.1, D-12)', () => {
  it('sem linha ⇒ default lembretes ON', async () => {
    const repo = new FakeRepo();
    const get = new GetNotificationPreferences(repo as unknown as NotificationRepository);
    const prefs = await get.execute('pat-1');
    expect(prefs.remindersEnabled).toBe(true);
    expect(prefs.patientId).toBe('pat-1');
  });

  it('upsert grava e devolve a preferência', async () => {
    const stored: unknown[] = [];
    const repo: Partial<NotificationRepository> = {
      async upsertPreferences(p) {
        stored.push(p);
        return { ...p };
      },
    };
    const update = new UpdateNotificationPreferences(
      repo as unknown as NotificationRepository,
      clock,
    );
    const prefs = await update.execute({
      patientId: 'pat-1',
      remindersEnabled: false,
      updatedBy: 'patient:pat-1',
    });
    expect(prefs.remindersEnabled).toBe(false);
    expect(stored[0]).toMatchObject({ remindersEnabled: false, updatedBy: 'patient:pat-1' });
  });
});
