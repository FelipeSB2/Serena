import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { generateRecoveryCodes } from '../domain/totp';
import type { PasswordHasher, IdentityRepository } from './ports';

export interface RecoveryCodesResult {
  /** Códigos brutos `XXXXX-XXXXX` — exibidos UMA única vez; o banco guarda só o hash. */
  recoveryCodes: string[];
}

/**
 * Regenera o lote de códigos de recuperação (F1.3): exige reconfirmação por senha
 * (sessão ativa + posse da senha). O lote antigo é APAGADO — quem tinha os códigos
 * antigos impressos perde o acesso de socorro junto (comportamento esperado).
 */
export class RegenerateRecoveryCodes {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: { userId: string; password: string }): Promise<RecoveryCodesResult> {
    return this.txm.run(async () => {
      const user = await this.repo.findById(input.userId);
      if (!user) throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Credenciais inválidas.');

      const passwordOk = await this.hasher.verify(user.passwordHash, input.password);
      if (!passwordOk) {
        throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Credenciais inválidas.');
      }

      const totp = await this.repo.getTotpAuth(input.userId);
      if (!totp?.enabledAt) {
        throw new RuleViolationError('TOTP_NOT_ENABLED', '2FA não está ativo nesta conta.');
      }

      const now = this.clock.now();
      const codes = generateRecoveryCodes();
      await this.repo.replaceRecoveryCodes(
        input.userId,
        codes.map((c) => ({ id: this.ids.next(), codeHash: c.hash, createdAt: now })),
      );
      return { recoveryCodes: codes.map((c) => c.plain) };
    });
  }
}
