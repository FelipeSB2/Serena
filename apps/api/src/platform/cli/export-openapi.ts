/**
 * Exporta a especificação OpenAPI 3.1 da Serena.
 *
 * Fontes da verdade:
 *  - `components.schemas` derivado dos contratos Zod (`@serena/contracts`) via
 *    `z.toJSONSchema` (Zod 4) — o mesmo espelho que as SPAs usam para validar;
 *  - `paths` escrito à mão espelhando os controllers de cada módulo (camada interface).
 *
 * O artefato `apps/api/openapi.json` é COMMITADO; o pipeline/CI regeneram e comparam
 * (`git diff --exit-code`) — qualquer mudança de contrato sem commit consciente falha.
 * Não descreve as rotas de plataforma HTML (`/`, `/app`, `/admin`) nem as ferramentas
 * de sandbox (`/sandbox/github/*`, flag de dev).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  createTemplateBodySchema,
  creditBalanceResponseSchema,
  loginBodySchema,
  loginResponseSchema,
  meResponseSchema,
  packageListResponseSchema,
  patientCreatedSchema,
  patientListResponseSchema,
  patientResponseSchema,
  paymentActionResponseSchema,
  paymentListResponseSchema,
  problemDetailsSchema,
  professionalResponseSchema,
  purchaseCreatedSchema,
  purchaseListResponseSchema,
  purchaseTermsSnapshotSchema,
  availabilityRulesResponseSchema,
  availabilityRulesBodySchema,
  availabilitySettingsResponseSchema,
  availabilitySettingsBodySchema,
  availabilitySlotsResponseSchema,
  cancellationPolicyResponseSchema,
  timeOffResponseSchema,
  appointmentCreatedSchema,
  appointmentListResponseSchema,
  appointmentDetailResponseSchema,
  appointmentViewSchema,
  cancellationPreviewResponseSchema,
  auditListResponseSchema,
  auditChainResponseSchema,
  dashboardResponseSchema,
  appointmentReportRowSchema,
  financialReportRowSchema,
  notificationPreferencesResponseSchema,
  notificationPreferencesBodySchema,
  privacyDocumentsResponseSchema,
  privacyConsentListResponseSchema,
  privacyConsentBodySchema,
  privacyRequestBodySchema,
  privacyRequestListResponseSchema,
  privacyRequestDetailResponseSchema,
  privacyRequestCreatedResponseSchema,
  privacyConsentCreatedResponseSchema,
  registerBodySchema,
  sessionGrantedSchema,
  twoFaActivateResponseSchema,
  twoFaSetupResponseSchema,
} from '@serena/contracts';

type Schema = Record<string, unknown>;

/** Zod → JSON Schema (draft 2020-12) — mesmo target do documento OpenAPI 3.1. */
const json = (s: z.ZodType): Schema => z.toJSONSchema(s, { target: 'draft-2020-12' }) as Schema;
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });

const PAYMENT_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'REFUNDED'] as const;
const PURCHASE_STATUSES = [
  'PENDING_PAYMENT',
  'ACTIVE',
  'EXHAUSTED',
  'EXPIRED',
  'CANCELLED',
  'REJECTED',
  'REFUNDED',
] as const;
const LEDGER_OPERATIONS = [
  'GRANT',
  'RESERVE',
  'CONSUME',
  'RELEASE',
  'EXPIRE',
  'REVERSE',
  'ADJUST',
] as const;

const UUID = { type: 'string', format: 'uuid' } as const;
const STR = { type: 'string' } as const;
const INT = { type: 'integer' } as const;

/** Objeto JSON Schema no mesmo estilo que o `z.toJSONSchema` emite ( fechado). */
const obj = (properties: Record<string, Schema>, required: string[]): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const ARR = (items: Schema): Schema => ({ type: 'array', items });
const NULLABLE = (inner: string): Schema => ({ anyOf: [{ type: inner }, { type: 'null' }] });
const ENUM = (...values: string[]): Schema => ({ type: 'string', enum: values });

