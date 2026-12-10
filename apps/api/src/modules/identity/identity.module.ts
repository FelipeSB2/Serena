import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../shared-kernel/public-api';
import { ChangePassword } from './application/change-password';
import { Login } from './application/login';
import { Register } from './application/register';
import { RequestPasswordReset } from './application/request-password-reset';
import { ResetPassword } from './application/reset-password';
import { SendEmailVerification } from './application/send-email-verification';
import { SessionService } from './application/session';
import { VerifyEmail } from './application/verify-email';
import { StartTwoFaSetup } from './application/start-totp-setup';
import { ActivateTwoFa } from './application/activate-totp';
import { CompleteTwoFaChallenge } from './application/complete-two-fa-challenge';
import { DisableTwoFa } from './application/disable-two-fa';
import { RegenerateRecoveryCodes } from './application/regenerate-recovery-codes';
import type { IdentityRepository, PasswordHasher, TotpSecretBox } from './application/ports';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';
import { PgIdentityRepository } from './infrastructure/pg-identity-repository';
import { AesGcmTotpSecretBox, parseTotpEncKey } from './infrastructure/totp-secret-box';
import { AuthController } from './interface/auth.controller';
import { IDENTITY_TOKENS } from './interface/tokens';

export interface IdentityModuleOptions {
  accessTtlMs: number;
  refreshTtlMs: number;
  resetTokenTtlMs: number;
  resetResendCooldownMs: number;
  emailVerificationTtlMs: number;
  emailVerificationResendCooldownMs: number;
  cookieSecure: boolean;
  /** Chave AES-256 (base64/base64url de 32 bytes) — cifra o secret TOTP em repouso (F1.3). */
  totpEncKey: string;
  /** TTL do challenge intermediário do login em duas etapas (F1.3). */
  totpChallengeTtlMs: number;
  /** Emissor exibido no app autenticador (`otpauth://totp/<issuer>:<email>`). */
  totpIssuer?: string;
  /** Permite trocar o hasher em testes (default: Argon2PasswordHasher). */
  passwordHasherProvider?: Provider;
}

const HASHER = Symbol('PasswordHasher');

/**
 * identity (M01). Casos de uso recebem portas; o módulo escolhe os adapters.
 * O AuthGuard depende do Reflector do Nest (injetado automaticamente).
 */
