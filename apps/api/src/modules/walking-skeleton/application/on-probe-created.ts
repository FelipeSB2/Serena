import type { Database, DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from '../../notifications/public-api';

/** Consumidor de `SkeletonProbeCreated.v1`: enfileira o e-mail de teste (nunca envia dentro da transação). */
export class OnProbeCreated {
  static readonly HANDLER_NAME = 'walking-skeleton.enqueue-test-email';

  constructor(
    private readonly db: Database,
    private readonly enqueue: EnqueueNotification,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const { probeId } = event.payload as { probeId: string };
    const { rows } = await this.db.query<{ email: string }>(
      `SELECT email FROM skeleton.probes WHERE id = $1`,
      [probeId],
    );
    const probe = rows[0];
    if (!probe) throw new Error(`Probe ${probeId} não encontrada`);
    await this.enqueue.execute({
      recipient: probe.email,
      templateKey: 'skeleton.test-email',
      dedupeKey: `skeleton-probe:${probeId}`,
    });
  }
}
