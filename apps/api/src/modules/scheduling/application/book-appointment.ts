import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import {
  ConflictError,
  NotFoundError,
  RuleViolationError,
  ValidationError,
} from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type {
  AvailabilityRepository,
  ProfessionalTimezoneDirectory,
} from '../../availability/public-api';
import { DEFAULT_AVAILABILITY_SETTINGS, isWithinAvailability } from '../../availability/public-api';
import type { ReserveCredits } from '../../credits/public-api';
import type { Appointment } from '../domain/appointment';
import { patientActor } from '../domain/appointment';
import { professionalActorFor } from './actors';
import type { SchedulingRepository } from './ports';

export const APPOINTMENT_BOOKED = 'AppointmentBooked.v1';
export const PATIENT_OUT_OF_CREDITS = 'PatientOutOfCredits.v1';

export interface AppointmentBookedPayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  startsAt: string;
  endsAt: string;
  creditLotId: string;
  origin: 'PATIENT' | 'ADMIN';
}

/** F5.2 (spec §10 "paciente sem créditos"): o paciente tentou agendar e não tinha saldo. */
export interface PatientOutOfCreditsPayload {
  professionalId: string;
  patientId: string;
  /** Instante da tentativa (data do dedupe diário no lado das notificações). */
  at: string;
}

/** Códigos de erro estáveis (spec §10) — o front traduz, nunca o texto. */
export function assertBookableSlot(
  startsAt: Date,
  durationMin: number,
  now: Date,
): { startsAt: Date; endsAt: Date } {
  if (!Number.isInteger(durationMin) || durationMin < 15 || durationMin > 480) {
    throw new ValidationError('INVALID_DURATION', 'Duração deve ser entre 15 e 480 minutos.');
  }
  if (Number.isNaN(startsAt.getTime())) {
    throw new ValidationError('INVALID_STARTS_AT', 'Horário de início inválido.');
  }
  if (startsAt.getTime() <= now.getTime()) {
    throw new RuleViolationError('SLOT_IN_PAST', 'Não é possível agendar no passado.');
  }
  return { startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) };
}

/**
 * M09 (F3.3) — agendamento atômico (§9.2). Regras PURAS primeiro (passado,
 * antecedência, paciente ativo, disponibilidade — passo 1, fora da transação);
 * depois UMA transação: `credits.reserve` → INSERT (EXCLUDE) → histórico →
 * outbox `AppointmentBooked.v1` → COMMIT. `23P01` (horário ocupado) ⇒ rollback
 * TOTAL (o crédito volta junto) ⇒ 409 SLOT_TAKEN.
 *
 * D-05 (override da profissional): ignora antecedência/grade COM motivo
 * explícito, mas NUNCA conflito (a EXCLUDE segue valendo) nem falta de crédito.
 */
