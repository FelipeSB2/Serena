import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type {
  Clock,
  Database,
  EventFactory,
  EventHandlerRegistry,
  EventPublisher,
  IdGenerator,
  JobRegistry,
  TransactionManager,
} from '../shared-kernel/public-api';
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import type { CatalogRepository, TemplateTermsReader } from '../catalog/public-api';
import { PgCatalogRepository, toPackageTerms } from '../catalog/public-api';
import type { PaymentsRepository } from '../payments/public-api';
import { CreatePayment, PgPaymentsRepository } from '../payments/public-api';
import { GrantCredits, RevokeCredits, PgCreditsRepository } from '../credits/public-api';
import { RequestPurchase } from './application/request-purchase';
import { ListPurchases } from './application/list-purchases';
import { OnPaymentChanged } from './application/on-payment-changed';
import { HandleRefund } from './application/handle-refund';
import { ExpireDuePurchases } from './application/expire-due-purchases';
import { WarnDuePurchases } from './application/warn-due-purchases';
import { WarnNearExpiryPurchases } from './application/warn-near-expiry-purchases';
import type { PurchasesRepository } from './application/ports';
import { PgPurchasesRepository } from './infrastructure/pg-purchases-repository';
import { PurchasesController } from './interface/purchases.controller';
import { PURCHASES_TOKENS } from './interface/tokens';

const JOB_REGISTRATION = Symbol('PurchasesJobRegistration');
const HANDLER_REGISTRATIONS = Symbol('PurchasesHandlerRegistrations');

/**
 * purchases (M05, F2.3): a compra com snapshot imutável de termos; reage aos
 * eventos de pagamento (ativação idempotente + concessão de créditos; estorno
 * D-04) e ao prazo D-13 (expira pendentes + cancela o pagamento).
 * Depende de catalog + patients + payments + credits (§7) — sempre via public-api.
 *
 * Os use cases cross-módulo (CreatePayment/GrantCredits/RevokeCredits) são montados
 * aqui sobre os tokens GLOBAIS do platform (Database/Clock/UoW/Outbox), no padrão
 * dos adapters do composition root: instâncias stateless que compartilham a MESMA
 * transação (AsyncLocalStorage do PgUnitOfWork) e o MESMO outbox.
 */
