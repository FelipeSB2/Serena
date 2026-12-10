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

export interface ReportSnapshot {
  period: string;
  appointments: number;
  activePatients: number;
  revenueCents: number;
  series: { month: string; count: number }[];
}

export { apiFetch, ApiError } from './client';
export type { ApiFetchOptions } from './client';
export * from './format';
export * from './fixtures';
