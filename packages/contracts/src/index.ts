/**
 * @serena/contracts — contratos HTTP (espelho em Zod dos controllers da API) e fixtures
 * dos módulos ainda não construídos (Fases 2–6). Fonte única de tipos das SPAs:
 * a UI nunca inventa dado de negócio (plano §15: "contratos mockados via packages/contracts").
 *
 * Regra de ouro (M15/M16): o front não duplica regra de negócio — schemas aqui são
 * para TIPAR e VALIDAR respostas, não para decidir política no cliente.
 */
import { z } from 'zod';

/** Erro problem+json (RFC 9457) que a API devolve em qualquer falha. */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  code: z.string().optional(),
  errors: z.record(z.string(), z.array(z.string())).optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

// ---------------------------------------------------------------------------
// identity (F1.1–F1.3)
// ---------------------------------------------------------------------------

export const registerBodySchema = z.object({
  name: z.string().min(1).max(200),
  email: z.email(),
  password: z.string().min(1).max(200),
});

export const loginBodySchema = z.object({ email: z.email(), password: z.string().min(1) });

export const sessionUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['PATIENT', 'PROFESSIONAL']),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** Login tem TRÊS desfechos possíveis (F1.3/F1.4) — a UI trata a união. */
export const loginResponseSchema = z.union([
  z.object({ user: sessionUserSchema }),
  z.object({ twoFactorRequired: z.literal(true), challengeToken: z.string() }),
  z.object({ passwordChangeRequired: z.literal(true), changeToken: z.string() }),
]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

/** 2FA/challenge e troca inicial devolvem o usuário já autenticado (cookies no header). */
export const sessionGrantedSchema = z.object({ user: sessionUserSchema });

export const meResponseSchema = z.object({
  actor: z.object({ userId: z.string(), role: z.string() }).passthrough(),
  user: sessionUserSchema.extend({
    emailVerifiedAt: z.string().nullable(),
    twoFactorEnabled: z.boolean(),
  }),
});
export type MeResponse = z.infer<typeof meResponseSchema>;
export type MeUser = MeResponse['user'];

export const twoFaSetupResponseSchema = z.object({
  secret: z.string(),
  otpauthUrl: z.string(),
});
export type TwoFaSetup = z.infer<typeof twoFaSetupResponseSchema>;

export const twoFaActivateResponseSchema = z.object({ recoveryCodes: z.array(z.string()) });

// ---------------------------------------------------------------------------
// professionals (F1.4)
// ---------------------------------------------------------------------------

export const professionalSchema = z.object({
  id: z.string(),
  userId: z.string(),
  displayName: z.string(),
  registryCode: z.string().nullable(),
  timezone: z.string(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Professional = z.infer<typeof professionalSchema>;
export const professionalResponseSchema = z.object({ professional: professionalSchema });

// ---------------------------------------------------------------------------
// patients (F1.5) — a view mascara o CPF; o valor em claro nunca chega ao front
// ---------------------------------------------------------------------------

export const patientStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type PatientStatus = z.infer<typeof patientStatusSchema>;

export const patientSchema = z.object({
  id: z.string(),
  professionalId: z.string(),
  userId: z.string().nullable(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  birthDate: z.string().nullable(),
  status: patientStatusSchema,
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  cpfMasked: z.string().nullable(),
  hasCpf: z.boolean(),
});
export type Patient = z.infer<typeof patientSchema>;
export const patientResponseSchema = z.object({ patient: patientSchema });
export const patientListResponseSchema = z.object({
  items: z.array(patientSchema),
  total: z.number().int(),
});

/** Resposta do POST /v1/patients (cria OU reclama cadastro offline — F1.5). */
export const patientCreatedSchema = z.object({
  patientId: z.string(),
  professionalId: z.string(),
  claimed: z.boolean(),
  cpfMasked: z.string().nullable(),
});
export type PatientCreated = z.infer<typeof patientCreatedSchema>;

export const createPatientBodySchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.email(),
  phone: z.string().max(30).optional(),
  cpf: z.string().max(14).optional(),
  birthDate: z.string().optional(), // 'YYYY-MM-DD'
  /** F6.2 (LGPD): aceite dos termos no autocadastro (versões exibidas ao titular). */
  privacyConsent: z
    .object({
      termsVersion: z.number().int().min(1),
      privacyPolicyVersion: z.number().int().min(1),
    })
    .optional(),
});

// ---------------------------------------------------------------------------
// catalog (F1.6)
// ---------------------------------------------------------------------------

export const templateStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type TemplateStatus = z.infer<typeof templateStatusSchema>;

export const packageTemplateSchema = z.object({
  id: z.string(),
  professionalId: z.string(),
  name: z.string(),
  description: z.string(),
  sessions: z.number().int(),
  sessionDurationMin: z.number().int(),
  totalPriceCents: z.number().int(),
  validityDays: z.number().int(),
  status: templateStatusSchema,
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PackageTemplate = z.infer<typeof packageTemplateSchema>;
export const packageListResponseSchema = z.object({ items: z.array(packageTemplateSchema) });

export const createTemplateBodySchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  sessions: z.number().int().min(1),
  sessionDurationMin: z.number().int().min(1),
  totalPriceCents: z.number().int().min(0),
  validityDays: z.number().int().min(1),
});

// ---------------------------------------------------------------------------
// payments (F2.1) — M06 pagamentos com provider manual
// ---------------------------------------------------------------------------

export const paymentStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const paymentSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  reference: z.object({ type: z.string(), id: z.string() }),
  kind: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
  method: z.string(),
  status: paymentStatusSchema,
  instructions: z.string(),
  requestedAt: z.string(),
  confirmedAt: z.string().nullable(),
  rejectedReason: z.string().nullable(),
  refundedAt: z.string().nullable(),
});
export type Payment = z.infer<typeof paymentSchema>;
export const paymentListResponseSchema = z.object({ items: z.array(paymentSchema) });
/** POST :id/confirm|reject|cancel|refund — `changed=false` é o no-op idempotente. */
export const paymentActionResponseSchema = z.object({
  payment: paymentSchema,
  changed: z.boolean(),
});

// ---------------------------------------------------------------------------
// purchases (F2.3) — M05 compra com snapshot de termos
// ---------------------------------------------------------------------------

export const purchaseStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'ACTIVE',
  'EXHAUSTED',
  'EXPIRED',
  'CANCELLED',
  'REJECTED',
  'REFUNDED',
]);
export type PurchaseStatus = z.infer<typeof purchaseStatusSchema>;

