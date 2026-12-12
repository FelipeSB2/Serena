import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type {
  PatientContactDirectory,
  PatientNameDirectory,
  ProfessionalContactDirectory,
  ProfessionalTimezoneDirectory,
} from './ports';
import { formatLocalDateTime } from './on-appointment-events';

/**
 * F5.2 — lado PROFISSIONAL do mapa da spec §10: novo agendamento, cancelamento,
 * remarcação, paciente sem créditos; e lado PACIENTE do saldo reduzido
 * (fechamento realizado/falta). Nomes declarados AQUI (ADR-0005 §7):
 * notifications não importa scheduling — só consome eventos.
 *
 * Conteúdo neutro (§12): nome do paciente aparece SÓ nos e-mails da
 * profissional (identificação administrativa); horários no fuso dela (D-14).
 */

interface AppointmentShape {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
}

function parseAppointment(event: DomainEvent): AppointmentShape {
  const p = event.payload as Partial<AppointmentShape> & { previousStartsAt?: string };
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

/** Contexto comum: e-mail da profissional, nome do paciente e fuso (D-14). */
async function professionalContext(
  deps: {
    professionals: ProfessionalContactDirectory;
    names: PatientNameDirectory;
    timezones: ProfessionalTimezoneDirectory;
  },
  p: { professionalId: string; patientId: string; startsAt: string },
): Promise<{
  email: string;
  patientName: string;
  startsAtLocal: string;
} | null> {
  const email = await deps.professionals.getProfessionalContactEmail(p.professionalId);
  if (!email) return null;
  const patientName = (await deps.names.getPatientName(p.patientId)) ?? '—';
  const timeZone = (await deps.timezones.getTimezone(p.professionalId)) ?? 'UTC';
  return { email, patientName, startsAtLocal: formatLocalDateTime(p.startsAt, timeZone) };
}

export class OnProfessionalAppointmentBooked {
  static readonly HANDLER_NAME = 'notifications.professional.appointment-booked-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseAppointment(event);
    const ctx = await professionalContext(
      { professionals: this.professionals, names: this.names, timezones: this.timezones },
      p,
    );
    if (!ctx) return;
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.professional.appointment-booked',
      payload: { patientName: ctx.patientName, startsAtLocal: ctx.startsAtLocal },
      dedupeKey: `apt-prof-booked:${p.appointmentId}`,
    });
  }
}

export class OnProfessionalAppointmentCancelled {
  static readonly HANDLER_NAME = 'notifications.professional.appointment-cancelled-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseAppointment(event);
    const ctx = await professionalContext(
      { professionals: this.professionals, names: this.names, timezones: this.timezones },
      p,
    );
    if (!ctx) return;
    const outcome = event.payload as { creditOutcome?: string | null };
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.professional.appointment-cancelled',
      payload: {
        patientName: ctx.patientName,
        startsAtLocal: ctx.startsAtLocal,
        creditOutcome: outcome.creditOutcome ?? null,
      },
      dedupeKey: `apt-prof-cancelled:${p.appointmentId}`,
    });
  }
}

export class OnProfessionalAppointmentRescheduled {
  static readonly HANDLER_NAME = 'notifications.professional.appointment-rescheduled-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseAppointment(event);
    const ctx = await professionalContext(
      { professionals: this.professionals, names: this.names, timezones: this.timezones },
      p,
    );
    if (!ctx) return;
    const previous = event.payload as { previousStartsAt?: string };
    const timeZone = (await this.timezones.getTimezone(p.professionalId)) ?? 'UTC';
    await this.enqueue.execute({
      recipient: ctx.email,
      templateKey: 'scheduling.professional.appointment-rescheduled',
      payload: {
        patientName: ctx.patientName,
        previousStartsAtLocal: formatLocalDateTime(previous.previousStartsAt, timeZone),
        startsAtLocal: ctx.startsAtLocal,
      },
      dedupeKey: `apt-prof-rescheduled:${p.appointmentId}:${p.startsAt}`,
    });
  }
}

/**
 * Saldo reduzido (spec §10): `AppointmentCompleted.v1` / `AppointmentNoShow.v1`
 * → e-mail NEUTRO ao paciente com o desfecho do crédito.
 */
export class OnAppointmentOutcome {
  static readonly HANDLER_NAME = 'notifications.appointment-outcome-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as Partial<AppointmentShape> & {
      creditOutcome?: 'RETURN' | 'CONSUME';
    };
    if (
      typeof p.appointmentId !== 'string' ||
      typeof p.professionalId !== 'string' ||
      typeof p.patientId !== 'string' ||
      typeof p.startsAt !== 'string' ||
      !p.creditOutcome
    ) {
      throw new Error(`Payload inválido para ${event.type}`);
    }
    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return;
    const timeZone = (await this.timezones.getTimezone(p.professionalId)) ?? 'UTC';
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'scheduling.appointment-outcome',
      payload: {
        outcome: event.type === 'AppointmentNoShow.v1' ? 'NO_SHOW' : 'COMPLETED',
        startsAtLocal: formatLocalDateTime(p.startsAt, timeZone),
        creditOutcome: p.creditOutcome,
      },
      dedupeKey: `apt-outcome:${p.appointmentId}`,
    });
  }
}

/**
 * Paciente sem créditos (spec §10): tentativa de agendamento frustrada por
 * saldo → aviso à profissional. Dedupe DIÁRIO por paciente (máx. 1 e-mail/dia).
 */
export class OnPatientOutOfCredits {
  static readonly HANDLER_NAME = 'notifications.professional.patient-out-of-credits-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly professionals: ProfessionalContactDirectory,
    private readonly names: PatientNameDirectory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as Partial<{ professionalId: string; patientId: string; at: string }>;
    if (typeof p.professionalId !== 'string' || typeof p.patientId !== 'string') {
      throw new Error(`Payload inválido para ${event.type}`);
    }
    const email = await this.professionals.getProfessionalContactEmail(p.professionalId);
    if (!email) return;
    const patientName = (await this.names.getPatientName(p.patientId)) ?? '—';
    // Dia (UTC) do EVENTO — determinístico em reentrega: o dedupe é o mesmo.
    const day = (p.at ?? event.occurredAt.toISOString()).slice(0, 10);
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'scheduling.professional.patient-out-of-credits',
      payload: { patientName },
      dedupeKey: `out-of-credits:${p.patientId}:${day}`,
    });
  }
}
