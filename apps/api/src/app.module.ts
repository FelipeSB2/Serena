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
  OnPatientRegistered as OnPatientRegisteredConsent,
  PATIENT_REGISTERED_EVENT as PATIENT_REGISTERED_CONSENT_EVENT,
  PRIVACY_TOKENS,
  PrivacyModule,
} from './modules/privacy/public-api';
import type {
  LiveSessionsGuard,
  PersonalDataProvider,
  PrivacyRepository,
} from './modules/privacy/public-api';
import { AesGcmFieldCipher } from './modules/patients/public-api';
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
/** F6.2 (M14): consentimento do cadastro — privacy consome o PatientRegistered. */
const PRIVACY_CONSENT_HANDLER = Symbol('PrivacyConsentHandlerRegistration');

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

/**
 * F6.2 (M14, LGPD): guarda de sessões vivas — blocking da anonimização enquanto
 * o titular tem agendamento/aguardando remarcação (D-09: qualquer tenant).
 */
function liveSessionsGuardProvider(): Provider<LiveSessionsGuard> {
  return {
    provide: PRIVACY_TOKENS.LIVE_SESSIONS_GUARD,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database) => ({
      hasLiveSessions: async (patientId: string) => {
        const { rows } = await db.query(
          `SELECT 1 FROM scheduling.appointments
            WHERE patient_id = $1 AND status IN ('SCHEDULED', 'AWAITING_RESCHEDULE') LIMIT 1`,
          [patientId],
        );
        return rows.length > 0;
      },
    }),
  };
}

interface PatientAnchorRow {
  id: string;
  user_id: string | null;
  full_name: string;
  email: string;
}

/**
 * F6.2 (M14, LGPD): PersonalDataProvider de cada módulo, na ORDEM de anonimização —
 * notifications primeiro (casa pelo e-mail/nome ORIGINAIS), depois patients, identity;
 * preservados por obrigação legal (scheduling, financial, audit) por último.
 * Escopo do titular (D-09): a linha âncora + as linhas da MESMA conta (a pessoa).
 */
