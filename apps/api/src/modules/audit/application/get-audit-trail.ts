import type { AuditListFilter, AuditListResult, AuditRepository } from './ports';

/**
 * audit (M12, F4.1) — leitura da trilha para a UI (GET /v1/audit). O
 * repositório filtra SEMPRE por tenant do ator (anti-IDOR).
 */
export class GetAuditTrail {
  constructor(private readonly repo: AuditRepository) {}

  list(filter: AuditListFilter): Promise<AuditListResult> {
    return this.repo.list(filter);
  }
}
