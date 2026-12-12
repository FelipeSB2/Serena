import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError } from '../../shared-kernel/public-api';
import type { CreditsRepository } from './ports';

/**
 * F3.3 — reserva 1 crédito para um agendamento (§9.2): escolhe o lote com
 * vencimento MAIS PRÓXIMO que ainda tem saldo (FIFO por validade — o crédito
 * que vence primeiro é usado primeiro) e move `available → reserved` por
 * UPDATE condicional (perdedor de corrida tenta o próximo lote; a transação
 * inteira do agendamento garante tudo-ou-nada).
 */
export class ReserveCredits {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: {
    professionalId: string;
    patientId: string;
    appointmentId: string;
    actor: string;
    reason?: string;
  }): Promise<{ lotId: string }> {
    const now = this.clock.now();
    return this.txm.run(async () => {
      const lotId = await this.repo.reserveFromAvailable({
        professionalId: input.professionalId,
        patientId: input.patientId,
        now,
      });
      if (!lotId) {
        throw new RuleViolationError(
          'NO_CREDITS',
          'Sem créditos disponíveis para agendar esta sessão.',
        );
      }
      await this.repo.appendLedger({
        id: this.ids.next(),
        occurredAt: now,
        professionalId: input.professionalId,
        patientId: input.patientId,
        lotId,
        operation: 'RESERVE',
        quantity: 1,
        reason: input.reason ?? 'Agendamento de sessão',
        actor: input.actor,
        appointmentId: input.appointmentId,
        idempotencyKey: `apt:${input.appointmentId}:RESERVE`,
      });
      return { lotId };
    });
  }
}
