import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';
import type { Database } from './modules/shared-kernel/public-api';
import { IDENTITY_TOKENS } from './modules/identity/public-api';
import { PgIdentityRepository } from './modules/identity/public-api';
import type { IdentityRepository, TenantDirectory } from './modules/identity/public-api';
import { EMAIL_VERIFICATION_REQUESTED } from './modules/identity/public-api';
import { IdentityModule } from './modules/identity/identity.module';
import { ProfessionalsModule } from './modules/professionals/public-api';
import { PROFESSIONALS_TOKENS } from './modules/professionals/public-api';
import { PgProfessionalsRepository } from './modules/professionals/public-api';
import type { UserDirectory } from './modules/professionals/public-api';
import { PatientsModule } from './modules/patients/public-api';
import { PATIENTS_TOKENS } from './modules/patients/public-api';
import { PgPatientsRepository } from './modules/patients/public-api';
import { CatalogModule } from './modules/catalog/public-api';
import { AvailabilityModule } from './modules/availability/public-api';
import { AVAILABILITY_TOKENS } from './modules/availability/public-api';
import { CancellationPolicyModule } from './modules/cancellation-policy/public-api';
import { SchedulingModule } from './modules/scheduling/public-api';
import { PgSchedulingRepository } from './modules/scheduling/public-api';
import {
  APPOINTMENT_COMPLETED,
  APPOINTMENT_NO_SHOW,
  PATIENT_OUT_OF_CREDITS,
} from './modules/scheduling/public-api';
import { PaymentsModule } from './modules/payments/public-api';
import { CreditsModule } from './modules/credits/public-api';
import { PurchasesModule } from './modules/purchases/public-api';
import { PACKAGE_NEAR_EXPIRY } from './modules/purchases/public-api';
import {
  AuditModule,
  registerAuditJobEventHandlers,
  AUDIT_TOKENS,
} from './modules/audit/public-api';
import type { AuditRecorder } from './modules/audit/public-api';
import { DashboardModule } from './modules/dashboard/public-api';
import { DASHBOARD_TOKENS } from './modules/dashboard/public-api';
import {
  ConsoleEmailChannel,
  InMemoryEmailChannel,
  NOTIFICATION_TOKENS,
  OnAppointmentAwaitingReschedule,
  OnAppointmentBooked,
  OnAppointmentCancelled,
  OnAppointmentOutcome,
  OnAppointmentRescheduled,
  OnCancelAppointmentReminder,
  OnEmailVerificationRequested,
  OnPackageNearExpiry,
  OnPasswordResetRequested,
  OnPatientOutOfCredits,
  OnProfessionalAppointmentBooked,
  OnProfessionalAppointmentCancelled,
  OnProfessionalAppointmentRescheduled,
  OnProfessionalPurchaseActivated,
  OnProfessionalPurchaseRequested,
  OnPurchaseActivated,
  OnPurchaseExpired,
  OnPurchasePendingExpiryWarning,
  OnPurchaseRequested,
  OnPatientRegistered,
  OnRescheduleAppointmentReminder,
  OnScheduleAppointmentReminder,
  APPOINTMENT_AWAITING_EVENT,
  APPOINTMENT_BOOKED_EVENT,
  APPOINTMENT_CANCELLED_EVENT,
  APPOINTMENT_RESCHEDULED_EVENT,
  PASSWORD_RESET_REQUESTED_EVENT,
  PATIENT_REGISTERED_EVENT,
  PURCHASE_ACTIVATED_EVENT,
  PURCHASE_EXPIRED_EVENT,
  PURCHASE_PENDING_EXPIRY_WARNING_EVENT,
  PURCHASE_REQUESTED_EVENT,
} from './modules/notifications/public-api';
import type { EnqueueNotification } from './modules/notifications/public-api';
import { PgNotificationRepository } from './modules/notifications/public-api';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TOKENS } from './modules/shared-kernel/public-api';
import type { Clock, EventHandlerRegistry, Logger } from './modules/shared-kernel/public-api';
import type { AppConfig } from './platform/config/config';
import { PlatformModule } from './platform/platform.module';

