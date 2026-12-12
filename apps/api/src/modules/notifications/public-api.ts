export type {
  NotificationChannel,
  OutgoingEmail,
  RecipientDirectory,
  PatientContactDirectory,
  ProfessionalTimezoneDirectory,
} from './application/ports';
export { EnqueueNotification } from './application/enqueue-notification';
export type { EnqueueNotificationInput } from './application/enqueue-notification';
export {
  OnPasswordResetRequested,
  PASSWORD_RESET_REQUESTED_EVENT,
} from './application/on-password-reset-requested';
export {
  OnEmailVerificationRequested,
  EMAIL_VERIFICATION_REQUESTED_EVENT,
} from './application/on-email-verification-requested';
export { OnPurchaseRequested, PURCHASE_REQUESTED_EVENT } from './application/on-purchase-requested';
export { OnPurchaseActivated, PURCHASE_ACTIVATED_EVENT } from './application/on-purchase-activated';
export {
  OnPurchasePendingExpiryWarning,
  PURCHASE_PENDING_EXPIRY_WARNING_EVENT,
} from './application/on-purchase-pending-expiry-warning';
export { OnPurchaseExpired, PURCHASE_EXPIRED_EVENT } from './application/on-purchase-expired';
export { OnPatientRegistered, PATIENT_REGISTERED_EVENT } from './application/on-patient-registered';
export {
  APPOINTMENT_AWAITING_EVENT,
  APPOINTMENT_BOOKED_EVENT,
  APPOINTMENT_CANCELLED_EVENT,
  APPOINTMENT_RESCHEDULED_EVENT,
  OnAppointmentAwaitingReschedule,
  OnAppointmentBooked,
  OnAppointmentCancelled,
  OnAppointmentRescheduled,
  formatLocalDateTime,
} from './application/on-appointment-events';
export {
  OnCancelAppointmentReminder,
  OnRescheduleAppointmentReminder,
  OnScheduleAppointmentReminder,
  parseReminderEvent,
  reminderDedupeKey,
  reminderDedupePrefix,
} from './application/on-appointment-reminder';
export {
  OnAppointmentOutcome,
  OnPatientOutOfCredits,
  OnProfessionalAppointmentBooked,
  OnProfessionalAppointmentCancelled,
  OnProfessionalAppointmentRescheduled,
} from './application/on-appointment-professional';
export {
  OnPackageNearExpiry,
  OnProfessionalPurchaseActivated,
  OnProfessionalPurchaseRequested,
} from './application/on-purchase-professional';
export {
  GetNotificationPreferences,
  UpdateNotificationPreferences,
} from './application/notification-preferences';
export type {
  NotificationPreferences,
  PatientNameDirectory,
  ProfessionalContactDirectory,
} from './application/ports';
export { SendDueNotifications } from './application/send-due-notifications';
export type { SendDueOptions } from './application/send-due-notifications';
export { PgNotificationRepository } from './infrastructure/pg-notification-repository';
export {
  ConsoleEmailChannel,
  InMemoryEmailChannel,
  maskEmail,
} from './infrastructure/email-channels';
export const NOTIFICATION_TOKENS = {
  CHANNEL: Symbol('NotificationChannel'),
  ENQUEUE: Symbol('EnqueueNotification'),
  SEND_DUE: Symbol('SendDueNotifications'),
  REPOSITORY: Symbol('NotificationRepository'),
  RECIPIENT_DIRECTORY: Symbol('RecipientDirectory'),
  PATIENT_DIRECTORY: Symbol('PatientContactDirectory'),
  PROFESSIONAL_DIRECTORY: Symbol('ProfessionalTimezoneDirectory'),
  PROFESSIONAL_CONTACT: Symbol('ProfessionalContactDirectory'),
  PATIENT_NAME: Symbol('PatientNameDirectory'),
  GET_PREFERENCES: Symbol('GetNotificationPreferences'),
  UPDATE_PREFERENCES: Symbol('UpdateNotificationPreferences'),
} as const;
