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
import type { ProfessionalRepository } from '../professionals/public-api';
import { PgProfessionalsRepository } from '../professionals/public-api';
import { GetPatient } from './application/get-patient';
import { RegisterPatient } from './application/register-patient';
import type { AccountDirectory } from './application/register-patient';
import { SetPatientStatus } from './application/set-patient-status';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import { UpdatePatient } from './application/update-patient';
import type { FieldCipher, PatientRepository } from './application/ports';
import { AesGcmFieldCipher } from './infrastructure/field-cipher';
import { PgPatientsRepository } from './infrastructure/pg-patients-repository';
import { PatientsController } from './interface/patients.controller';
import { PATIENTS_TOKENS } from './interface/tokens';

export interface PatientsModuleOptions {
  /** Chave AES-256 (base64/base64url de 32 bytes) — cifra CPF em repouso (D-F1.5-4). */
  fieldEncKey: string;
  /**
   * Porta estrutural p/ identity (e-mail da conta autenticada) — o composition root injeta
   * o adapter self-contained sobre TOKENS.DATABASE (mesmo padrão de F1.4).
   */
  accountDirectoryProvider?: Provider;
}

/**
 * patients (M03). Depende de identity/professionals APENAS via portas estruturais e dos
 * módulos @Global — nunca importa internals de módulos vizinhos.
 */
@Module({})
export class PatientsModule {
  static register(options: PatientsModuleOptions): DynamicModule {
    const accountDirectory: Provider = options.accountDirectoryProvider ?? {
      provide: PATIENTS_TOKENS.ACCOUNT_DIRECTORY,
      useValue: null,
    };
    return {
      module: PatientsModule,
      controllers: [PatientsController],
      providers: [
        {
          provide: PATIENTS_TOKENS.REPOSITORY,
          inject: [TOKENS.DATABASE],
          useFactory: (db: Database) => new PgPatientsRepository(db),
        },
        accountDirectory,
        {
          // Falha no arranque se a chave não decodificar 32 bytes (fail-fast, D-F1.3-2).
          provide: PATIENTS_TOKENS.CIPHER,
          useFactory: (): FieldCipher => new AesGcmFieldCipher(options.fieldEncKey),
        },
        {
          provide: PATIENTS_TOKENS.REGISTER,
          inject: [
            PATIENTS_TOKENS.REPOSITORY,
            TOKENS.DATABASE,
            PATIENTS_TOKENS.ACCOUNT_DIRECTORY,
            PATIENTS_TOKENS.CIPHER,
            TOKENS.ID_GENERATOR,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
          ],
          useFactory: (
            repo: PatientRepository,
            db: Database,
            accounts: AccountDirectory,
            cipher: FieldCipher,
            ids: IdGenerator,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
          ) => {
            const professionals: ProfessionalRepository = new PgProfessionalsRepository(db);
            return new RegisterPatient(
              repo,
              professionals,
              accounts,
              cipher,
              ids,
              clock,
              txm,
              publisher,
              events,
            );
          },
        },
        {
          provide: PATIENTS_TOKENS.GET,
          inject: [PATIENTS_TOKENS.REPOSITORY, PATIENTS_TOKENS.CIPHER],
          useFactory: (repo: PatientRepository, cipher: FieldCipher) =>
            new GetPatient(repo, cipher),
        },
        {
          provide: PATIENTS_TOKENS.UPDATE,
          inject: [
            PATIENTS_TOKENS.REPOSITORY,
            PATIENTS_TOKENS.GET,
            PATIENTS_TOKENS.CIPHER,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
          ],
          useFactory: (
            repo: PatientRepository,
            getPatient: GetPatient,
            cipher: FieldCipher,
            clock: Clock,
            txm: TransactionManager,
          ) => new UpdatePatient(repo, getPatient, cipher, clock, txm),
        },
        {
          provide: PATIENTS_TOKENS.SET_STATUS,
          inject: [
            PATIENTS_TOKENS.REPOSITORY,
            PATIENTS_TOKENS.GET,
            TOKENS.CLOCK,
            TOKENS.TRANSACTION_MANAGER,
            TOKENS.EVENT_PUBLISHER,
            TOKENS.EVENT_FACTORY,
            AUDIT_TOKENS.RECORDER,
          ],
          useFactory: (
            repo: PatientRepository,
            getPatient: GetPatient,
            clock: Clock,
            txm: TransactionManager,
            publisher: EventPublisher,
            events: EventFactory,
            audit: AuditRecorder,
          ) => new SetPatientStatus(repo, getPatient, clock, txm, publisher, events, audit),
        },
      ],
      exports: [PATIENTS_TOKENS.REPOSITORY, PATIENTS_TOKENS.GET],
    };
  }
}
