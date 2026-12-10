import { ValidationError } from '../../shared-kernel/public-api';
import type { Payment } from '../domain/payment';
import { PAYMENT_STATUSES } from '../domain/payment';
import type { PaymentListFilters, PaymentsRepository } from './ports';

/** M06 (F2.1): histórico financeiro do tenant — filtros por situação e paciente. */
export class ListPayments {
  constructor(private readonly repo: PaymentsRepository) {}

  listByTenant(professionalId: string, filters: PaymentListFilters = {}): Promise<Payment[]> {
    if (filters.status && !PAYMENT_STATUSES.includes(filters.status)) {
      throw new ValidationError('INVALID_STATUS', 'Situação de pagamento inválida.');
    }
    return this.repo.listByTenant(professionalId, filters);
  }
}
