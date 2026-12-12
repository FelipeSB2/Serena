/** Endpoints usados pelo portal do paciente (tipados por @serena/contracts). */
import {
  ApiError,
  apiFetch,
  appointmentCreatedSchema,
  appointmentListResponseSchema,
  availabilitySlotsResponseSchema,
  creditBalanceResponseSchema,
  loginResponseSchema,
  meResponseSchema,
  notificationPreferencesResponseSchema,
  packageListResponseSchema,
  patientCreatedSchema,
  patientResponseSchema,
  privacyDocumentsResponseSchema,
  purchaseCreatedSchema,
  purchaseListResponseSchema,
  sessionGrantedSchema,
  type AppointmentCreated,
  type AppointmentView,
  type AvailabilitySlotsResponse,
  type CreditBalanceResponse,
  type LoginResponse,
  type MeResponse,
  type NotificationPreferencesResponse,
  type PackageTemplate,
  type Patient,
  type PatientCreated,
  type PrivacyDocumentsResponse,
  type Purchase,
  type PurchaseCreated,
  type SessionUser,
} from '@serena/contracts';

const V1 = '/v1';

export async function postLogin(email: string, password: string): Promise<LoginResponse> {
  const raw = await apiFetch<unknown>(`${V1}/auth/login`, {
    method: 'POST',
    body: { email, password },
  });
  return loginResponseSchema.parse(raw);
}

export async function completeTwoFa(challengeToken: string, code: string): Promise<SessionUser> {
  const raw = await apiFetch<unknown>(`${V1}/auth/2fa/challenge`, {
    method: 'POST',
    body: { challengeToken, code },
  });
  return sessionGrantedSchema.parse(raw).user;
}

export async function completeInitialChange(
  changeToken: string,
  newPassword: string,
): Promise<SessionUser> {
  const raw = await apiFetch<unknown>(`${V1}/auth/password/initial-change`, {
    method: 'POST',
    body: { changeToken, newPassword },
  });
  return sessionGrantedSchema.parse(raw).user;
}

export async function fetchMe(): Promise<MeResponse> {
  const raw = await apiFetch<unknown>(`${V1}/auth/me`);
  return meResponseSchema.parse(raw);
}

export async function refreshSession(): Promise<void> {
  await apiFetch(`${V1}/auth/refresh`, { method: 'POST' });
}

export async function postLogout(): Promise<void> {
  await apiFetch(`${V1}/auth/logout`, { method: 'POST' });
}

export async function postRegister(name: string, email: string, password: string): Promise<void> {
  await apiFetch(`${V1}/auth/register`, { method: 'POST', body: { name, email, password } });
}

export async function verifyEmail(token: string): Promise<void> {
  await apiFetch(`${V1}/auth/email/verify`, { method: 'POST', body: { token } });
}

export async function resendEmailVerification(email: string): Promise<void> {
  await apiFetch(`${V1}/auth/email/verify/resend`, { method: 'POST', body: { email } });
}

export async function forgotPassword(email: string): Promise<void> {
  await apiFetch(`${V1}/auth/password/forgot`, { method: 'POST', body: { email } });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await apiFetch(`${V1}/auth/password/reset`, { method: 'POST', body: { token, newPassword } });
}

export async function changePassword(current: string, next: string): Promise<void> {
  await apiFetch(`${V1}/auth/password/change`, {
    method: 'POST',
    body: { currentPassword: current, newPassword: next },
  });
}

