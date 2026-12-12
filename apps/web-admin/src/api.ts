/** Endpoints usados pelo painel da psicóloga (tipados por @serena/contracts). */
import {
  apiFetch,
  appointmentListResponseSchema,
  cancellationPreviewResponseSchema,
  loginResponseSchema,
  meResponseSchema,
  packageListResponseSchema,
  patientCreatedSchema,
  patientListResponseSchema,
  patientResponseSchema,
  paymentListResponseSchema,
  professionalResponseSchema,
  sessionGrantedSchema,
  type AppointmentView,
  type CancellationPreviewResponse,
  type LoginResponse,
  type MeResponse,
  type PackageTemplate,
  type Patient,
  type PatientCreated,
  type Payment,
  type Professional,
  type SessionUser,
} from '@serena/contracts';

const V1 = '/v1';

// --- sessão (mesmos desfechos do portal do paciente) ---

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
  return meResponseSchema.parse(await apiFetch<unknown>(`${V1}/auth/me`));
}

export async function refreshSession(): Promise<void> {
  await apiFetch(`${V1}/auth/refresh`, { method: 'POST' });
}

export async function postLogout(): Promise<void> {
  await apiFetch(`${V1}/auth/logout`, { method: 'POST' });
}

// --- professionals (F1.4) ---

export async function fetchMyProfessional(): Promise<Professional> {
  return professionalResponseSchema.parse(await apiFetch<unknown>(`${V1}/professionals/me`))
    .professional;
}

export async function updateMyProfessional(input: {
  displayName?: string;
  registryCode?: string | null;
  timezone?: string;
  version: number;
}): Promise<void> {
  // A resposta do PATCH é o profissional atualizado; a tela revalida via GET /me.
  await apiFetch(`${V1}/professionals/me`, { method: 'PATCH', body: input });
}

// --- patients (F1.5) ---

export async function listPatients(params?: {
  q?: string;
  status?: 'ACTIVE' | 'INACTIVE';
}): Promise<{ items: Patient[]; total: number }> {
  const search = new URLSearchParams();
  if (params?.q) search.set('q', params.q);
  if (params?.status) search.set('status', params.status);
  const qs = search.size > 0 ? `?${search.toString()}` : '';
  return patientListResponseSchema.parse(await apiFetch<unknown>(`${V1}/patients${qs}`));
}

export async function getPatient(id: string): Promise<Patient> {
  return patientResponseSchema.parse(await apiFetch<unknown>(`${V1}/patients/${id}`)).patient;
}

export async function createPatient(input: {
  fullName: string;
  email: string;
  phone?: string;
  cpf?: string;
  birthDate?: string;
}): Promise<PatientCreated> {
  const raw = await apiFetch<unknown>(`${V1}/patients`, { method: 'POST', body: input });
  return patientCreatedSchema.parse(raw);
}

export async function setPatientStatus(
  id: string,
  action: 'deactivate' | 'reactivate',
  version: number,
): Promise<void> {
  // Resposta: { patient } — a tela revalida a query do detalhe.
  await apiFetch(`${V1}/patients/${id}/${action}`, {
    method: 'POST',
    body: { version },
  });
}

// --- catalog (F1.6) ---

export async function listPackages(): Promise<PackageTemplate[]> {
  return packageListResponseSchema.parse(await apiFetch<unknown>(`${V1}/packages`)).items;
}

export async function createPackage(input: {
  name: string;
  description?: string;
  sessions: number;
  sessionDurationMin: number;
  totalPriceCents: number;
  validityDays: number;
}): Promise<void> {
  // Resposta: { templateId, terms } — a tela revalida a lista (GET /v1/packages).
  await apiFetch(`${V1}/packages`, { method: 'POST', body: input });
}

export async function setPackageStatus(
  id: string,
  action: 'activate' | 'deactivate',
): Promise<void> {
  await apiFetch(`${V1}/packages/${id}/${action}`, { method: 'POST' });
}

// --- payments (F2.1) ---

export async function listPayments(params?: {
  status?: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'REFUNDED';
  patientId?: string;
}): Promise<Payment[]> {
  const search = new URLSearchParams();
  if (params?.status) search.set('status', params.status);
  if (params?.patientId) search.set('patientId', params.patientId);
  const qs = search.size > 0 ? `?${search.toString()}` : '';
  return paymentListResponseSchema.parse(await apiFetch<unknown>(`${V1}/payments${qs}`)).items;
}

export async function confirmPayment(id: string): Promise<void> {
  // Resposta: { payment, changed } — a tela revalida a lista.
  await apiFetch(`${V1}/payments/${id}/confirm`, { method: 'POST' });
}

export async function rejectPayment(id: string, reason: string): Promise<void> {
  await apiFetch(`${V1}/payments/${id}/reject`, { method: 'POST', body: { reason } });
}

export async function refundPayment(id: string): Promise<void> {
  await apiFetch(`${V1}/payments/${id}/refund`, { method: 'POST' });
}

// --- agenda e desfechos (F3.3/F3.4) ---

export async function fetchAgenda(from: Date, to: Date): Promise<AppointmentView[]> {
  const qs = `?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
  return appointmentListResponseSchema.parse(await apiFetch<unknown>(`${V1}/agenda${qs}`)).items;
}

export async function fetchCancellationPreview(
  appointmentId: string,
): Promise<CancellationPreviewResponse> {
  return cancellationPreviewResponseSchema.parse(
    await apiFetch<unknown>(`${V1}/appointments/${appointmentId}/cancellation-preview`),
  );
}

export async function completeAppointment(appointmentId: string): Promise<void> {
  await apiFetch(`${V1}/appointments/${appointmentId}/complete`, { method: 'POST' });
}

export async function markNoShow(appointmentId: string): Promise<void> {
  await apiFetch(`${V1}/appointments/${appointmentId}/no-show`, { method: 'POST' });
}

export async function cancelAppointment(appointmentId: string, reason?: string): Promise<void> {
  await apiFetch(`${V1}/appointments/${appointmentId}/cancel`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

export async function awaitReschedule(appointmentId: string, reason: string): Promise<void> {
  await apiFetch(`${V1}/appointments/${appointmentId}/awaiting-reschedule`, {
    method: 'POST',
    body: { reason },
  });
}

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentView['status'], string> = {
  SCHEDULED: 'Agendado',
  AWAITING_RESCHEDULE: 'Aguardando remarcação',
  COMPLETED: 'Realizado',
  NO_SHOW: 'Falta',
  CANCELLED: 'Cancelado',
};

/** 'sábado, 15/12/2026 às 09:00' — fuso de São Paulo (público do produto). */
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
