/**
 * dashboard (M13, F4.2) — SOMENTE LEITURA (§7 M13): indicadores e relatórios
 * alimentados por SELECTs sobre os schemas dos módulos de negócio (read model
 * consultando as tabelas públicas — evolui para projeções por eventos só sob
 * gargalo medido). Nenhuma escrita; nenhum UPDATE/DELETE em lugar algum.
 */

export interface UpcomingAppointment {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  patientName: string;
  status: string;
}

export interface OverdueSession {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  patientName: string;
}

export interface DashboardSummary {
  /** Sessões de HOJE no fuso da profissional (não canceladas). */
  appointmentsToday: number;
  /** Sessões dos próximos 7 dias (não canceladas). */
  appointmentsNext7Days: number;
  activePatients: number;
  purchasesPendingPayment: number;
  activePackages: number;
  /** Pacotes ACTIVE vencendo nos próximos 7 dias. */
  expiringPackages: number;
  /** Soma de `available` em todos os lotes (carteira dos pacientes). */
  walletCredits: number;
  /** Sessões SCHEDULED cujo término já passou (pendências de fechamento). */
  overdueSessionsCount: number;
}

export interface DashboardReport {
  summary: DashboardSummary;
  upcoming: UpcomingAppointment[];
  overdue: OverdueSession[];
}

export interface ReportPeriod {
  from: Date;
  to: Date;
}

export interface AppointmentReportRow {
  appointmentId: string;
  date: string; // ISO starts_at
  status: string;
  origin: string;
  patientId: string;
  patientName: string;
}

export interface FinancialReportRow {
  paymentId: string;
  confirmedAt: string;
  patientName: string;
  packageName: string;
  amountCents: number;
}

export interface DashboardStore {
  summary(input: { professionalId: string; timeZone: string }): Promise<DashboardSummary>;
  upcoming(input: {
    professionalId: string;
    timeZone: string;
    limit: number;
  }): Promise<UpcomingAppointment[]>;
  overdue(input: {
    professionalId: string;
    timeZone: string;
    limit: number;
  }): Promise<OverdueSession[]>;
  appointmentRows(professionalId: string, period: ReportPeriod): Promise<AppointmentReportRow[]>;
  financialRows(professionalId: string, period: ReportPeriod): Promise<FinancialReportRow[]>;
}

/** Fuso IANA da profissional (adapter ligado no composition root). */
export interface TimezoneDirectory {
  getTimezone(professionalId: string): Promise<string | null>;
}
