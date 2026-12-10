import { ValidationError } from '../../shared-kernel/public-api';
import type { Purchase } from '../domain/purchase';
import { PURCHASE_STATUSES } from '../domain/purchase';
import type { PurchaseListFilters, PurchasesRepository } from './ports';

/** M05 (F2.3): listagem — histórico do paciente (patient) e do tenant (admin). */
export class ListPurchases {
  constructor(private readonly repo: PurchasesRepository) {}

  byPatient(professionalId: string, patientId: string): Promise<Purchase[]> {
    return this.repo.listByPatient(professionalId, patientId);
  }

  byTenant(professionalId: string, filters: PurchaseListFilters = {}): Promise<Purchase[]> {
    if (filters.status && !PURCHASE_STATUSES.includes(filters.status)) {
      throw new ValidationError('INVALID_STATUS', 'Situação de compra inválida.');
    }
    return this.repo.listByTenant(professionalId, filters);
  }
}
