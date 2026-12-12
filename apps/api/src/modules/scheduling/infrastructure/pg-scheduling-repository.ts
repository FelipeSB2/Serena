import type { Database } from '../../shared-kernel/public-api';
import type {
  Appointment,
  AppointmentHistoryEntry,
  AppointmentStatus,
} from '../domain/appointment';
import type { InsertAppointmentInput, SchedulingRepository } from '../application/ports';

interface AptRow {
  id: string;
  professional_id: string;
  patient_id: string;
  credit_lot_id: string;
  starts_at: Date;
  ends_at: Date;
  gap_min: number;
  session_duration_min: number;
  status: AppointmentStatus;
  origin: 'PATIENT' | 'ADMIN';
  rescheduled_from: string | null;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
}

interface HistoryRow {
  id: string;
  appointment_id: string;
  transition: AppointmentHistoryEntry['transition'];
  from_status: AppointmentStatus | null;
  to_status: AppointmentStatus;
  actor: string;
  reason: string | null;
  policy_version: number | null;
  credit_outcome: 'RETURN' | 'CONSUME' | null;
  starts_at: Date;
  occurred_at: Date;
}

function toAppointment(r: AptRow): Appointment {
  return {
    id: r.id,
    professionalId: r.professional_id,
    patientId: r.patient_id,
    creditLotId: r.credit_lot_id,
    startsAt: new Date(r.starts_at),
    endsAt: new Date(r.ends_at),
    // blocked_end = ends_at + gap_min (o CHECK da 0019 garante a igualdade).
    blockedEnd: new Date(new Date(r.ends_at).getTime() + r.gap_min * 60_000),
    gapMin: r.gap_min,
    sessionDurationMin: r.session_duration_min,
    status: r.status,
    origin: r.origin,
    rescheduledFrom: r.rescheduled_from,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

function toHistory(r: HistoryRow): AppointmentHistoryEntry {
  return {
    id: r.id,
    appointmentId: r.appointment_id,
    transition: r.transition,
    fromStatus: r.from_status,
    toStatus: r.to_status,
    actor: r.actor,
    reason: r.reason,
    policyVersion: r.policy_version,
    creditOutcome: r.credit_outcome,
    startsAt: new Date(r.starts_at),
    occurredAt: new Date(r.occurred_at),
  };
}

const APT_COLS = `id, professional_id, patient_id, credit_lot_id, starts_at, ends_at,
  gap_min, session_duration_min, status, origin, rescheduled_from, created_by,
  updated_by, created_at, updated_at`;

/**
 * scheduling (M09) sobre PostgreSQL. A EXCLUDE (0019) é o garante estrutural
 * de ausência de conflito: `insert`/`updateSchedule` podem falhar com 23P01 —
 * o chamador traduz para 409 SLOT_TAKEN após o rollback da transação inteira.
 */
export class PgSchedulingRepository implements SchedulingRepository {
  constructor(private readonly db: Database) {}

  async insert(a: InsertAppointmentInput): Promise<void> {
    await this.db.query(
      `INSERT INTO scheduling.appointments
         (id, professional_id, patient_id, credit_lot_id, starts_at, ends_at,
          blocked_range, gap_min, session_duration_min, status, origin,
          rescheduled_from, created_by, updated_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,
               tstzrange($5::timestamptz, $6::timestamptz + $7 * interval '1 min', '[)'),
               $7,$8,$9,$10,NULL,$11,$11,$12,$12)`,
      [
        a.id,
        a.professionalId,
        a.patientId,
        a.creditLotId,
        a.startsAt,
        a.endsAt,
        a.gapMin,
        a.sessionDurationMin,
        a.status,
        a.origin,
        a.createdBy,
        a.now,
      ],
    );
  }

  async findById(id: string): Promise<Appointment | null> {
    const res = await this.db.query<AptRow>(
      `SELECT ${APT_COLS} FROM scheduling.appointments WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? toAppointment(res.rows[0]) : null;
  }

  async updateSchedule(
    id: string,
    expectedStatus: AppointmentStatus,
    patch: {
      startsAt: Date;
      endsAt: Date;
      blockedEnd: Date;
      gapMin: number;
      creditLotId?: string;
      newStatus?: AppointmentStatus;
      actor: string;
      now: Date;
    },
  ): Promise<Appointment | null> {
    // blocked_range é RECOMPUTADO no SQL (o CHECK da 0019 valida a coerência).
    const res = await this.db.query<AptRow>(
      `UPDATE scheduling.appointments
          SET starts_at = $3,
              ends_at = $4,
              blocked_range = tstzrange($3::timestamptz, $4::timestamptz + $5 * interval '1 min', '[)'),
              gap_min = $5,
              credit_lot_id = COALESCE($6, credit_lot_id),
              status = COALESCE($7, status),
              updated_by = $8,
              updated_at = $9
        WHERE id = $1 AND status = $2
        RETURNING ${APT_COLS}`,
      [
        id,
        expectedStatus,
        patch.startsAt,
        patch.endsAt,
        patch.gapMin,
        patch.creditLotId ?? null,
        patch.newStatus ?? null,
        patch.actor,
        patch.now,
      ],
    );
    return res.rows[0] ? toAppointment(res.rows[0]) : null;
  }

  async updateStatus(
    id: string,
    from: AppointmentStatus,
    to: AppointmentStatus,
    actor: string,
    now: Date,
  ): Promise<Appointment | null> {
    const res = await this.db.query<AptRow>(
      `UPDATE scheduling.appointments
          SET status = $3, updated_by = $4, updated_at = $5
        WHERE id = $1 AND status = $2
        RETURNING ${APT_COLS}`,
      [id, from, to, actor, now],
    );
    return res.rows[0] ? toAppointment(res.rows[0]) : null;
  }

  async insertHistory(e: Omit<AppointmentHistoryEntry, 'id'> & { id: string }): Promise<void> {
    await this.db.query(
      `INSERT INTO scheduling.appointment_history
         (id, appointment_id, transition, from_status, to_status, actor, reason,
          policy_version, credit_outcome, starts_at, occurred_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
      [
        e.id,
        e.appointmentId,
        e.transition,
        e.fromStatus,
        e.toStatus,
        e.actor,
        e.reason,
        e.policyVersion,
        e.creditOutcome,
        e.startsAt,
        e.occurredAt,
      ],
    );
  }

  async listHistory(appointmentId: string): Promise<AppointmentHistoryEntry[]> {
    const res = await this.db.query<HistoryRow>(
      `SELECT id, appointment_id, transition, from_status, to_status, actor, reason,
              policy_version, credit_outcome, starts_at, occurred_at
         FROM scheduling.appointment_history
        WHERE appointment_id = $1
        ORDER BY occurred_at ASC, id ASC`,
      [appointmentId],
    );
    return res.rows.map(toHistory);
  }

  async listInRange(professionalId: string, from: Date, to: Date): Promise<Appointment[]> {
    const res = await this.db.query<AptRow>(
      `SELECT ${APT_COLS} FROM scheduling.appointments
        WHERE professional_id = $1 AND starts_at >= $2 AND starts_at < $3
        ORDER BY starts_at ASC`,
      [professionalId, from, to],
    );
    return res.rows.map(toAppointment);
  }

  async listByPatient(professionalId: string, patientId: string): Promise<Appointment[]> {
    const res = await this.db.query<AptRow>(
      `SELECT ${APT_COLS} FROM scheduling.appointments
        WHERE professional_id = $1 AND patient_id = $2
        ORDER BY starts_at DESC`,
      [professionalId, patientId],
    );
    return res.rows.map(toAppointment);
  }

  async findOverdueForAutoClose(cutoff: Date, limit: number): Promise<Appointment[]> {
    const res = await this.db.query<AptRow>(
      `SELECT ${APT_COLS} FROM scheduling.appointments
        WHERE status = 'SCHEDULED' AND ends_at < $1
        ORDER BY ends_at ASC LIMIT $2`,
      [cutoff, limit],
    );
    return res.rows.map(toAppointment);
  }
}