@Module({})
export class PurchasesModule {
  static register(options: {
    pendingExpiryDays: number;
    expirePollMs?: number;
    /** F5.2: antecedência (dias) do aviso de pacote ATIVO perto de vencer (§9.6 passo 5). */
    nearExpiryLeadDays?: number;
    /** Antecedência do aviso prévio D-13 (dias antes do corte; default 2). */
    warnLeadDays?: number;
  }): DynamicModule {
    const providers: Provider[] = [
      {
        provide: PURCHASES_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database) => new PgPurchasesRepository(db),
      },
      {
        provide: 'PURCHASES_PATIENTS',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): PatientRepository => new PgPatientsRepository(db),
      },
      {
        provide: 'PURCHASES_CATALOG',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): CatalogRepository => new PgCatalogRepository(db),
      },
      {
        // Leitor de termos do catálogo: snapshot canônico via toPackageTerms.
        provide: 'PURCHASES_TERMS_READER',
        inject: ['PURCHASES_CATALOG'],
        useFactory: (catalog: CatalogRepository): TemplateTermsReader => ({
          getTemplateTerms: async (templateId) => {
            const t = await catalog.findById(templateId);
            return t ? toPackageTerms(t) : null;
          },
        }),
      },
      {
        provide: 'PURCHASES_PAYMENTS_REPO',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): PaymentsRepository => new PgPaymentsRepository(db),
      },
      {
        provide: 'PURCHASES_CREATE_PAYMENT',
        inject: [
          'PURCHASES_PAYMENTS_REPO',
          'PURCHASES_PATIENTS',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          payments: PaymentsRepository,
          patients: PatientRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new CreatePayment(payments, patients, ids, clock, txm, publisher, events),
      },
      {
        provide: 'PURCHASES_GRANT_CREDITS',
        inject: [
          TOKENS.DATABASE,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          db: Database,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new GrantCredits(new PgCreditsRepository(db), ids, clock, txm, publisher, events),
      },
      {
        provide: 'PURCHASES_REVOKE_CREDITS',
        inject: [
          TOKENS.DATABASE,
          TOKENS.ID_GENERATOR,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          db: Database,
          ids: IdGenerator,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new RevokeCredits(new PgCreditsRepository(db), ids, txm, clock, publisher, events),
      },
      {
        provide: PURCHASES_TOKENS.REQUEST,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          'PURCHASES_PATIENTS',
          'PURCHASES_CATALOG',
          'PURCHASES_TERMS_READER',
          'PURCHASES_CREATE_PAYMENT',
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          patients: PatientRepository,
          catalog: CatalogRepository,
          terms: TemplateTermsReader,
          createPayment: CreatePayment,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new RequestPurchase(
            repo,
            patients,
            catalog,
            terms,
            createPayment,
            ids,
            clock,
            txm,
            publisher,
            events,
            options.pendingExpiryDays,
          ),
      },
      {
        provide: PURCHASES_TOKENS.LIST,
        inject: [PURCHASES_TOKENS.REPOSITORY],
        useFactory: (repo: PurchasesRepository) => new ListPurchases(repo),
      },
      {
        provide: PURCHASES_TOKENS.ON_PAYMENT_CHANGED,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          'PURCHASES_GRANT_CREDITS',
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          grant: GrantCredits,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new OnPaymentChanged(repo, grant, clock, txm, publisher, events),
      },
      {
        provide: PURCHASES_TOKENS.HANDLE_REFUND,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          'PURCHASES_REVOKE_CREDITS',
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          revoke: RevokeCredits,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
        ) => new HandleRefund(repo, revoke, clock, txm, publisher, events),
      },
      {
        provide: PURCHASES_TOKENS.EXPIRE_DUE,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          'PURCHASES_PAYMENTS_REPO',
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          payments: PaymentsRepository,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new ExpireDuePurchases(
            repo,
            payments,
            txm,
            clock,
            publisher,
            events,
            options.pendingExpiryDays,
          ),
      },
      {
        // Consumidores de PaymentChanged.v1 (ativação/rejeição/cancelamento/estorno).
        provide: HANDLER_REGISTRATIONS,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          PURCHASES_TOKENS.ON_PAYMENT_CHANGED,
          PURCHASES_TOKENS.HANDLE_REFUND,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          onPaymentChanged: OnPaymentChanged,
          handleRefund: HandleRefund,
        ) => {
          registry.register(OnPaymentChanged.handles, OnPaymentChanged.HANDLER_NAME, (e) =>
            onPaymentChanged.handle(e),
          );
          registry.register(HandleRefund.handles, HandleRefund.HANDLER_NAME, (e) =>
            handleRefund.handle(e),
          );
          return true;
        },
      },
      {
        provide: PURCHASES_TOKENS.WARN_DUE,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new WarnDuePurchases(
            repo,
            txm,
            clock,
            publisher,
            events,
            options.pendingExpiryDays,
            options.warnLeadDays ?? 2,
          ),
      },
      {
        provide: PURCHASES_TOKENS.WARN_NEAR_EXPIRY,
        inject: [
          PURCHASES_TOKENS.REPOSITORY,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.CLOCK,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
        ],
        useFactory: (
          repo: PurchasesRepository,
          txm: TransactionManager,
          clock: Clock,
          publisher: EventPublisher,
          events: EventFactory,
        ) =>
          new WarnNearExpiryPurchases(
            repo,
            txm,
            clock,
            publisher,
            events,
            options.nearExpiryLeadDays ?? 7,
          ),
      },
      {
        // Job D-13 (expira compras pendentes cujo prazo de pagamento venceu).
        provide: JOB_REGISTRATION,
        inject: [
          TOKENS.JOB_REGISTRY,
          PURCHASES_TOKENS.EXPIRE_DUE,
          PURCHASES_TOKENS.WARN_DUE,
          PURCHASES_TOKENS.WARN_NEAR_EXPIRY,
        ],
        useFactory: (
          jobs: JobRegistry,
          expireDue: ExpireDuePurchases,
          warnDue: WarnDuePurchases,
          warnNearExpiry: WarnNearExpiryPurchases,
        ) => {
          jobs.register({
            name: 'purchases.expire-due',
            intervalMs: options.expirePollMs ?? 60_000,
            run: async () => void (await expireDue.execute()),
          });
          jobs.register({
            name: 'purchases.warn-due-soon',
            intervalMs: options.expirePollMs ?? 60_000,
            run: async () => void (await warnDue.execute()),
          });
          jobs.register({
            name: 'purchases.warn-active-near-expiry',
            intervalMs: options.expirePollMs ?? 60_000,
            run: async () => void (await warnNearExpiry.execute()),
          });
          return true;
        },
      },
    ];

    return {
      module: PurchasesModule,
      controllers: [PurchasesController],
      providers,
      exports: [
        PURCHASES_TOKENS.REPOSITORY,
        PURCHASES_TOKENS.LIST,
        PURCHASES_TOKENS.EXPIRE_DUE,
        PURCHASES_TOKENS.WARN_DUE,
        PURCHASES_TOKENS.WARN_NEAR_EXPIRY,
      ],
    };
  }
}
