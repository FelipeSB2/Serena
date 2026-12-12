/** Tokens DI do scheduling (padrão: um por use case + consultas + repositório). */
export const SCHEDULING_TOKENS = {
  REPOSITORY: Symbol('SchedulingRepository'),
  BOOK: Symbol('BookAppointment'),
  RESCHEDULE: Symbol('RescheduleAppointment'),
  CANCEL: Symbol('CancelAppointment'),
  RESOLVE: Symbol('ResolveAppointment'),
  AWAITING: Symbol('AwaitReschedule'),
  CORRECT: Symbol('CorrectStatus'),
  AUTO_CLOSE: Symbol('AutoCloseOverdueSessions'),
  PREVIEW: Symbol('PreviewCancellation'),
  QUERIES: Symbol('GetAppointments'),
  IDEMPOTENCY: Symbol('SchedulingIdempotency'),
} as const;
