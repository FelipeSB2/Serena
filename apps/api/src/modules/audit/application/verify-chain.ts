import { computeRowHash } from '../domain/entry';
import type { AuditRepository } from './ports';

export interface ChainVerification {
  ok: boolean;
  checked: number;
  /** id da primeira linha que quebra a cadeia (null quando íntegra). */
  brokenAt: string | null;
  brokenWhy: string | null;
}

/**
 * audit (M12, F4.1) — verificação da integridade da cadeia: re-hash de TODAS
 * as linhas em ordem de `id`. Detecta edição (hash divergente), exclusão
 * (gap/quebra de `prev_hash`) e reordenação. O gatilho append-only já barra
 * UPDATE/DELETE; isto detecta qualquer adulteração que bypassou o gatilho.
 */
export class VerifyAuditChain {
  constructor(private readonly repo: AuditRepository) {}

  async execute(): Promise<ChainVerification> {
    const rows = await this.repo.listAll();
    let prevHash = '';
    for (const row of rows) {
      if (row.prevHash !== prevHash) {
        return {
          ok: false,
          checked: rows.length,
          brokenAt: row.id,
          brokenWhy: 'prev_hash divergente (linha removida ou reordenada)',
        };
      }
      const expected = computeRowHash(row);
      if (expected !== row.rowHash) {
        return {
          ok: false,
          checked: rows.length,
          brokenAt: row.id,
          brokenWhy: 'row_hash divergente (conteúdo adulterado)',
        };
      }
      prevHash = row.rowHash;
    }
    return { ok: true, checked: rows.length, brokenAt: null, brokenWhy: null };
  }
}