export const purchaseTermsSnapshotSchema = z.object({
  templateId: z.string(),
  templateVersion: z.number().int(),
  name: z.string(),
  sessions: z.number().int(),
  sessionDurationMin: z.number().int(),
  totalPriceCents: z.number().int(),
  validityDays: z.number().int(),
  issuedAt: z.string(),
});
export type PurchaseTermsSnapshot = z.infer<typeof purchaseTermsSnapshotSchema>;

export const purchaseSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  templateId: z.string(),
  status: purchaseStatusSchema,
  terms: purchaseTermsSnapshotSchema,
  termsAcceptedAt: z.string(),
  activatedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Purchase = z.infer<typeof purchaseSchema>;
export const purchaseListResponseSchema = z.object({ items: z.array(purchaseSchema) });
/** POST /v1/patients/me/purchases — compra + pagamento nascem juntos (§9.1). */
export const purchaseCreatedSchema = z.object({
  purchase: purchaseSchema,
  payment: z.object({
    id: z.string(),
    amountCents: z.number().int(),
    currency: z.string(),
    instructions: z.string(),
  }),
});
export type PurchaseCreated = z.infer<typeof purchaseCreatedSchema>;

// ---------------------------------------------------------------------------
// credits (F2.2) — M07 lotes e saldo
// ---------------------------------------------------------------------------

