import { Global, Module } from '@nestjs/common';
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
import { CreateProfessional } from './application/create-professional';
import { GetProfessional } from './application/get-professional';
import { UpdateOwnProfessional } from './application/update-professional';
import type { ProfessionalRepository, UserDirectory } from './application/ports';
import { PgProfessionalsRepository } from './infrastructure/pg-professionals-repository';
import { ProfessionalsController } from './interface/professionals.controller';
import { PROFESSIONALS_TOKENS } from './interface/tokens';

export interface ProfessionalsModuleOptions {
  /**
   * Porta estrutural p/ identity (D-F1.4-5 do plano): o composition root injeta o bridge
   * que consulta o repositório do identity. Default: null (seed CLI usa wiring próprio).
   */
  userDirectoryProvider?: Provider;
}

/**
 * professionals (M02): o tenant do sistema. Depende de identity APENAS via portas
 * estruturais ligadas no composition root — nunca importa internals do módulo vizinho.
 *
 * GLOBAL (F1.5, D-F1.5-10): patients/catalog consomem o repositório e o GetProfessional
 * no próprio contexto DI (precedente IdentityModule D-F1.4-13); o grafo de imports
 * continua governado pelo depcruise (acesso só via public-api).
 */
@Global()
@Module({})
export class ProfessionalsModule {
  static register(options: ProfessionalsModuleOptions = {}): DynamicModule {
    const userDirectory: Provider = options.userDirectoryProvider ?? {
      provide: PROFESSIONALS_TOKENS.USER_DIRECTORY,
      useValue: null,
    };
    return {
      module: ProfessionalsModule,
      controllers: [ProfessionalsController],
      providers: [
        {
          provide: PROFESSIONALS_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgProfessionalsRepository(db),
        },
        userDirectory,
        {
          provide: PROFESSIONALS_TOKENS.CREATE,
          inject: [
            PROFESSIONALS_TOKENS.REPOSITORY,
            PROFESSIONALS_TOKENS.USER_DIRECTORY,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: ProfessionalRepository,
            users: UserDirectory,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) => new CreateProfessional(repo, users, ids, clock, txm, publisher, events),
        },
        {
          provide: PROFESSIONALS_TOKENS.GET,
          inject: [PROFESSIONALS_TOKENS.REPOSITORY],
          useFactory: (repo: ProfessionalRepository) => new GetProfessional(repo),
        },
        {
          provide: PROFESSIONALS_TOKENS.UPDATE,
          inject: [
            PROFESSIONALS_TOKENS.REPOSITORY,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: ProfessionalRepository,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) => new UpdateOwnProfessional(repo, clock, txm, publisher, events),
        },
      ],
      exports: [PROFESSIONALS_TOKENS.REPOSITORY, PROFESSIONALS_TOKENS.GET],
    };
  }
}
