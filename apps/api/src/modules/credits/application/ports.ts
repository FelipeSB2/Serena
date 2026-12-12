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

  // --- Fase 3 (agendamento §9.2/§9.4) — mutações por UPDATE condicional ---

  /**
   * Reserva 1 crédito: escolhe o lote com vencimento mais próximo (FIFO por
   * validade) com `available > 0` e faz `available → reserved` num UPDATE
   * condicional. Perdedores de corrida (0 linhas) seguem para o próximo lote;
   * null = nenhum saldo (NO_CREDITS). Considera apenas lotes ainda válidos.
   */
  reserveFromAvailable(input: {
    professionalId: string;
    patientId: string;
    now: Date;
  }): Promise<string | null>;

  /** `available + 1, reserved - 1` (UPDATE condicional). false = sem reserva. */
  returnReservedToAvailable(lotId: string): Promise<boolean>;

  /** `consumed + 1, reserved - 1` (UPDATE condicional). false = sem reserva. */
  consumeReserved(lotId: string): Promise<boolean>;

  /**
   * Carência (§9.4.3): `reserved - 1` E `total - 1` juntos (o crédito sai do
   * lote vencido — conservação preservada). false = sem reserva.
   */
  reduceReservedRetiringTotal(lotId: string): Promise<boolean>;

  // --- D-08 (correção administrativa de estado) — lançamentos compensatórios ---

  /**
   * `available + 1, consumed - 1` (UPDATE condicional; lote ainda válido).
   * Correção que desfaz consumo indevido. false = sem consumo no lote.
   */
  returnConsumedToAvailable(lotId: string, now: Date): Promise<boolean>;

  /**
   * `consumed - 1` E `total - 1` juntos — o crédito consumido sai do lote
   * VENCIDO (conservação preservada; a devolução vira lote de carência).
   * false = sem consumo no lote.
   */
  retireConsumedTotal(lotId: string): Promise<boolean>;

  /**
   * `consumed + 1, available - 1` (UPDATE condicional). Correção que transforma
   * devolução em consumo. false = sem saldo disponível (CREDIT_ALREADY_SPENT).
   */
  consumeFromAvailable(lotId: string): Promise<boolean>;
}
