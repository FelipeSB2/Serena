import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type { Clock, Database, IdGenerator, RequestIdContext } from '../shared-kernel/public-api';
import { GetAuditTrail } from './application/get-audit-trail';
import { RecordAudit } from './application/record-audit';
import { VerifyAuditChain } from './application/verify-chain';
import { PgAuditRepository } from './infrastructure/pg-audit-repository';
import { AuditController } from './interface/audit.controller';
import { AUDIT_TOKENS } from './interface/tokens';

/**
 * audit (M12, F4.1) — trilha imutável de ações administrativas. A gravação
 * acontece nos casos de uso de OUTROS módulos (porta `AuditRecorder` — módulo
 * @Global, mesma disciplina de identity/professionals) e nos consumidores de
 * eventos de job; a leitura é HTTP somente para a profissional do tenant.
 */
@Module({})
export class AuditModule {
  static register(): DynamicModule {
    return {
      module: AuditModule,
      global: true, // expõe AUDIT_TOKENS.RECORDER aos casos de uso de negócio
      controllers: [AuditController],
      providers: [
        {
          provide: AUDIT_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgAuditRepository(db),
        },
        {
          provide: AUDIT_TOKENS.RECORDER,
          inject: [
            AUDIT_TOKENS.REPOSITORY,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.REQUEST_ID_CONTEXT,
          ],
          useFactory: (
            repo: PgAuditRepository,
            ids: IdGenerator,
            clock: Clock,
            requestIds: RequestIdContext,
          ) => new RecordAudit(repo, ids, clock, requestIds),
        },
        {
          provide: AUDIT_TOKENS.TRAIL,
          inject: [AUDIT_TOKENS.REPOSITORY],
          useFactory: (repo: PgAuditRepository) => new GetAuditTrail(repo),
        },
        {
          provide: AUDIT_TOKENS.VERIFY_CHAIN,
          inject: [AUDIT_TOKENS.REPOSITORY],
          useFactory: (repo: PgAuditRepository) => new VerifyAuditChain(repo),
        },
      ],
      exports: [AUDIT_TOKENS.RECORDER],
    };
  }
}
