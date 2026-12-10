/** Portas do módulo `credits` (M07, F2.2). */
import type { CreditBalance, CreditLot, LedgerEntry, LedgerOperation } from '../domain/credit';

export interface ExpiredLotMove {
  lot: CreditLot;
  quantity: number; // quanto saiu de available para expired nesta execução
}

export interface CreditsRepository {
  insertLot(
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
  ): Promise<void>;

  findLotById(id: string): Promise<CreditLot | null>;

  /**
   * INSERT no ledger com `ON CONFLICT (idempotency_key) DO NOTHING`.
   * `false` = a chave já existe (outra transação concedeu o mesmo grant) —
   * a transação chamadora deve ser desfeita e reprocessada como replay.
   */
  appendLedger(entry: {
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
  }): Promise<boolean>;

  /** Lote dono da chave de idempotência (replay de grant). */
  findLotIdByIdempotencyKey(key: string): Promise<string | null>;

  /** Somatório e lotes do paciente no tenant (tela de saldo). */
  getBalance(professionalId: string, patientId: string): Promise<CreditBalance>;

  /** Histórico do paciente no tenant, mais recentes primeiro. */
  listHistory(professionalId: string, patientId: string, limit: number): Promise<LedgerEntry[]>;

  /**
   * Job expireDue: move `available → expired` nos lotes vencidos com saldo.
   * UPDATE condicional (concorrência e idempotência: quem chega depois não
   * encontra linha). Retorna os lotes efetivamente vencidos NESTA execução.
   */
  expireDue(now: Date, batchSize: number): Promise<ExpiredLotMove[]>;

  /**
   * D-04 (estorno): revoga o saldo DISPONÍVEL dos lotes de uma compra.
   * `available → 0` com `total -= move_qty` (conservação preservada); créditos
   * reservados/consumidos/expirados NÃO são tocados — nunca saldo negativo.
   * Retorna os lotes efetivamente revogados NESTA execução (idempotente).
   */
  reverseAvailableOfPurchase(purchaseId: string, now: Date): Promise<ExpiredLotMove[]>;
}
