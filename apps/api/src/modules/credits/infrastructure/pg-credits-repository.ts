import type { Database } from '../../shared-kernel/public-api';
import type {
  CreditBalance,
  CreditLot,
  CreditOrigin,
  LedgerEntry,
  LedgerOperation,
} from '../domain/credit';
import type { CreditsRepository, ExpiredLotMove } from '../application/ports';

interface LotRow {
  id: string;
  professional_id: string;
  patient_id: string;
  purchase_id: string | null;
  origin: CreditOrigin;
  total: number;
  available: number;
  reserved: number;
  consumed: number;
  expired: number;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface EntryRow {
  id: string;
  occurred_at: Date;
  professional_id: string;
  patient_id: string;
  lot_id: string;
  operation: LedgerOperation;
  quantity: number;
  reason: string;
  actor: string;
  appointment_id: string | null;
  idempotency_key: string | null;
}

function toLot(r: LotRow): CreditLot {
  return {
    id: r.id,
    professionalId: r.professional_id,
    patientId: r.patient_id,
    purchaseId: r.purchase_id,
    origin: r.origin,
    total: r.total,
    available: r.available,
    reserved: r.reserved,
    consumed: r.consumed,
    expired: r.expired,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toEntry(r: EntryRow): LedgerEntry {
  return {
    id: r.id,
    occurredAt: r.occurred_at,
    professionalId: r.professional_id,
    patientId: r.patient_id,
    lotId: r.lot_id,
    operation: r.operation,
    quantity: r.quantity,
    reason: r.reason,
    actor: r.actor,
    appointmentId: r.appointment_id,
    idempotencyKey: r.idempotency_key,
  };
}

const LOT_COLS = `id, professional_id, patient_id, purchase_id, origin, total,
                  available, reserved, consumed, expired, expires_at, created_at, updated_at`;
const ENTRY_COLS = `id, occurred_at, professional_id, patient_id, lot_id, operation,
                    quantity, reason, actor, appointment_id, idempotency_key`;

/** Implementação da porta sobre o schema `credits` (lotes + ledger append-only). */
export class PgCreditsRepository implements CreditsRepository {
  constructor(private readonly db: Database) {}

  async insertLot(
    lot: {
      id: string;
      professionalId: string;
      patientId: string;
      purchaseId: string | null;
      origin: string;
      total: number;
      expiresAt: Date | null;
    },
    now: Date,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO credits.credit_lots
         (id, professional_id, patient_id, purchase_id, origin, total,
          available, reserved, consumed, expired, expires_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$6,0,0,0,$7,$8,$8)`,
      [
        lot.id,
        lot.professionalId,
        lot.patientId,
        lot.purchaseId,
        lot.origin,
        lot.total,
        lot.expiresAt,
        now,
      ],
    );
  }

  async findLotById(id: string): Promise<CreditLot | null> {
    const res = await this.db.query<LotRow>(
      `SELECT ${LOT_COLS} FROM credits.credit_lots WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? toLot(res.rows[0]) : null;
  }

  async appendLedger(entry: {
    id: string;
    occurredAt: Date;
    professionalId: string;
    patientId: string;
    lotId: string;
    operation: LedgerOperation;
    quantity: number;
    reason: string;
    actor: string;
    appointmentId: string | null;
    idempotencyKey: string | null;
  }): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO credits.ledger_entries
         (id, occurred_at, professional_id, patient_id, lot_id, operation,
          quantity, reason, actor, appointment_id, idempotency_key, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$2)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        entry.id,
        entry.occurredAt,
        entry.professionalId,
        entry.patientId,
        entry.lotId,
        entry.operation,
        entry.quantity,
        entry.reason,
        entry.actor,
        entry.appointmentId,
        entry.idempotencyKey,
      ],
    );
    return res.rowCount === 1;
  }

  async findLotIdByIdempotencyKey(key: string): Promise<string | null> {
    const res = await this.db.query<{ lot_id: string }>(
      `SELECT lot_id FROM credits.ledger_entries WHERE idempotency_key = $1`,
      [key],
    );
    return res.rows[0]?.lot_id ?? null;
  }

  async getBalance(professionalId: string, patientId: string): Promise<CreditBalance> {
    const lots = await this.db.query<LotRow>(
      `SELECT ${LOT_COLS} FROM credits.credit_lots
        WHERE professional_id = $1 AND patient_id = $2
        ORDER BY created_at DESC, id`,
      [professionalId, patientId],
    );
    const sum = (f: keyof Pick<LotRow, 'available' | 'reserved' | 'consumed' | 'expired'>) =>
      lots.rows.reduce((acc, r) => acc + r[f], 0);
    return {
      patientId,
      available: sum('available'),
      reserved: sum('reserved'),
      consumed: sum('consumed'),
      expired: sum('expired'),
      lots: lots.rows.map((r) => ({
        id: r.id,
        origin: r.origin,
        purchaseId: r.purchase_id,
        total: r.total,
        available: r.available,
        expiresAt: r.expires_at?.toISOString() ?? null,
      })),
    };
  }

  async listHistory(
    professionalId: string,
    patientId: string,
    limit: number,
  ): Promise<LedgerEntry[]> {
    const res = await this.db.query<EntryRow>(
      `SELECT ${ENTRY_COLS} FROM credits.ledger_entries
        WHERE professional_id = $1 AND patient_id = $2
        ORDER BY occurred_at DESC, id
        LIMIT $3`,
      [professionalId, patientId, limit],
    );
    return res.rows.map(toEntry);
  }

