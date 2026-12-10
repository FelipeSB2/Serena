import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import type { ExpiredLotMove } from './ports';
import type { CreditsRepository } from './ports';

export const CREDITS_REVOKED = 'CreditsRevoked.v1';

export interface CreditsRevokedPayload {
  professionalId: string;
  patientId: string;
  purchaseId: string;
  quantity: number;
  lots: number;
}

/**
 * M07 + M05 (D-04, F2.3): estorno — revoga os créditos DISPONÍVEIS dos lotes de
 * uma compra. Lançamentos REVERSE por lote com idempotency_key
 * `reverse:<purchaseId>:<lotId>`; reentrega/repay do evento = no-op limpo.
 * Créditos reservados/consumidos/expirados permanecem (o estorno é "parcial por
 * construção": só o que não foi usado volta); nunca gera saldo negativo — o
 * UPDATE condicional `available > 0` é a guard do banco.
 */
export class RevokeCredits {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    professionalId: string;
    patientId: string;
    purchaseId: string;
    reason: string;
  }): Promise<{ quantity: number; lots: number }> {
    const now = this.clock.now();
    return this.txm.run(async () => {
      const moves: ExpiredLotMove[] = await this.repo.reverseAvailableOfPurchase(
        input.purchaseId,
        now,
      );
      let quantity = 0;
      for (const move of moves) {
        const appended = await this.repo.appendLedger({
          id: this.ids.next(),
          occurredAt: now,
          professionalId: move.lot.professionalId,
          patientId: move.lot.patientId,
          lotId: move.lot.id,
          operation: 'REVERSE',
          quantity: move.quantity,
          reason: input.reason,
          actor: `purchase:${input.purchaseId}`,
          appointmentId: null,
          idempotencyKey: `reverse:${input.purchaseId}:${move.lot.id}`,
        });
        if (appended) quantity += move.quantity;
      }
      if (quantity > 0) {
        await this.publisher.publish([
          this.events.create(
            CREDITS_REVOKED,
            {
              professionalId: input.professionalId,
              patientId: input.patientId,
              purchaseId: input.purchaseId,
              quantity,
              lots: moves.length,
            } satisfies CreditsRevokedPayload,
            { tenantId: input.professionalId },
          ),
        ]);
      }
      return { quantity, lots: moves.length };
    });
  }
}
