/** Portas do módulo `availability` (M08, F3.1). */
import type { AvailabilitySettings, Block, TimeOff, WeeklyRule } from '../domain/availability';

export interface AvailabilityRepository {
  /** PUT atômico: substitui o conjunto inteiro de regras do profissional. */
  replaceRules(
    professionalId: string,
    rules: ReadonlyArray<{ id: string; weekday: number; startMinute: number; endMinute: number }>,
    now: Date,
  ): Promise<WeeklyRule[]>;

  listRules(professionalId: string): Promise<WeeklyRule[]>;

  upsertSettings(
    professionalId: string,
    settings: AvailabilitySettings,
    now: Date,
  ): Promise<AvailabilitySettings>;

  /** Linha armazenada (null = defaults do domínio). */
  findSettings(professionalId: string): Promise<AvailabilitySettings | null>;

  insertTimeOff(
    t: {
      id: string;
      professionalId: string;
      startsOn: string;
      endsOn: string;
      reason: string;
    },
    now: Date,
  ): Promise<TimeOff>;

  listTimeOff(professionalId: string): Promise<TimeOff[]>;

  insertBlock(
    b: { id: string; professionalId: string; startsAt: Date; endsAt: Date; reason: string },
    now: Date,
  ): Promise<Block>;

  /** Bloqueios ativos que tocam o intervalo [from, to) do profissional. */
  listBlocksInRange(professionalId: string, from: Date, to: Date): Promise<Block[]>;

  /** Time-off que toca qualquer data local do intervalo (grade do dia). */
  listTimeOffTouching(professionalId: string, fromDate: string, toDate: string): Promise<TimeOff[]>;
}

/**
 * Porta estrutural (D-07 + grade): agendamentos SCHEDULED no intervalo.
 * Definida AQUI (availability não conhece scheduling — sem dependência cíclica);
 * o composition root conecta o adaptador real na F3.3. Enquanto scheduling não
 * existe, o adaptador default devolve lista vazia.
 */
export interface ScheduledIntervals {
  listScheduled(
    professionalId: string,
    from: Date,
    to: Date,
  ): Promise<Array<{ appointmentId: string; patientId: string; start: Date; end: Date }>>;
}

export const EMPTY_SCHEDULED_INTERVALS: ScheduledIntervals = {
  listScheduled: async () => [],
};

/**
 * Porta estrutural: fuso IANA do profissional (D-14 — profissionais é a fonte).
 */
export interface ProfessionalTimezoneDirectory {
  getTimezone(professionalId: string): Promise<string | null>;
}
