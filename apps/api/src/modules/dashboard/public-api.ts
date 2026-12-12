/** ÚNICO ponto importável do dashboard (M13, F4.2) pelos outros módulos. */
export { DashboardModule } from './dashboard.module';
export { DASHBOARD_TOKENS } from './interface/tokens';
export type {
  DashboardStore,
  DashboardSummary,
  DashboardReport,
  TimezoneDirectory,
  UpcomingAppointment,
  OverdueSession,
  AppointmentReportRow,
  FinancialReportRow,
} from './application/ports';
export { PgDashboardStore } from './infrastructure/pg-dashboard-store';
export { GetDashboard } from './application/get-dashboard';
export { GetReport } from './application/get-report';
export { buildCsv, formatDateTimeLocal, formatBRLCents } from './domain/csv';
