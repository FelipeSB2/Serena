import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JOBS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  OUTBOX_POLL_MS: z.coerce.number().int().min(10).default(1000),
  NOTIFICATIONS_POLL_MS: z.coerce.number().int().min(10).default(1000),
  EMAIL_DRIVER: z.enum(['console', 'memory']).default('console'),
  // identity (ADR-0005)
  SESSION_TTL_MIN: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(20),
  REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  RESET_TOKEN_TTL_MIN: z.coerce
    .number()
    .int()
    .min(5)
    .max(24 * 60)
    .default(60),
  RESET_RESEND_COOLDOWN_SEC: z.coerce.number().int().min(30).max(3600).default(120),
  EMAIL_VERIFICATION_TTL_MIN: z.coerce
    .number()
    .int()
    .min(5)
    .max(7 * 24 * 60)
    .default(1440),
  EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC: z.coerce.number().int().min(30).max(3600).default(120),
  APP_BASE_URL: z.url().default('http://localhost:5173'),
  // identity 2FA (F1.3): chave AES-256 (base64/base64url de 32 bytes) que cifra o secret
  // TOTP em repouso — NUNCA commitada; gere com `openssl rand -base64 32`.
  TOTP_ENC_KEY: z.string().min(1, 'TOTP_ENC_KEY é obrigatória (openssl rand -base64 32)'),
  TOTP_CHALLENGE_TTL_MIN: z.coerce.number().int().min(1).max(60).default(5),
  TOTP_ISSUER: z.string().min(1).max(50).default('Serena'),
  // identity F1.4: token de troca obrigatória da senha inicial (seed/convite).
  INITIAL_CHANGE_TTL_MIN: z.coerce.number().int().min(5).max(120).default(15),
  // patients F1.5 (D-F1.5-4): chave AES-256 (base64 de 32 bytes) que cifra o CPF em repouso
  // — NUNCA commitada; gere com `openssl rand -base64 32`.
  FIELD_ENC_KEY: z.string().min(1, 'FIELD_ENC_KEY é obrigatória (openssl rand -base64 32)'),
  // Ferramentas de desenvolvimento no sandbox (JAMAIS ligar em produção):
  // expõem endpoints /sandbox/github/* e a seção de envio na página de status.
  SANDBOX_TOOLS_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // Caminho absoluto do checkout git usado pelas ferramentas do sandbox.
  SANDBOX_REPO_PATH: z.string().default(''),
  // purchases (F2.3, D-13): dias até uma compra pendente de pagamento expirar.
  PURCHASE_PENDING_EXPIRY_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  // notifications (F5.1, D-12): antecedência do lembrete de sessão, em horas.
  REMINDER_LEAD_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24),
  // purchases (F5.2, §9.6 passo 5): antecedência (dias) do aviso de pacote ATIVO perto de vencer.
  PURCHASE_NEAR_EXPIRY_LEAD_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  // scheduling (F6.1, ADR-0006): carência (horas) após o fim da sessão antes do
  // fechamento automático como falta; período de varredura do job.
  AUTO_CLOSE_GRACE_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(72),
  AUTO_CLOSE_POLL_MS: z.coerce.number().int().min(5_000).default(900_000),
  // privacy (F6.2, LGPD): versões CORRENTES dos documentos de consentimento;
  // a publicação dos textos é pendência do usuário (checklist 15.3).
  TERMS_VERSION: z.coerce.number().int().min(1).max(999).default(1),
  PRIVACY_POLICY_VERSION: z.coerce.number().int().min(1).max(999).default(1),
  // platform (F6.4, §13.1 P-06): rate limit por IP nas rotas de autenticação.
  RATE_LIMIT_IP_MAX: z.coerce.number().int().min(5).default(50),
  RATE_LIMIT_IP_WINDOW_SEC: z.coerce.number().int().min(10).max(3600).default(60),
  // platform (F6.4, P-05): retenção do outbox/consumidores e dos envios (LGPD).
  OUTBOX_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  PROCESSED_EVENTS_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  NOTIFICATIONS_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
});

