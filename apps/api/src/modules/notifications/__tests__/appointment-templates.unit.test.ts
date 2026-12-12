import { describe, expect, it, vi } from 'vitest';
import { renderTemplate } from '../domain/notification';
import {
  formatLocalDateTime,
  OnAppointmentAwaitingReschedule,
  OnAppointmentBooked,
  OnAppointmentCancelled,
  OnAppointmentRescheduled,
} from '../application/on-appointment-events';
import type { EnqueueNotification } from '../application/enqueue-notification';
import type { DomainEvent } from '../../shared-kernel/public-api';

/**
 * F3.4 — templates e consumidores dos eventos de agendamento: conteúdo NEUTRO
 * (spec §12), horário no fuso da profissional (D-14) e desfecho do crédito no
 * cancelamento (§9.4) sem dados clínicos.
 */

function fakeEvent(type: string, payload: Record<string, unknown>): DomainEvent {
  return {
    id: 'evt-1',
    type,
    occurredAt: new Date('2026-12-12T12:00:00Z'),
    payload,
    tenantId: 'pro-1',
  } as unknown as DomainEvent;
}

function fakeDeps(patientEmail: string | null, timeZone = 'America/Sao_Paulo') {
  const enqueue = {
    execute: vi.fn().mockResolvedValue(undefined),
  } as unknown as EnqueueNotification;
  return {
    enqueue,
    patients: { getPatientContactEmail: vi.fn().mockResolvedValue(patientEmail) },
    timezones: { getTimezone: vi.fn().mockResolvedValue(timeZone) },
  };
}

describe('notifications — formatLocalDateTime (D-14)', () => {
  it('formata ISO no fuso da profissional', () => {
    const local = formatLocalDateTime('2026-12-15T12:00:00.000Z', 'America/Sao_Paulo');
    expect(local).toMatch(/15\/12\/2026/);
    expect(local).toMatch(/09:00/); // UTC-3
  });

  it('degrada para — com lixo e não quebra com fuso inválido', () => {
    expect(formatLocalDateTime('não-data', 'America/Sao_Paulo')).toBe('—');
    expect(formatLocalDateTime(42, 'America/Sao_Paulo')).toBe('—');
    // Fuso inválido: Intl lança — o helper devolve o ISO bruto (não explode o handler).
    expect(formatLocalDateTime('2026-12-15T12:00:00.000Z', 'Fuso/Inexistente')).toContain(
      '2026-12-15',
    );
  });
});

describe('notifications — templates de agendamento (F3.4)', () => {
  it('appointment-confirmed: data local e aviso de política; sem dados clínicos', () => {
    const m = renderTemplate('scheduling.appointment-confirmed', {
      startsAtLocal: 'segunda-feira, 15/12/2026 às 09:00',
    });
    expect(m.subject).toContain('confirmada');
    expect(m.text).toContain('15/12/2026');
    expect(m.text).toContain('09:00');
    expect(m.text).toContain('não contém nenhum dado clínico');
  });

  it('appointment-rescheduled: horário anterior e novo', () => {
    const m = renderTemplate('scheduling.appointment-rescheduled', {
      previousStartsAtLocal: 'segunda-feira, 15/12/2026 às 09:00',
      startsAtLocal: 'terça-feira, 16/12/2026 às 14:00',
    });
    expect(m.text).toContain('15/12/2026');
    expect(m.text).toContain('16/12/2026');
  });

  it('appointment-cancelled: desfecho do crédito (RETURN devolve, CONSUME explica)', () => {
    const devolvido = renderTemplate('scheduling.appointment-cancelled', {
      startsAtLocal: '15/12/2026 09:00',
      creditOutcome: 'RETURN',
    });
    expect(devolvido.text).toContain('devolvido');
    const consumido = renderTemplate('scheduling.appointment-cancelled', {
      startsAtLocal: '15/12/2026 09:00',
      creditOutcome: 'CONSUME',
    });
    expect(consumido.text).toContain('política de cancelamento');
    expect(consumido.text).not.toContain('devolvido');
  });

  it('appointment-awaiting-reschedule: crédito devolvido e contato da profissional', () => {
    const m = renderTemplate('scheduling.appointment-awaiting-reschedule', {
      startsAtLocal: '15/12/2026 09:00',
    });
    expect(m.text).toContain('remarcada');
    expect(m.text).toContain('devolvido');
  });
});

describe('notifications — handlers dos eventos de agendamento (F3.4)', () => {
  const base = {
    appointmentId: 'apt-1',
    professionalId: 'pro-1',
    patientId: 'pac-1',
    startsAt: '2026-12-15T12:00:00.000Z',
  };

  it('booked: enfileira confirmação com dedupe por agendamento', async () => {
    const d = fakeDeps('maria@exemplo.com');
    await new OnAppointmentBooked(d.enqueue, d.patients, d.timezones).handle(
      fakeEvent('AppointmentBooked.v1', base),
    );
    expect(d.enqueue.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: 'maria@exemplo.com',
        templateKey: 'scheduling.appointment-confirmed',
        dedupeKey: 'apt-confirmed:apt-1',
      }),
    );
    const call = (d.enqueue.execute as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      payload: Record<string, unknown>;
    };
    expect(String(call.payload.startsAtLocal)).toContain('15/12/2026');
  });

  it('cancelled: desfecho do crédito viaja no payload', async () => {
    const d = fakeDeps('maria@exemplo.com');
    await new OnAppointmentCancelled(d.enqueue, d.patients, d.timezones).handle(
      fakeEvent('AppointmentCancelled.v1', { ...base, creditOutcome: 'CONSUME' }),
    );
    const call = (d.enqueue.execute as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      payload: Record<string, unknown>;
    };
    expect(call.payload.creditOutcome).toBe('CONSUME');
  });

  it('rescheduled: dedupe por agendamento + NOVO horário (cada remarcação notifica)', async () => {
    const d = fakeDeps('maria@exemplo.com');
    await new OnAppointmentRescheduled(d.enqueue, d.patients, d.timezones).handle(
      fakeEvent('AppointmentRescheduled.v1', {
        ...base,
        previousStartsAt: '2026-12-14T12:00:00.000Z',
      }),
    );
    expect(d.enqueue.execute).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: 'apt-rescheduled:apt-1:2026-12-15T12:00:00.000Z' }),
    );
  });

  it('sem e-mail de contato: nada é enfileirado (não falha)', async () => {
    const d = fakeDeps(null);
    await new OnAppointmentBooked(d.enqueue, d.patients, d.timezones).handle(
      fakeEvent('AppointmentBooked.v1', base),
    );
    expect(d.enqueue.execute).not.toHaveBeenCalled();
  });

  it('awaiting: enfileira com template próprio', async () => {
    const d = fakeDeps('maria@exemplo.com');
    await new OnAppointmentAwaitingReschedule(d.enqueue, d.patients, d.timezones).handle(
      fakeEvent('AppointmentAwaitingReschedule.v1', { ...base, reason: 'Motivo' }),
    );
    expect(d.enqueue.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: 'scheduling.appointment-awaiting-reschedule',
        dedupeKey: 'apt-awaiting:apt-1',
      }),
    );
  });
});
