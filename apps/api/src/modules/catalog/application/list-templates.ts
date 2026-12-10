import { NotFoundError } from '../../shared-kernel/public-api';
import type { PackageTemplate, PackageTerms } from '../domain/package-template';
import { toPackageTerms } from '../domain/package-template';
import type { CatalogRepository } from './ports';

/**
 * M04 contrato público de leitura: `listActiveTemplates` (paciente só vê ACTIVE) e
 * `getTemplateTerms(id)` → snapshot imutável `PackageTerms` (fonte do M05).
 */
export class ListTemplates {
  constructor(private readonly repo: CatalogRepository) {}

  listActiveTemplates(tenantId: string): Promise<PackageTemplate[]> {
    return this.repo.listByTenant(tenantId, { activeOnly: true });
  }

  listAllTemplates(tenantId: string): Promise<PackageTemplate[]> {
    return this.repo.listByTenant(tenantId, { activeOnly: false });
  }

  /** Snapshot das condições; 404 neutro quando inexistente ou INATIVO para o paciente. */
  async getTemplateTerms(templateId: string, opts: { activeOnly: boolean }): Promise<PackageTerms> {
    const template = await this.repo.findById(templateId);
    if (!template || (opts.activeOnly && template.status !== 'ACTIVE')) {
      throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
    }
    return toPackageTerms(template);
  }
}
