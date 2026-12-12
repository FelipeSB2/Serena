import type { Clock, DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type {
  NotificationRepository,
  PatientContactDirectory,
  ProfessionalTimezoneDirectory,
} from './ports';
import { formatLocalDateTime } from './on-appointment-events';

/**
 * F5.1 — lembretes (M11 timers, D-12): criados com `send_at = início − antecedência`
 * no agendamento, cancelados por `dedupe_key` em cancelamento/falta-devolvida e
 * trocados pelo novo horário na remarcação. A infra de envio (claim `send_at <= now`)
 * existe desde a Fase 0 — aqui só nasce quem escreve `send_at` no futuro.
 *
 * D-12: antecedência padrão 24 h (`REMINDER_LEAD_HOURS`, configurável); o paciente
 * pode desativar LEMBRETES (preferences), nunca as transacionais. Agendamento dentro
 * da janela (ex.: sessão em 3 h) não gera lembrete — a confirmação já avisou e um
 * segundo e-mail instantâneo seria ruído.
 */

export const REMINDER_TEMPLATE = 'scheduling.appointment-reminder';

/** Dedupe do lembrete por agendamento + horário (remarcação = outra chave). */
export function reminderDedupeKey(appointmentId: string, startsAt: string): string {
  return `apt-reminder:${appointmentId}:${startsAt}`;
}

/** Prefixo que alcança TODOS os lembretes do agendamento (novo e antigos). */
export function reminderDedupePrefix(appointmentId: string): string {
  return `apt-reminder:${appointmentId}:`;
}

interface AppointmentReminderShape {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
}

export function parseReminderEvent(event: DomainEvent): AppointmentReminderShape {
  const p = event.payload as Partial<AppointmentReminderShape> & { previousStartsAt?: string };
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

/** Núcleo compartilhado: agenda o lembrete do horário dado (ou não agenda — regras D-12). */
async function scheduleReminder(
  deps: {
    repo: NotificationRepository;
    enqueue: EnqueueNotification;
    patients: PatientContactDirectory;
    timezones: ProfessionalTimezoneDirectory;
    clock: Clock;
  },
  p: AppointmentReminderShape,
  leadHours: number,
): Promise<void> {
  const prefs = await deps.repo.getPreferences(p.patientId);
  if (prefs && !prefs.remindersEnabled) return; // D-12: lembretes desativados

  const startsAt = new Date(p.startsAt);
  const sendAt = new Date(startsAt.getTime() - leadHours * 3_600_000);
  const now = deps.clock.now();
  if (sendAt.getTime() <= now.getTime()) return; // dentro da janela: confirmação já avisou

  const email = await deps.patients.getPatientContactEmail(p.patientId);
  if (!email) return; // sem contato: nada a lembrar (idempotente por dedupe)

  const timeZone = (await deps.timezones.getTimezone(p.professionalId)) ?? 'UTC';
  await deps.enqueue.execute({
    recipient: email,
    templateKey: REMINDER_TEMPLATE,
    payload: { startsAtLocal: formatLocalDateTime(p.startsAt, timeZone) },
    dedupeKey: reminderDedupeKey(p.appointmentId, p.startsAt),
    sendAt,
  });
}

/** Consome `AppointmentBooked.v1`: agenda o lembrete da sessão recém-criada. */
export class OnScheduleAppointmentReminder {
  static readonly HANDLER_NAME = 'notifications.appointment-reminder-schedule';

  constructor(
    private readonly repo: NotificationRepository,
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
    private readonly clock: Clock,
    private readonly leadHours: number,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseReminderEvent(event);
    await scheduleReminder(
      {
        repo: this.repo,
        enqueue: this.enqueue,
        patients: this.patients,
        timezones: this.timezones,
        clock: this.clock,
      },
      p,
      this.leadHours,
    );
  }
}

/**
 * Consome `AppointmentRescheduled.v1`: cancela o lembrete do horário antigo e
 * agenda o do novo (o evento carrega ambos — `previousStartsAt` e `startsAt`).
 */
export class OnRescheduleAppointmentReminder {
  static readonly HANDLER_NAME = 'notifications.appointment-reminder-reschedule';

  constructor(
    private readonly repo: NotificationRepository,
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
    private readonly timezones: ProfessionalTimezoneDirectory,
    private readonly clock: Clock,
    private readonly leadHours: number,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseReminderEvent(event);
    await this.repo.cancelPendingByDedupePrefix(reminderDedupePrefix(p.appointmentId));
    await scheduleReminder(
      {
        repo: this.repo,
        enqueue: this.enqueue,
        patients: this.patients,
        timezones: this.timezones,
        clock: this.clock,
      },
      p,
      this.leadHours,
    );
  }
}

/**
 * Consome `AppointmentCancelled.v1` e `AppointmentAwaitingReschedule.v1`: o
 * horário saiu do mapa — o lembrete pendente morre com ele.
 */
export class OnCancelAppointmentReminder {
  static readonly HANDLER_NAME = 'notifications.appointment-reminder-cancel';

  constructor(private readonly repo: NotificationRepository) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = parseReminderEvent(event);
    await this.repo.cancelPendingByDedupePrefix(reminderDedupePrefix(p.appointmentId));
  }
}
