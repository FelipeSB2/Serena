/** Portas do módulo `scheduling` (M09, F3.3). */
import type {
  Appointment,
  AppointmentHistoryEntry,
  AppointmentStatus,
} from '../domain/appointment';

export interface InsertAppointmentInput {
  id: string;
  professionalId: string;
  patientId: string;
  creditLotId: string;
  startsAt: Date;
  /** startsAt + sessionDurationMin. */
  endsAt: Date;
  /** endsAt + gapMin (fim do blocked_range). */
  blockedEnd: Date;
  gapMin: number;
  sessionDurationMin: number;
  status: AppointmentStatus;
  origin: 'PATIENT' | 'ADMIN';
  createdBy: string;
  now: Date;
}

export interface SchedulingRepository {
  /**
   * INSERT do agendamento — a EXCLUDE (§8.2) devolve 23P01 se o horário já
   * está ocupado; a transação inteira (reserva de crédito inclusa) sofre
   * rollback no chamador (§9.2 passo 3).
   */
  insert(input: InsertAppointmentInput): Promise<void>;

  findById(id: string): Promise<Appointment | null>;

  /**
   * Remarcação §9.3: UPDATE condicional de horário (e opcionalmente de
   * status — rebook do AWAITING_RESCHEDULE). A EXCLUDE valida o NOVO
   * blocked_range; 0 linhas = estado mudou no meio (concorrência). O lote do
   * crédito só é trocado no rebook (reserva nova).
   */
  updateSchedule(
    id: string,
    expectedStatus: AppointmentStatus,
    patch: {
      startsAt: Date;
      endsAt: Date;
      blockedEnd: Date;
      gapMin: number;
      creditLotId?: string;
      newStatus?: AppointmentStatus;
      actor: string;
      now: Date;
    },
  ): Promise<Appointment | null>;

  /**
   * Transição de status condicional (0 linhas = estado não era o esperado).
   * Não mexe em horário nem crédito — quem decide isso é o caso de uso.
   */
  updateStatus(
    id: string,
    from: AppointmentStatus,
    to: AppointmentStatus,
    actor: string,
    now: Date,
  ): Promise<Appointment | null>;

  insertHistory(entry: Omit<AppointmentHistoryEntry, 'id'> & { id: string }): Promise<void>;

  listHistory(appointmentId: string): Promise<AppointmentHistoryEntry[]>;

  /** Agenda da profissional no intervalo [from, to) — /v1/agenda (F3.4). */
  listInRange(professionalId: string, from: Date, to: Date): Promise<Appointment[]>;

  /**
   * Sessões SCHEDULED cujo término passou do corte (F6.1, ADR-0006) —
   * candidatas ao fechamento automático por falta. `cutoff` já embute a carência.
   */
  findOverdueForAutoClose(cutoff: Date, limit: number): Promise<Appointment[]>;

  /** Histórico do paciente no tenant (a partir de /v1/appointments/me). */
  listByPatient(professionalId: string, patientId: string): Promise<Appointment[]>;
}
