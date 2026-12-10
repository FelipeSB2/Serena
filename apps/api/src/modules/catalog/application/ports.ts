/** Portas do módulo `catalog` (M04). */
import type { PackageTemplate, PackageTerms, TemplateStatus } from '../domain/package-template';

export interface CatalogRepository {
  insert(
    t: {
      id: string;
      professionalId: string;
      name: string;
      description: string;
      sessions: number;
      sessionDurationMin: number;
      totalPriceCents: number;
      validityDays: number;
      status: TemplateStatus;
    },
    now: Date,
  ): Promise<boolean>;
  findById(id: string): Promise<PackageTemplate | null>;
  /** `activeOnly` para o paciente; profissional pode ver tudo do próprio tenant. */
  listByTenant(tenantId: string, opts: { activeOnly: boolean }): Promise<PackageTemplate[]>;
  updateFields(
    id: string,
    expectedVersion: number,
    patch: {
      name?: string;
      description?: string;
      sessions?: number;
      sessionDurationMin?: number;
      totalPriceCents?: number;
      validityDays?: number;
    },
    now: Date,
  ): Promise<PackageTemplate | null>;
  setStatus(
    id: string,
    expectedVersion: number,
    status: TemplateStatus,
    now: Date,
  ): Promise<PackageTemplate | null>;
}

/** Contrato público do M04: `getTemplateTerms(id)` → snapshot imutável. */
export interface TemplateTermsReader {
  getTemplateTerms(templateId: string): Promise<PackageTerms | null>;
}