export const creditLotSchema = z.object({
  id: z.string(),
  origin: z.enum(['PURCHASE', 'GRACE_RETURN', 'BONUS', 'ADJUSTMENT']),
  purchaseId: z.string().nullable(),
  total: z.number().int(),
  available: z.number().int(),
  expiresAt: z.string().nullable(),
});
export type CreditLot = z.infer<typeof creditLotSchema>;

export const creditBalanceResponseSchema = z.object({
  balance: z.object({
    patientId: z.string(),
    available: z.number().int(),
    reserved: z.number().int(),
    consumed: z.number().int(),
    expired: z.number().int(),
  }),
  lots: z.array(creditLotSchema),
});
export type CreditBalanceResponse = z.infer<typeof creditBalanceResponseSchema>;

// ---------------------------------------------------------------------------
// availability (F3.1) — M08 regras, settings, time-off, bloqueios e grade
// ---------------------------------------------------------------------------

export const weeklyRuleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
  /** 'HH:MM' local da profissional (derivado — conveniência de exibição). */
  start: z.string(),
  end: z.string(),
});
export type WeeklyRuleView = z.infer<typeof weeklyRuleSchema>;
export const availabilityRulesResponseSchema = z.object({ items: z.array(weeklyRuleSchema) });
export const availabilityRulesBodySchema = z.object({
  rules: z
    .array(
      z.object({
        weekday: z.number().int().min(0).max(6),
        startMinute: z.number().int().min(0).max(1439),
        endMinute: z.number().int().min(1).max(1440),
      }),
    )
    .max(70),
});

export const availabilitySettingsSchema = z.object({
  slotStepMin: z.number().int(),
  interSessionGapMin: z.number().int(),
  minLeadHours: z.number().int(),
  maxLeadDays: z.number().int(),
});
export type AvailabilitySettingsView = z.infer<typeof availabilitySettingsSchema>;
export const availabilitySettingsResponseSchema = z.object({
  settings: availabilitySettingsSchema,
});
export const availabilitySettingsBodySchema = availabilitySettingsSchema.partial();

export const timeOffSchema = z.object({
  id: z.string(),
  startsOn: z.string(),
  endsOn: z.string(),
  reason: z.string(),
});
export type TimeOffView = z.infer<typeof timeOffSchema>;
export const timeOffResponseSchema = z.object({ timeOff: timeOffSchema });

export const availabilitySlotSchema = z.object({
  time: z.string(),
  start: z.string(),
  end: z.string(),
  available: z.boolean(),
  reason: z.enum(['FREE', 'PAST', 'MIN_LEAD', 'MAX_LEAD', 'TIME_OFF', 'BLOCKED', 'BUSY']),
});
export type AvailabilitySlot = z.infer<typeof availabilitySlotSchema>;
export const availabilitySlotsResponseSchema = z.object({
  date: z.string(),
  timeZone: z.string(),
  settings: availabilitySettingsSchema,
  slots: z.array(availabilitySlotSchema),
});
export type AvailabilitySlotsResponse = z.infer<typeof availabilitySlotsResponseSchema>;

// ---------------------------------------------------------------------------
// cancellation-policy (F3.2) — M10 política versionada
// ---------------------------------------------------------------------------

export const cancellationPolicySchema = z.object({
  version: z.number().int(),
  windowHours: z.number().int(),
  lateCancelOutcome: z.enum(['RETURN', 'CONSUME']),
  noShowOutcome: z.enum(['RETURN', 'CONSUME']),
  adminCancelOutcome: z.literal('RETURN'),
  rescheduleWindowHours: z.number().int(),
});
export type CancellationPolicyView = z.infer<typeof cancellationPolicySchema>;
export const cancellationPolicyResponseSchema = z.object({
  policy: cancellationPolicySchema,
  isDefault: z.boolean(),
});
export type CancellationPolicyResponse = z.infer<typeof cancellationPolicyResponseSchema>;

// ---------------------------------------------------------------------------
// scheduling (F3.3) — M09 agendamentos
// ---------------------------------------------------------------------------

export const appointmentStatusSchema = z.enum([
  'SCHEDULED',
  'AWAITING_RESCHEDULE',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
]);
export type AppointmentStatusView = z.infer<typeof appointmentStatusSchema>;

