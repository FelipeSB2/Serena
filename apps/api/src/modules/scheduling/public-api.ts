/**
 * ÚNICO ponto importável do scheduling pelos outros módulos e pelo composition
 * root (P4). M09 (F3.3): agendamento atômico, remarcação, cancelamento por
 * política e correção administrativa.
 * Plano: docs/plans/2026-12-11-fase3-agendamento.md
 */
export {
  APPOINTMENT_STATUSES,
  BOOKING_TRANSITIONS,
  canTransition,
  assertTransition,
  isLive,
  patientActor,
} from './domain/appointment';
export type {
  Appointment,
  AppointmentHistoryEntry,
  AppointmentOrigin,
  AppointmentStatus,
} from './domain/appointment';
export {
  APPOINTMENT_BOOKED,
  PATIENT_OUT_OF_CREDITS,
  assertBookableSlot,
  isExclusionViolation,
  isNoCredits,
} from './application/book-appointment';
export type {
  AppointmentBookedPayload,
  PatientOutOfCreditsPayload,
} from './application/book-appointment';
export {
  APPOINTMENT_RESCHEDULED,
  RescheduleAppointment,
} from './application/reschedule-appointment';
export type { AppointmentRescheduledPayload } from './application/reschedule-appointment';
export { APPOINTMENT_CANCELLED, CancelAppointment } from './application/cancel-appointment';
export type { AppointmentCancelledPayload } from './application/cancel-appointment';
export {
  APPOINTMENT_COMPLETED,
  APPOINTMENT_NO_SHOW,
  ResolveAppointment,
} from './application/resolve-appointment';
export type { AppointmentOutcomePayload } from './application/resolve-appointment';
export {
  APPOINTMENT_AWAITING_RESCHEDULE,
  AwaitReschedule,
} from './application/awaiting-reschedule';
export type { AppointmentAwaitingReschedulePayload } from './application/awaiting-reschedule';
export {
  APPOINTMENT_CORRECTED,
  CORRECTABLE_STATUSES,
  CorrectStatus,
} from './application/correct-status';
export type { AppointmentCorrectedPayload } from './application/correct-status';
export { AUTO_CLOSE_ACTOR, AutoCloseOverdueSessions } from './application/auto-close-overdue';
export type { AutoCloseResult } from './application/auto-close-overdue';
export { PreviewCancellation } from './application/preview-cancellation';
export { GetAppointments } from './application/get-appointments';
export type { InsertAppointmentInput, SchedulingRepository } from './application/ports';
export { SCHEDULING_TOKENS } from './interface/tokens';
export type { SchedulingModuleOptions } from './scheduling.module';
export { SchedulingModule } from './scheduling.module';
export { PgSchedulingRepository } from './infrastructure/pg-scheduling-repository';
