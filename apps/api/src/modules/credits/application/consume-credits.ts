import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError } from '../../shared-kernel/public-api';
import type { CreditsRepository } from './ports';

/**
 * F3.3 — consome 1 crédito reservado (sessão realizada, falta ou cancelamento
 * tardio): `reserved → consumed` por UPDATE condicional + lançamento CONSUME
 * no ledger (chave por agendamento — repetir é no-op na prática, pois a
 * transição de status é condicional).
 */
export class ConsumeCredits {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: {
    lotId: string;
    professionalId: string;
    patientId: string;
    appointmentId: string;
    actor: string;
    reason: string;
  }): Promise<void> {
    const now = this.clock.now();
    await this.txm.run(async () => {
      const moved = await this.repo.consumeReserved(input.lotId);
      if (!moved) {
        throw new RuleViolationError(
          'LOT_HAS_NO_RESERVED',
          'O lote não tem crédito reservado para consumir.',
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
        idempotencyKey: `apt:${input.appointmentId}:CONSUME`,
      });
    });
  }
}
