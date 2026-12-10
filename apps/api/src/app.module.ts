import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { IDENTITY_TOKENS } from './modules/identity/public-api';
import type { IdentityRepository } from './modules/identity/public-api';
import { EMAIL_VERIFICATION_REQUESTED } from './modules/identity/public-api';
import { IdentityModule } from './modules/identity/identity.module';
import {
  ConsoleEmailChannel,
  InMemoryEmailChannel,
  NOTIFICATION_TOKENS,
  OnEmailVerificationRequested,
  OnPasswordResetRequested,
  PASSWORD_RESET_REQUESTED_EVENT,
} from './modules/notifications/public-api';
import type { EnqueueNotification } from './modules/notifications/public-api';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TOKENS } from './modules/shared-kernel/public-api';
import type { EventHandlerRegistry, Logger } from './modules/shared-kernel/public-api';
import type { AppConfig } from './platform/config/config';
import { PlatformModule } from './platform/platform.module';

/** Registro do consumidor de PasswordResetRequested.v1 (rodará dentro do dispatcher). */
const PASSWORD_RESET_HANDLER = Symbol('PasswordResetHandlerRegistration');
/** Registro do consumidor de EmailVerificationRequested.v1 (F1.2). */
const EMAIL_VERIFICATION_HANDLER = Symbol('EmailVerificationHandlerRegistration');

/** Composition root: o único lugar que conhece todos os módulos e escolhe os adapters. */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    const providers: Provider[] = [
      {
        // Ponte estrutural identity → notifications (ADR-0005 §7): o diretório de
        // destinatários é o repositório do identity; notifications não importa identity.
        provide: NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        inject: [IDENTITY_TOKENS.REPOSITORY],
        useFactory: (repo: IdentityRepository) => ({
          getContactEmail: (userId: string) => repo.getContactEmail(userId),
        }),
      },
      {
        provide: PASSWORD_RESET_HANDLER,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          recipients: { getContactEmail(userId: string): Promise<string | null> },
        ) => {
          const handler = new OnPasswordResetRequested(
            enqueue,
            recipients,
            (token: string) =>
              `${config.appBaseUrl}/redefinir-senha?token=${encodeURIComponent(token)}`,
          );
          registry.register(
            PASSWORD_RESET_REQUESTED_EVENT,
            OnPasswordResetRequested.HANDLER_NAME,
            (e) => handler.handle(e),
          );
          return true;
        },
      },
      {
        provide: EMAIL_VERIFICATION_HANDLER,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          recipients: { getContactEmail(userId: string): Promise<string | null> },
        ) => {
          const handler = new OnEmailVerificationRequested(
            enqueue,
            recipients,
            (token: string) =>
              `${config.appBaseUrl}/verificar-email?token=${encodeURIComponent(token)}`,
          );
          registry.register(
            EMAIL_VERIFICATION_REQUESTED,
            OnEmailVerificationRequested.HANDLER_NAME,
            (e) => handler.handle(e),
          );
          return true;
        },
      },
    ];

    return {
      module: AppModule,
      imports: [
        PlatformModule.forRoot(config),
        NotificationsModule.register({
          pollMs: config.notificationsPollMs,
          channelProvider: {
            provide: NOTIFICATION_TOKENS.CHANNEL,
            inject: [TOKENS.LOGGER],
            useFactory: (logger: Logger) =>
              config.emailDriver === 'memory'
                ? new InMemoryEmailChannel()
                : new ConsoleEmailChannel(logger),
          },
        }),
        IdentityModule.register({
          accessTtlMs: config.sessionTtlMin * 60_000,
          refreshTtlMs: config.refreshTtlDays * 24 * 60 * 60_000,
          resetTokenTtlMs: config.resetTokenTtlMin * 60_000,
          resetResendCooldownMs: config.resetResendCooldownSec * 1000,
          emailVerificationTtlMs: config.emailVerificationTtlMin * 60_000,
          emailVerificationResendCooldownMs: config.emailVerificationResendCooldownSec * 1000,
          cookieSecure: config.cookieSecure,
          totpEncKey: config.totpEncKey,
          totpChallengeTtlMs: config.totpChallengeTtlMin * 60_000,
          totpIssuer: config.totpIssuer,
        }),
      ],
      providers,
    };
  }
}