/** Registro do consumidor de PasswordResetRequested.v1 (rodará dentro do dispatcher). */
const PASSWORD_RESET_HANDLER = Symbol('PasswordResetHandlerRegistration');
/** Registro do consumidor de EmailVerificationRequested.v1 (F1.2). */
const EMAIL_VERIFICATION_HANDLER = Symbol('EmailVerificationHandlerRegistration');
/** Registros dos consumidores de eventos de compra (F2.4 — e-mails de pagamento). */
const PURCHASE_EMAIL_HANDLERS = Symbol('PurchaseEmailHandlersRegistration');
/** Registro do consumidor de PatientRegistered.v1 (F1.5 resto D-F1.5-12 — convite). */
const PATIENT_INVITE_HANDLER = Symbol('PatientInviteHandlerRegistration');
/** Registros dos consumidores de eventos de agendamento (F3.4 — e-mails de sessão). */
const APPOINTMENT_EMAIL_HANDLERS = Symbol('AppointmentEmailHandlersRegistration');
/** F5.1: lembretes com send_at — agenda no book, troca na remarcação, cancela no cancelamento. */
const APPOINTMENT_REMINDER_HANDLERS = Symbol('AppointmentReminderHandlersRegistration');
/** F5.2: mapa operacional da spec §10 — lado profissional + saldo reduzido do paciente. */
const SPEC10_OPERATIONAL_HANDLERS = Symbol('Spec10OperationalHandlersRegistration');
/** F4.1: consumidores de eventos de JOB com efeito financeiro (trilha de auditoria). */
const AUDIT_JOB_EVENT_HANDLERS = Symbol('AuditJobEventHandlersRegistration');

/**
 * F1.4 (D-F1.4-5): adapters das portas estruturais identity ↔ professionals. Ambos são
 * SELF-CONTAINED sobre TOKENS.DATABASE (@Global do PlatformModule) porque providers
 * passados nas opções de um módulo só resolvem tokens globais no seu contexto. Cada
 * adapter usa o repositório PG EXPORTADO pelo módulo dono — zero SQL cruzado aqui.
 */
function tenantDirectoryProvider(): Provider {
  return {
    provide: IDENTITY_TOKENS.TENANT_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database): TenantDirectory => {
      const repo = new PgProfessionalsRepository(db);
      return {
        getProfessionalIdForUser: async (userId: string) =>
          (await repo.findByUserId(userId))?.id ?? null,
      };
    },
  };
}

function userDirectoryProvider(): Provider {
  return {
    provide: PROFESSIONALS_TOKENS.USER_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database): UserDirectory => {
      const repo: Pick<IdentityRepository, 'findById'> = new PgIdentityRepository(db);
      return {
        getUserForProfessional: async (userId: string) => {
          const u = await repo.findById(userId);
          return u ? { id: u.id, role: u.role, status: u.status } : null;
        },
      };
    },
  };
}

/** F1.5: e-mail da conta autenticada para o autocadastro de pacientes (D-F1.5-6). */
function accountDirectoryProvider(): Provider {
  return {
    provide: PATIENTS_TOKENS.ACCOUNT_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => {
      const repo: Pick<IdentityRepository, 'getContactEmail'> = new PgIdentityRepository(db);
      return { getEmail: (userId: string) => repo.getContactEmail(userId) };
    },
  };
}

function patientDirectoryProvider(): Provider {
  // F2.4: eventos de compra carregam patientId — o diretório de pacientes vem do
  // módulo patients (repositório exportado; zero SQL cruzado aqui).
  return {
    provide: NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => {
      const repo = new PgPatientsRepository(db);
      return {
        getPatientContactEmail: async (patientId: string) =>
          (await repo.findById(patientId))?.email ?? null,
      };
    },
  };
}

/** F4.2: fuso IANA da profissional para o dashboard (indicadores diários/semanais). */
function dashboardTimezoneProvider(): Provider {
  return {
    provide: DASHBOARD_TOKENS.TIMEZONE_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => {
      const repo = new PgProfessionalsRepository(db);
      return {
        getTimezone: async (professionalId: string) =>
          (await repo.findById(professionalId))?.timezone ?? null,
      };
    },
  };
}

function professionalTimezoneProvider(): Provider {
  // F3.4: fuso IANA da profissional (D-14) para os e-mails de agendamento.
  return {
    provide: NOTIFICATION_TOKENS.PROFESSIONAL_DIRECTORY,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => {
      const repo = new PgProfessionalsRepository(db);
      return {
        getTimezone: async (professionalId: string) =>
          (await repo.findById(professionalId))?.timezone ?? null,
      };
    },
  };
}

