import type { Database } from '../../shared-kernel/public-api';
import type {
  Payment,
  PaymentKind,
  PaymentMethod,
  PaymentReferenceType,
  PaymentStatus,
} from '../domain/payment';
import type { PaymentListFilters, PaymentsRepository } from '../application/ports';

interface Row {
  id: string;
  professional_id: string;
  patient_id: string;
  reference_type: PaymentReferenceType;
  reference_id: string;
  kind: PaymentKind;
  amount_cents: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  instructions: string;
  external_id: string | null;
  requested_at: Date;
  confirmed_at: Date | null;
  confirmed_by: string | null;
  rejected_at: Date | null;
  rejected_reason: string | null;
  cancelled_at: Date | null;
  refunded_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function toDomain(r: Row): Payment {
  return {
    id: r.id,
    professionalId: r.professional_id,
    patientId: r.patient_id,
    referenceType: r.reference_type,
    referenceId: r.reference_id,
    kind: r.kind,
    amountCents: r.amount_cents,
    currency: r.currency,
    method: r.method,
    status: r.status,
    instructions: r.instructions,
    externalId: r.external_id,
    requestedAt: r.requested_at,
    confirmedAt: r.confirmed_at,
    confirmedBy: r.confirmed_by,
    rejectedAt: r.rejected_at,
    rejectedReason: r.rejected_reason,
    cancelledAt: r.cancelled_at,
    refundedAt: r.refunded_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const COLS = `id, professional_id, patient_id, reference_type, reference_id, kind,
              amount_cents, currency, method, status, instructions, external_id,
              requested_at, confirmed_at, confirmed_by, rejected_at, rejected_reason,
              cancelled_at, refunded_at, created_at, updated_at`;

/** Implementação da porta sobre o schema `payments` (tabela do próprio módulo). */
export class PgPaymentsRepository implements PaymentsRepository {
  constructor(private readonly db: Database) {}

  async insert(
    p: {
      id: string;
      professionalId: string;
      patientId: string;
      referenceType: string;
      referenceId: string;
      kind: string;
      amountCents: number;
      currency: string;
      method: string;
      instructions: string;
      requestedAt: Date;
    },
    now: Date,
  ): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO payments.payments
         (id, professional_id, patient_id, reference_type, reference_id, kind,
          amount_cents, currency, method, status, instructions, requested_at,
          created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING',$10,$11,$12,$12)
       ON CONFLICT (reference_type, reference_id, kind) DO NOTHING`,
      [
        p.id,
        p.professionalId,
        p.patientId,
        p.referenceType,
        p.referenceId,
        p.kind,
        p.amountCents,
        p.currency,
        p.method,
        p.instructions,
        p.requestedAt,
        now,
      ],
    );
    return res.rowCount === 1;
  }

  async findById(id: string): Promise<Payment | null> {
    const res = await this.db.query<Row>(`SELECT ${COLS} FROM payments.payments WHERE id = $1`, [
      id,
    ]);
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async findByReference(referenceType: string, referenceId: string): Promise<Payment | null> {
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM payments.payments
        WHERE reference_type = $1 AND reference_id = $2
        ORDER BY kind, created_at
        LIMIT 1`,
      [referenceType, referenceId],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async confirmIfPending(
    id: string,
    professionalId: string,
    confirmedBy: string,
    now: Date,
  ): Promise<Payment | null> {
    const res = await this.db.query<Row>(
      `UPDATE payments.payments
         SET status = 'CONFIRMED', confirmed_at = $3, confirmed_by = $4, updated_at = $3
       WHERE id = $1 AND professional_id = $2 AND status = 'PENDING'
       RETURNING ${COLS}`,
      [id, professionalId, now, confirmedBy],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async rejectIfPending(
    id: string,
    professionalId: string,
    reason: string,
    now: Date,
  ): Promise<Payment | null> {
    const res = await this.db.query<Row>(
      `UPDATE payments.payments
         SET status = 'REJECTED', rejected_at = $3, rejected_reason = $4, updated_at = $3
       WHERE id = $1 AND professional_id = $2 AND status = 'PENDING'
       RETURNING ${COLS}`,
      [id, professionalId, now, reason],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async cancelIfPending(id: string, professionalId: string, now: Date): Promise<Payment | null> {
    const res = await this.db.query<Row>(
      `UPDATE payments.payments
         SET status = 'CANCELLED', cancelled_at = $3, updated_at = $3
       WHERE id = $1 AND professional_id = $2 AND status = 'PENDING'
       RETURNING ${COLS}`,
      [id, professionalId, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async refundIfConfirmed(id: string, professionalId: string, now: Date): Promise<Payment | null> {
    const res = await this.db.query<Row>(
      `UPDATE payments.payments
         SET status = 'REFUNDED', refunded_at = $3, updated_at = $3
       WHERE id = $1 AND professional_id = $2 AND status = 'CONFIRMED'
       RETURNING ${COLS}`,
      [id, professionalId, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async listByTenant(professionalId: string, filters: PaymentListFilters): Promise<Payment[]> {
    const where: string[] = ['professional_id = $1'];
    const params: unknown[] = [professionalId];
    if (filters.status) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    }
    if (filters.patientId) {
      params.push(filters.patientId);
      where.push(`patient_id = $${params.length}`);
    }
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM payments.payments
         WHERE ${where.join(' AND ')}
         ORDER BY requested_at DESC, id`,
      params,
    );
    return res.rows.map(toDomain);
  }
}