// ---------------------------------------------------------------------------
// components.schemas — derivados dos contratos (Zod) + shapes só da API
// ---------------------------------------------------------------------------
const schemas: Record<string, Schema> = {
  // --- de @serena/contracts (Zod → JSON Schema) ---
  ProblemDetails: json(problemDetailsSchema),
  RegisterBody: json(registerBodySchema),
  LoginBody: json(loginBodySchema),
  LoginResponse: json(loginResponseSchema),
  SessionGranted: json(sessionGrantedSchema),
  MeResponse: json(meResponseSchema),
  TwoFaSetupResponse: json(twoFaSetupResponseSchema),
  TwoFaActivateResponse: json(twoFaActivateResponseSchema),
  ProfessionalResponse: json(professionalResponseSchema),
  PatientResponse: json(patientResponseSchema),
  PatientListResponse: json(patientListResponseSchema),
  PatientCreated: json(patientCreatedSchema),
  PackageListResponse: json(packageListResponseSchema),
  CreateTemplateBody: json(createTemplateBodySchema),
  PurchaseTermsSnapshot: json(purchaseTermsSnapshotSchema),
  PaymentListResponse: json(paymentListResponseSchema),
  PaymentActionResponse: json(paymentActionResponseSchema),
  PurchaseListResponse: json(purchaseListResponseSchema),
  PurchaseCreated: json(purchaseCreatedSchema),
  CreditBalanceResponse: json(creditBalanceResponseSchema),
  AvailabilityRulesResponse: json(availabilityRulesResponseSchema),
  AvailabilityRulesBody: json(availabilityRulesBodySchema),
  AvailabilitySettingsResponse: json(availabilitySettingsResponseSchema),
  AvailabilitySettingsBody: json(availabilitySettingsBodySchema),
  AvailabilitySlotsResponse: json(availabilitySlotsResponseSchema),
  TimeOffResponse: json(timeOffResponseSchema),
  CancellationPolicyResponse: json(cancellationPolicyResponseSchema),
  AppointmentCreated: json(appointmentCreatedSchema),
  AppointmentView: json(appointmentViewSchema),
  DashboardResponse: json(dashboardResponseSchema),
  AppointmentReportRow: json(appointmentReportRowSchema),
  FinancialReportRow: json(financialReportRowSchema),
  AuditListResponse: json(auditListResponseSchema),
  AuditChainResponse: json(auditChainResponseSchema),
  NotificationPreferencesResponse: json(notificationPreferencesResponseSchema),
  NotificationPreferencesBody: json(notificationPreferencesBodySchema),
  PrivacyDocumentsResponse: json(privacyDocumentsResponseSchema),
  PrivacyConsentListResponse: json(privacyConsentListResponseSchema),
  PrivacyConsentBody: json(privacyConsentBodySchema),
  PrivacyRequestBody: json(privacyRequestBodySchema),
  PrivacyRequestListResponse: json(privacyRequestListResponseSchema),
  PrivacyRequestDetailResponse: json(privacyRequestDetailResponseSchema),
  PrivacyRequestCreatedResponse: json(privacyRequestCreatedResponseSchema),
  PrivacyConsentCreatedResponse: json(privacyConsentCreatedResponseSchema),
  AppointmentListResponse: json(appointmentListResponseSchema),
  AppointmentDetailResponse: json(appointmentDetailResponseSchema),
  CancellationPreviewResponse: json(cancellationPreviewResponseSchema),

  // --- scheduling (corpo da API) ---
  BookAppointmentBody: obj(
    {
      startsAt: { type: 'string', format: 'date-time' },
      durationMin: { type: 'integer', minimum: 15, maximum: 480 },
      patientId: UUID,
      overrideReason: { type: 'string', minLength: 3, maxLength: 200 },
    },
    ['startsAt', 'durationMin'],
  ),
  RescheduleBody: obj({ startsAt: { type: 'string', format: 'date-time' } }, ['startsAt']),
  CancelBody: obj({ reason: { type: 'string', minLength: 3, maxLength: 200 } }, []),
  AwaitingBody: obj({ reason: { type: 'string', minLength: 3, maxLength: 200 } }, ['reason']),
  CorrectBody: obj(
    {
      toStatus: ENUM('COMPLETED', 'NO_SHOW', 'CANCELLED'),
      reason: { type: 'string', minLength: 3, maxLength: 200 },
    },
    ['toStatus', 'reason'],
  ),

  // --- cancellation-policy (corpo da API) ---
  PolicyUpdateBody: obj(
    {
      windowHours: { type: 'integer', minimum: 1, maximum: 168 },
      lateCancelOutcome: ENUM('RETURN', 'CONSUME'),
      noShowOutcome: ENUM('RETURN', 'CONSUME'),
      adminCancelOutcome: ENUM('RETURN'),
      rescheduleWindowHours: { type: 'integer', minimum: 0, maximum: 168 },
    },
    [],
  ),

  // --- availability (corpos sem contrato Zod próprio da API) ---
  TimeOffBody: obj(
    {
      startsOn: { ...STR, pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      endsOn: { ...STR, pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      reason: { ...STR, minLength: 3, maxLength: 200 },
    },
    ['startsOn', 'endsOn', 'reason'],
  ),
  BlockBody: obj(
    {
      startsAt: { type: 'string', format: 'date-time' },
      endsAt: { type: 'string', format: 'date-time' },
      reason: { ...STR, minLength: 3, maxLength: 200 },
    },
    ['startsAt', 'endsAt', 'reason'],
  ),
  BlockCreatedResponse: obj(
    {
      block: obj(
        {
          id: UUID,
          startsAt: { type: 'string', format: 'date-time' },
          endsAt: { type: 'string', format: 'date-time' },
          reason: STR,
        },
        ['id', 'startsAt', 'endsAt', 'reason'],
      ),
      conflicts: ARR(
        obj(
          {
            appointmentId: UUID,
            patientId: UUID,
            start: { type: 'string', format: 'date-time' },
            end: { type: 'string', format: 'date-time' },
          },
          ['appointmentId', 'patientId', 'start', 'end'],
        ),
      ),
    },
    ['block', 'conflicts'],
  ),

  // --- auth (só da API — não aparecem nas SPAs) ---
  RefreshResponse: obj({ user: obj({ id: STR, role: STR }, ['id', 'role']) }, ['user']),
  OkResponse: obj({ status: ENUM('ok') }, ['status']),
  ForgotBody: obj({ email: { type: 'string', format: 'email' } }, ['email']),
  ResetBody: obj({ token: STR, newPassword: STR }, ['token', 'newPassword']),
  InitialChangeBody: obj({ changeToken: STR, newPassword: STR }, ['changeToken', 'newPassword']),
  ChangeBody: obj({ currentPassword: STR, newPassword: STR }, ['currentPassword', 'newPassword']),
  VerifyEmailBody: obj({ token: STR }, ['token']),
  ResendVerificationBody: obj({ email: { type: 'string', format: 'email' } }, ['email']),
  TwoFaActivateBody: obj({ code: STR }, ['code']),
  TwoFaChallengeBody: obj({ challengeToken: STR, code: STR }, ['challengeToken', 'code']),
  TwoFaDisableBody: obj({ password: STR, code: STR }, ['password', 'code']),
  RecoveryCodesBody: obj({ password: STR }, ['password']),
  RecoveryCodesResponse: obj({ recoveryCodes: ARR(STR) }, ['recoveryCodes']),

  // --- professionals ---
  PatchProfessionalBody: obj(
    {
      displayName: STR,
      registryCode: NULLABLE('string'),
      timezone: STR,
      expectedVersion: { type: 'integer', minimum: 1 },
    },
    [],
  ),

  // --- patients ---
  CreatePatientBody: obj(
    {
      fullName: { ...STR, minLength: 1, maxLength: 200 },
      email: { type: 'string', format: 'email' },
      phone: NULLABLE('string'),
      cpf: NULLABLE('string'),
      birthDate: NULLABLE('string'),
    },
    ['fullName'],
  ),
  UpdatePatientBody: obj(
    {
      fullName: { ...STR, minLength: 1, maxLength: 200 },
      phone: NULLABLE('string'),
      birthDate: NULLABLE('string'),
      cpf: NULLABLE('string'),
      expectedVersion: { type: 'integer', minimum: 1 },
    },
    [],
  ),

  // --- catalog ---
  PatchTemplateBody: obj(
    {
      name: { ...STR, minLength: 1, maxLength: 80 },
      description: { ...STR, maxLength: 500 },
      sessions: { type: 'integer', minimum: 1 },
      sessionDurationMin: { type: 'integer', minimum: 1 },
      totalPriceCents: { type: 'integer', minimum: 0 },
      validityDays: { type: 'integer', minimum: 1 },
      expectedVersion: { type: 'integer', minimum: 1 },
    },
    [],
  ),
  TemplateStatusBody: obj({ expectedVersion: { type: 'integer', minimum: 1 } }, []),
  CreateTemplateResponse: obj({ templateId: UUID, terms: ref('PurchaseTermsSnapshot') }, [
    'templateId',
    'terms',
  ]),
  UpdateTemplateResponse: obj({ template: ref('PurchaseTermsSnapshot') }, ['template']),
  TermsResponse: obj({ terms: ref('PurchaseTermsSnapshot') }, ['terms']),

  // --- payments ---
  RejectPaymentBody: obj({ reason: { ...STR, minLength: 3, maxLength: 200 } }, ['reason']),
  PaymentDetailResponse: obj({ payment: ref('Payment') }, ['payment']),
  Payment: {
    type: 'object',
    properties: {
      id: UUID,
      patientId: UUID,
      reference: obj({ type: STR, id: STR }, ['type', 'id']),
      kind: STR,
      amountCents: INT,
      currency: STR,
      method: STR,
      status: ENUM(...PAYMENT_STATUSES),
      instructions: STR,
      requestedAt: { type: 'string', format: 'date-time' },
      confirmedAt: NULLABLE('string'),
      rejectedReason: NULLABLE('string'),
      refundedAt: NULLABLE('string'),
    },
    required: [
      'id',
      'patientId',
      'reference',
      'kind',
      'amountCents',
      'currency',
      'method',
      'status',
      'instructions',
      'requestedAt',
      'confirmedAt',
      'rejectedReason',
      'refundedAt',
    ],
    additionalProperties: false,
  },

  // --- purchases ---
  RequestPurchaseBody: obj(
    { templateId: UUID, acceptedTemplateVersion: { type: 'integer', minimum: 1 } },
    ['templateId', 'acceptedTemplateVersion'],
  ),
  PurchaseDetailResponse: obj({ purchase: ref('Purchase') }, ['purchase']),
  Purchase: {
    type: 'object',
    properties: {
      id: UUID,
      patientId: UUID,
      templateId: UUID,
      status: ENUM(...PURCHASE_STATUSES),
      terms: ref('PurchaseTermsSnapshot'),
      termsAcceptedAt: { type: 'string', format: 'date-time' },
      activatedAt: NULLABLE('string'),
      expiresAt: NULLABLE('string'),
      createdAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'patientId',
      'templateId',
      'status',
      'terms',
      'termsAcceptedAt',
      'activatedAt',
      'expiresAt',
      'createdAt',
    ],
    additionalProperties: false,
  },

  // --- credits (visão completa do servidor — os lotes do saldo incluem reserved/
  //     consumed/expired; o contrato das SPAs valida o subconjunto que usa) ---
  CreditLotView: {
    type: 'object',
    properties: {
      id: UUID,
      origin: ENUM('PURCHASE', 'GRACE_RETURN', 'BONUS', 'ADJUSTMENT'),
      purchaseId: NULLABLE('string'),
      total: INT,
      available: INT,
      reserved: INT,
      consumed: INT,
      expired: INT,
      expiresAt: NULLABLE('string'),
      createdAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'origin',
      'purchaseId',
      'total',
      'available',
      'reserved',
      'consumed',
      'expired',
      'expiresAt',
      'createdAt',
    ],
    additionalProperties: false,
  },
  CreditBalanceFullResponse: {
    type: 'object',
    properties: {
      balance: {
        type: 'object',
        properties: {
          patientId: UUID,
          available: INT,
          reserved: INT,
          consumed: INT,
          expired: INT,
        },
        required: ['patientId', 'available', 'reserved', 'consumed', 'expired'],
        additionalProperties: false,
      },
      lots: ref('CreditLotView'),
    },
    required: ['balance', 'lots'],
    additionalProperties: false,
  },
  LedgerEntryView: obj(
    {
      id: UUID,
      occurredAt: { type: 'string', format: 'date-time' },
      lotId: UUID,
      operation: ENUM(...LEDGER_OPERATIONS),
      quantity: INT,
      reason: STR,
      actor: STR,
      appointmentId: NULLABLE('string'),
    },
    ['id', 'occurredAt', 'lotId', 'operation', 'quantity', 'reason', 'actor', 'appointmentId'],
  ),
  LedgerHistoryResponse: obj(
    { items: ARR(ref('LedgerEntryView')), operations: ARR(ENUM(...LEDGER_OPERATIONS)) },
    ['items', 'operations'],
  ),
  ManualAdjustBody: obj(
    {
      patientId: UUID,
      quantity: { type: 'integer', minimum: 1, maximum: 1000 },
      reason: { ...STR, minLength: 3, maxLength: 200 },
      expiresAt: NULLABLE('string'),
    },
    ['patientId', 'quantity', 'reason'],
  ),
  ManualAdjustResponse: obj({ lot: ref('CreditLotView') }, ['lot']),

  // --- plataforma ---
  HealthResponse: obj({ status: ENUM('ok') }, ['status']),
  ReadyResponse: obj({ status: ENUM('ready') }, ['status']),
};

// ---------------------------------------------------------------------------
// paths — espelho dos controllers
// ---------------------------------------------------------------------------
type Param = Record<string, unknown>;

const pathUuid = (name = 'id', description = 'Identificador (UUID).'): Param => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: UUID,
});