  async expireDue(now: Date, batchSize: number): Promise<ExpiredLotMove[]> {
    // UPDATE condicional com FOR UPDATE SKIP LOCKED: concorrência entre
    // processos e idempotência entre execuções (a 2ª passada não encontra linha).
    // A quantidade movida vem do CTE (snapshot do available ANTES do update) — a
    // conservação impede derivá-la só das colunas finais.
    const res = await this.db.query<LotRow & { move_qty: number }>(
      `WITH due AS (
         SELECT id, available AS move_qty FROM credits.credit_lots
          WHERE available > 0 AND expires_at IS NOT NULL AND expires_at <= $1
          ORDER BY expires_at
          LIMIT $2
          FOR UPDATE SKIP LOCKED
       )
       UPDATE credits.credit_lots l
          SET available = 0, expired = l.expired + d.move_qty, updated_at = $1
         FROM due d
        WHERE l.id = d.id
        RETURNING l.id, l.professional_id, l.patient_id, l.purchase_id, l.origin,
                  l.total, l.available, l.reserved, l.consumed, l.expired,
                  l.expires_at, l.created_at, l.updated_at, d.move_qty`,
      [now, batchSize],
    );
    return res.rows.map((r) => ({
      lot: toLot(r),
      quantity: r.move_qty,
    }));
  }

  async reverseAvailableOfPurchase(purchaseId: string, now: Date): Promise<ExpiredLotMove[]> {
    // Mesma disciplina do expireDue: UPDATE condicional + snapshot da quantidade
    // no CTE. REVERSE encolhe total e available juntos (conservação intacta);
    // reserved/consumed/expired permanecem — D-04: nunca saldo negativo.
    const res = await this.db.query<LotRow & { move_qty: number }>(
      `WITH rev AS (
         SELECT id, available AS move_qty FROM credits.credit_lots
          WHERE purchase_id = $1 AND available > 0
          ORDER BY created_at
          FOR UPDATE SKIP LOCKED
       )
       UPDATE credits.credit_lots l
          SET available = 0, total = l.total - r.move_qty, updated_at = $2
         FROM rev r
        WHERE l.id = r.id
        RETURNING l.id, l.professional_id, l.patient_id, l.purchase_id, l.origin,
                  l.total, l.available, l.reserved, l.consumed, l.expired,
                  l.expires_at, l.created_at, l.updated_at, r.move_qty`,
      [purchaseId, now],
    );
    return res.rows.map((r) => ({
      lot: toLot(r),
      quantity: r.move_qty,
    }));
  }

  async reserveFromAvailable(input: {
    professionalId: string;
    patientId: string;
    now: Date;
  }): Promise<string | null> {
    // FIFO por validade: o lote que vence primeiro é usado primeiro. Cada
    // UPDATE é condicional (available > 0) — sob carga, quem chega atrasado
    // pega 0 linhas e tenta o próximo; a guarda de conservação (0013) é
    // atômica com a escrita.
    const candidates = await this.db.query<{ id: string }>(
      `SELECT id FROM credits.credit_lots
        WHERE professional_id = $1 AND patient_id = $2 AND available > 0
          AND (expires_at IS NULL OR expires_at > $3)
        ORDER BY expires_at ASC NULLS LAST, created_at ASC`,
      [input.professionalId, input.patientId, input.now],
    );
    for (const c of candidates.rows) {
      const res = await this.db.query(
        `UPDATE credits.credit_lots
            SET available = available - 1, reserved = reserved + 1, updated_at = $2
          WHERE id = $1 AND available > 0`,
        [c.id, input.now],
      );
      if (res.rowCount === 1) return c.id;
    }
    return null;
  }

  async returnReservedToAvailable(lotId: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET available = available + 1, reserved = reserved - 1, updated_at = now()
        WHERE id = $1 AND reserved > 0`,
      [lotId],
    );
    return res.rowCount === 1;
  }

  async consumeReserved(lotId: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET consumed = consumed + 1, reserved = reserved - 1, updated_at = now()
        WHERE id = $1 AND reserved > 0`,
      [lotId],
    );
    return res.rowCount === 1;
  }

  async reduceReservedRetiringTotal(lotId: string): Promise<boolean> {
    // Carência §9.4.3: o crédito sai do lote vencido — reserved e total caem
    // JUNTOS (conservação preservada em ambos os lados da igualdade).
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET reserved = reserved - 1, total = total - 1, updated_at = now()
        WHERE id = $1 AND reserved > 0`,
      [lotId],
    );
    return res.rowCount === 1;
  }

  async returnConsumedToAvailable(lotId: string, now: Date): Promise<boolean> {
    // D-08 (compensação): desfaz consumo indevido em lote ainda válido.
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET available = available + 1, consumed = consumed - 1, updated_at = $2
        WHERE id = $1 AND consumed > 0 AND (expires_at IS NULL OR expires_at > $2)`,
      [lotId, now],
    );
    return res.rowCount === 1;
  }

  async retireConsumedTotal(lotId: string): Promise<boolean> {
    // D-08: o crédito consumido sai do lote VENCIDO (a devolução vira carência).
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET consumed = consumed - 1, total = total - 1, updated_at = now()
        WHERE id = $1 AND consumed > 0`,
      [lotId],
    );
    return res.rowCount === 1;
  }

  async consumeFromAvailable(lotId: string): Promise<boolean> {
    // D-08 (compensação): transforma devolução em consumo — sem saldo, a
    // correção é recusada (CREDIT_ALREADY_SPENT), nunca saldo negativo.
    const res = await this.db.query(
      `UPDATE credits.credit_lots
          SET consumed = consumed + 1, available = available - 1, updated_at = now()
        WHERE id = $1 AND available > 0`,
      [lotId],
    );
    return res.rowCount === 1;
  }
}
