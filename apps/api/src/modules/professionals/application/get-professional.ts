import { NotFoundError, RuleViolationError } from '../../shared-kernel/public-api';
import type { Professional, ProfessionalStatus } from '../domain/professional';
import { assertProfessionalStatus } from '../domain/professional';
import type { ProfessionalRepository } from './ports';

/**
 * Contrato público de leitura do tenant (M02): `getProfessional` + `assertProfessionalActive`.
 * Todo serviço de negócio subsequente (patients, catalog, purchases…) começa por aqui —
 * "todo dado de negócio pertence a exatamente um profissional" (invariante do M02).
 */
export class GetProfessional {
  constructor(private readonly repo: ProfessionalRepository) {}

  getProfessional(professionalId: string): Promise<Professional | null> {
    return this.repo.findById(professionalId);
  }

  getProfessionalByUserId(userId: string): Promise<Professional | null> {
    return this.repo.findByUserId(userId);
  }

  /** Garante tenant existente E ativo; códigos estáveis para o front (§10). */
  async assertProfessionalActive(professionalId: string): Promise<Professional> {
    const professional = await this.repo.findById(professionalId);
    if (!professional) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Profissional não encontrado.');
    }
    if (professional.status !== 'ACTIVE') {
      throw new RuleViolationError('PROFESSIONAL_INACTIVE', 'Profissional está inativo.');
    }
    return professional;
  }

  /** D-F1.5-5/11: tenants ativos para o autocadastro do paciente detectar ambiguidade. */
  listActiveProfessionalIds(): Promise<string[]> {
    return this.repo.listActiveIds();
  }

  /** Validação de status para uso administrativo futuro (sem endpoint HTTP nesta fase). */
  assertProfessionalStatus(status: string): ProfessionalStatus {
    return assertProfessionalStatus(status);
  }
}

/** Função solta para consumidores que já têm o repositório (ex.: seed CLI). */
export async function assertProfessionalActive(
  repo: ProfessionalRepository,
  professionalId: string,
): Promise<Professional> {
  const professional = await repo.findById(professionalId);
  if (!professional) {
    throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Profissional não encontrado.');
  }
  if (professional.status !== 'ACTIVE') {
    throw new RuleViolationError('PROFESSIONAL_INACTIVE', 'Profissional está inativo.');
  }
  return professional;
}
