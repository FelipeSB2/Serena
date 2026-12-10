import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  Logger,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { systemActor } from '../domain/credit';
import type { CreditsRepository } from './ports';

export const CREDITS_EXPIRED = 'CreditsExpired.v1';

export interface CreditsExpiredPayload {
  professionalId: string;
  patientId: string;
  lotId: string;
  quantity: number;
}

/**
 * M07 (F2.2): job `credits.expire-due` — lotes com `expires_at` vencido e saldo
 * disponível perdem o saldo (available → expired) com lançamento EXPIRE por lote.
 * Idempotente: o UPDATE é condicional (`WHERE available > 0`), então rodar 2×
 * (ou em 2 processos) não duplica efeitos — a segunda passada não encontra linha.
 * O evento CreditsExpired.v1 alimenta notificações futuras (F2.4).
 */
export class ExpireDueLots {
  constructor(
    private readonly repo: CreditsRepository,
    private readonly ids: IdGenerator,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly logger: Logger,
  ) {}

  async execute(batchSize = 200): Promise<{ expired: number; lots: number }> {
    const now = this.clock.now();
    const moved = await this.txm.run(() => this.repo.expireDue(now, batchSize));

    for (const move of moved) {
      await this.txm.run(async () => {
        const appended = await this.repo.appendLedger({
          id: this.ids.next(),
          occurredAt: now,
          professionalId: move.lot.professionalId,
          patientId: move.lot.patientId,
          lotId: move.lot.id,
          operation: 'EXPIRE',
          quantity: move.quantity,
          reason: `Lote venceu em ${move.lot.expiresAt?.toISOString() ?? '—'}`,
          actor: systemActor('credits.expire-due'),
          appointmentId: null,
          idempotencyKey: `expire:${move.lot.id}`,
        });
        if (!appended) return; // replay do job sobre lote já expirado
        await this.publisher.publish([
          this.events.create(
            CREDITS_EXPIRED,
            {
              professionalId: move.lot.professionalId,
              patientId: move.lot.patientId,
              lotId: move.lot.id,
              quantity: move.quantity,
            } satisfies CreditsExpiredPayload,
            { tenantId: move.lot.professionalId },
          ),
        ]);
      });
    }

    if (moved.length > 0) {
      this.logger.info('credits.expired', { lots: moved.length });
    }
    return { expired: moved.reduce((acc, m) => acc + m.quantity, 0), lots: moved.length };
  }
}
