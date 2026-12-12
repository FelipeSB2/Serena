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
import type { PatientRepository } from '../patients/public-api';
import { PgPatientsRepository } from '../patients/public-api';
import { PgProfessionalsRepository } from '../professionals/public-api';
import { PutRules } from './application/put-rules';
import type { AuditRecorder } from '../audit/public-api';
import { AUDIT_TOKENS } from '../audit/public-api';
import { PutSettings } from './application/put-settings';
import { CreateTimeOff } from './application/create-time-off';
import { CreateBlock } from './application/create-block';
import { GetSlots } from './application/get-slots';
import type {
  AvailabilityRepository,
  ProfessionalTimezoneDirectory,
  ScheduledIntervals,
} from './application/ports';
import { EMPTY_SCHEDULED_INTERVALS } from './application/ports';
import { PgAvailabilityRepository } from './infrastructure/pg-availability-repository';
import { AvailabilityController } from './interface/availability.controller';
import { AVAILABILITY_TOKENS } from './interface/tokens';

export interface AvailabilityModuleOptions {
  /**
   * Fuso IANA do profissional (D-14) — adaptador estrutural; o default lê do
   * repositório de professionals (fonte da verdade do cadastro).
   */
  timezoneDirectoryProvider?: Provider;
  /**
   * Agendamentos SCHEDULED no intervalo (grade ocupada + conflitos D-07).
   * Default: vazio (scheduling chega na F3.3 e o composition root sobrepõe).
   */
  scheduledIntervalsProvider?: Provider;
}

/**
 * availability (M08, F3.1): quando a profissional atende e como a grade de
 * horários é gerada. NÃO conhece agendamentos — recebe os intervalos ocupados
 * POR PARÂMETRO (porta `ScheduledIntervals`), o que evita dependência cíclica
 * com scheduling (M09). Depende de professionals (fuso) e patients (tenant do
 * paciente na leitura da grade) — sempre via public-api.
 */
@Module({})
export class AvailabilityModule {
  static register(options: AvailabilityModuleOptions = {}): DynamicModule {
    const providers: Provider[] = [
      {
        provide: AVAILABILITY_TOKENS.REPOSITORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database) => new PgAvailabilityRepository(db),
      },
      {
        provide: 'AVAILABILITY_PATIENTS',
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): PatientRepository => new PgPatientsRepository(db),
      },
      {
        provide: AVAILABILITY_TOKENS.PUT_RULES,
        inject: [
          AVAILABILITY_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: AvailabilityRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) => new PutRules(repo, ids, clock, txm, publisher, events, audit),
      },
      {
        provide: AVAILABILITY_TOKENS.PUT_SETTINGS,
        inject: [
          AVAILABILITY_TOKENS.REPOSITORY,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: AvailabilityRepository,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) => new PutSettings(repo, clock, txm, publisher, events, audit),
      },
      {
        provide: AVAILABILITY_TOKENS.CREATE_TIME_OFF,
        inject: [
          AVAILABILITY_TOKENS.REPOSITORY,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: AvailabilityRepository,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) => new CreateTimeOff(repo, ids, clock, txm, publisher, events, audit),
      },
      {
        provide: AVAILABILITY_TOKENS.CREATE_BLOCK,
        inject: [
          AVAILABILITY_TOKENS.REPOSITORY,
          AVAILABILITY_TOKENS.SCHEDULED_INTERVALS,
          TOKENS.ID_GENERATOR,
          TOKENS.CLOCK,
          TOKENS.TRANSACTION_MANAGER,
          TOKENS.EVENT_PUBLISHER,
          TOKENS.EVENT_FACTORY,
          AUDIT_TOKENS.RECORDER,
        ],
        useFactory: (
          repo: AvailabilityRepository,
          scheduled: ScheduledIntervals,
          ids: IdGenerator,
          clock: Clock,
          txm: TransactionManager,
          publisher: EventPublisher,
          events: EventFactory,
          audit: AuditRecorder,
        ) => new CreateBlock(repo, scheduled, ids, clock, txm, publisher, events, audit),
      },
      {
        provide: AVAILABILITY_TOKENS.GET_SLOTS,
        inject: [
          AVAILABILITY_TOKENS.REPOSITORY,
          AVAILABILITY_TOKENS.TIMEZONE_DIRECTORY,
          AVAILABILITY_TOKENS.SCHEDULED_INTERVALS,
          TOKENS.CLOCK,
        ],
        useFactory: (
          repo: AvailabilityRepository,
          timezoneDirectory: ProfessionalTimezoneDirectory,
          scheduled: ScheduledIntervals,
          clock: Clock,
        ) => new GetSlots(repo, timezoneDirectory, scheduled, clock),
      },
      // Defaults estruturais: fuso lê do repositório de professionals (D-14,
      // zero SQL cruzado — repositório exportado pelo módulo dono); agendamentos
      // vazios até scheduling (F3.3) conectar o adaptador real no composition root.
      options.timezoneDirectoryProvider ?? {
        provide: AVAILABILITY_TOKENS.TIMEZONE_DIRECTORY,
        inject: [TOKENS.DATABASE],
        useFactory: (db: Database): ProfessionalTimezoneDirectory => {
          const repo = new PgProfessionalsRepository(db);
          return {
            getTimezone: async (professionalId) =>
              (await repo.findById(professionalId))?.timezone ?? null,
          };
        },
      },
      options.scheduledIntervalsProvider ?? {
        provide: AVAILABILITY_TOKENS.SCHEDULED_INTERVALS,
        useValue: EMPTY_SCHEDULED_INTERVALS,
      },
    ];

    return {
      module: AvailabilityModule,
      controllers: [AvailabilityController],
      providers,
      exports: [AVAILABILITY_TOKENS.REPOSITORY, AVAILABILITY_TOKENS.GET_SLOTS],
    };
  }
}
