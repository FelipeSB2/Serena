import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory, ProfessionalTimezoneDirectory } from './ports';

/**
 * F3.4 — consumidores dos eventos de agendamento (scheduling). Nomes declarados
 * AQUI (ADR-0005 §7): notifications não importa scheduling — o grafo continua
 * acíclico. Horários são formatados no fuso da profissional (D-14) e o e-mail
 * é NEUTRO: data/hora e desfecho do crédito, nada clínico (spec §12).
 */

// Eventos (nomes literais — espelham os publicados pelo scheduling via outbox).
export const APPOINTMENT_BOOKED_EVENT = 'AppointmentBooked.v1';
export const APPOINTMENT_RESCHEDULED_EVENT = 'AppointmentRescheduled.v1';
export const APPOINTMENT_CANCELLED_EVENT = 'AppointmentCancelled.v1';
export const APPOINTMENT_AWAITING_EVENT = 'AppointmentAwaitingReschedule.v1';

/** ISO → 'sábado, 12/12/2026 às 09:00' no fuso dado (degrada para ISO bruto). */
export function formatLocalDateTime(iso: unknown, timeZone: string): string {
  if (typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}

interface AppointmentEventShape {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
}

function parse(event: DomainEvent): AppointmentEventShape {
  const p = event.payload as Partial<AppointmentEventShape> & { previousStartsAt?: string };
  // `AppointmentAwaitingReschedule.v1` carrega o horário em `previousStartsAt`
  // (a sessão antiga aguarda novo horário) — os demais em `startsAt`.
  const startsAt = p.startsAt ?? p.previousStartsAt;
  if (
    typeof p.appointmentId !== 'string' ||
    typeof p.professionalId !== 'string' ||
    typeof p.patientId !== 'string' ||
    typeof startsAt !== 'string'
  ) {
    throw new Error(`Payload inválido para ${event.type}`);
  }
  return {
    appointmentId: p.appointmentId,
    professionalId: p.professionalId,
    patientId: p.patientId,
    startsAt,
  };
}

/** Base comum: e-mail do paciente + fuso da profissional (uma consulta cada). */
abstract class AppointmentEventConsumer {
  protected constructor(
    protected readonly enqueue: EnqueueNotification,
    protected readonly patients: PatientContactDirectory,
    protected readonly timezones: ProfessionalTimezoneDirectory,
  ) {}

  protected async context(event: DomainEvent): Promise<{
    p: AppointmentEventShape;
    email: string;
    timeZone: string;
  } | null> {
    const p = parse(event);
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return null; // sem contato: nada a enfileirar (idempotente por dedupe)
    const timeZone = (await this.timezones.getTimezone(p.professionalId)) ?? 'UTC';
    return { p, email, timeZone };
  }
}

export class OnAppointmentBooked extends AppointmentEventConsumer {
  static readonly HANDLER_NAME = 'notifications.appointment-confirmed-email';

  constructor(
    enqueue: EnqueueNotification,
    patients: PatientContactDirectory,
    timezones: ProfessionalTimezoneDirectory,
  ) {
    super(enqueue, patients, timezones);
  }

  async handle(event: DomainEvent): Promise<void> {
    const ctx = await this.context(event);
    if (!ctx) return;
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.appointment-confirmed',
      payload: { startsAtLocal: formatLocalDateTime(ctx.p.startsAt, ctx.timeZone) },
      dedupeKey: `apt-confirmed:${ctx.p.appointmentId}`,
    });
  }
}

export class OnAppointmentRescheduled extends AppointmentEventConsumer {
  static readonly HANDLER_NAME = 'notifications.appointment-rescheduled-email';

  constructor(
    enqueue: EnqueueNotification,
    patients: PatientContactDirectory,
    timezones: ProfessionalTimezoneDirectory,
  ) {
    super(enqueue, patients, timezones);
  }

  async handle(event: DomainEvent): Promise<void> {
    const ctx = await this.context(event);
    if (!ctx) return;
    const p = event.payload as AppointmentEventShape & { previousStartsAt?: string };
    // Dedupe por appointment + NOVO horário: cada remarcação notifica uma vez.
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.appointment-rescheduled',
      payload: {
        previousStartsAtLocal: formatLocalDateTime(p.previousStartsAt, ctx.timeZone),
        startsAtLocal: formatLocalDateTime(ctx.p.startsAt, ctx.timeZone),
      },
      dedupeKey: `apt-rescheduled:${ctx.p.appointmentId}:${ctx.p.startsAt}`,
    });
  }
}

export class OnAppointmentCancelled extends AppointmentEventConsumer {
  static readonly HANDLER_NAME = 'notifications.appointment-cancelled-email';

  constructor(
    enqueue: EnqueueNotification,
    patients: PatientContactDirectory,
    timezones: ProfessionalTimezoneDirectory,
  ) {
    super(enqueue, patients, timezones);
  }

  async handle(event: DomainEvent): Promise<void> {
    const ctx = await this.context(event);
    if (!ctx) return;
    const p = event.payload as AppointmentEventShape & { creditOutcome?: string | null };
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.appointment-cancelled',
      payload: {
        startsAtLocal: formatLocalDateTime(ctx.p.startsAt, ctx.timeZone),
        creditOutcome: p.creditOutcome ?? null,
      },
      dedupeKey: `apt-cancelled:${ctx.p.appointmentId}`,
    });
  }
}

export class OnAppointmentAwaitingReschedule extends AppointmentEventConsumer {
  static readonly HANDLER_NAME = 'notifications.appointment-awaiting-email';

  constructor(
    enqueue: EnqueueNotification,
    patients: PatientContactDirectory,
    timezones: ProfessionalTimezoneDirectory,
  ) {
    super(enqueue, patients, timezones);
  }

  async handle(event: DomainEvent): Promise<void> {
    const ctx = await this.context(event);
    if (!ctx) return;
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.appointment-awaiting-reschedule',
      payload: { startsAtLocal: formatLocalDateTime(ctx.p.startsAt, ctx.timeZone) },
      dedupeKey: `apt-awaiting:${ctx.p.appointmentId}`,
    });
  }
}
