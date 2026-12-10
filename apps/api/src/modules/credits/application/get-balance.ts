import type { CreditBalance, LedgerEntry } from '../domain/credit';
import type { CreditsRepository } from './ports';

/** M07 (F2.2): saldo consolidado do paciente (tela do /app e do admin). */
export class GetBalance {
  constructor(private readonly repo: CreditsRepository) {}

  forPatient(professionalId: string, patientId: string): Promise<CreditBalance> {
    return this.repo.getBalance(professionalId, patientId);
  }
}

/** M07 (F2.2): histórico de lançamentos (ledger), mais recentes primeiro. */
export class GetHistory {
  constructor(private readonly repo: CreditsRepository) {}

  forPatient(professionalId: string, patientId: string, limit = 50): Promise<LedgerEntry[]> {
    return this.repo.listHistory(professionalId, patientId, limit);
  }
}