const queryString = (name: string, description: string): Param => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: STR,
});

const queryEnum = (name: string, values: readonly string[], description: string): Param => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: { type: 'string', enum: values },
});

const queryInt = (
  name: string,
  description: string,
  minimum: number,
  maximum?: number,
  def?: number,
): Param => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: {
    type: 'integer',
    minimum,
    ...(maximum ? { maximum } : {}),
    ...(def ? { default: def } : {}),
  },
});

const queryUuid = (name: string, description: string): Param => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: UUID,
});

interface OpInput {
  tag: string;
  summary: string;
  /** Papel exigido (entra na descrição; a imposição real é do RequireRole). */
  role?: string;
  sec?: boolean;
  status?: number;
  res?: string;
  /** Resposta sem corpo (204). */
  empty?: boolean;
  body?: string;
  params?: Param[];
  extra?: Record<number, { description: string }>;
}

function op(o: OpInput): Record<string, unknown> {
  const responses: Record<number, unknown> = {};
  if (o.empty) {
    responses[o.status ?? 204] = { description: 'Sem conteúdo.' };
  } else if (o.res) {
    responses[o.status ?? 200] = {
      description: 'Sucesso.',
      content: { 'application/json': { schema: ref(o.res) } },
    };
  }
  responses[400] = { description: 'Corpo/parâmetro inválido (problem+json).' };
  if (o.sec) responses[401] = { description: 'Sessão ausente ou expirada.' };
  for (const [code, r] of Object.entries(o.extra ?? {})) responses[Number(code)] = r;

  const operation: Record<string, unknown> = {
    tags: [o.tag],
    summary: o.summary,
    description: o.role
      ? `Requer sessão de ${o.role}.`
      : o.sec
        ? 'Requer sessão autenticada.'
        : 'Público.',
  };
  if (o.sec) operation.security = [{ cookieAuth: [] }];
  if (o.params?.length) operation.parameters = o.params;
  if (o.body) {
    operation.requestBody = {
      required: true,
      content: { 'application/json': { schema: ref(o.body) } },
    };
  }
  operation.responses = responses;
  return operation;
}

