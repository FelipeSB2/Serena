/** Endpoints usados pelo portal do paciente (tipados por @serena/contracts). */
import {
  ApiError,
  apiFetch,
  creditBalanceResponseSchema,
  loginResponseSchema,
  meResponseSchema,
  packageListResponseSchema,
  patientCreatedSchema,
  patientResponseSchema,
  purchaseCreatedSchema,
  purchaseListResponseSchema,
  sessionGrantedSchema,
  type CreditBalanceResponse,
  type LoginResponse,
  type MeResponse,
  type PackageTemplate,
  type Patient,
  type PatientCreated,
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
}): Promise<PatientCreated> {
  const raw = await apiFetch<unknown>(`${V1}/patients`, { method: 'POST', body: input });
  return patientCreatedSchema.parse(raw);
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