@Module({})
export class IdentityModule {
  static register(options: IdentityModuleOptions): DynamicModule {
    const hasherProvider: Provider = options.passwordHasherProvider ?? {
      provide: HASHER,
      useFactory: () => new Argon2PasswordHasher(),
    };
    return {
      module: IdentityModule,
      controllers: [AuthController],
      providers: [
        hasherProvider,
        {
          provide: IDENTITY_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgIdentityRepository(db),
        },
        {
          provide: IDENTITY_TOKENS.REGISTER,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            HASHER,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) =>
            new Register(
              repo,
              hasher,
              ids,
              clock,
              txm,
              publisher,
              events,
              options.emailVerificationTtlMs,
            ),
        },
        {
          provide: IDENTITY_TOKENS.SESSIONS,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: IdentityRepository,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
          ) =>
            new SessionService(repo, ids, clock, txm, {
              accessTtlMs: options.accessTtlMs,
              refreshTtlMs: options.refreshTtlMs,
            }),
        },
        {
          provide: IDENTITY_TOKENS.LOGIN,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            HASHER,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            IDENTITY_TOKENS.SESSIONS,
            TOKENS.ID_GENERATOR,
          ],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            clock: Clock,
            txm: TransactionManager,
            sessions: SessionService,
            ids: IdGenerator,
          ) => new Login(repo, hasher, clock, txm, sessions, ids, options.totpChallengeTtlMs),
        },
        {
          provide: IDENTITY_TOKENS.REQUEST_RESET,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: IdentityRepository,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) =>
            new RequestPasswordReset({
              repo,
              ids,
              clock,
              txm,
              publisher,
              events,
              resetTokenTtlMs: options.resetTokenTtlMs,
              resendCooldownMs: options.resetResendCooldownMs,
            }),
        },
        {
          provide: IDENTITY_TOKENS.RESET,
          inject: [IDENTITY_TOKENS.REPOSITORY, HASHER, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            clock: Clock,
            txm: TransactionManager,
          ) => new ResetPassword(repo, hasher, clock, txm),
        },
        {
          provide: IDENTITY_TOKENS.CHANGE_PASSWORD,
          inject: [IDENTITY_TOKENS.REPOSITORY, HASHER, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            clock: Clock,
            txm: TransactionManager,
          ) => new ChangePassword(repo, hasher, clock, txm),
        },
        {
          provide: IDENTITY_TOKENS.VERIFY_EMAIL,
          inject: [IDENTITY_TOKENS.REPOSITORY, TOKENS.CLOCK, TOKENS.TRANSACTION_MANAGER],
          useFactory: (repo: IdentityRepository, clock: Clock, txm: TransactionManager) =>
            new VerifyEmail(repo, clock, txm),
        },
        {
          provide: IDENTITY_TOKENS.SEND_EMAIL_VERIFICATION,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: IdentityRepository,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) =>
            new SendEmailVerification({
              repo,
              ids,
              clock,
              txm,
              publisher,
              events,
              verificationTokenTtlMs: options.emailVerificationTtlMs,
              resendCooldownMs: options.emailVerificationResendCooldownMs,
            }),
        },
        { provide: IDENTITY_TOKENS.COOKIE_SECURE, useValue: options.cookieSecure },
        {
          provide: IDENTITY_TOKENS.SECRET_BOX,
          // Falha no arranque se a chave não decodificar 32 bytes (fail-fast, D-F1.3-2).
          useFactory: (): TotpSecretBox =>
            new AesGcmTotpSecretBox(parseTotpEncKey(options.totpEncKey)),
        },
        {
          provide: IDENTITY_TOKENS.START_2FA_SETUP,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            IDENTITY_TOKENS.SECRET_BOX,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: IdentityRepository,
            box: TotpSecretBox,
            clock: Clock,
            txm: TransactionManager,
          ) => new StartTwoFaSetup(repo, box, clock, txm, options.totpIssuer ?? 'Serena'),
        },
        {
          provide: IDENTITY_TOKENS.ACTIVATE_2FA,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            IDENTITY_TOKENS.SECRET_BOX,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: IdentityRepository,
            box: TotpSecretBox,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
          ) => new ActivateTwoFa(repo, box, ids, clock, txm),
        },
        {
          provide: IDENTITY_TOKENS.CHALLENGE_2FA,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            IDENTITY_TOKENS.SECRET_BOX,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            IDENTITY_TOKENS.SESSIONS,
          ],
          useFactory: (
            repo: IdentityRepository,
            box: TotpSecretBox,
            clock: Clock,
            txm: TransactionManager,
            sessions: SessionService,
          ) => new CompleteTwoFaChallenge(repo, box, clock, txm, sessions),
        },
        {
          provide: IDENTITY_TOKENS.DISABLE_2FA,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            HASHER,
            IDENTITY_TOKENS.SECRET_BOX,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            box: TotpSecretBox,
            clock: Clock,
            txm: TransactionManager,
          ) => new DisableTwoFa(repo, hasher, box, clock, txm),
        },
        {
          provide: IDENTITY_TOKENS.REGENERATE_RECOVERY,
          inject: [
            IDENTITY_TOKENS.REPOSITORY,
            HASHER,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
          ) => new RegenerateRecoveryCodes(repo, hasher, ids, clock, txm),
        },
      ],
      exports: [IDENTITY_TOKENS.SESSIONS, IDENTITY_TOKENS.REPOSITORY],
    };
  }
}
