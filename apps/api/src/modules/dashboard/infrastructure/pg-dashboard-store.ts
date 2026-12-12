import type { Database } from '../../shared-kernel/public-api';
import type {
  AppointmentReportRow,
  DashboardStore,
  DashboardSummary,
  FinancialReportRow,
  OverdueSession,
  ReportPeriod,
  UpcomingAppointment,
} from '../application/ports';

/**
 * dashboard (M13, F4.2) — consultas de leitura sobre os schemas públicos dos
 * módulos (patients, purchases, credits, scheduling, payments). O dia/semana
 * usa o fuso IANA da profissional (D-14) via `AT TIME ZONE $n`.
 */

export class PgDashboardStore implements DashboardStore {
  constructor(private readonly db: Database) {}

  async summary(input: { professionalId: string; timeZone: string }): Promise<DashboardSummary> {
    const { professionalId, timeZone } = input;
    // Um statement por indicador; só as janelas de data usam o fuso ($2) —
    // cada query recebe EXATAMENTE os parâmetros que referencia.
    const [today, week, patients, pending, active, expiring, wallet, overdue] = await Promise.all([
      this.db.query(
        `SELECT count(*)::int AS n FROM scheduling.appointments
          WHERE professional_id = $1 AND status <> 'CANCELLED'
            AND (starts_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date`,
        [professionalId, timeZone],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM scheduling.appointments
          WHERE professional_id = $1 AND status <> 'CANCELLED'
            AND (starts_at AT TIME ZONE $2)::date
                BETWEEN (now() AT TIME ZONE $2)::date AND ((now() AT TIME ZONE $2)::date + 7)`,
        [professionalId, timeZone],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM patients.patients WHERE professional_id = $1 AND status = 'ACTIVE'`,
        [professionalId],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM purchases.purchases WHERE professional_id = $1 AND status = 'PENDING_PAYMENT'`,
        [professionalId],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM purchases.purchases WHERE professional_id = $1 AND status = 'ACTIVE'`,
        [professionalId],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM purchases.purchases
          WHERE professional_id = $1 AND status = 'ACTIVE'
            AND expires_at IS NOT NULL AND expires_at <= now() + interval '7 days'`,
        [professionalId],
      ),
      this.db.query(
        `SELECT coalesce(sum(available), 0)::int AS n FROM credits.credit_lots WHERE professional_id = $1`,
        [professionalId],
      ),
      this.db.query(
        `SELECT count(*)::int AS n FROM scheduling.appointments
          WHERE professional_id = $1 AND status = 'SCHEDULED' AND ends_at < now()`,
        [professionalId],
      ),
    ]);
    const num = (r: { rows: ReadonlyArray<{ n?: unknown }> }) => Number(r.rows[0]?.n ?? 0);
    return {
      appointmentsToday: num(today),
      appointmentsNext7Days: num(week),
      activePatients: num(patients),
      purchasesPendingPayment: num(pending),
      activePackages: num(active),
      expiringPackages: num(expiring),
      walletCredits: num(wallet),
      overdueSessionsCount: num(overdue),
    };
  }

  async upcoming(input: {
    professionalId: string;
    timeZone: string;
    limit: number;
  }): Promise<UpcomingAppointment[]> {
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT a.id, a.starts_at, a.ends_at, a.status, p.full_name
         FROM scheduling.appointments a
         JOIN patients.patients p ON p.id = a.patient_id
        WHERE a.professional_id = $1 AND a.status IN ('SCHEDULED','AWAITING_RESCHEDULE')
          AND a.starts_at >= now()
        ORDER BY a.starts_at ASC LIMIT $2`,
      [input.professionalId, input.limit],
    );
    return rows.map((r) => ({
      appointmentId: String(r.id),
      startsAt: (r.starts_at as Date).toISOString(),
      endsAt: (r.ends_at as Date).toISOString(),
      patientName: String(r.full_name),
      status: String(r.status),
    }));
  }

  async overdue(input: {
    professionalId: string;
    timeZone: string;
    limit: number;
  }): Promise<OverdueSession[]> {
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT a.id, a.starts_at, a.ends_at, p.full_name
         FROM scheduling.appointments a
         JOIN patients.patients p ON p.id = a.patient_id
        WHERE a.professional_id = $1 AND a.status = 'SCHEDULED' AND a.ends_at < now()
        ORDER BY a.ends_at ASC LIMIT $2`,
      [input.professionalId, input.limit],
    );
    return rows.map((r) => ({
      appointmentId: String(r.id),
      startsAt: (r.starts_at as Date).toISOString(),
      endsAt: (r.ends_at as Date).toISOString(),
      patientName: String(r.full_name),
    }));
  }

  async appointmentRows(
    professionalId: string,
    period: ReportPeriod,
  ): Promise<AppointmentReportRow[]> {
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT a.id, a.starts_at, a.status, a.origin, a.patient_id, p.full_name
         FROM scheduling.appointments a
         JOIN patients.patients p ON p.id = a.patient_id
        WHERE a.professional_id = $1 AND a.starts_at >= $2 AND a.starts_at < $3
        ORDER BY a.starts_at ASC`,
      [professionalId, period.from, period.to],
    );
    return rows.map((r) => ({
      appointmentId: String(r.id),
      date: (r.starts_at as Date).toISOString(),
      status: String(r.status),
      origin: String(r.origin),
      patientId: String(r.patient_id),
      patientName: String(r.full_name),
    }));
  }

  async financialRows(professionalId: string, period: ReportPeriod): Promise<FinancialReportRow[]> {
    const { rows } = await this.db.query<Record<string, unknown>>(
      `SELECT pay.id, pay.confirmed_at, pay.amount_cents, p.full_name,
              pu.terms_snapshot->>'name' AS package_name
         FROM payments.payments pay
         JOIN patients.patients p ON p.id = pay.patient_id
         JOIN purchases.purchases pu ON pu.id = pay.reference_id
        WHERE pay.professional_id = $1 AND pay.status = 'CONFIRMED'
          AND pay.confirmed_at >= $2 AND pay.confirmed_at < $3
        ORDER BY pay.confirmed_at ASC`,
      [professionalId, period.from, period.to],
    );
    return rows.map((r) => ({
      paymentId: String(r.id),
      confirmedAt: (r.confirmed_at as Date).toISOString(),
      patientName: String(r.full_name),
      packageName: String(r.package_name ?? '—'),
      amountCents: Number(r.amount_cents),
    }));
  }
}
