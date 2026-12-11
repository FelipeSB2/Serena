/**
 * ÚNICO ponto importável do availability pelos outros módulos e pelo composition root (P4).
 * M08 (F3.1): regras semanais, time-off, bloqueios, settings e gerador de slots.
 * Plano: docs/plans/2026-12-11-fase3-agendamento.md
 */
export {
  DEFAULT_AVAILABILITY_SETTINGS,
  SETTINGS_BOUNDS,
  generateSlots,
  isWithinAvailability,
  minutesToHHMM,
  resolveSettings,
  validateWeeklyRules,
  zonedDateParts,
  zonedWallTimeToUtc,
  minutesOfDayInZone,
  intervalsOverlap,
} from './domain/availability';
export type {
  AvailabilitySettings,
  Block,
  GenerateSlotsInput,
  Interval,
  SlotCandidate,
  SlotUnavailabilityReason,
  TimeOff,
  WeeklyRule,
} from './domain/availability';
export { AVAILABILITY_CHANGED } from './application/put-rules';
export type { AvailabilityChangedPayload } from './application/put-rules';
export { AVAILABILITY_SETTINGS_CHANGED } from './application/put-settings';
export { TIME_OFF_CREATED } from './application/create-time-off';
export { BLOCK_CREATED } from './application/create-block';
export type { BlockConflict } from './application/create-block';
export { PutRules } from './application/put-rules';
export { PutSettings } from './application/put-settings';
export { CreateTimeOff } from './application/create-time-off';
export { CreateBlock } from './application/create-block';
export { GetSlots } from './application/get-slots';
export type {
  AvailabilityRepository,
  ProfessionalTimezoneDirectory,
  ScheduledIntervals,
} from './application/ports';
export { EMPTY_SCHEDULED_INTERVALS } from './application/ports';
export { AVAILABILITY_TOKENS } from './interface/tokens';
export type { AvailabilityModuleOptions } from './availability.module';
export { AvailabilityModule } from './availability.module';
export { PgAvailabilityRepository } from './infrastructure/pg-availability-repository';