export const appointmentViewSchema = z.object({
  appointmentId: z.string(),
  status: appointmentStatusSchema,
  professionalId: z.string(),
  patientId: z.string(),
  creditLotId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  sessionDurationMin: z.number().int(),
  origin: z.enum(['PATIENT', 'ADMIN']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AppointmentView = z.infer<typeof appointmentViewSchema>;

export const appointmentCreatedSchema = z.object({
  appointment: appointmentViewSchema,
  replayed: z.boolean(),
});
export type AppointmentCreated = z.infer<typeof appointmentCreatedSchema>;

export const appointmentListResponseSchema = z.object({
  items: z.array(appointmentViewSchema),
});
export type AppointmentListResponse = z.infer<typeof appointmentListResponseSchema>;

export const appointmentHistoryEntrySchema = z.object({
  transition: z.enum([
    'BOOKED',
    'RESCHEDULED',
    'CANCELLED',
    'COMPLETED',
    'NO_SHOW',
    'AWAITING_RESCHEDULE',
    'CORRECTED',
  ]),
  fromStatus: appointmentStatusSchema.nullable(),
  toStatus: appointmentStatusSchema,
  actor: z.string(),
  reason: z.string().nullable(),
  policyVersion: z.number().int().nullable(),
  creditOutcome: z.enum(['RETURN', 'CONSUME']).nullable(),
  startsAt: z.string(),
  occurredAt: z.string(),
});
export type AppointmentHistoryEntryView = z.infer<typeof appointmentHistoryEntrySchema>;

export const appointmentDetailResponseSchema = z.object({
  appointment: appointmentViewSchema,
  history: z.array(appointmentHistoryEntrySchema),
});
export type AppointmentDetailResponse = z.infer<typeof appointmentDetailResponseSchema>;

export const bookAppointmentBodySchema = z.object({
  startsAt: z.string(),
  durationMin: z.number().int().min(15).max(480),
  patientId: z.string().uuid().optional(),
  overrideReason: z.string().min(3).max(200).optional(),
});
export type BookAppointmentBody = z.infer<typeof bookAppointmentBodySchema>;

export const rescheduleAppointmentBodySchema = z.object({
  startsAt: z.string(),
});
export type RescheduleAppointmentBody = z.infer<typeof rescheduleAppointmentBodySchema>;

export const cancelAppointmentBodySchema = z.object({
  reason: z.string().min(3).max(200).optional(),
});
export type CancelAppointmentBody = z.infer<typeof cancelAppointmentBodySchema>;

export const awaitingRescheduleBodySchema = z.object({
  reason: z.string().min(3).max(200),
});
export type AwaitingRescheduleBody = z.infer<typeof awaitingRescheduleBodySchema>;

export const correctStatusBodySchema = z.object({
  toStatus: z.enum(['COMPLETED', 'NO_SHOW', 'CANCELLED']),
  reason: z.string().min(3).max(200),
});
export type CorrectStatusBody = z.infer<typeof correctStatusBodySchema>;

export const cancellationPreviewResponseSchema = z.object({
  permitted: z.boolean(),
  creditOutcome: z.enum(['RETURN', 'CONSUME']).nullable(),
  reasonCode: z.string(),
  policyVersion: z.number().int(),
  leadMs: z.number(),
  startsAt: z.string(),
  status: z.string(),
});
export type CancellationPreviewResponse = z.infer<typeof cancellationPreviewResponseSchema>;

// ---------------------------------------------------------------------------
// Fixtures — módulos das Fases 2–6 (dados de demonstração, SEMPRE sinalizados)
// ---------------------------------------------------------------------------

export const appointmentKindSchema = z.enum(['individual', 'couple']);
export type AppointmentKind = z.infer<typeof appointmentKindSchema>;

export interface AgendaAppointment {
  id: string;
  patientName: string;
  kind: AppointmentKind;
  startsAt: string; // ISO
  durationMin: number;
  tone: 'green' | 'blue';
  locked: boolean;
}

export interface TimeSlot {
  time: string; // 'HH:MM'
  available: boolean;
}

export interface BalanceSnapshot {
  packageId: string;
  packageName: string;
  sessionsLeft: number;
  sessionsTotal: number;
  validUntil: string; // 'YYYY-MM-DD'
}

export interface HistoryEntry {
  id: string;
  date: string; // 'DD/MM/YYYY'
  time: string; // 'HH:MM'
  professionalName: string;
  status: 'Realizado' | 'Cancelado' | 'Remarcado';
}

export interface NotificationItem {
  id: string;
  icon: 'calendar' | 'card' | 'bell' | 'alert';
  tone: 'purple' | 'green' | 'teal' | 'orange';
  title: string;
  detail: string;
  when: string;
}

// ---------------------------------------------------------------------------
// F4.1 — audit (M12): trilha imutável de ações administrativas.
// ---------------------------------------------------------------------------

export const auditEntrySchema = z.object({
  id: z.string(),
  occurredAt: z.string(),
  actorKind: z.enum(['professional', 'patient', 'system']),
  actorId: z.string().nullable(),
  role: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  reason: z.string().nullable(),
  source: z.enum(['use-case', 'job']),
});
export type AuditEntryView = z.infer<typeof auditEntrySchema>;

export const auditListResponseSchema = z.object({
  items: z.array(auditEntrySchema),
  nextBefore: z.string().nullable(),
});
export type AuditListResponse = z.infer<typeof auditListResponseSchema>;

export const auditChainResponseSchema = z.object({
  ok: z.boolean(),
  checked: z.number().int(),
  brokenAt: z.string().nullable(),
  brokenWhy: z.string().nullable(),
});
export type AuditChainResponse = z.infer<typeof auditChainResponseSchema>;

// ---------------------------------------------------------------------------
// F5.1 — notifications (M11): preferências do paciente (D-12 — só lembretes
// são desativáveis; transacionais nunca).
// ---------------------------------------------------------------------------

export const notificationPreferencesResponseSchema = z.object({
  preferences: z.object({
    patientId: z.string(),
    remindersEnabled: z.boolean(),
  }),
});
export type NotificationPreferencesResponse = z.infer<typeof notificationPreferencesResponseSchema>;

export const notificationPreferencesBodySchema = z.object({
  remindersEnabled: z.boolean(),
});
export type NotificationPreferencesBody = z.infer<typeof notificationPreferencesBodySchema>;

// ---------------------------------------------------------------------------
// F4.2 — dashboard (M13): indicadores, próximos, pendências e relatórios.
// ---------------------------------------------------------------------------

export const upcomingAppointmentSchema = z.object({
  appointmentId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  patientName: z.string(),
  status: z.string(),
});
export type UpcomingAppointmentView = z.infer<typeof upcomingAppointmentSchema>;

export const overdueSessionSchema = z.object({
  appointmentId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  patientName: z.string(),
});
export type OverdueSessionView = z.infer<typeof overdueSessionSchema>;

export const dashboardSummarySchema = z.object({
  appointmentsToday: z.number().int(),
  appointmentsNext7Days: z.number().int(),
  activePatients: z.number().int(),
  purchasesPendingPayment: z.number().int(),
  activePackages: z.number().int(),
  expiringPackages: z.number().int(),
  walletCredits: z.number().int(),
  overdueSessionsCount: z.number().int(),
});
export type DashboardSummaryView = z.infer<typeof dashboardSummarySchema>;

export const dashboardResponseSchema = z.object({
  summary: dashboardSummarySchema,
  upcoming: z.array(upcomingAppointmentSchema),
  overdue: z.array(overdueSessionSchema),
});
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;

export const appointmentReportRowSchema = z.object({
  appointmentId: z.string(),
  date: z.string(),
  status: z.string(),
  origin: z.string(),
  patientId: z.string(),
  patientName: z.string(),
});
export type AppointmentReportRowView = z.infer<typeof appointmentReportRowSchema>;

export const financialReportRowSchema = z.object({
  paymentId: z.string(),
  confirmedAt: z.string(),
  patientName: z.string(),
  packageName: z.string(),
  amountCents: z.number().int(),
});
export type FinancialReportRowView = z.infer<typeof financialReportRowSchema>;

export const appointmentReportListSchema = z.array(appointmentReportRowSchema);
export type AppointmentReportList = z.infer<typeof appointmentReportListSchema>;

export const financialReportListSchema = z.array(financialReportRowSchema);
export type FinancialReportList = z.infer<typeof financialReportListSchema>;

export { apiFetch, ApiError } from './client';
export type { ApiFetchOptions } from './client';
export * from './format';
export * from './fixtures';

// ---------------------------------------------------------------------------
// F6.2 — privacy (M14): consentimentos e direitos do titular (LGPD §13.2).
// ---------------------------------------------------------------------------

export const privacyDocumentsResponseSchema = z.object({
  documents: z.object({
    termsVersion: z.number().int(),
    privacyPolicyVersion: z.number().int(),
  }),
});
export type PrivacyDocumentsResponse = z.infer<typeof privacyDocumentsResponseSchema>;

export const privacyConsentListResponseSchema = z.object({
  consents: z
    .array(
      z.object({
        document: z.enum(['terms-of-use', 'privacy-policy']),
        version: z.number().int(),
        origin: z.enum(['SELF_SIGNUP', 'INVITE', 'ADMIN']),
        acceptedAt: z.string(),
      }),
    )
    .max(50),
});
export type PrivacyConsentListResponse = z.infer<typeof privacyConsentListResponseSchema>;

export const privacyConsentBodySchema = z.object({
  patientId: z.string().uuid(),
  document: z.enum(['terms-of-use', 'privacy-policy']),
  version: z.number().int().min(1),
  origin: z.enum(['ADMIN', 'INVITE']).default('ADMIN'),
});
export type PrivacyConsentBody = z.infer<typeof privacyConsentBodySchema>;

export const privacyRequestBodySchema = z.object({
  patientId: z.string().uuid(),
  kind: z.enum(['EXPORT', 'ANONYMIZE']),
});
export type PrivacyRequestBody = z.infer<typeof privacyRequestBodySchema>;

export const privacyRequestListResponseSchema = z.object({
  requests: z
    .array(
      z.object({
        requestId: z.string().uuid(),
        patientId: z.string().uuid(),
        kind: z.enum(['EXPORT', 'ANONYMIZE']),
        status: z.enum(['PENDING', 'COMPLETED', 'FAILED']),
        requestedBy: z.string(),
        requestedAt: z.string(),
        completedAt: z.string().nullable(),
      }),
    )
    .max(100),
});
export type PrivacyRequestListResponse = z.infer<typeof privacyRequestListResponseSchema>;

export const privacyRequestDetailResponseSchema = z.object({
  request: z.object({
    requestId: z.string().uuid(),
    patientId: z.string().uuid(),
    kind: z.enum(['EXPORT', 'ANONYMIZE']),
    status: z.enum(['PENDING', 'COMPLETED', 'FAILED']),
    requestedBy: z.string(),
    requestedAt: z.string(),
    completedAt: z.string().nullable(),
  }),
  /** Resultado integral (seções do EXPORT / relatos de providers do ANONYMIZE). */
  result: z.unknown(),
});
export type PrivacyRequestDetailResponse = z.infer<typeof privacyRequestDetailResponseSchema>;

/** Resultado do POST (execução síncrona): status COMPLETED + resultado. */
export const privacyRequestCreatedResponseSchema = z.object({
  requestId: z.string().uuid(),
  status: z.literal('COMPLETED'),
  result: z.unknown(),
});
export type PrivacyRequestCreatedResponse = z.infer<typeof privacyRequestCreatedResponseSchema>;

/** F6.2: resposta do registro manual de consentimento. */
export const privacyConsentCreatedResponseSchema = z.object({
  consentId: z.string().uuid(),
});
export type PrivacyConsentCreatedResponse = z.infer<typeof privacyConsentCreatedResponseSchema>;