function professionalContactProvider(): Provider {
  // F5.2: e-mail da profissional (avisos operacionais da spec §10) —
  // professionals resolve o user_id, identity resolve o e-mail.
  return {
    provide: NOTIFICATION_TOKENS.PROFESSIONAL_CONTACT,
    inject: [TOKENS.DATABASE, IDENTITY_TOKENS.REPOSITORY],
    useFactory: (db: Database, identity: IdentityRepository) => {
      const repo = new PgProfessionalsRepository(db);
      return {
        getProfessionalContactEmail: async (professionalId: string) => {
          const professional = await repo.findById(professionalId);
          if (!professional) return null;
          return identity.getContactEmail(professional.userId);
        },
      };
    },
  };
}

function patientNameProvider(): Provider {
  // F5.2: nome de exibição do paciente p/ os e-mails da profissional.
  return {
    provide: NOTIFICATION_TOKENS.PATIENT_NAME,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => {
      const repo = new PgPatientsRepository(db);
      return {
        getPatientName: async (patientId: string) =>
          (await repo.findById(patientId))?.fullName ?? null,
      };
    },
  };
}

/** Composition root: o único lugar que conhece todos os módulos e escolhe os adapters. */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    const providers: Provider[] = [
      patientDirectoryProvider(),
      professionalTimezoneProvider(),
      professionalContactProvider(),
      patientNameProvider(),
      {
        // F5.2: lado PROFISSIONAL do mapa da spec §10 (novo agendamento,
        // cancelamento, remarcação, pacote adquirido/pagamento confirmado,
        // pacote perto de vencer, paciente sem créditos) + lado PACIENTE do
        // saldo reduzido (fechamento realizado/falta). Registrados no mesmo
        // dispatcher (ADR-0005 §7): notifications só consome eventos.
        provide: SPEC10_OPERATIONAL_HANDLERS,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
          NOTIFICATION_TOKENS.PROFESSIONAL_CONTACT,
          NOTIFICATION_TOKENS.PATIENT_NAME,
          NOTIFICATION_TOKENS.PROFESSIONAL_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          patients: { getPatientContactEmail(patientId: string): Promise<string | null> },
          professionals: { getProfessionalContactEmail(id: string): Promise<string | null> },
          names: { getPatientName(patientId: string): Promise<string | null> },
          timezones: { getTimezone(professionalId: string): Promise<string | null> },
        ) => {
          // Agendamentos — profissional.
          const booked = new OnProfessionalAppointmentBooked(
            enqueue,
            professionals,
            names,
            timezones,
          );
          registry.register(
            APPOINTMENT_BOOKED_EVENT,
            OnProfessionalAppointmentBooked.HANDLER_NAME,
            (e) => booked.handle(e),
          );
          const cancelled = new OnProfessionalAppointmentCancelled(
            enqueue,
            professionals,
            names,
            timezones,
          );
          registry.register(
            APPOINTMENT_CANCELLED_EVENT,
            OnProfessionalAppointmentCancelled.HANDLER_NAME,
            (e) => cancelled.handle(e),
          );
          const rescheduled = new OnProfessionalAppointmentRescheduled(
            enqueue,
            professionals,
            names,
            timezones,
          );
          registry.register(
            APPOINTMENT_RESCHEDULED_EVENT,
            OnProfessionalAppointmentRescheduled.HANDLER_NAME,
            (e) => rescheduled.handle(e),
          );
          // Fechamento (realizada/falta) — paciente, saldo reduzido.
          const outcome = new OnAppointmentOutcome(enqueue, patients, timezones);
          registry.register(APPOINTMENT_COMPLETED, OnAppointmentOutcome.HANDLER_NAME, (e) =>
            outcome.handle(e),
          );
          registry.register(APPOINTMENT_NO_SHOW, OnAppointmentOutcome.HANDLER_NAME, (e) =>
            outcome.handle(e),
          );
          // Paciente sem créditos — profissional (aviso operacional).
          const outOfCredits = new OnPatientOutOfCredits(enqueue, professionals, names);
          registry.register(PATIENT_OUT_OF_CREDITS, OnPatientOutOfCredits.HANDLER_NAME, (e) =>
            outOfCredits.handle(e),
          );
          // Compras — profissional (pedido + pagamento confirmado).
          const requested = new OnProfessionalPurchaseRequested(enqueue, professionals, names);
          registry.register(
            PURCHASE_REQUESTED_EVENT,
            OnProfessionalPurchaseRequested.HANDLER_NAME,
            (e) => requested.handle(e),
          );
          const activated = new OnProfessionalPurchaseActivated(enqueue, professionals, names);
          registry.register(
            PURCHASE_ACTIVATED_EVENT,
            OnProfessionalPurchaseActivated.HANDLER_NAME,
            (e) => activated.handle(e),
          );
          // Pacote ativo perto de vencer (§9.6 passo 5) — paciente e profissional.
          const nearExpiry = OnPackageNearExpiry.handlers(enqueue, patients, professionals, names);
          registry.register(PACKAGE_NEAR_EXPIRY, nearExpiry.patient.name, (e) =>
            nearExpiry.patient.handle(e),
          );
          registry.register(PACKAGE_NEAR_EXPIRY, nearExpiry.professional.name, (e) =>
            nearExpiry.professional.handle(e),
          );
          return true;
        },
      },
      {
        // F4.1: trilha de auditoria dos eventos de JOB (expiração de lotes,
        // expiração/aviso de compras) — ator system, source 'job'.
        provide: AUDIT_JOB_EVENT_HANDLERS,
        inject: [TOKENS.EVENT_HANDLER_REGISTRY, AUDIT_TOKENS.RECORDER],
        useFactory: (registry: EventHandlerRegistry, audit: AuditRecorder) => {
          registerAuditJobEventHandlers(registry, audit);
          return true;
        },
      },
      {
        // Ponte estrutural identity → notifications (ADR-0005 §7): o diretório de
        // destinatários é o repositório do identity; notifications não importa identity.
        provide: NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        inject: [IDENTITY_TOKENS.REPOSITORY],
        useFactory: (repo: IdentityRepository) => ({
          getContactEmail: (userId: string) => repo.getContactEmail(userId),
        }),
      },
      {
        provide: PASSWORD_RESET_HANDLER,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          recipients: { getContactEmail(userId: string): Promise<string | null> },
        ) => {
          const handler = new OnPasswordResetRequested(
            enqueue,
            recipients,
            (token: string) =>
              `${config.appBaseUrl}/redefinir-senha?token=${encodeURIComponent(token)}`,
          );
          registry.register(
            PASSWORD_RESET_REQUESTED_EVENT,
            OnPasswordResetRequested.HANDLER_NAME,
            (e) => handler.handle(e),
          );
          return true;
        },
      },
      {
        provide: EMAIL_VERIFICATION_HANDLER,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.RECIPIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          recipients: { getContactEmail(userId: string): Promise<string | null> },
        ) => {
          const handler = new OnEmailVerificationRequested(
            enqueue,
            recipients,
            (token: string) =>
              `${config.appBaseUrl}/verificar-email?token=${encodeURIComponent(token)}`,
          );
          registry.register(
            EMAIL_VERIFICATION_REQUESTED,
            OnEmailVerificationRequested.HANDLER_NAME,
            (e) => handler.handle(e),
          );
          return true;
        },
      },
      {
        // F2.4: e-mails do fluxo de compra (instruções, confirmação consolidada,
        // aviso de expiração e expiração) — todos ao PACIENTE da compra.
        provide: PURCHASE_EMAIL_HANDLERS,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          patients: { getPatientContactEmail(patientId: string): Promise<string | null> },
        ) => {
          const onRequested = new OnPurchaseRequested(enqueue, patients);
          registry.register(PURCHASE_REQUESTED_EVENT, OnPurchaseRequested.HANDLER_NAME, (e) =>
            onRequested.handle(e),
          );
          const onActivated = new OnPurchaseActivated(enqueue, patients);
          registry.register(PURCHASE_ACTIVATED_EVENT, OnPurchaseActivated.HANDLER_NAME, (e) =>
            onActivated.handle(e),
          );
          const onWarning = new OnPurchasePendingExpiryWarning(enqueue, patients);
          registry.register(
            PURCHASE_PENDING_EXPIRY_WARNING_EVENT,
            OnPurchasePendingExpiryWarning.HANDLER_NAME,
            (e) => onWarning.handle(e),
          );
          const onExpired = new OnPurchaseExpired(enqueue, patients);
          registry.register(PURCHASE_EXPIRED_EVENT, OnPurchaseExpired.HANDLER_NAME, (e) =>
            onExpired.handle(e),
          );
          return true;
        },
      },
      {
        // F1.5 (resto D-F1.5-12): linha offline criada pela psicóloga → convite por e-mail
        // com o link da página de cadastro. A conexão conta↔perfil é pelo MESMO e-mail
        // (claim D-F1.5-6); o texto do convite pede isso explicitamente.
        provide: PATIENT_INVITE_HANDLER,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          patients: { getPatientContactEmail(patientId: string): Promise<string | null> },
        ) => {
          const handler = new OnPatientRegistered(
            enqueue,
            patients,
            () => `${config.appBaseUrl}/criar-conta`,
          );
          registry.register(PATIENT_REGISTERED_EVENT, OnPatientRegistered.HANDLER_NAME, (e) =>
            handler.handle(e),
          );
          return true;
        },
      },
      {
        // F3.4: e-mails do fluxo de agendamento (confirmação, remarcação,
        // cancelamento com desfecho do crédito, aguardando remarcação) — todos
        // ao PACIENTE, horários no fuso da profissional (D-14), conteúdo neutro.
        provide: APPOINTMENT_EMAIL_HANDLERS,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
          NOTIFICATION_TOKENS.PROFESSIONAL_DIRECTORY,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          enqueue: EnqueueNotification,
          patients: { getPatientContactEmail(patientId: string): Promise<string | null> },
          timezones: { getTimezone(professionalId: string): Promise<string | null> },
        ) => {
          const booked = new OnAppointmentBooked(enqueue, patients, timezones);
          registry.register(APPOINTMENT_BOOKED_EVENT, OnAppointmentBooked.HANDLER_NAME, (e) =>
            booked.handle(e),
          );
          const rescheduled = new OnAppointmentRescheduled(enqueue, patients, timezones);
          registry.register(
            APPOINTMENT_RESCHEDULED_EVENT,
            OnAppointmentRescheduled.HANDLER_NAME,
            (e) => rescheduled.handle(e),
          );
          const cancelled = new OnAppointmentCancelled(enqueue, patients, timezones);
          registry.register(APPOINTMENT_CANCELLED_EVENT, OnAppointmentCancelled.HANDLER_NAME, (e) =>
            cancelled.handle(e),
          );
          const awaiting = new OnAppointmentAwaitingReschedule(enqueue, patients, timezones);
          registry.register(
            APPOINTMENT_AWAITING_EVENT,
            OnAppointmentAwaitingReschedule.HANDLER_NAME,
            (e) => awaiting.handle(e),
          );
          return true;
        },
      },
      {
        // F5.1 (M11 timers, D-12): lembrete da sessão com send_at = início −
        // REMINDER_LEAD_HOURS (default 24 h); cancelado por dedupe no
        // cancelamento/aguardando-remarcação; trocado pelo novo horário na
        // remarcação. Respeita a preferência do paciente (lembretes desligáveis).
        provide: APPOINTMENT_REMINDER_HANDLERS,
        inject: [
          TOKENS.EVENT_HANDLER_REGISTRY,
          NOTIFICATION_TOKENS.REPOSITORY,
          NOTIFICATION_TOKENS.ENQUEUE,
          NOTIFICATION_TOKENS.PATIENT_DIRECTORY,
          NOTIFICATION_TOKENS.PROFESSIONAL_DIRECTORY,
          TOKENS.CLOCK,
        ],
        useFactory: (
          registry: EventHandlerRegistry,
          repo: PgNotificationRepository,
          enqueue: EnqueueNotification,
          patients: { getPatientContactEmail(patientId: string): Promise<string | null> },
          timezones: { getTimezone(professionalId: string): Promise<string | null> },
          clock: Clock,
        ) => {
          const lead = config.reminderLeadHours;
          const schedule = new OnScheduleAppointmentReminder(
            repo,
            enqueue,
            patients,
            timezones,
            clock,
            lead,
          );
          registry.register(
            APPOINTMENT_BOOKED_EVENT,
            OnScheduleAppointmentReminder.HANDLER_NAME,
            (e) => schedule.handle(e),
          );
          const resched = new OnRescheduleAppointmentReminder(
            repo,
            enqueue,
            patients,
            timezones,
            clock,
            lead,
          );
          registry.register(
            APPOINTMENT_RESCHEDULED_EVENT,
            OnRescheduleAppointmentReminder.HANDLER_NAME,
            (e) => resched.handle(e),
          );
          const cancel = new OnCancelAppointmentReminder(repo);
          registry.register(
            APPOINTMENT_CANCELLED_EVENT,
            OnCancelAppointmentReminder.HANDLER_NAME,
            (e) => cancel.handle(e),
          );
          registry.register(
            APPOINTMENT_AWAITING_EVENT,
            OnCancelAppointmentReminder.HANDLER_NAME,
            (e) => cancel.handle(e),
          );
          return true;
        },
      },
    ];

    return {
      module: AppModule,
      imports: [
        PlatformModule.forRoot(config),
        NotificationsModule.register({
          pollMs: config.notificationsPollMs,
          channelProvider: {
            provide: NOTIFICATION_TOKENS.CHANNEL,
            inject: [TOKENS.LOGGER],
            useFactory: (logger: Logger) =>
              config.emailDriver === 'memory'
                ? new InMemoryEmailChannel()
                : new ConsoleEmailChannel(logger),
          },
        }),
        IdentityModule.register({
          accessTtlMs: config.sessionTtlMin * 60_000,
          refreshTtlMs: config.refreshTtlDays * 24 * 60 * 60_000,
          resetTokenTtlMs: config.resetTokenTtlMin * 60_000,
          resetResendCooldownMs: config.resetResendCooldownSec * 1000,
          emailVerificationTtlMs: config.emailVerificationTtlMin * 60_000,
          emailVerificationResendCooldownMs: config.emailVerificationResendCooldownSec * 1000,
          totpEncKey: config.totpEncKey,
          totpChallengeTtlMs: config.totpChallengeTtlMin * 60_000,
          totpIssuer: config.totpIssuer,
          initialChangeTtlMs: config.initialChangeTtlMin * 60_000,
          tenantDirectoryProvider: tenantDirectoryProvider(),
        }),
        ProfessionalsModule.register({
          userDirectoryProvider: userDirectoryProvider(),
        }),
        PatientsModule.register({
          fieldEncKey: config.fieldEncKey,
          accountDirectoryProvider: accountDirectoryProvider(),
        }),
        CatalogModule.register(),
        AvailabilityModule.register({
          // F3.3: a grade agora enxerga agendamentos REAIS (porta estrutural
          // ScheduledIntervals — availability continua sem conhecer scheduling).
          scheduledIntervalsProvider: {
            provide: AVAILABILITY_TOKENS.SCHEDULED_INTERVALS,
            inject: [TOKENS.DATABASE],
            useFactory: (db: Database) => {
              const repo = new PgSchedulingRepository(db);
              return {
                listScheduled: async (professionalId: string, from: Date, to: Date) => {
                  const all = await repo.listInRange(professionalId, from, to);
                  // Só SCHEDULED bloqueia a grade (§8.2 — EXCLUDE parcial).
                  return all
                    .filter((a) => a.status === 'SCHEDULED')
                    .map((a) => ({
                      appointmentId: a.id,
                      patientId: a.patientId,
                      start: a.startsAt,
                      end: a.blockedEnd,
                    }));
                },
              };
            },
          },
        }),
        CancellationPolicyModule.register(),
        SchedulingModule.register({
          autoCloseGraceHours: config.autoCloseGraceHours,
          autoClosePollMs: config.autoClosePollMs,
        }),
        PaymentsModule.register(),
        CreditsModule.register(),
        PurchasesModule.register({
          pendingExpiryDays: config.purchasePendingExpiryDays,
          nearExpiryLeadDays: config.purchaseNearExpiryLeadDays,
        }),
        AuditModule.register(),
        DashboardModule.register({ timezoneDirectoryProvider: dashboardTimezoneProvider() }),
      ],
      providers,
    };
  }
}
