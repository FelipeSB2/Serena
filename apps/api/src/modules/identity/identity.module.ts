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
import type { IdentityRepository, PasswordHasher } from './application/ports';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';
import { PgIdentityRepository } from './infrastructure/pg-identity-repository';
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
          ],
          useFactory: (
            repo: IdentityRepository,
            hasher: PasswordHasher,
            clock: Clock,
            txm: TransactionManager,
            sessions: SessionService,
          ) => new Login(repo, hasher, clock, txm, sessions),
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
      ],
      exports: [IDENTITY_TOKENS.SESSIONS, IDENTITY_TOKENS.REPOSITORY],
    };
  }
}