function privacyPersonalDataProviders(config: AppConfig): Provider<PersonalDataProvider[]> {
  return {
    provide: PRIVACY_TOKENS.PERSONAL_DATA_PROVIDERS,
    inject: [TOKENS.DATABASE],
    useFactory: (db: Database): PersonalDataProvider[] => {
      const cipher = new AesGcmFieldCipher(config.fieldEncKey);

      async function anchor(patientId: string): Promise<PatientAnchorRow | null> {
        const { rows } = await db.query<PatientAnchorRow>(
          `SELECT id, user_id, full_name, email FROM patients.patients WHERE id = $1`,
          [patientId],
        );
        return rows[0] ?? null;
      }

      /** Linhas da MESMA conta (a pessoa) — id da âncora OU mesmo user_id. */
      async function personRows(patientId: string): Promise<PatientAnchorRow[]> {
        const a = await anchor(patientId);
        if (!a) return [];
        const { rows } = await db.query<PatientAnchorRow>(
          `SELECT id, user_id, full_name, email FROM patients.patients
            WHERE id = $1 OR (user_id IS NOT NULL AND user_id = $2)`,
          [patientId, a.user_id],
        );
        return rows;
      }

      async function subjectEmails(patientId: string): Promise<string[]> {
        const rows = await personRows(patientId);
        return rows.map((r) => r.email).filter((e) => e && !e.startsWith('anon.'));
      }

      const notifications: PersonalDataProvider = {
        key: 'notifications',
        export: async (patientId) => {
          const emails = await subjectEmails(patientId);
          const name = (await anchor(patientId))?.full_name;
          if (emails.length === 0 || !name) return { patient: [], aboutPatient: [] };
          const { rows } = await db.query<{
            template_key: string;
            status: string;
            recipient: string;
            sent_at: Date | null;
          }>(
            `SELECT template_key, status, recipient, sent_at FROM notifications.notifications
              WHERE recipient = ANY($1::text[]) OR payload->>'patientName' = $2
              ORDER BY created_at DESC LIMIT 200`,
            [emails, name],
          );
          const own = rows.filter((r) => emails.includes(r.recipient));
          const about = rows.filter((r) => !emails.includes(r.recipient));
          return {
            patient: own.map((r) => ({
              templateKey: r.template_key,
              status: r.status,
              sentAt: r.sent_at,
            })),
            aboutPatient: about.map((r) => ({
              templateKey: r.template_key,
              status: r.status,
              sentAt: r.sent_at,
            })),
          };
        },
        anonymize: async (patientId) => {
          const emails = await subjectEmails(patientId);
          const name = (await anchor(patientId))?.full_name;
          const { rowCount } = await db.query(
            `DELETE FROM notifications.notifications
              WHERE recipient = ANY($1::text[]) OR payload->>'patientName' = $2`,
            [emails, name ?? ''],
          );
          return {
            key: 'notifications',
            changed: rowCount ?? 0,
            detail:
              'envios do titular apagados (registro operacional — nem financeiro nem de atendimento)',
          };
        },
      };

      const patientsProvider: PersonalDataProvider = {
        key: 'patients',
        export: async (patientId) => {
          const a = await anchor(patientId);
          if (!a) return null;
          const { rows } = await db.query<{
            professional_id: string;
            full_name: string;
            email: string;
            phone: string | null;
            birth_date: string | null;
            cpf_enc: Buffer | null;
          }>(
            `SELECT professional_id, full_name, email, phone, birth_date, cpf_enc
               FROM patients.patients WHERE id = $1
                OR (user_id IS NOT NULL AND user_id = $2)`,
            [patientId, a.user_id],
          );
          return {
            profiles: rows.map((r) => ({
              tenant: r.professional_id,
              fullName: r.full_name,
              email: r.email,
              phone: r.phone,
              birthDate: r.birth_date,
              cpf: r.cpf_enc ? cipher.decrypt(r.cpf_enc) : null,
            })),
          };
        },
        anonymize: async (patientId) => {
          const a = await anchor(patientId);
          if (!a) return { key: 'patients', changed: 0, detail: 'titular inexistente' };
          const { rowCount } = await db.query(
            `UPDATE patients.patients
                SET full_name = 'Titular anonimizado',
                    email = 'anon.' || id::text || '@serena.invalid',
                    phone = NULL, cpf_enc = NULL, cpf_blind = NULL, birth_date = NULL
              WHERE id = $1 OR (user_id IS NOT NULL AND user_id = $2)`,
            [patientId, a.user_id],
          );
          return {
            key: 'patients',
            changed: rowCount ?? 0,
            detail:
              'identificadores removidos (nome/e-mail anônimos, CPF/nascimento/telefone zerados)',
          };
        },
      };

      const identityProvider: PersonalDataProvider = {
        key: 'identity',
        export: async (patientId) => {
          const a = await anchor(patientId);
          if (!a?.user_id) return { note: 'sem conta vinculada (cadastro offline)' };
          const { rows } = await db.query<{
            email: string;
            name: string;
            role: string;
            email_verified_at: Date | null;
            created_at: Date;
          }>(
            `SELECT email, name, role, email_verified_at, created_at FROM identity.users WHERE id = $1`,
            [a.user_id],
          );
          const u = rows[0];
          if (!u) return { note: 'sem conta vinculada' };
          return {
            email: u.email,
            name: u.name,
            role: u.role,
            emailVerifiedAt: u.email_verified_at,
            createdAt: u.created_at,
          };
        },
        anonymize: async (patientId) => {
          const a = await anchor(patientId);
          if (!a?.user_id) {
            return {
              key: 'identity',
              changed: 0,
              detail: 'sem conta vinculada (cadastro offline)',
            };
          }
          const upd = await db.query(
            `UPDATE identity.users
                SET email = 'anon.' || id::text || '@serena.invalid', name = 'Titular anonimizado'
              WHERE id = $1`,
            [a.user_id],
          );
          const delReset = await db.query(
            `DELETE FROM identity.password_reset_tokens WHERE user_id = $1`,
            [a.user_id],
          );
          const delVerify = await db.query(
            `DELETE FROM identity.email_verification_tokens WHERE user_id = $1`,
            [a.user_id],
          );
          return {
            key: 'identity',
            changed: (upd.rowCount ?? 0) + (delReset.rowCount ?? 0) + (delVerify.rowCount ?? 0),
            detail:
              'conta tornada anônima (login antigo não existe mais); tokens apagados; sessões mantidas (trilha de segurança, sem PII)',
          };
        },
      };

      const schedulingProvider: PersonalDataProvider = {
        key: 'scheduling',
        export: async (patientId) => {
          const { rows } = await db.query<{
            id: string;
            starts_at: Date;
            ends_at: Date;
            status: string;
          }>(
            `SELECT id, starts_at, ends_at, status FROM scheduling.appointments
              WHERE patient_id = $1 ORDER BY starts_at ASC`,
            [patientId],
          );
          return {
            sessions: rows.map((r) => ({
              appointmentId: r.id,
              startsAt: r.starts_at,
              endsAt: r.ends_at,
              status: r.status,
            })),
          };
        },
        anonymize: async () => ({
          key: 'scheduling',
          changed: 0,
          detail:
            'preservado por obrigação legal (registro de atendimento; apenas FKs pseudônimas)',
        }),
      };

      const financialProvider: PersonalDataProvider = {
        key: 'financial',
        export: async (patientId) => {
          const [purchases, lots, ledger, payments] = await Promise.all([
            db.query(
              `SELECT id, status, terms_snapshot, terms_accepted_at, created_at FROM purchases.purchases WHERE patient_id = $1 ORDER BY created_at`,
              [patientId],
            ),
            db.query(
              `SELECT id, origin, total, available, reserved, consumed, expired, expires_at, created_at FROM credits.credit_lots WHERE patient_id = $1 ORDER BY created_at`,
              [patientId],
            ),
            db.query(
              `SELECT operation, quantity, reason, occurred_at FROM credits.ledger_entries WHERE patient_id = $1 ORDER BY occurred_at`,
              [patientId],
            ),
            db.query(
              `SELECT id, status, amount_cents, created_at FROM payments.payments WHERE patient_id = $1 ORDER BY created_at`,
              [patientId],
            ),
          ]);
          return {
            purchases: purchases.rows,
            creditLots: lots.rows,
            ledger: ledger.rows,
            payments: payments.rows,
          };
        },
        anonymize: async () => ({
          key: 'financial',
          changed: 0,
          detail: 'preservado por obrigação legal (integridade do ledger; apenas FKs pseudônimas)',
        }),
      };

      const auditProvider: PersonalDataProvider = {
        key: 'audit',
        export: async (patientId) => {
          const a = await anchor(patientId);
          const { rows } = await db.query<{
            action: string;
            occurred_at: Date;
            entity_id: string;
            reason: string | null;
          }>(
            `SELECT action, occurred_at, entity_id, reason FROM audit.audit_log
              WHERE (actor_kind = 'patient' AND actor_id = $1)
                 OR after::text LIKE $2
              ORDER BY occurred_at DESC LIMIT 200`,
            [a?.user_id, `%"${patientId}"%`],
          );
          return {
            entries: rows.map((r) => ({
              action: r.action,
              occurredAt: r.occurred_at,
              entityId: r.entity_id,
              reason: r.reason,
            })),
          };
        },
        anonymize: async () => ({
          key: 'audit',
          changed: 0,
          detail:
            'trilha imutável por desenho (accountability); e-mails já mascarados na escrita (F4.1)',
        }),
      };

      return [
        notifications,
        patientsProvider,
        identityProvider,
        schedulingProvider,
        financialProvider,
        auditProvider,
      ];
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
        // F6.2 (M14): consentimento do cadastro — o privacy consome o
        // PatientRegistered.v1 e registra o aceite (payload.privacyConsent).
        provide: PRIVACY_CONSENT_HANDLER,
        inject: [TOKENS.EVENT_HANDLER_REGISTRY, PRIVACY_TOKENS.REPOSITORY, TOKENS.CLOCK],
        useFactory: (registry: EventHandlerRegistry, repo: PrivacyRepository, clock: Clock) => {
          const handler = new OnPatientRegisteredConsent(repo, clock);
          registry.register(
            PATIENT_REGISTERED_CONSENT_EVENT,
            OnPatientRegisteredConsent.HANDLER_NAME,
            (e) => handler.handle(e),
          );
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
        PrivacyModule.register({
          documents: {
            termsVersion: config.termsVersion,
            privacyPolicyVersion: config.privacyPolicyVersion,
          },
          guard: liveSessionsGuardProvider(),
          providers: privacyPersonalDataProviders(config),
        }),
        DashboardModule.register({ timezoneDirectoryProvider: dashboardTimezoneProvider() }),
      ],
      providers,
    };
  }
}
