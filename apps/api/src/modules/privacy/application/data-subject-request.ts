/**
 * privacy (M14, F6.2) — direitos do titular (LGPD §13.2): exportação e
 * anonimização via DataSubjectRequest. Execução síncrona (POST devolve o
 * resultado completo); o relato fica persistido em `result` jsonb.
 *
 * Invariante do M14: a anonimização PRESERVA registros financeiros e de
 * atendimento exigidos por obrigação legal — os providers devolvem o que
 * fizeram; a ORDEM (notifications → patients → identity) é do composition
 * root. Falha de um provider marca a requisição FAILED (estado parcial é
 * idempotente: reexecutar é no-op sobre o já anonimizado).
 */
import { ConflictError, ForbiddenError } from '../../shared-kernel/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Actor } from '../../identity/public-api';
import type { Clock, IdGenerator } from '../../shared-kernel/public-api';
import type { AnonymizeResult, ExportResult, ProviderReport, RequestKind } from '../domain/privacy';
import type { LiveSessionsGuard, PersonalDataProvider, PrivacyRepository } from './ports';

export class CreateDataSubjectRequest {
  constructor(
    private readonly repo: PrivacyRepository,
    private readonly providers: PersonalDataProvider[],
    private readonly guard: LiveSessionsGuard,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: { actor: Actor; patientId: string; kind: RequestKind }): Promise<{
    requestId: string;
    status: 'COMPLETED';
    result:
      | {
          kind: 'EXPORT';
          generatedAt: string;
          patientId: string;
          sections: Record<string, unknown>;
        }
      | { kind: 'ANONYMIZE'; completedAt: string; patientId: string; providers: ProviderReport[] };
  }> {
    if (input.actor.role !== 'PROFESSIONAL') {
      throw new ForbiddenError(
        'PROFESSIONAL_ONLY',
        'Direitos do titular são operados pela profissional (DPO).',
      );
    }

    if (input.kind === 'ANONYMIZE' && (await this.guard.hasLiveSessions(input.patientId))) {
      throw new ConflictError(
        'ANONYMIZE_CONFLICT',
        'O titular tem sessões vivas (agendadas/aguardando remarcação); anonimize após o fechamento.',
      );
    }

    const requestedAt = this.clock.now();
    const request = await this.repo.insertRequest({
      patientId: input.patientId,
      kind: input.kind,
      requestedBy: `professional:${input.actor.userId}`,
      requestedAt,
    });

    try {
      const now = this.clock.now();
      let result: ExportResult | AnonymizeResult;
      if (input.kind === 'EXPORT') {
        const sections: Record<string, unknown> = {};
        for (const provider of this.providers) {
          sections[provider.key] = await provider.export(input.patientId);
        }
        result = {
          kind: 'EXPORT',
          generatedAt: now.toISOString(),
          patientId: input.patientId,
          sections,
        };
      } else {
        const reports: ProviderReport[] = [];
        for (const provider of this.providers) {
          reports.push(await provider.anonymize(input.patientId));
        }
        result = {
          kind: 'ANONYMIZE',
          completedAt: now.toISOString(),
          patientId: input.patientId,
          providers: reports,
        };
      }
      await this.repo.completeRequest(request.id, result, now);
      await this.audit?.record({
        professionalId: input.actor.professionalId ?? input.actor.userId,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action: input.kind === 'EXPORT' ? 'privacy.request.exported' : 'privacy.request.anonymized',
        entityType: 'data_subject_request',
        entityId: request.id,
        after: { kind: input.kind, patientId: input.patientId },
        occurredAt: now,
        source: 'use-case',
      });
      return { requestId: request.id, status: 'COMPLETED', result };
    } catch (err) {
      await this.repo.failRequest(request.id, String(err), this.clock.now());
      throw err;
    }
  }
}