export async function fetchMyPatientProfile(): Promise<Patient | null> {
  try {
    const raw = await apiFetch<unknown>(`${V1}/patients/me`);
    return patientResponseSchema.parse(raw).patient;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function createPatientProfile(input: {
  fullName: string;
  email: string;
  phone?: string;
  cpf?: string;
  birthDate?: string;
  /** F6.3 (LGPD): aceite dos termos — vai no evento e o privacy registra o consentimento. */
  privacyConsent?: { termsVersion: number; privacyPolicyVersion: number };
}): Promise<PatientCreated> {
  const raw = await apiFetch<unknown>(`${V1}/patients`, { method: 'POST', body: input });
  return patientCreatedSchema.parse(raw);
}

// --- privacidade (F6.3, LGPD) ---

export async function fetchPrivacyDocuments(): Promise<PrivacyDocumentsResponse> {
  return privacyDocumentsResponseSchema.parse(await apiFetch<unknown>(`${V1}/privacy/documents`));
}

export async function fetchActivePackages(): Promise<PackageTemplate[]> {
  const raw = await apiFetch<unknown>(`${V1}/packages`);
  return packageListResponseSchema.parse(raw).items;
}

// --- compras e créditos (F2.3/F2.2) ---

export async function fetchMyCredits(): Promise<CreditBalanceResponse> {
  return creditBalanceResponseSchema.parse(await apiFetch<unknown>(`${V1}/credits/me`));
}

export async function fetchMyPurchases(): Promise<Purchase[]> {
  return purchaseListResponseSchema.parse(await apiFetch<unknown>(`${V1}/patients/me/purchases`))
    .items;
}

/** Aceite dos termos: envia a versão exibida — se mudou, o servidor responde 409. */
export async function requestPurchase(input: {
  templateId: string;
  acceptedTemplateVersion: number;
}): Promise<PurchaseCreated> {
  const raw = await apiFetch<unknown>(`${V1}/patients/me/purchases`, {
    method: 'POST',
    body: input,
  });
  return purchaseCreatedSchema.parse(raw);
}

// --- agendamento (F3.3/F3.4) ---

/** Grade de horários do dia (duração vem do pacote — D-01). */
export async function fetchAvailabilitySlots(
  date: string,
  durationMin: number,
): Promise<AvailabilitySlotsResponse> {
  const raw = await apiFetch<unknown>(
    `${V1}/availability/slots?date=${encodeURIComponent(date)}&durationMin=${durationMin}`,
  );
  return availabilitySlotsResponseSchema.parse(raw);
}

/** Agendamento atômico — Idempotency-Key OBRIGATÓRIA (reenvio devolve o mesmo). */
export async function bookAppointment(input: {
  startsAt: string;
  durationMin: number;
}): Promise<AppointmentCreated> {
  const raw = await apiFetch<unknown>(`${V1}/appointments`, {
    method: 'POST',
    body: input,
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  return appointmentCreatedSchema.parse(raw);
}

/** Agendamentos do paciente autenticado (mais recentes primeiro). */
export async function fetchMyAppointments(): Promise<AppointmentView[]> {
  return appointmentListResponseSchema.parse(await apiFetch<unknown>(`${V1}/appointments/me`))
    .items;
}

/** Rótulos estáveis de status do agendamento (o código vem do servidor). */
export const APPOINTMENT_STATUS_LABEL: Record<AppointmentView['status'], string> = {
  SCHEDULED: 'Agendado',
  AWAITING_RESCHEDULE: 'Aguardando remarcação',
  COMPLETED: 'Realizado',
  NO_SHOW: 'Falta',
  CANCELLED: 'Cancelado',
};

// --- preferências de notificação (F5.1, D-12) ---

export async function fetchNotificationPreferences(): Promise<NotificationPreferencesResponse> {
  return notificationPreferencesResponseSchema.parse(
    await apiFetch<unknown>(`${V1}/notifications/preferences`),
  );
}

export async function updateNotificationPreferences(
  remindersEnabled: boolean,
): Promise<NotificationPreferencesResponse> {
  return notificationPreferencesResponseSchema.parse(
    await apiFetch<unknown>(`${V1}/notifications/preferences`, {
      method: 'PATCH',
      body: { remindersEnabled },
    }),
  );
}

/** 'sábado, 15/12/2026 às 09:00' (fuso de São Paulo — público do produto). */
export function formatWhenLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}
