import type { Database } from '../../shared-kernel/public-api';
import type { Purchase, PurchaseStatus, PurchaseTermsSnapshot } from '../domain/purchase';
import type { PurchaseListFilters, PurchasesRepository } from '../application/ports';

interface Row {
  id: string;
  professional_id: string;
  patient_id: string;
  template_id: string;
  terms_snapshot: PurchaseTermsSnapshot;
  terms_accepted_at: Date;
  status: PurchaseStatus;
  activated_at: Date | null;
  expires_at: Date | null;
  cancelled_at: Date | null;
  rejected_at: Date | null;
  refunded_at: Date | null;
  expiry_warned_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function toDomain(r: Row): Purchase {
  return {
    id: r.id,
    professionalId: r.professional_id,
    patientId: r.patient_id,
    templateId: r.template_id,
    termsSnapshot: r.terms_snapshot,
    termsAcceptedAt: r.terms_accepted_at,
    status: r.status,
    activatedAt: r.activated_at,
    expiresAt: r.expires_at,
    cancelledAt: r.cancelled_at,
    rejectedAt: r.rejected_at,
    refundedAt: r.refunded_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const COLS = `id, professional_id, patient_id, template_id, terms_snapshot,
              terms_accepted_at, status, activated_at, expires_at, cancelled_at,
              rejected_at, refunded_at, expiry_warned_at, created_at, updated_at`;

/** Implementação da porta sobre o schema `purchases` (tabela do próprio módulo). */
export class PgPurchasesRepository implements PurchasesRepository {
  constructor(private readonly db: Database) {}

  async insert(
    p: {
      id: string;
      professionalId: string;
      patientId: string;
      templateId: string;
      termsSnapshot: Purchase['termsSnapshot'];
      termsAcceptedAt: Date;
    },
    now: Date,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO purchases.purchases
         (id, professional_id, patient_id, template_id, terms_snapshot,
          terms_accepted_at, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,'PENDING_PAYMENT',$7,$7)`,
      [
        p.id,
        p.professionalId,
        p.patientId,
        p.templateId,
        JSON.stringify(p.termsSnapshot),
        p.termsAcceptedAt,
        now,
      ],
    );
  }

  async findById(id: string): Promise<Purchase | null> {
    const res = await this.db.query<Row>(`SELECT ${COLS} FROM purchases.purchases WHERE id = $1`, [
      id,
    ]);
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async activateIfPending(
    id: string,
    activatedAt: Date,
    expiresAt: Date,
  ): Promise<Purchase | null> {
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET status = 'ACTIVE', activated_at = $2, expires_at = $3, updated_at = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT'
       RETURNING ${COLS}`,
      [id, activatedAt, expiresAt],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async rejectIfPending(id: string, now: Date): Promise<Purchase | null> {
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET status = 'REJECTED', rejected_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT'
       RETURNING ${COLS}`,
      [id, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async cancelIfPending(id: string, now: Date): Promise<Purchase | null> {
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET status = 'CANCELLED', cancelled_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT'
       RETURNING ${COLS}`,
      [id, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async expireIfPending(id: string, now: Date): Promise<Purchase | null> {
    // expires_at permanece NULL: validade de pacote só existe quando ativa
    // (confirmação + validityDays); o status EXPIRED já conta a história.
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET status = 'EXPIRED', updated_at = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT'
       RETURNING ${COLS}`,
      [id, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async refundIfActive(id: string, now: Date): Promise<Purchase | null> {
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET status = 'REFUNDED', refunded_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'ACTIVE'
       RETURNING ${COLS}`,
      [id, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async listByTenant(professionalId: string, filters: PurchaseListFilters): Promise<Purchase[]> {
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
      `SELECT ${COLS} FROM purchases.purchases
         WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id`,
      params,
    );
    return res.rows.map(toDomain);
  }

  async listByPatient(professionalId: string, patientId: string): Promise<Purchase[]> {
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM purchases.purchases
        WHERE professional_id = $1 AND patient_id = $2
        ORDER BY created_at DESC, id`,
      [professionalId, patientId],
    );
    return res.rows.map(toDomain);
  }

  async findPendingDue(deadline: Date, limit: number): Promise<Purchase[]> {
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM purchases.purchases
        WHERE status = 'PENDING_PAYMENT' AND created_at <= $1
        ORDER BY created_at
        LIMIT $2`,
      [deadline, limit],
    );
    return res.rows.map(toDomain);
  }

  async findPendingToWarn(from: Date, limit: number): Promise<Purchase[]> {
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM purchases.purchases
        WHERE status = 'PENDING_PAYMENT' AND expiry_warned_at IS NULL AND created_at <= $1
        ORDER BY created_at
        LIMIT $2`,
      [from, limit],
    );
    return res.rows.map(toDomain);
  }

  async markExpiryWarned(id: string, now: Date): Promise<Purchase | null> {
    const res = await this.db.query<Row>(
      `UPDATE purchases.purchases
         SET expiry_warned_at = $2, updated_at = $2
       WHERE id = $1 AND status = 'PENDING_PAYMENT' AND expiry_warned_at IS NULL
       RETURNING ${COLS}`,
      [id, now],
    );
    return res.rows[0] ? toDomain(res.rows[0]) : null;
  }

  async findActiveExpiring(upto: Date, limit: number): Promise<Purchase[]> {
    const res = await this.db.query<Row>(
      `SELECT ${COLS} FROM purchases.purchases
        WHERE status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= $1
        ORDER BY expires_at
        LIMIT $2`,
      [upto, limit],
    );
    return res.rows.map(toDomain);
  }
}
