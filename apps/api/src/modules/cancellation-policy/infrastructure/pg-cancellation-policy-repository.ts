import type { Database } from '../../shared-kernel/public-api';
import type { CancellationPolicy, CreditOutcome } from '../domain/policy';
import type { CancellationPolicyRepository } from '../application/ports';

interface PolicyRow {
  professional_id: string;
  version: number;
  window_hours: number;
  late_cancel_outcome: CreditOutcome;
  no_show_outcome: CreditOutcome;
  admin_cancel_outcome: 'RETURN';
  reschedule_window_hours: number;
}

function toPolicy(r: PolicyRow): CancellationPolicy {
  return {
    professionalId: r.professional_id,
    version: r.version,
    windowHours: r.window_hours,
    lateCancelOutcome: r.late_cancel_outcome,
    noShowOutcome: r.no_show_outcome,
    adminCancelOutcome: 'RETURN',
    rescheduleWindowHours: r.reschedule_window_hours,
  };
}

/** M10 (F3.2) — repositório PG da política de cancelamento versionada. */
export class PgCancellationPolicyRepository implements CancellationPolicyRepository {
  constructor(private readonly db: Database) {}

  async find(professionalId: string): Promise<CancellationPolicy | null> {
    const res = await this.db.query<PolicyRow>(
      `SELECT professional_id, version, window_hours, late_cancel_outcome,
              no_show_outcome, admin_cancel_outcome, reschedule_window_hours
         FROM cancellation_policy.policies WHERE professional_id = $1`,
      [professionalId],
    );
    return res.rows[0] ? toPolicy(res.rows[0]) : null;
  }

  async upsert(
    professionalId: string,
    values: Omit<CancellationPolicy, 'professionalId' | 'version'>,
    now: Date,
  ): Promise<CancellationPolicy> {
    const res = await this.db.query<PolicyRow>(
      `INSERT INTO cancellation_policy.policies
         (professional_id, window_hours, late_cancel_outcome, no_show_outcome,
          admin_cancel_outcome, reschedule_window_hours, updated_at)
       VALUES ($1, $2, $3, $4, 'RETURN', $5, $6)
       ON CONFLICT (professional_id) DO UPDATE SET
         window_hours = EXCLUDED.window_hours,
         late_cancel_outcome = EXCLUDED.late_cancel_outcome,
         no_show_outcome = EXCLUDED.no_show_outcome,
         admin_cancel_outcome = 'RETURN',
         reschedule_window_hours = EXCLUDED.reschedule_window_hours,
         updated_at = EXCLUDED.updated_at,
         version = cancellation_policy.policies.version + 1
       RETURNING professional_id, version, window_hours, late_cancel_outcome,
                 no_show_outcome, admin_cancel_outcome, reschedule_window_hours`,
      [
        professionalId,
        values.windowHours,
        values.lateCancelOutcome,
        values.noShowOutcome,
        values.rescheduleWindowHours,
        now,
      ],
    );
    return toPolicy(res.rows[0]!);
  }
}
