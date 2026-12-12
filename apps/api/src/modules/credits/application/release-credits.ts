import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError } from '../../shared-kernel/public-api';
import type { CreditsRepository } from './ports';

export type ReleaseOutcome = 'RETURNED_TO_LOT' | 'GRACE_LOT_CREATED';

/**
 * F3.3 — devolve 1 crédito reservado (§9.4): se o lote ainda vale, volta a
 * `available`; se JÁ VENCEU enquanto estava reservado, sai do lote
 * (`reserved-1` + `total-1`) e nasce um LOTE DE CARÊNCIA (§9.4.3 — padrão 7
 * dias, configurável). Ledger append-only em ambos os caminhos.
 */
export class ReleaseCredits {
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
    graceDays: number;
  }): Promise<{ outcome: ReleaseOutcome; graceLotId: string | null }> {
    const now = this.clock.now();
    return this.txm.run(async () => {
      const lot = await this.repo.findLotById(input.lotId);
      if (!lot) {
        throw new RuleViolationError('LOT_NOT_FOUND', 'Lote de créditos não encontrado.');
      }

      const expired = lot.expiresAt !== null && lot.expiresAt.getTime() <= now.getTime();
      if (!expired) {
        const moved = await this.repo.returnReservedToAvailable(input.lotId);
        if (!moved) {
          throw new RuleViolationError(
            'LOT_HAS_NO_RESERVED',
            'O lote não tem crédito reservado para devolver.',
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
          idempotencyKey: `apt:${input.appointmentId}:RELEASE`,
        });
        return { outcome: 'RETURNED_TO_LOT', graceLotId: null };
      }

      // Lote venceu com o crédito reservado: sai do lote (conservação preservada
      // — reserved e total caem juntos) e nasce o lote de carência.
      const retired = await this.repo.reduceReservedRetiringTotal(input.lotId);
      if (!retired) {
        throw new RuleViolationError(
          'LOT_HAS_NO_RESERVED',
          'O lote não tem crédito reservado para devolver.',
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
        lotId: input.lotId,
        operation: 'RELEASE',
        quantity: 1,
        reason: `${input.reason} (lote vencido — crédito sai do lote)`,
        actor: input.actor,
        appointmentId: input.appointmentId,
        idempotencyKey: `apt:${input.appointmentId}:RELEASE`,
      });
      await this.repo.appendLedger({
        id: this.ids.next(),
        occurredAt: now,
        professionalId: input.professionalId,
        patientId: input.patientId,
        lotId: graceLotId,
        operation: 'GRACE_RETURN',
        quantity: 1,
        reason: `Carência de ${input.graceDays} dias — devolução de sessão cancelada`,
        actor: input.actor,
        appointmentId: input.appointmentId,
        idempotencyKey: `apt:${input.appointmentId}:GRACE_RETURN`,
      });
      return { outcome: 'GRACE_LOT_CREATED', graceLotId };
    });
  }
}
