import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import {
  TOKENS,
  type Clock,
  type Database,
  type IdGenerator,
  type JobRegistry,
  type Logger,
  type TransactionManager,
} from '../shared-kernel/public-api';
import { EnqueueNotification } from './application/enqueue-notification';
import type { NotificationChannel } from './application/ports';
import { SendDueNotifications } from './application/send-due-notifications';
import { PgNotificationRepository } from './infrastructure/pg-notification-repository';
import { NOTIFICATION_TOKENS } from './public-api';

const REPOSITORY = Symbol('NotificationRepository');
const JOB_REGISTRATION = Symbol('NotificationJobRegistration');

@Module({})
export class NotificationsModule {
  /**
   * O canal é injetado pelo composition root (console, memória ou provedor real).
   * Consumidores de eventos de negócio (ex.: OnPasswordResetRequested) também são
   * registrados pelo composition root, que é quem conhece todos os módulos
   * (ADR-0005 §7 — evita dependência direta entre módulos).
   */
  static register(options: { channelProvider: Provider; pollMs: number }): DynamicModule {
    return {
      module: NotificationsModule,
      global: true, // expõe a API de enfileiramento a qualquer módulo (via tokens da public-api)
      providers: [
        options.channelProvider,
        {
          provide: REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgNotificationRepository(db),
        },
        {
          provide: NOTIFICATION_TOKENS.ENQUEUE,
          inject: [REPOSITORY, TOKENS.ID_GENERATOR, TOKENS.CLOCK],
          useFactory: (repo: PgNotificationRepository, ids: IdGenerator, clock: Clock) =>
            new EnqueueNotification(repo, ids, clock),
        },
        {
          provide: NOTIFICATION_TOKENS.SEND_DUE,
          inject: [
            REPOSITORY,
            NOTIFICATION_TOKENS.CHANNEL,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.CLOCK,
            TOKENS.LOGGER,
          ],
          useFactory: (
            repo: PgNotificationRepository,
            ch: NotificationChannel,
            txm: TransactionManager,
            clock: Clock,
            logger: Logger,
          ) => new SendDueNotifications(repo, ch, txm, clock, logger),
        },
        {
          // Registro do job de envio (efeito colateral intencional na criação do provider).
          provide: JOB_REGISTRATION,
          inject: [TOKENS.JOB_REGISTRY, NOTIFICATION_TOKENS.SEND_DUE],
          useFactory: (jobs: JobRegistry, sender: SendDueNotifications) => {
            jobs.register({
              name: 'notifications.send-due',
              intervalMs: options.pollMs,
              run: async () => void (await sender.execute()),
            });
            return true;
          },
        },
      ],
      exports: [
        NOTIFICATION_TOKENS.ENQUEUE,
        NOTIFICATION_TOKENS.SEND_DUE,
        NOTIFICATION_TOKENS.CHANNEL,
        JOB_REGISTRATION,
      ],
    };
  }
}
