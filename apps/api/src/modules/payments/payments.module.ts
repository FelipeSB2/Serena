import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../shared-kernel/public-api';
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import type { AuditRecorder } from '../audit/public-api';
import { CreatePayment } from './application/create-payment';
import { ConfirmPayment } from './application/confirm-payment';
import { RejectPayment } from './application/reject-payment';
import { CancelPayment } from './application/cancel-payment';
import { RefundPayment } from './application/refund-payment';
import { ListPayments } from './application/list-payments';
import type { PaymentsRepository } from './application/ports';
import { PgPaymentsRepository } from './infrastructure/pg-payments-repository';
import { PaymentsController } from './interface/payments.controller';
import { PAYMENTS_TOKENS } from './interface/tokens';

/**
 * payments (M06, F2.1): registro e ciclo de vida dos pagamentos; única porta de
 * entrada para gateways (MVP: provider manual). Depende de professionals pelo
 * repositório @Global e de patients pela validação no CreatePayment — sem
 * imports de internals (cross-module-only-via-public-api).
 */
@Module({})
export class PaymentsModule {
  static register(): DynamicModule {
    return {
      module: PaymentsModule,
      controllers: [PaymentsController],
      providers: [
        {
          provide: PAYMENTS_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgPaymentsRepository(db),
        },
        {
          provide: PAYMENTS_TOKENS.CREATE,
          inject: [
            PAYMENTS_TOKENS.REPOSITORY,
            TOKENS.DATABASE,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: PaymentsRepository,
            db: Database,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) => {
            const patients: PatientRepository = new PgPatientsRepository(db);
            return new CreatePayment(repo, patients, ids, clock, txm, publisher, events);
          },
        },
        {
          provide: PAYMENTS_TOKENS.CONFIRM,
          inject: [
            PAYMENTS_TOKENS.REPOSITORY,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: PaymentsRepository,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => new ConfirmPayment(repo, clock, txm, publisher, events, audit),
        },
        {
          provide: PAYMENTS_TOKENS.REJECT,
          inject: [
            PAYMENTS_TOKENS.REPOSITORY,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: PaymentsRepository,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => new RejectPayment(repo, clock, txm, publisher, events, audit),
        },
        {
          provide: PAYMENTS_TOKENS.CANCEL,
          inject: [
            PAYMENTS_TOKENS.REPOSITORY,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: PaymentsRepository,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => new CancelPayment(repo, clock, txm, publisher, events, audit),
        },
        {
          provide: PAYMENTS_TOKENS.REFUND,
          inject: [
            PAYMENTS_TOKENS.REPOSITORY,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: PaymentsRepository,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => new RefundPayment(repo, clock, txm, publisher, events, audit),
        },
        {
          provide: PAYMENTS_TOKENS.LIST,
          inject: [PAYMENTS_TOKENS.REPOSITORY],
          useFactory: (repo: PaymentsRepository) => new ListPayments(repo),
        },
      ],
      exports: [PAYMENTS_TOKENS.REPOSITORY, PAYMENTS_TOKENS.CREATE, PAYMENTS_TOKENS.LIST],
    };
  }
}
