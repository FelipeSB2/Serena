import { buildCsv, formatBRLCents, formatDateTimeLocal } from '../domain/csv';
import type {
  AppointmentReportRow,
  DashboardStore,
  FinancialReportRow,
  ReportPeriod,
  TimezoneDirectory,
} from './ports';

export interface ReportResult {
  kind: 'appointments' | 'financial';
  period: ReportPeriod;
  rows: AppointmentReportRow[] | FinancialReportRow[];
  csv: string;
}

/**
 * dashboard (M13, F4.2) — relatórios do período com exportação CSV (BOM +
 * separador ';', datas no fuso da profissional, valores em R$ pt-BR).
 */
export class GetReport {
  constructor(
    private readonly store: DashboardStore,
    private readonly timezones: TimezoneDirectory,
  ) {}

  async appointments(professionalId: string, period: ReportPeriod): Promise<ReportResult> {
    const rows = await this.store.appointmentRows(professionalId, period);
    const timeZone = (await this.timezones.getTimezone(professionalId)) ?? 'UTC';
    const csv = buildCsv(
      ['Data', 'Paciente', 'Situação', 'Origem', 'ID'],
      rows.map((r) => ({
        Data: formatDateTimeLocal(r.date, timeZone),
        Paciente: r.patientName,
        Situação: r.status,
        Origem: r.origin === 'ADMIN' ? 'Profissional' : 'Paciente',
        ID: r.appointmentId,
      })),
    );
    return { kind: 'appointments', period, rows, csv };
  }

  async financial(professionalId: string, period: ReportPeriod): Promise<ReportResult> {
    const rows = await this.store.financialRows(professionalId, period);
    const timeZone = (await this.timezones.getTimezone(professionalId)) ?? 'UTC';
    const csv = buildCsv(
      ['Confirmado em', 'Paciente', 'Pacote', 'Valor', 'ID'],
      rows.map((r) => ({
        'Confirmado em': formatDateTimeLocal(r.confirmedAt, timeZone),
        Paciente: r.patientName,
        Pacote: r.packageName,
        Valor: formatBRLCents(r.amountCents),
        ID: r.paymentId,
      })),
    );
    return { kind: 'financial', period, rows, csv };
  }
}