const paths: Record<string, Record<string, unknown>> = {
  '/healthz': {
    get: op({ tag: 'platform', summary: 'Liveness da API.', res: 'HealthResponse' }),
  },
  '/readyz': {
    get: op({ tag: 'platform', summary: 'Readiness (banco acessível).', res: 'ReadyResponse' }),
  },

  '/v1/auth/register': {
    post: op({
      tag: 'auth',
      summary: 'Cria a conta e concede a sessão (cookies).',
      body: 'RegisterBody',
      status: 201,
      res: 'LoginResponse',
      extra: {
        409: { description: 'E-mail já registrado (EMAIL_TAKEN).' },
      },
    }),
  },
  '/v1/auth/login': {
    post: op({
      tag: 'auth',
      summary: 'Autentica; três desfechos: sessão, 2FA pendente ou troca de senha obrigatória.',
      body: 'LoginBody',
      res: 'LoginResponse',
      extra: {
        401: { description: 'Credenciais inválidas.' },
        423: { description: 'Conta bloqueada (tentativas).' },
      },
    }),
  },
  '/v1/auth/refresh': {
    post: op({
      tag: 'auth',
      summary: 'Rotaciona a sessão pelo cookie serena_refresh.',
      res: 'RefreshResponse',
      sec: true,
      extra: { 401: { description: 'Refresh ausente/expirado.' } },
    }),
  },
  '/v1/auth/logout': {
    post: op({
      tag: 'auth',
      summary: 'Revoga a sessão e limpa os cookies.',
      sec: true,
      empty: true,
    }),
  },
  '/v1/auth/password/forgot': {
    post: op({
      tag: 'auth',
      summary: 'Solicita e-mail de redefinição (resposta neutra).',
      body: 'ForgotBody',
      status: 202,
      res: 'OkResponse',
    }),
  },
  '/v1/auth/password/reset': {
    post: op({
      tag: 'auth',
      summary: 'Define nova senha com o token do e-mail.',
      body: 'ResetBody',
      empty: true,
      extra: { 410: { description: 'Token expirado.' }, 404: { description: 'Token inválido.' } },
    }),
  },
  '/v1/auth/password/initial-change': {
    post: op({
      tag: 'auth',
      summary: 'Troca obrigatória da senha inicial (seed/convite); concede a sessão.',
      body: 'InitialChangeBody',
      res: 'SessionGranted',
      extra: {
        404: { description: 'Token inválido.' },
        410: { description: 'Token expirado.' },
      },
    }),
  },
  '/v1/auth/password/change': {
    post: op({
      tag: 'auth',
      summary: 'Troca de senha da sessão autenticada.',
      role: 'qualquer usuário autenticado',
      sec: true,
      body: 'ChangeBody',
      empty: true,
      extra: { 401: { description: 'Senha atual incorreta (UNAUTHORIZED).' } },
    }),
  },
  '/v1/auth/email/verify': {
    post: op({
      tag: 'auth',
      summary: 'Confirma o e-mail com o token do e-mail (uso único, 24 h).',
      body: 'VerifyEmailBody',
      empty: true,
      extra: { 410: { description: 'Token expirado.' }, 404: { description: 'Token inválido.' } },
    }),
  },
  '/v1/auth/email/verify/resend': {
    post: op({
      tag: 'auth',
      summary: 'Reenvia o e-mail de verificação (cooldown 2 min).',
      body: 'ResendVerificationBody',
      status: 202,
      res: 'OkResponse',
      extra: { 429: { description: 'Cooldown de reenvio ativo.' } },
    }),
  },
  '/v1/auth/2fa/setup': {
    post: op({
      tag: 'auth',
      summary: 'Gera o secret TOTP (segundo fator) — não ativa sozinho.',
      sec: true,
      res: 'TwoFaSetupResponse',
    }),
  },
  '/v1/auth/2fa/activate': {
    post: op({
      tag: 'auth',
      summary: 'Ativa o 2FA confirmando um código; devolve os códigos de recuperação (uma vez).',
      sec: true,
      body: 'TwoFaActivateBody',
      res: 'TwoFaActivateResponse',
    }),
  },
  '/v1/auth/2fa/challenge': {
    post: op({
      tag: 'auth',
      summary: 'Etapa 2 do login com 2FA: challengeToken + código TOTP/recuperação.',
      body: 'TwoFaChallengeBody',
      res: 'SessionGranted',
      extra: { 401: { description: 'Código/challenge inválido.' } },
    }),
  },
  '/v1/auth/2fa/disable': {
    post: op({
      tag: 'auth',
      summary: 'Desativa o 2FA (senha + código atual).',
      sec: true,
      body: 'TwoFaDisableBody',
      empty: true,
    }),
  },
  '/v1/auth/2fa/recovery-codes': {
    post: op({
      tag: 'auth',
      summary: 'Regenera os códigos de recuperação (senha exigida).',
      sec: true,
      body: 'RecoveryCodesBody',
      res: 'RecoveryCodesResponse',
    }),
  },
  '/v1/auth/me': {
    get: op({
      tag: 'auth',
      summary: 'Ator + perfil do usuário autenticado.',
      sec: true,
      res: 'MeResponse',
    }),
  },

  '/v1/professionals/me': {
    get: op({
      tag: 'professionals',
      summary: 'Perfil da profissional.',
      role: 'profissional',
      sec: true,
      res: 'ProfessionalResponse',
    }),
    patch: op({
      tag: 'professionals',
      summary: 'Atualiza o perfil (otimista por expectedVersion).',
      role: 'profissional',
      sec: true,
      body: 'PatchProfessionalBody',
      res: 'ProfessionalResponse',
      extra: { 409: { description: 'Versão conflitante (VERSION_CONFLICT).' } },
    }),
  },

  '/v1/patients': {
    post: op({
      tag: 'patients',
      summary: 'Cadastra paciente: autocadastro (PATIENT) ou linha offline (PROFESSIONAL).',
      role: 'paciente (autocadastro) ou profissional (offline)',
      sec: true,
      body: 'CreatePatientBody',
      status: 201,
      res: 'PatientCreated',
      extra: {
        409: {
          description:
            'E-mail já cadastrado no tenant (PATIENT_EMAIL_TAKEN) ou sem profissional ativo único.',
        },
      },
    }),
    get: op({
      tag: 'patients',
      summary: 'Lista pacientes do tenant (busca, situação, paginação).',
      role: 'profissional',
      sec: true,
      res: 'PatientListResponse',
      params: [
        queryString('q', 'Busca por nome/e-mail (máx. 120).'),
        queryEnum('status', ['ACTIVE', 'INACTIVE'], 'Situação do cadastro.'),
        queryInt('limit', 'Itens por página (1–100).', 1, 100, 20),
        queryInt('offset', 'Deslocamento (>=0).', 0),
      ],
    }),
  },
  '/v1/patients/me': {
    get: op({
      tag: 'patients',
      summary: 'Cadastro de paciente do usuário autenticado (mais recente).',
      role: 'paciente',
      sec: true,
      res: 'PatientResponse',
      extra: { 404: { description: 'Cadastro não encontrado (PATIENT_NOT_FOUND).' } },
    }),
  },
  '/v1/patients/me/purchases': {
    post: op({
      tag: 'purchases',
      summary: 'Pede o pacote: aceite dos termos → compra PENDING_PAYMENT + pagamento PENDING.',
      role: 'paciente',
      sec: true,
      body: 'RequestPurchaseBody',
      status: 201,
      res: 'PurchaseCreated',
      extra: {
        404: { description: 'Modelo inativo/inexistente (TEMPLATE_NOT_FOUND) ou sem cadastro.' },
        409: { description: 'Termos mudaram desde o aceite (TERMS_CHANGED).' },
      },
    }),
    get: op({
      tag: 'purchases',
      summary: 'Histórico de compras do paciente autenticado.',
      role: 'paciente',
      sec: true,
      res: 'PurchaseListResponse',
      extra: { 404: { description: 'Cadastro de paciente não encontrado.' } },
    }),
  },
  '/v1/patients/{id}': {
    get: op({
      tag: 'patients',
      summary: 'Detalhe do paciente (dono ou profissional do mesmo tenant; 404 neutro anti-IDOR).',
      sec: true,
      res: 'PatientResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Paciente não encontrado (neutro).' } },
    }),
    patch: op({
      tag: 'patients',
      summary: 'Atualiza dados do paciente (otimista por expectedVersion).',
      sec: true,
      body: 'UpdatePatientBody',
      res: 'PatientResponse',
      params: [pathUuid()],
      extra: {
        404: { description: 'Paciente não encontrado (neutro).' },
        409: { description: 'Versão conflitante (VERSION_CONFLICT).' },
      },
    }),
  },
  '/v1/patients/{id}/deactivate': {
    post: op({
      tag: 'patients',
      summary: 'Inativa o cadastro do paciente.',
      role: 'profissional',
      sec: true,
      res: 'PatientResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Paciente não encontrado (neutro).' } },
    }),
  },
  '/v1/patients/{id}/reactivate': {
    post: op({
      tag: 'patients',
      summary: 'Reativa o cadastro do paciente.',
      role: 'profissional',
      sec: true,
      res: 'PatientResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Paciente não encontrado (neutro).' } },
    }),
  },

  '/v1/packages': {
    post: op({
      tag: 'packages',
      summary: 'Cria modelo de pacote (versão 1).',
      role: 'profissional',
      sec: true,
      body: 'CreateTemplateBody',
      status: 201,
      res: 'CreateTemplateResponse',
    }),
    get: op({
      tag: 'packages',
      summary: 'Modelos do tenant: profissional vê todos; paciente vê apenas os ativos.',
      sec: true,
      res: 'PackageListResponse',
    }),
  },
  '/v1/packages/{id}/terms': {
    get: op({
      tag: 'packages',
      summary: 'Snapshot imutável dos termos (o que o paciente aceita ao comprar).',
      sec: true,
      res: 'TermsResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Modelo não encontrado (paciente: só ativos).' } },
    }),
  },
  '/v1/packages/{id}': {
    patch: op({
      tag: 'packages',
      summary: 'Edita o modelo (nova versão; compras antigas guardam o snapshot).',
      role: 'profissional',
      sec: true,
      body: 'PatchTemplateBody',
      res: 'UpdateTemplateResponse',
      params: [pathUuid()],
      extra: {
        404: { description: 'Modelo não encontrado (neutro).' },
        409: { description: 'Versão conflitante (VERSION_CONFLICT).' },
      },
    }),
  },
  '/v1/packages/{id}/activate': {
    post: op({
      tag: 'packages',
      summary: 'Ativa o modelo (aparece para os pacientes).',
      role: 'profissional',
      sec: true,
      body: 'TemplateStatusBody',
      res: 'UpdateTemplateResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Já ativo (no-op idempotente) ou versão conflitante.' } },
    }),
  },
  '/v1/packages/{id}/deactivate': {
    post: op({
      tag: 'packages',
      summary: 'Inativa o modelo (some das compras novas).',
      role: 'profissional',
      sec: true,
      body: 'TemplateStatusBody',
      res: 'UpdateTemplateResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Já inativo (no-op idempotente) ou versão conflitante.' } },
    }),
  },

  '/v1/payments': {
    get: op({
      tag: 'payments',
      summary: 'Pagamentos do tenant (filtro por situação e paciente).',
      role: 'profissional',
      sec: true,
      res: 'PaymentListResponse',
      params: [
        queryEnum('status', PAYMENT_STATUSES, 'Situação do pagamento.'),
        queryUuid('patientId', 'Restringe ao paciente.'),
      ],
    }),
  },
  '/v1/payments/{id}': {
    get: op({
      tag: 'payments',
      summary: 'Detalhe do pagamento (404 neutro anti-IDOR).',
      role: 'profissional',
      sec: true,
      res: 'PaymentDetailResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Pagamento não encontrado (neutro).' } },
    }),
  },
  '/v1/payments/{id}/confirm': {
    post: op({
      tag: 'payments',
      summary: 'Confirma o recebimento; changed=false se já estava confirmado (no-op).',
      role: 'profissional',
      sec: true,
      res: 'PaymentActionResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Estado não permite (ex.: já estornado).' } },
    }),
  },
  '/v1/payments/{id}/reject': {
    post: op({
      tag: 'payments',
      summary: 'Rejeita com motivo.',
      role: 'profissional',
      sec: true,
      body: 'RejectPaymentBody',
      res: 'PaymentActionResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Estado não permite.' } },
    }),
  },
  '/v1/payments/{id}/cancel': {
    post: op({
      tag: 'payments',
      summary: 'Desistência (paciente/profissional) antes do recebimento.',
      role: 'profissional',
      sec: true,
      res: 'PaymentActionResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Estado não permite.' } },
    }),
  },
  '/v1/payments/{id}/refund': {
    post: op({
      tag: 'payments',
      summary: 'Estorna o confirmado (credita de volta apenas o disponível — D-04).',
      role: 'profissional',
      sec: true,
      res: 'PaymentActionResponse',
      params: [pathUuid()],
      extra: { 409: { description: 'Estado não permite.' } },
    }),
  },

  '/v1/purchases': {
    get: op({
      tag: 'purchases',
      summary: 'Funil de compras do tenant (filtro por situação e paciente).',
      role: 'profissional',
      sec: true,
      res: 'PurchaseListResponse',
      params: [
        queryEnum('status', PURCHASE_STATUSES, 'Situação da compra.'),
        queryUuid('patientId', 'Restringe ao paciente.'),
      ],
    }),
  },
  '/v1/purchases/{id}': {
    get: op({
      tag: 'purchases',
      summary: 'Detalhe da compra (404 neutro anti-IDOR).',
      role: 'profissional',
      sec: true,
      res: 'PurchaseDetailResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Compra não encontrada (neutro).' } },
    }),
  },

  '/v1/credits/me': {
    get: op({
      tag: 'credits',
      summary: 'Saldo e lotes de créditos do paciente autenticado.',
      role: 'paciente',
      sec: true,
      res: 'CreditBalanceFullResponse',
      extra: { 404: { description: 'Cadastro de paciente não encontrado.' } },
    }),
  },
  '/v1/credits/me/history': {
    get: op({
      tag: 'credits',
      summary: 'Ledger append-only do paciente (entrada por entrada).',
      role: 'paciente',
      sec: true,
      res: 'LedgerHistoryResponse',
      params: [queryInt('limit', 'Entradas retornadas (1–200).', 1, 200, 50)],
      extra: { 404: { description: 'Cadastro de paciente não encontrado.' } },
    }),
  },
  '/v1/credits/manual-adjust': {
    post: op({
      tag: 'credits',
      summary: 'Ajuste manual (aditivo) de créditos — lote com validade opcional.',
      role: 'profissional',
      sec: true,
      body: 'ManualAdjustBody',
      status: 201,
      res: 'ManualAdjustResponse',
      extra: { 404: { description: 'Paciente não encontrado (neutro).' } },
    }),
  },

  // --- availability (F3.1 — M08) ---
  '/v1/availability/rules': {
    get: op({
      tag: 'availability',
      summary: 'Regras semanais de atendimento (minutos locais + HH:MM derivado).',
      role: 'profissional',
      sec: true,
      res: 'AvailabilityRulesResponse',
    }),
    put: op({
      tag: 'availability',
      summary: 'Substitui ATOMICAMENTE o conjunto de regras semanais.',
      role: 'profissional',
      sec: true,
      body: 'AvailabilityRulesBody',
      res: 'AvailabilityRulesResponse',
      extra: { 422: { description: 'Sobreposição de janelas no mesmo dia (RULES_OVERLAP).' } },
    }),
  },
  '/v1/availability/settings': {
    get: op({
      tag: 'availability',
      summary: 'Ajustes da grade (defaults quando nunca configurados).',
      role: 'profissional',
      sec: true,
      res: 'AvailabilitySettingsResponse',
    }),
    put: op({
      tag: 'availability',
      summary: 'Upsert dos ajustes da grade (passo, intervalo, antecedências).',
      role: 'profissional',
      sec: true,
      body: 'AvailabilitySettingsBody',
      res: 'AvailabilitySettingsResponse',
    }),
  },
  '/v1/availability/time-off': {
    post: op({
      tag: 'availability',
      summary: 'Afastamento por dia (férias/ausência) — a grade do dia some.',
      role: 'profissional',
      sec: true,
      body: 'TimeOffBody',
      status: 201,
      res: 'TimeOffResponse',
    }),
  },
  '/v1/availability/blocks': {
    post: op({
      tag: 'availability',
      summary: 'Bloqueio pontual com horário exato (D-07: devolve conflitos com agendamentos).',
      role: 'profissional',
      sec: true,
      body: 'BlockBody',
      status: 201,
      res: 'BlockCreatedResponse',
    }),
  },
  '/v1/availability/slots': {
    get: op({
      tag: 'availability',
      summary: 'Grade de horários do dia (duração vem do pacote — D-01; fuso do profissional).',
      sec: true,
      res: 'AvailabilitySlotsResponse',
      params: [
        {
          name: 'date',
          in: 'query',
          required: true,
          schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          description: 'Data local da profissional (YYYY-MM-DD).',
        },
        {
          name: 'durationMin',
          in: 'query',
          required: true,
          schema: { type: 'integer', minimum: 15, maximum: 480 },
          description: 'Duração da sessão (do pacote/snapshot).',
        },
      ],
      extra: { 404: { description: 'Cadastro de paciente não encontrado (papel paciente).' } },
    }),
  },
  '/v1/cancellation-policy': {
    get: op({
      tag: 'cancellation-policy',
      summary: 'Política de cancelamento vigente (defaults quando nunca configurada).',
      role: 'profissional',
      sec: true,
      res: 'CancellationPolicyResponse',
    }),
    put: op({
      tag: 'cancellation-policy',
      summary: 'Upsert da política com bump de versão (admin=RETURN é invariante).',
      role: 'profissional',
      sec: true,
      body: 'PolicyUpdateBody',
      res: 'CancellationPolicyResponse',
      extra: {
        422: { description: 'Violação de invariante/limite (ADMIN_OUTCOME_IMMUTABLE…).' },
      },
    }),
  },

  '/v1/appointments': {
    post: op({
      tag: 'scheduling',
      summary:
        'Agendamento atômico (§9.2): reserva crédito + INSERT com EXCLUDE na mesma transação.',
      role: 'paciente (próprio) ou profissional (em nome, com override D-05)',
      sec: true,
      body: 'BookAppointmentBody',
      status: 201,
      res: 'AppointmentCreated',
      extra: {
        409: {
          description:
            'Horário ocupado (SLOT_TAKEN) ou Idempotency-Key reusada com corpo diferente.',
        },
        422: {
          description:
            'Sem créditos (NO_CREDITS), fora da grade (OUTSIDE_AVAILABILITY), passado (SLOT_IN_PAST), antecedência (OUTSIDE_LEAD_WINDOW/BEYOND_MAX_LEAD).',
        },
      },
    }),
  },
  '/v1/appointments/me': {
    get: op({
      tag: 'scheduling',
      summary: 'Agendamentos do paciente autenticado.',
      role: 'paciente',
      sec: true,
      res: 'AppointmentListResponse',
    }),
  },
  '/v1/appointments/{id}': {
    get: op({
      tag: 'scheduling',
      summary: 'Detalhe com histórico completo (dono ou profissional do tenant).',
      sec: true,
      res: 'AppointmentDetailResponse',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
      extra: { 404: { description: 'Agendamento não encontrado (não vaza existência).' } },
    }),
  },
  '/v1/appointments/{id}/cancellation-preview': {
    get: op({
      tag: 'scheduling',
      summary:
        'previewOutcome (§8): a MESMA decisão do servidor (evaluate puro do cancellation-policy).',
      sec: true,
      res: 'CancellationPreviewResponse',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
      extra: { 404: { description: 'Agendamento não encontrado ou não pré-visível.' } },
    }),
  },
  '/v1/appointments/{id}/reschedule': {
    post: op({
      tag: 'scheduling',
      summary:
        'Remarcação atômica (§9.3): crédito intocado; rebook do AWAITING_RESCHEDULE reserva de novo.',
      sec: true,
      body: 'RescheduleBody',
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
      extra: {
        409: {
          description: 'Novo horário ocupado (SLOT_TAKEN — original intacto) ou estado mudou.',
        },
        422: { description: 'Janela do paciente estourada (RESCHEDULE_TOO_LATE) ou passado.' },
      },
    }),
  },
  '/v1/appointments/{id}/cancel': {
    post: op({
      tag: 'scheduling',
      summary: 'Cancelamento por política (§9.4): RETURN/CONSUME decidido pelo servidor.',
      sec: true,
      body: 'CancelBody',
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
      extra: { 409: { description: 'Estado mudou (APPOINTMENT_STATE_CHANGED).' } },
    }),
  },
  '/v1/appointments/{id}/complete': {
    post: op({
      tag: 'scheduling',
      summary: 'Sessão realizada (§9.5) — consome o crédito reservado.',
      role: 'profissional',
      sec: true,
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
    }),
  },
  '/v1/appointments/{id}/no-show': {
    post: op({
      tag: 'scheduling',
      summary: 'Falta registrada (§9.5) — desfecho vem da política (noShowOutcome).',
      role: 'profissional',
      sec: true,
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
    }),
  },
  '/v1/appointments/{id}/awaiting-reschedule': {
    post: op({
      tag: 'scheduling',
      summary:
        'Profissional cancela e exige novo horário (D-07): crédito devolvido, status AWAITING_RESCHEDULE.',
      role: 'profissional',
      sec: true,
      body: 'AwaitingBody',
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
    }),
  },
  '/v1/appointments/{id}/correct': {
    post: op({
      tag: 'scheduling',
      summary:
        'Correção administrativa (D-08): motivo obrigatório + lançamentos compensatórios no ledger.',
      role: 'profissional',
      sec: true,
      body: 'CorrectBody',
      res: 'AppointmentView',
      params: [
        { name: 'id', in: 'path', required: true, schema: UUID, description: 'ID do agendamento.' },
      ],
      extra: {
        422: {
          description:
            'Sem mudança real (NO_OP_CORRECTION) ou crédito devolvido já gasto (CREDIT_ALREADY_SPENT).',
        },
      },
    }),
  },
  '/v1/agenda': {
    get: op({
      tag: 'scheduling',
      summary: 'Agenda da profissional no intervalo [from, to).',
      role: 'profissional',
      sec: true,
      res: 'AppointmentListResponse',
      params: [
        {
          name: 'from',
          in: 'query',
          required: true,
          schema: { type: 'string', format: 'date-time' },
          description: 'Início do intervalo (ISO).',
        },
        {
          name: 'to',
          in: 'query',
          required: true,
          schema: { type: 'string', format: 'date-time' },
          description: 'Fim do intervalo (ISO, exclusivo).',
        },
      ],
    }),
  },
  '/v1/dashboard': {
    get: op({
      tag: 'dashboard',
      summary: 'Indicadores, próximos atendimentos e pendências de fechamento (somente leitura).',
      role: 'profissional',
      sec: true,
      res: 'DashboardResponse',
    }),
  },
  '/v1/reports/appointments': {
    get: op({
      tag: 'dashboard',
      summary: 'Relatório de atendimentos do período (json) ou exportação CSV (format=csv).',
      role: 'profissional',
      sec: true,
      res: 'AppointmentReportRow',
      params: [
        {
          name: 'from',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Início inclusive (default: agora - 30 dias).',
        },
        {
          name: 'to',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Fim exclusivo (default: agora + 30 dias).',
        },
        {
          name: 'format',
          in: 'query',
          required: false,
          schema: { type: 'string', enum: ['json', 'csv'] },
          description: 'csv devolve text/csv (BOM, ;).',
        },
      ],
    }),
  },
  '/v1/reports/financial': {
    get: op({
      tag: 'dashboard',
      summary: 'Pagamentos confirmados do período (json) ou exportação CSV (format=csv).',
      role: 'profissional',
      sec: true,
      res: 'FinancialReportRow',
      params: [
        {
          name: 'from',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Início inclusive (default: agora - 30 dias).',
        },
        {
          name: 'to',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Fim exclusivo (default: agora + 30 dias).',
        },
        {
          name: 'format',
          in: 'query',
          required: false,
          schema: { type: 'string', enum: ['json', 'csv'] },
          description: 'csv devolve text/csv (BOM, ;).',
        },
      ],
    }),
  },
  '/v1/audit': {
    get: op({
      tag: 'audit',
      summary: 'Trilha de auditoria do tenant (mais recente primeiro, cursor nextBefore).',
      role: 'profissional',
      sec: true,
      res: 'AuditListResponse',
      params: [
        {
          name: 'limit',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 200 },
          description: 'Itens por página (default 50).',
        },
        {
          name: 'before',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Cursor: occurred_at estritamente anterior.',
        },
        {
          name: 'from',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Início inclusive.',
        },
        {
          name: 'to',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
          description: 'Fim inclusive.',
        },
        {
          name: 'entityId',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description: 'Filtra por entidade.',
        },
        {
          name: 'action',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description: 'Filtra por código estável (ex.: payments.payment.confirmed).',
        },
      ],
    }),
  },
  '/v1/audit/chain': {
    get: op({
      tag: 'audit',
      summary: 'Verificação da cadeia de hash (detecção de edição/exclusão/reordenação).',
      role: 'profissional',
      sec: true,
      res: 'AuditChainResponse',
    }),
  },
  '/v1/notifications/preferences': {
    get: op({
      tag: 'notifications',
      summary: 'Preferências de notificação do paciente autenticado (D-12).',
      role: 'paciente',
      sec: true,
      res: 'NotificationPreferencesResponse',
      extra: { 404: { description: 'Cadastro de paciente não encontrado.' } },
    }),
    patch: op({
      tag: 'notifications',
      summary:
        'Atualiza preferências (somente remindersEnabled — transacionais nunca se desligam, D-12).',
      role: 'paciente',
      sec: true,
      body: 'NotificationPreferencesBody',
      res: 'NotificationPreferencesResponse',
      extra: { 404: { description: 'Cadastro de paciente não encontrado.' } },
    }),
  },
  '/v1/privacy/documents': {
    get: op({
      tag: 'privacy',
      summary: 'Versões correntes dos documentos de consentimento (LGPD).',
      sec: true,
      res: 'PrivacyDocumentsResponse',
    }),
  },
  '/v1/privacy/consents': {
    get: op({
      tag: 'privacy',
      summary: 'Consentimentos versionados do titular (registro no cadastro + manuais).',
      role: 'profissional',
      sec: true,
      res: 'PrivacyConsentListResponse',
      params: [queryUuid('patientId', 'uuid do paciente (obrigatório).')],
      extra: { 400: { description: 'patientId ausente.' } },
    }),
    post: op({
      tag: 'privacy',
      summary: 'Registra aceite manual (papel / nova versão) — exclusivo da profissional.',
      role: 'profissional',
      sec: true,
      body: 'PrivacyConsentBody',
      status: 201,
      res: 'PrivacyConsentCreated',
      extra: {
        403: { description: 'Paciente tentando registrar (PROFESSIONAL_ONLY).' },
        409: { description: 'Re-aceite da mesma versão devolve a linha existente.' },
      },
    }),
  },
  '/v1/privacy/requests': {
    get: op({
      tag: 'privacy',
      summary: 'Requisições do titular (exportação/anonimização) — lista.',
      role: 'profissional',
      sec: true,
      res: 'PrivacyRequestListResponse',
      params: [queryUuid('patientId', 'filtra por titular.')],
    }),
    post: op({
      tag: 'privacy',
      summary:
        'Executa EXPORT (dados de todos os módulos) ou ANONYMIZE (remove identificadores, preserva financeiro/atendimento) — síncrono.',
      role: 'profissional',
      sec: true,
      body: 'PrivacyRequestBody',
      status: 201,
      res: 'PrivacyRequestCreatedResponse',
      extra: {
        403: { description: 'Paciente tentando operar (PROFESSIONAL_ONLY).' },
        409: {
          description:
            'ANONYMIZE_CONFLICT: titular com sessões vivas; anonimize após o fechamento.',
        },
      },
    }),
  },
  '/v1/privacy/requests/{id}': {
    get: op({
      tag: 'privacy',
      summary: 'Detalhe da requisição com o resultado integral persistido.',
      role: 'profissional',
      sec: true,
      res: 'PrivacyRequestDetailResponse',
      params: [pathUuid()],
      extra: { 404: { description: 'Requisição não encontrada.' } },
    }),
  },
};
const doc = {
  openapi: '3.1.0',
  info: {
    title: 'Serena API',
    version: '1.8.0',
    description:
      'API do Serena (gestão de pacotes, pagamentos, créditos e cadastros para clínicas de psicologia). ' +
      'Sessões por cookies HttpOnly (serena_access/serena_refresh); erros em problem+json (RFC 9457). ' +
      'Não descreve as rotas HTML (/ , /app, /admin) nem as ferramentas de sandbox (dev). ' +
      'Artefato gerado por `pnpm --filter @serena/api export:openapi` — o CI compara com o commitado.',
  },
  servers: [{ url: '/', description: 'Relativo à origem da API.' }],
  tags: [
    { name: 'auth', description: 'Conta, sessão, senha, e-mail e 2FA (F1.1–F1.3).' },
    { name: 'professionals', description: 'Perfil da psicóloga (F1.4).' },
    { name: 'patients', description: 'Cadastro de pacientes (F1.5).' },
    { name: 'packages', description: 'Catálogo de pacotes (F1.6).' },
    { name: 'payments', description: 'Pagamentos manuais (F2.1).' },
    { name: 'purchases', description: 'Compras com snapshot de termos (F2.3).' },
    { name: 'credits', description: 'Lotes e ledger append-only (F2.2).' },
    { name: 'availability', description: 'Disponibilidade e grade de horários (F3.1).' },
    {
      name: 'cancellation-policy',
      description: 'Política versionada de cancelamento/falta/remarcação (F3.2).',
    },
    { name: 'scheduling', description: 'Agendamentos, remarcação e desfechos (F3.3).' },
    {
      name: 'audit',
      description: 'Trilha imutável de ações administrativas com cadeia de hash (F4.1).',
    },
    {
      name: 'notifications',
      description: 'Preferências de notificação do paciente — lembretes desativáveis (D-12, F5.1).',
    },
    {
      name: 'dashboard',
      description: 'Indicadores, relatórios e exportações — somente leitura (F4.2).',
    },
    { name: 'platform', description: 'Saúde da API.' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'serena_access',
        description: 'Sessão opaca; serena_refresh rotaciona em /v1/auth/refresh.',
      },
    },
    schemas,
  },
  paths,
} as const;

const OUT = join(process.cwd(), 'openapi.json');
const operations = Object.values(paths).reduce((acc, item) => acc + Object.keys(item).length, 0);
writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
console.log(`>> ${OUT}: ${operations} operações, ${Object.keys(schemas).length} esquemas.`);
