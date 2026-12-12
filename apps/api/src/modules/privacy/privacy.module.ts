/**
 * privacy (M14, F6.2): consentimentos versionados (registrados no cadastro via
 * evento PatientRegistered + manual pela profissional) e direitos do titular
 * (exportação/anonimização) com PersonalDataProvider por módulo, injetados no
 * composition root. Privacy é FOLHA: não importa módulos de negócio.
 */
import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import { TOKENS } from '../shared-kernel/public-api';
import type { Clock, Database, IdGenerator } from '../shared-kernel/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import type { AuditRecorder } from '../audit/public-api';
import { PgPrivacyRepository } from './infrastructure/pg-privacy-repository';
import type { PrivacyRepository } from './application/ports';
import type { LiveSessionsGuard, PersonalDataProvider } from './application/ports';
import { RecordConsent } from './application/record-consent';
import { CreateDataSubjectRequest } from './application/data-subject-request';
import { GetConsents, GetDataSubjectRequests } from './application/get-requests';
import { PrivacyController } from './interface/privacy.controller';
import { PRIVACY_TOKENS } from './interface/tokens';

export interface PrivacyModuleOptions {
  /** Versões correntes dos documentos (GET /v1/privacy/documents). */
  documents: { termsVersion: number; privacyPolicyVersion: number };
  /** Provider da guarda de sessões vivas (adapter do root). */
  guard: Provider<LiveSessionsGuard>;
  /** Provider dos PersonalDataProvider na ORDEM de anonimização
   *  (notifications → patients → identity; preservados por último). */
  providers: Provider<PersonalDataProvider[]>;
}

@Module({})
export class PrivacyModule {
  static register(options: PrivacyModuleOptions): DynamicModule {
    const providers: Provider[] = [
      { provide: PRIVACY_TOKENS.DOCUMENTS, useValue: options.documents },
      options.guard,
      options.providers,
      {
        provide: PRIVACY_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE, TOKENS.ID_GENERATOR],
        useFactory: (db: Database, ids: IdGenerator) => new PgPrivacyRepository(db, ids),
      },
      {
        provide: PRIVACY_TOKENS.GET_CONSENTS,
        inject: [PRIVACY_TOKENS.REPOSITORY],
        useFactory: (repo: PrivacyRepository) => new GetConsents(repo),
      },
      {
        provide: PRIVACY_TOKENS.RECORD_CONSENT,
        inject: [PRIVACY_TOKENS.REPOSITORY, TOKENS.CLOCK, AUDIT_TOKENS.RECORDER],
        useFactory: (repo: PrivacyRepository, clock: Clock, audit?: AuditRecorder) =>
          new RecordConsent(repo, clock, audit),
      },
      {
        provide: PRIVACY_TOKENS.CREATE_REQUEST,
        inject: [
          PRIVACY_TOKENS.REPOSITORY,
          PRIVACY_TOKENS.LIVE_SESSIONS_GUARD,
          PRIVACY_TOKENS.PERSONAL_DATA_PROVIDERS,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: PrivacyRepository,
          guard: LiveSessionsGuard,
          providers: PersonalDataProvider[],
          ids: IdGenerator,
          clock: Clock,
          audit?: AuditRecorder,
        ) => new CreateDataSubjectRequest(repo, providers, guard, ids, clock, audit),
      },
      {
        provide: PRIVACY_TOKENS.GET_REQUESTS,
        inject: [PRIVACY_TOKENS.REPOSITORY],
        useFactory: (repo: PrivacyRepository) => new GetDataSubjectRequests(repo),
      },
    ];

    return {
      module: PrivacyModule,
      controllers: [PrivacyController],
      providers,
      // O root injeta o repositório para registrar o OnPatientRegistered no dispatcher.
      exports: [PRIVACY_TOKENS.REPOSITORY],
    };
  }
}
