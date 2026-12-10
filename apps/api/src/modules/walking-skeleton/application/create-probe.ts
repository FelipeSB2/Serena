import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  Database,
  TransactionManager,
} from '../../shared-kernel/public-api';

export const PROBE_CREATED = 'SkeletonProbeCreated.v1';

/**
 * Caso de uso do walking skeleton: grava uma "sonda" e publica o evento NA MESMA transação.
 * Percorre a arquitetura inteira: endpoint → módulo → DB → outbox → job → e-mail.
 */
export class CreateProbe {
  constructor(
    private readonly db: Database,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(input: { email: string }): Promise<{ probeId: string }> {
    return this.txm.run(async () => {
      const probeId = this.ids.next();
      await this.db.query(
        `INSERT INTO skeleton.probes (id, email, created_at) VALUES ($1, $2, $3)`,
        [probeId, input.email.toLowerCase(), this.clock.now()],
      );
      // Payload sem PII: o consumidor busca o e-mail na tabela do próprio módulo.
      await this.publisher.publish([this.events.create(PROBE_CREATED, { probeId })]);
      return { probeId };
    });
  }
}
