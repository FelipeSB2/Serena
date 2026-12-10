export type { NotificationChannel, OutgoingEmail, RecipientDirectory } from './application/ports';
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
  RECIPIENT_DIRECTORY: Symbol('RecipientDirectory'),
} as const;
