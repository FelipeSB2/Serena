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
import type { ProfessionalRepository } from '../professionals/public-api';
import { PgProfessionalsRepository } from '../professionals/public-api';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import { CreateTemplate } from './application/create-template';
import { ListTemplates } from './application/list-templates';
import { UpdateTemplate } from './application/update-template';
import type { CatalogRepository } from './application/ports';
import { PgCatalogRepository } from './infrastructure/pg-catalog-repository';
import { CatalogController } from './interface/catalog.controller';
import { CATALOG_TOKENS } from './interface/tokens';

/**
 * catalog (M04): modelos comerciais de pacote. Depende de professionals apenas pelo
 * repositório @Global (D-F1.5-10) e das portas do shared-kernel — sem imports de internals.
 */
@Module({})
export class CatalogModule {
  static register(): DynamicModule {
    return {
      module: CatalogModule,
      controllers: [CatalogController],
      providers: [
        {
          provide: CATALOG_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgCatalogRepository(db),
        },
        {
          provide: CATALOG_TOKENS.CREATE,
          inject: [
            CATALOG_TOKENS.REPOSITORY,
            TOKENS.DATABASE,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: CatalogRepository,
            db: Database,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => {
            const professionals: ProfessionalRepository = new PgProfessionalsRepository(db);
            return new CreateTemplate(
              repo,
              professionals,
              ids,
              clock,
              txm,
              publisher,
              events,
              audit,
            );
          },
        },
        {
          provide: CATALOG_TOKENS.UPDATE,
          inject: [
            CATALOG_TOKENS.REPOSITORY,
            TOKENS.DATABASE,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: CatalogRepository,
            db: Database,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => {
            const professionals: ProfessionalRepository = new PgProfessionalsRepository(db);
            return new UpdateTemplate(repo, professionals, clock, txm, publisher, events, audit);
          },
        },
        {
          provide: CATALOG_TOKENS.LIST,
          inject: [CATALOG_TOKENS.REPOSITORY],
          useFactory: (repo: CatalogRepository) => new ListTemplates(repo),
        },
      ],
      exports: [CATALOG_TOKENS.REPOSITORY, CATALOG_TOKENS.LIST],
    };
  }
}
