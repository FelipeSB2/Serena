/** Portas do módulo `cancellation-policy` (M10, F3.2). */
import type { CancellationPolicy } from '../domain/policy';

export interface CancellationPolicyRepository {
  /** Linha gravada ou null (defaults do domínio em vigor). */
  find(professionalId: string): Promise<CancellationPolicy | null>;

  /**
   * Upsert com bump de versão: INSERT (version 1) ou UPDATE (version+1).
   * A versão é calculada no banco (`version = version + 1`) — concorrência
   * nunca gera versão repetida.
   */
  upsert(
    professionalId: string,
    values: Omit<CancellationPolicy, 'professionalId' | 'version'>,
    now: Date,
  ): Promise<CancellationPolicy>;
}
