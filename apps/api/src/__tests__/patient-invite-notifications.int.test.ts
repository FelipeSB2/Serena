import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import { TOKENS } from '../modules/shared-kernel/public-api';
import { FixedClock } from '../modules/shared-kernel/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';
import type { OutgoingEmail } from '../modules/notifications/public-api';
import type { SendDueNotifications } from '../modules/notifications/public-api';

/**
 * F1.5 (resto D-F1.5-12) — convite por e-mail ao paciente cadastrado OFFLINE pela
 * psicóloga: linha sem conta → convite com o link da página de cadastro; a conexão
 * conta↔perfil é pelo MESMO e-mail (claim). O autocadastro/claim NÃO convida de novo.
 * E-mails reais capturados pelo canal em memória; conteúdo neutro (spec §12).
 */
const kit = createKit();
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-invite@serena.local';
const PACIENTE = 'joana.convite@exemplo.com';

let app: INestApplication | undefined;
let channel: InMemoryEmailChannel;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

class CookieJar {
  private readonly cookies = new Map<string, string>();
  capture(res: Response): void {
    const raw = res.headers.getSetCookie?.() ?? [];
    for (const line of raw) {
      const pair = line.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      this.cookies.set(pair.slice(0, eq).trim(), decodeURIComponent(pair.slice(eq + 1)));
    }
  }
  header(): Record<string, string> {
    if (this.cookies.size === 0) return {};
    return { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
  }
}

function baseConfig() {
  return {
    databaseUrl: process.env.TEST_DATABASE_URL!,
    port: 0,
    logLevel: 'silent',
    jobsEnabled: false,
    outboxPollMs: 20,
    notificationsPollMs: 20,
    emailDriver: 'memory' as const,
    sessionTtlMin: 20,
    refreshTtlDays: 30,
    resetTokenTtlMin: 60,
    resetResendCooldownSec: 120,
    emailVerificationTtlMin: 1440,
    emailVerificationResendCooldownSec: 120,
    totpEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
    totpChallengeTtlMin: 5,
    totpIssuer: 'Serena',
    initialChangeTtlMin: 15,
    fieldEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
    appBaseUrl: 'http://front-teste.local',
    sandboxToolsEnabled: false,
    sandboxRepoPath: '',
    purchasePendingExpiryDays: 7,
    reminderLeadHours: 24,
    purchaseNearExpiryLeadDays: 7,
    autoCloseGraceHours: 72,
    autoClosePollMs: 900_000,
    termsVersion: 1,
    privacyPolicyVersion: 1,
    rateLimitIpMax: 50,
    rateLimitIpWindowSec: 60,
    outboxRetentionDays: 7,
    processedEventsRetentionDays: 30,
    notificationsRetentionDays: 90,
  };
}

async function start() {
  channel = new InMemoryEmailChannel();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(baseConfig())],
  })
    .overrideProvider(NOTIFICATION_TOKENS.CHANNEL)
    .useValue(channel)
    .overrideProvider(TOKENS.CLOCK)
    .useValue(apiClock)
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    base,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    sendDue: app.get<SendDueNotifications>(NOTIFICATION_TOKENS.SEND_DUE),
    async post(path: string, body?: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
  };
}

async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Convite',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  return jar;
}

/** Entrega o ciclo completo: eventos → handlers → notificações → canal. */
async function flush(s: Awaited<ReturnType<typeof start>>) {
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
}

function invites(): OutgoingEmail[] {
  return channel.sent.filter((m) => m.subject === 'Serena — convite para criar sua conta');
}

describe('NOTIFICATIONS F1.5 (resto) — convite ao paciente offline', () => {
  it('cadastro offline pela psicóloga → convite; claim posterior NÃO convida de novo', async () => {
    const s = await start();
    const proJar = await professionalSession(s);

    // 1) Psicóloga cadastra a paciente offline (linha sem conta).
    const created = await s.post(
      '/v1/patients',
      { fullName: 'Joana Convite', email: PACIENTE },
      proJar,
    );
    expect(created.status).toBe(201);
    await flush(s);

    const sent = invites();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(PACIENTE);
    expect(sent[0]!.text).toContain('http://front-teste.local/criar-conta');
    expect(sent[0]!.text).toContain('EXATAMENTE este endereço de e-mail');
    expect(sent[0]!.text).toContain('não contém nenhum dado clínico');

    // 2) A paciente cria a conta e se autocadastra (claim da linha offline, hasUser=true).
    //    O evento PatientRegistered.v1 dispara de novo — sem segundo convite.
    await s.post('/v1/auth/register', {
      name: 'Joana Convite',
      email: PACIENTE,
      password: SENHA_NOVA,
    });
    const pacJar = new CookieJar();
    await s.post('/v1/auth/login', { email: PACIENTE, password: SENHA_NOVA }, pacJar);
    const self = await s.post('/v1/patients', { fullName: 'Joana Convite' }, pacJar);
    expect(self.status).toBe(201);
    const claimed = (await self.json()) as { claimed: boolean };
    expect(claimed.claimed).toBe(true);
    await flush(s);
    expect(invites()).toHaveLength(1);
  });
});
