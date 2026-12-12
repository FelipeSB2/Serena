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
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import { EnqueueNotification } from './application/enqueue-notification';
import type { NotificationChannel } from './application/ports';
import { GetNotificationPreferences } from './application/notification-preferences';
import { UpdateNotificationPreferences } from './application/notification-preferences';
import { SendDueNotifications } from './application/send-due-notifications';
import { PgNotificationRepository } from './infrastructure/pg-notification-repository';
import { NotificationsController } from './interface/notifications.controller';
import { NOTIFICATION_TOKENS } from './public-api';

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
      controllers: [NotificationsController],
      providers: [
        options.channelProvider,
        {
          provide: NOTIFICATION_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgNotificationRepository(db),
        },
        {
          // Porta estrutural p/ patients (D-09: cadastro mais recente do usuário) —
          // mesmo padrão de purchases/credits ('PURCHASES_PATIENTS'/'CREDITS_PATIENTS').
          provide: 'NOTIFICATIONS_PATIENTS',
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database): PatientRepository => new PgPatientsRepository(db),
        },
        {
          provide: NOTIFICATION_TOKENS.ENQUEUE,
          inject: [NOTIFICATION_TOKENS.REPOSITORY, TOKENS.ID_GENERATOR, TOKENS.CLOCK],
          useFactory: (repo: PgNotificationRepository, ids: IdGenerator, clock: Clock) =>
            new EnqueueNotification(repo, ids, clock),
        },
        {
          provide: NOTIFICATION_TOKENS.SEND_DUE,
          inject: [
            NOTIFICATION_TOKENS.REPOSITORY,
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
          provide: NOTIFICATION_TOKENS.GET_PREFERENCES,
          inject: [NOTIFICATION_TOKENS.REPOSITORY],
          useFactory: (repo: PgNotificationRepository) => new GetNotificationPreferences(repo),
        },
        {
          provide: NOTIFICATION_TOKENS.UPDATE_PREFERENCES,
          inject: [NOTIFICATION_TOKENS.REPOSITORY, TOKENS.CLOCK],
          useFactory: (repo: PgNotificationRepository, clock: Clock) =>
            new UpdateNotificationPreferences(repo, clock),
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
        NOTIFICATION_TOKENS.REPOSITORY,
        JOB_REGISTRATION,
      ],
    };
  }
}
