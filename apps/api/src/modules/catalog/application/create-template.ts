import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../../identity/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { ProfessionalRepository } from '../../professionals/public-api';
import { GetProfessional } from '../../professionals/public-api';
import {
  assertValidPrice,
  assertValidSessionDuration,
  assertValidSessions,
  assertValidTemplateDescription,
  assertValidTemplateName,
  assertValidValidityDays,
  toPackageTerms,
} from '../domain/package-template';
import type { PackageTemplate } from '../domain/package-template';
import type { CatalogRepository } from './ports';

export const PACKAGE_TEMPLATE_CHANGED = 'PackageTemplateChanged.v1';

export type TemplateChange = 'created' | 'updated' | 'activated' | 'deactivated';

/** Carrega o template e garante que pertence ao tenant do ator (anti-IDOR). */
export async function loadOwnTemplate(
  repo: CatalogRepository,
  professionals: ProfessionalRepository,
  actor: Actor,
  templateId: string,
): Promise<PackageTemplate> {
  if (!actor.professionalId) {
    throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
  }
  const professional = await new GetProfessional(professionals).getProfessional(
    actor.professionalId,
  );
  if (!professional) {
    throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
  }
  const template = await repo.findById(templateId);
  if (!template || template.professionalId !== professional.id) {
    // Outro tenant: 404 neutro (não revela existência).
    throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
  }
  return template;
}

/**
 * M04: cria modelo de pacote no tenant da psicóloga. Invariantes validadas no domínio.
 * Evento único `PackageTemplateChanged.v1` com `change` discriminado (contrato do plano).
 */
export class CreateTemplate {
  constructor(
    private readonly repo: CatalogRepository,
    private readonly professionals: ProfessionalRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** F4.1: trilha de auditoria (opcional). */
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: {
    actor: Actor;
    name: string;
    description?: string;
    sessions: number;
    sessionDurationMin: number;
    totalPriceCents: number;
    validityDays: number;
  }): Promise<{ templateId: string; terms: ReturnType<typeof toPackageTerms> }> {
    if (input.actor.role !== 'PROFESSIONAL' || !input.actor.professionalId) {
      throw new ValidationError('PROFESSIONAL_REQUIRED', 'Operação exige perfil de profissional.');
    }
    const name = assertValidTemplateName(input.name);
    const description = assertValidTemplateDescription(input.description);
    const sessions = assertValidSessions(input.sessions);
    const sessionDurationMin = assertValidSessionDuration(input.sessionDurationMin);
    const totalPriceCents = assertValidPrice(input.totalPriceCents);
    const validityDays = assertValidValidityDays(input.validityDays);

    return this.txm.run(async () => {
      const professional = await new GetProfessional(this.professionals).assertProfessionalActive(
        input.actor.professionalId!,
      );
      const now = this.clock.now();
      const templateId = this.ids.next();
      const inserted = await this.repo.insert(
        {
          id: templateId,
          professionalId: professional.id,
          name,
          description,
          sessions,
          sessionDurationMin,
          totalPriceCents,
          validityDays,
          status: 'ACTIVE',
        },
        now,
      );
      if (!inserted) {
        throw new ConflictError(
          'TEMPLATE_NAME_TAKEN',
          'Já existe um modelo com este nome neste profissional.',
        );
      }
      const template = await this.repo.findById(templateId);
      await this.publisher.publish([
        this.events.create(
          PACKAGE_TEMPLATE_CHANGED,
          { templateId, professionalId: professional.id, change: 'created' },
          { tenantId: professional.id },
        ),
      ]);
      await this.audit?.record({
        professionalId: professional.id,
        actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
        action: 'catalog.template.created',
        entityType: 'package_template',
        entityId: templateId,
        after: {
          name,
          sessions,
          sessionDurationMin,
          totalPriceCents,
          validityDays,
          status: 'ACTIVE',
        },
      });
      return { templateId, terms: toPackageTerms(template!) };
    });
  }
}