export class BookAppointment {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
    private readonly availability: AvailabilityRepository,
    private readonly timezoneDirectory: ProfessionalTimezoneDirectory,
    private readonly reserve: ReserveCredits,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    /** Ator autenticado (guard já garantiu papel e tenant). */
    actor: { userId: string; role: 'PATIENT' | 'PROFESSIONAL'; professionalId?: string };
    startsAt: Date;
    durationMin: number;
    /** Agendamento pela profissional em nome do paciente (origin ADMIN). */
    patientId?: string;
    /** D-05: override explícito da profissional — exige motivo. */
    overrideReason?: string;
  }): Promise<{ appointment: Appointment }> {
    const now = this.clock.now();

    // --- Passo 1 (fora da transação): regras puras + paciente ativo ---
    let patientId: string;
    let professionalId: string;
    let actorLabel: string;
    let origin: 'PATIENT' | 'ADMIN';

    if (input.actor.role === 'PATIENT') {
      const patient = await this.patients.findLatestByUser(input.actor.userId);
      if (!patient) {
        throw new NotFoundError(
          'PATIENT_PROFILE_NOT_FOUND',
          'Cadastro de paciente não encontrado.',
        );
      }
      if (patient.status !== 'ACTIVE') {
        throw new RuleViolationError('PATIENT_INACTIVE', 'Paciente inativo não pode agendar.');
      }
      patientId = patient.id;
      professionalId = patient.professionalId;
      actorLabel = patientActor(patient.id);
      origin = 'PATIENT';
    } else {
      if (!input.actor.professionalId) {
        throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
      }
      if (!input.patientId) {
        throw new ValidationError(
          'INVALID_PATIENT',
          'patientId é obrigatório no agendamento pela profissional.',
        );
      }
      const patient = await this.patients.findById(input.patientId);
      if (!patient || patient.professionalId !== input.actor.professionalId) {
        throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado neste consultório.');
      }
      if (patient.status !== 'ACTIVE') {
        throw new RuleViolationError('PATIENT_INACTIVE', 'Paciente inativo não pode agendar.');
      }
      patientId = patient.id;
      professionalId = input.actor.professionalId;
      actorLabel = professionalActorFor(input.actor.professionalId);
      origin = 'ADMIN';
    }

    const slot = assertBookableSlot(input.startsAt, input.durationMin, now);
    const override = Boolean(input.overrideReason && input.overrideReason.trim().length >= 3);

    // Disponibilidade (grade) — D-05: a profissional pode ignorar COM motivo.
    const timeZone = (await this.timezoneDirectory.getTimezone(professionalId)) ?? 'UTC';
    const settingsRow = await this.availability.findSettings(professionalId);
    const settings = settingsRow ?? DEFAULT_AVAILABILITY_SETTINGS;
    if (!override) {
      const [rules, blocks] = await Promise.all([
        this.availability.listRules(professionalId),
        this.availability.listBlocksInRange(
          professionalId,
          slot.startsAt,
          new Date(slot.startsAt.getTime() + 86_400_000),
        ),
      ]);
      // Time-off do DIA LOCAL do início (no fuso da profissional).
      const localDate = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(slot.startsAt);
      const timeOff = await this.availability.listTimeOffTouching(
        professionalId,
        localDate,
        localDate,
      );
      const within = isWithinAvailability({
        start: slot.startsAt,
        durationMin: input.durationMin,
        gapMin: settings.interSessionGapMin,
        timeZone,
        rules,
        timeOff,
        blocks,
      });
      if (!within) {
        throw new RuleViolationError(
          'OUTSIDE_AVAILABILITY',
          'O horário está fora da grade de disponibilidade da profissional.',
        );
      }
      const leadMs = slot.startsAt.getTime() - now.getTime();
      if (leadMs < settings.minLeadHours * 3_600_000) {
        throw new RuleViolationError(
          'OUTSIDE_LEAD_WINDOW',
          `Antecedência mínima de ${settings.minLeadHours} h não atingida.`,
        );
      }
      if (leadMs > settings.maxLeadDays * 86_400_000) {
        throw new RuleViolationError(
          'BEYOND_MAX_LEAD',
          `Não é possível agendar além de ${settings.maxLeadDays} dias.`,
        );
      }
    }

    const gapMin = settings.interSessionGapMin;
    const blockedEnd = new Date(slot.endsAt.getTime() + gapMin * 60_000);
    const appointmentId = this.ids.next();

    // --- Passos 2–4: UMA transação (reserve → INSERT → history → outbox) ---
    try {
      const created = await this.txm.run(async () => {
        const { lotId } = await this.reserve.execute({
          professionalId,
          patientId,
          appointmentId,
          actor: actorLabel,
          reason:
            override && input.overrideReason
              ? `Agendamento manual — ${input.overrideReason.trim()}`
              : 'Agendamento de sessão',
        });
        await this.repo.insert({
          id: appointmentId,
          professionalId,
          patientId,
          creditLotId: lotId,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          blockedEnd,
          gapMin,
          sessionDurationMin: input.durationMin,
          status: 'SCHEDULED',
          origin,
          createdBy: actorLabel,
          now,
        });
        await this.repo.insertHistory({
          id: this.ids.next(),
          appointmentId,
          transition: 'BOOKED',
          fromStatus: null,
          toStatus: 'SCHEDULED',
          actor: actorLabel,
          reason: override && input.overrideReason ? input.overrideReason.trim() : null,
          policyVersion: null,
          creditOutcome: null,
          startsAt: slot.startsAt,
          occurredAt: now,
        });
        await this.publisher.publish([
          this.events.create(
            APPOINTMENT_BOOKED,
            {
              appointmentId,
              professionalId,
              patientId,
              startsAt: slot.startsAt.toISOString(),
              endsAt: slot.endsAt.toISOString(),
              creditLotId: lotId,
              origin,
            } satisfies AppointmentBookedPayload,
            { tenantId: professionalId },
          ),
        ]);
        const appointment = await this.repo.findById(appointmentId);
        if (!appointment) throw new RuleViolationError('BOOK_FAILED', 'Agendamento não persistiu.');
        return appointment;
      });
      return { appointment: created };
    } catch (error) {
      // 23P01 = exclusion_violation (§9.2 passo 3): rollback total já ocorreu
      // — o crédito reservado voltou junto. O cliente escolhe outro horário.
      if (isExclusionViolation(error)) {
        throw new ConflictError(
          'SLOT_TAKEN',
          'Este horário acabou de ser ocupado — escolha outro.',
        );
      }
      // F5.2: tentativa do PACIENTE sem saldo vira aviso operacional à
      // profissional (spec §10 "paciente sem créditos") — evento em tx PRÓPRIA
      // (`independent`): a do agendamento — e a da idempotência do controller —
      // rolou back; o aviso precisa SOBREVIVER a esse rollback. Best-effort:
      // se o aviso falhar, o erro original do agendamento segue intacto.
      if (isNoCredits(error) && origin === 'PATIENT') {
        try {
          await this.txm.run(
            () =>
              this.publisher.publish([
                this.events.create(
                  PATIENT_OUT_OF_CREDITS,
                  {
                    professionalId,
                    patientId,
                    at: now.toISOString(),
                  } satisfies PatientOutOfCreditsPayload,
                  { tenantId: professionalId },
                ),
              ]),
            { independent: true, tenantId: professionalId },
          );
        } catch {
          // aviso é rede de segurança — nunca mascara a falha do agendamento
        }
      }
      throw error;
    }
  }
}

/** NO_CREDITS do reserve (regra de domínio, código estável). */
export function isNoCredits(error: unknown): boolean {
  return error instanceof RuleViolationError && error.code === 'NO_CREDITS';
}

/** PG 23P01 (exclusion_violation) direto ou aninhado em AggregateError. */
export function isExclusionViolation(error: unknown): boolean {
  const code = (e: unknown): string | undefined =>
    typeof e === 'object' && e !== null && 'code' in e
      ? String((e as { code: unknown }).code)
      : undefined;
  if (code(error) === '23P01') return true;
  return (
    typeof AggregateError !== 'undefined' &&
    error instanceof AggregateError &&
    error.errors.some((e) => code(e) === '23P01')
  );
}
