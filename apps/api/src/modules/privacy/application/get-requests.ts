/**
 * privacy (M14, F6.2) — consultas: consentimentos do titular e requisições
 * (lista + detalhe com o resultado integral persistido).
 */
import { NotFoundError } from '../../shared-kernel/public-api';
import type { ConsentRecord, DataSubjectRequest } from '../domain/privacy';
import type { PrivacyRepository } from './ports';

export class GetConsents {
  constructor(private readonly repo: PrivacyRepository) {}

  async execute(patientId: string): Promise<ConsentRecord[]> {
    return this.repo.listConsents(patientId);
  }
}

export class GetDataSubjectRequests {
  constructor(private readonly repo: PrivacyRepository) {}

  async list(patientId?: string): Promise<DataSubjectRequest[]> {
    return this.repo.listRequests(patientId);
  }

  async byId(id: string): Promise<DataSubjectRequest> {
    const found = await this.repo.findRequest(id);
    if (!found) {
      throw new NotFoundError('REQUEST_NOT_FOUND', 'Requisição do titular não encontrada.');
    }
    return found;
  }
}