export interface AppConfig {
  databaseUrl: string;
  port: number;
  logLevel: string;
  jobsEnabled: boolean;
  outboxPollMs: number;
  notificationsPollMs: number;
  emailDriver: 'console' | 'memory';
  sessionTtlMin: number;
  refreshTtlDays: number;
  resetTokenTtlMin: number;
  resetResendCooldownSec: number;
  emailVerificationTtlMin: number;
  emailVerificationResendCooldownSec: number;
  appBaseUrl: string;
  totpEncKey: string;
  totpChallengeTtlMin: number;
  totpIssuer: string;
  initialChangeTtlMin: number;
  fieldEncKey: string;
  sandboxToolsEnabled: boolean;
  sandboxRepoPath: string;
  purchasePendingExpiryDays: number;
  reminderLeadHours: number;
  purchaseNearExpiryLeadDays: number;
  autoCloseGraceHours: number;
  autoClosePollMs: number;
  termsVersion: number;
  privacyPolicyVersion: number;
  rateLimitIpMax: number;
  rateLimitIpWindowSec: number;
  outboxRetentionDays: number;
  processedEventsRetentionDays: number;
  notificationsRetentionDays: number;
}

/** Configuração validada na partida: falha rápido e com mensagem clara se algo estiver errado. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida — ${issues}`);
  }
  const c = parsed.data;
  return {
    databaseUrl: c.DATABASE_URL,
    port: c.PORT,
    logLevel: c.LOG_LEVEL,
    jobsEnabled: c.JOBS_ENABLED,
    outboxPollMs: c.OUTBOX_POLL_MS,
    notificationsPollMs: c.NOTIFICATIONS_POLL_MS,
    emailDriver: c.EMAIL_DRIVER,
    sessionTtlMin: c.SESSION_TTL_MIN,
    refreshTtlDays: c.REFRESH_TTL_DAYS,
    resetTokenTtlMin: c.RESET_TOKEN_TTL_MIN,
    resetResendCooldownSec: c.RESET_RESEND_COOLDOWN_SEC,
    emailVerificationTtlMin: c.EMAIL_VERIFICATION_TTL_MIN,
    emailVerificationResendCooldownSec: c.EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC,
    appBaseUrl: c.APP_BASE_URL,
    totpEncKey: c.TOTP_ENC_KEY,
    totpChallengeTtlMin: c.TOTP_CHALLENGE_TTL_MIN,
    totpIssuer: c.TOTP_ISSUER,
    initialChangeTtlMin: c.INITIAL_CHANGE_TTL_MIN,
    fieldEncKey: c.FIELD_ENC_KEY,
    sandboxToolsEnabled: c.SANDBOX_TOOLS_ENABLED,
    sandboxRepoPath: c.SANDBOX_REPO_PATH,
    purchasePendingExpiryDays: c.PURCHASE_PENDING_EXPIRY_DAYS,
    reminderLeadHours: c.REMINDER_LEAD_HOURS,
    purchaseNearExpiryLeadDays: c.PURCHASE_NEAR_EXPIRY_LEAD_DAYS,
    autoCloseGraceHours: c.AUTO_CLOSE_GRACE_HOURS,
    autoClosePollMs: c.AUTO_CLOSE_POLL_MS,
    termsVersion: c.TERMS_VERSION,
    privacyPolicyVersion: c.PRIVACY_POLICY_VERSION,
    rateLimitIpMax: c.RATE_LIMIT_IP_MAX,
    rateLimitIpWindowSec: c.RATE_LIMIT_IP_WINDOW_SEC,
    outboxRetentionDays: c.OUTBOX_RETENTION_DAYS,
    processedEventsRetentionDays: c.PROCESSED_EVENTS_RETENTION_DAYS,
    notificationsRetentionDays: c.NOTIFICATIONS_RETENTION_DAYS,
  };
}
