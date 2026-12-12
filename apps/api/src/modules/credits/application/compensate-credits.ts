import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError } from '../../shared-kernel/public-api';
import type { CreditsRepository } from './ports';

export type CompensateKind = 'RETURN_CONSUMED' | 'CONSUME_AVAILABLE';
export type CompensateOutcome = 'RETURNED_TO_LOT' | 'GRACE_LOT_CREATED' | 'CONSUMED_FROM_LOT';

/**
 * D-08 (correção administrativa de estado, §9.5): a correção de um
 * agendamento mexe no crédito por LANÇAMENTO COMPENSATÓRIO — nunca editando
 * histórico. Dois movimentos possíveis:
 * - `RETURN_CONSUMED`: o crédito foi consumido e a correção devolve
 *   (available+1 / consumed-1); lote já vencido ⇒ lote de carência (§9.4.3).
 * - `CONSUME_AVAILABLE`: o crédito foi devolvido e a correção consome; sem
 *   saldo no lote ⇒ CREDIT_ALREADY_SPENT (a correção é recusada, nunca
 *   autoriza saldo negativo — §5.3).
 */
export class CompensateCredits {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: {
    kind: CompensateKind;
    lotId: string;
    professionalId: string;
    patientId: string;
    appointmentId: string;
    actor: string;
    reason: string;
    graceDays: number;
    /** Sequencial da correção (idempotência por agendamento). */
    sequence: number;
  }): Promise<CompensateOutcome> {
    const now = this.clock.now();
    return this.txm.run(async () => {
      if (input.kind === 'CONSUME_AVAILABLE') {
        const moved = await this.repo.consumeFromAvailable(input.lotId);
        if (!moved) {
          throw new RuleViolationError(
            'CREDIT_ALREADY_SPENT',
            'O crédito devolvido já foi gasto — a correção não pode consumi-lo de volta.',
          );
        }
        await this.repo.appendLedger({
          id: this.ids.next(),
          occurredAt: now,
          professionalId: input.professionalId,
          patientId: input.patientId,
          lotId: input.lotId,
          operation: 'CONSUME',
          quantity: 1,
          reason: input.reason,
          actor: input.actor,
          appointmentId: input.appointmentId,
          idempotencyKey: `apt:${input.appointmentId}:CORRECT:${input.sequence}:CONSUME`,
        });
        return 'CONSUMED_FROM_LOT';
      }

      const lot = await this.repo.findLotById(input.lotId);
      if (!lot) {
        throw new RuleViolationError('LOT_NOT_FOUND', 'Lote de créditos não encontrado.');
      }
      const expired = lot.expiresAt !== null && lot.expiresAt.getTime() <= now.getTime();
      if (!expired) {
        const moved = await this.repo.returnConsumedToAvailable(input.lotId, now);
        if (!moved) {
          throw new RuleViolationError(
            'LOT_HAS_NO_CONSUMED',
            'O lote não tem crédito consumido para devolver.',
          );
        }
        await this.repo.appendLedger({
          id: this.ids.next(),
          occurredAt: now,
          professionalId: input.professionalId,
          patientId: input.patientId,
          lotId: input.lotId,
          operation: 'RELEASE',
          quantity: 1,
          reason: input.reason,
          actor: input.actor,
          appointmentId: input.appointmentId,
          idempotencyKey: `apt:${input.appointmentId}:CORRECT:${input.sequence}:RETURN`,
        });
        return 'RETURNED_TO_LOT';
      }

      // Lote venceu com o crédito consumido: sai do lote e nasce a carência.
      const retired = await this.repo.retireConsumedTotal(input.lotId);
      if (!retired) {
        throw new RuleViolationError(
          'LOT_HAS_NO_CONSUMED',
          'O lote não tem crédito consumido para devolver.',
        );
      }
      const graceLotId = this.ids.next();
      await this.repo.insertLot(
        {
          id: graceLotId,
          professionalId: input.professionalId,
          patientId: input.patientId,
          purchaseId: null,
          origin: 'GRACE_RETURN',
          total: 1,
          expiresAt: new Date(now.getTime() + input.graceDays * 86_400_000),
        },
        now,
      );
      await this.repo.appendLedger({
        id: this.ids.next(),
        occurredAt: now,
        professionalId: input.professionalId,
        patientId: input.patientId,
        lotId: graceLotId,
        operation: 'GRACE_RETURN',
        quantity: 1,
        reason: `Carência de ${input.graceDays} dias — correção administrativa`,
        actor: input.actor,
        appointmentId: input.appointmentId,
        idempotencyKey: `apt:${input.appointmentId}:CORRECT:${input.sequence}:GRACE`,
      });
      return 'GRACE_LOT_CREATED';
    });
  }
}
