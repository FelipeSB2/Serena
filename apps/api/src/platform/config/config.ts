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
});

export interface AppConfig {
  databaseUrl: string;
  port: number;
  logLevel: string;
  jobsEnabled: boolean;
  outboxPollMs: number;
  notificationsPollMs: number;
  emailDriver: 'console' | 'memory';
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
  };
}
