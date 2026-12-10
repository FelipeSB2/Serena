import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import {
  assertCreditOrigin,
  assertValidQuantity,
  assertValidReason,
  grantKeyForPurchase,
  purchaseActor,
} from '../domain/credit';
import type { CreditsRepository } from './ports';

export const CREDITS_GRANTED = 'CreditsGranted.v1';

export interface CreditsGrantedPayload {
  lotId: string;
  professionalId: string;
  patientId: string;
  purchaseId: string | null;
  origin: string;
  quantity: number;
  expiresAt: string | null;
}

/** Sinal interno: outra transação venceu a corrida do mesmo idempotency_key. */
export class GrantRaceLostError extends Error {
  constructor() {
    super('Outra transação concedeu este grant concorrentemente.');
    this.name = 'GrantRaceLostError';
  }
}

/**
 * M07 (F2.2): concede créditos criando um LOTE novo (D-03) + lançamento GRANT
 * no ledger. Idempotente por `idempotencyKey` (F2.3 usa `grant:<purchase_id>`):
 * reentregas e corridas devolvem o lote original como `replayed: true` —
 * exatamente uma concessão por chave.
 *
 * `reserve`/`release`/`consume` ficam para a Fase 3 (agendamento); as guardas
 * de conservação já nasceram no schema (0013).
 */
export class GrantCredits {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  async execute(input: {
    professionalId: string;
    patientId: string;
    purchaseId?: string;
    origin: string;
    quantity: number;
    reason: string;
    /** Quem/origem do lançamento: `purchase:<id>` | `professional:<id>` | `system:<job>`. */
    actor: string;
    expiresAt?: Date | null;
    /** Ausente => sem idempotência estruturada (bônus manual). */
    idempotencyKey?: string;
  }): Promise<{ lotId: string; replayed: boolean }> {
    const origin = assertCreditOrigin(input.origin);
    const quantity = assertValidQuantity(input.quantity);
    const reason = assertValidReason(input.reason);
    const idempotencyKey =
      input.idempotencyKey ?? (input.purchaseId ? grantKeyForPurchase(input.purchaseId) : null);

    const attempt = await this.txm
      .run(async () => {
        if (idempotencyKey) {
          const existingLotId = await this.repo.findLotIdByIdempotencyKey(idempotencyKey);
          if (existingLotId) return { lotId: existingLotId, replayed: true };
        }

        const now = this.clock.now();
        const lotId = this.ids.next();
        await this.repo.insertLot(
          {
            id: lotId,
            professionalId: input.professionalId,
            patientId: input.patientId,
            purchaseId: input.purchaseId ?? null,
            origin,
            total: quantity, // nasce 100% disponível; conservação: total = available
            expiresAt: input.expiresAt ?? null,
          },
          now,
        );
        const appended = await this.repo.appendLedger({
          id: this.ids.next(),
          occurredAt: now,
          professionalId: input.professionalId,
          patientId: input.patientId,
          lotId,
          operation: 'GRANT',
          quantity,
          reason,
          actor: input.actor,
          appointmentId: null,
          idempotencyKey,
        });
        if (!appended) {
          // Perdemos a corrida do grant idempotente: desfaça o lote órfão (rollback)
          // e sinalize para o chamador reprocessar como replay.
          throw new GrantRaceLostError();
        }
        await this.publisher.publish([
          this.events.create(
            CREDITS_GRANTED,
            {
              lotId,
              professionalId: input.professionalId,
              patientId: input.patientId,
              purchaseId: input.purchaseId ?? null,
              origin,
              quantity,
              expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
            } satisfies CreditsGrantedPayload,
            { tenantId: input.professionalId },
          ),
        ]);
        return { lotId, replayed: false };
      })
      .catch((e: unknown) => {
        if (e instanceof GrantRaceLostError) return null;
        throw e;
      });

    if (attempt) return attempt;

    // A transação vencedora já commitou o grant com a mesma chave.
    const lotId = await this.repo.findLotIdByIdempotencyKey(idempotencyKey!);
    if (!lotId) {
      // Não deveria acontecer (a chave existia no momento do conflito).
      throw new GrantRaceLostError();
    }
    return { lotId, replayed: true };
  }
}

/** Conveniência para o purchases (F2.3): actor derivado da compra. */
export function actorForPurchase(purchaseId: string): string {
  return purchaseActor(purchaseId);
}
