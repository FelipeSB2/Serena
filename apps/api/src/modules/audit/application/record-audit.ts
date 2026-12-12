import type { Clock, IdGenerator } from '../../shared-kernel/public-api';
import type { RequestIdContext } from '../../shared-kernel/public-api';
import type { AuditEntry, AuditRecordInput } from '../domain/entry';
import { computeRowHash, redactForAudit } from '../domain/entry';
import type { AuditRepository } from './ports';

/**
 * audit (M12, F4.1) — o gravador da trilha (@Audited do plano §7 M12: o
 * "decorator" materializado como porta injetável nos casos de uso). Grava
 * DENTRO da transação corrente (participa via ALS como qualquer repositório):
 * se a ação falha, a trilha daquela ação não nasce — trilha e efeito são
 * atômicos.
 *
 * O apêndice é serializado por advisory lock transacional para o encadeamento
 * não bifurcar sob concorrência (duas linhas nunca podem alegar o mesmo
 * `prev_hash`).
 */
export class RecordAudit {
  constructor(
    private readonly repo: AuditRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly requestIds?: RequestIdContext,
  ) {}

  async record(input: AuditRecordInput): Promise<void> {
    await this.repo.advisoryLock();
    const last = await this.repo.lastRow();
    const entry: AuditEntry = {
      id: this.ids.next(),
      occurredAt: input.occurredAt ?? this.clock.now(),
      professionalId: input.professionalId,
      actorKind: input.actor.kind,
      actorId: input.actor.kind === 'system' ? null : input.actor.id,
      role: input.actor.kind === 'system' ? 'SYSTEM' : input.actor.role,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      before: redactForAudit(input.before ?? null),
      after: redactForAudit(input.after ?? null),
      reason: input.reason ?? null,
      requestId: this.requestIds?.getRequestId() ?? null, // F6.4: via ALS — jobs ficam NULL
      source: input.source ?? 'use-case',
      prevHash: last?.rowHash ?? '',
      rowHash: '',
    };
    entry.rowHash = computeRowHash(entry);
    await this.repo.append(entry);
  }
}
