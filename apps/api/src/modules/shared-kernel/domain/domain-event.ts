/**
 * Envelope de evento de domínio. Eventos são CONTRATOS (seção 16.3): o nome carrega a versão
 * (ex.: `PaymentConfirmed.v1`); mudanças são aditivas e consumidores toleram campos novos.
 */
export interface DomainEvent<TPayload = unknown> {
  /** UUIDv7 do evento (também a chave de idempotência dos consumidores). */
  readonly id: string;
  /** Nome versionado, ex.: `SkeletonProbeCreated.v1`. */
  readonly type: string;
  readonly occurredAt: Date;
  /** Profissional (tenant) a que o evento pertence, quando aplicável. */
  readonly tenantId: string | null;
  /** Dados NÃO clínicos e sem PII desnecessária. */
  readonly payload: TPayload;
}
