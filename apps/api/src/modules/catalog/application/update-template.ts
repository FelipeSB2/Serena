import type {
  Clock,
  EventFactory,
  EventPublisher,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { NotFoundError, RuleViolationError, ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { ProfessionalRepository } from '../../professionals/public-api';
import {
  assertValidPrice,
  assertValidSessionDuration,
  assertValidSessions,
  assertValidTemplateDescription,
  assertValidTemplateName,
  assertValidValidityDays,
  toPackageTerms,
} from '../domain/package-template';
import type { PackageTerms } from '../domain/package-template';
import type { CatalogRepository } from './ports';
import { loadOwnTemplate, PACKAGE_TEMPLATE_CHANGED } from './create-template';

/**
 * M04: edita o modelo (version++ — pacotes já adquiridos NÃO são afetados, snapshot do M05)
 * e faz as transições activate/deactivate (idempotentes; 409 em conflito de versão).
 * Um evento único `PackageTemplateChanged.v1` por mudança.
 */
export class UpdateTemplate {
  constructor(
    private readonly repo: CatalogRepository,
    private readonly professionals: ProfessionalRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  async update(input: {
    actor: Actor;
    templateId: string;
    expectedVersion: number;
    patch: {
      name?: string;
      description?: string;
      sessions?: number;
      sessionDurationMin?: number;
      totalPriceCents?: number;
      validityDays?: number;
    };
  }): Promise<{ template: PackageTerms }> {
    const patch: NonNullable<Parameters<CatalogRepository['updateFields']>[2]> = {};
    if (input.patch.name !== undefined) patch.name = assertValidTemplateName(input.patch.name);
    if (input.patch.description !== undefined) {
      patch.description = assertValidTemplateDescription(input.patch.description);
    }
    if (input.patch.sessions !== undefined)
      patch.sessions = assertValidSessions(input.patch.sessions);
    if (input.patch.sessionDurationMin !== undefined) {
      patch.sessionDurationMin = assertValidSessionDuration(input.patch.sessionDurationMin);
    }
    if (input.patch.totalPriceCents !== undefined) {
      patch.totalPriceCents = assertValidPrice(input.patch.totalPriceCents);
    }
    if (input.patch.validityDays !== undefined) {
      patch.validityDays = assertValidValidityDays(input.patch.validityDays);
    }
    if (Object.keys(patch).length === 0) {
      throw new ValidationError('EMPTY_PATCH', 'Informe ao menos um campo para atualizar.');
    }

    return this.txm.run(async () => {
      const before = await loadOwnTemplate(
        this.repo,
        this.professionals,
        input.actor,
        input.templateId,
      );
      const updated = await this.repo.updateFields(
        input.templateId,
        input.expectedVersion,
        patch,
        this.clock.now(),
      );
      if (!updated) {
        const current = await this.repo.findById(input.templateId);
        if (!current)
          throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
        throw new RuleViolationError(
          'VERSION_CONFLICT',
          'O modelo foi alterado por outra operação; recarregue e tente de novo.',
        );
      }
      await this.publisher.publish([
        this.events.create(
          PACKAGE_TEMPLATE_CHANGED,
          { templateId: updated.id, professionalId: updated.professionalId, change: 'updated' },
          { tenantId: updated.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: updated.professionalId,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action: 'catalog.template.updated',
        entityType: 'package_template',
        entityId: updated.id,
        before: {
          name: before.name,
          sessions: before.sessions,
          sessionDurationMin: before.sessionDurationMin,
          totalPriceCents: before.totalPriceCents,
          validityDays: before.validityDays,
        },
        after: patch,
      });
      return { template: toPackageTerms(updated) };
    });
  }

  async setStatus(input: {
    actor: Actor;
    templateId: string;
    expectedVersion: number;
    target: 'ACTIVE' | 'INACTIVE';
  }): Promise<{ template: PackageTerms }> {
    return this.txm.run(async () => {
      const current = await loadOwnTemplate(
        this.repo,
        this.professionals,
        input.actor,
        input.templateId,
      );
      if (current.status === input.target) {
        return { template: toPackageTerms(current) }; // idempotente
      }
      const updated = await this.repo.setStatus(
        input.templateId,
        input.expectedVersion,
        input.target,
        this.clock.now(),
      );
      if (!updated) {
        throw new RuleViolationError(
          'VERSION_CONFLICT',
          'O modelo foi alterado por outra operação; recarregue e tente de novo.',
        );
      }
      await this.publisher.publish([
        this.events.create(
          PACKAGE_TEMPLATE_CHANGED,
          {
            templateId: updated.id,
            professionalId: updated.professionalId,
            change: input.target === 'ACTIVE' ? 'activated' : 'deactivated',
          },
          { tenantId: updated.professionalId },
        ),
      ]);
      await this.audit?.record({
        professionalId: updated.professionalId,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action:
          input.target === 'ACTIVE' ? 'catalog.template.activated' : 'catalog.template.deactivated',
        entityType: 'package_template',
        entityId: updated.id,
        before: { status: current.status },
        after: { status: input.target },
      });
      return { template: toPackageTerms(updated) };
    });
  }
}
