import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { UnauthenticatedError } from '../../shared-kernel/public-api';
import { assertAcceptablePassword } from '../domain/password-policy';
import { sha256Hex } from '../domain/tokens';
import type { IdentityRepository, PasswordHasher, IssuedSession } from './ports';
import type { SessionService, SessionContext } from './session';

/**
 * F1.4: troca obrigatória da senha inicial (seed/convite). O `changeToken` veio do login
 * (`forced-password-change`), é opaco, de uso único e de TTL curto — posse dele prova
 * identidade, então a resposta JÁ emite a sessão completa (mesma troca do 2FA challenge,
 * D-F1.4-7). A senha nova segue a política padrão; a obrigação é limpa na mesma transação
 * e as sessões preexistentes do usuário são revogadas por higiene.
 */
export class CompleteForcedPasswordChange {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly sessions: SessionService,
  ) {}

  async execute(
    input: { changeToken: string; newPassword: string },
    context: SessionContext = {},
  ): Promise<{ session: IssuedSession; userId: string; role: string; name: string }> {
    assertAcceptablePassword(input.newPassword);

    return this.txm.run(async () => {
      const now = this.clock.now();
      const consumed = await this.repo.consumeInitialChangeToken(sha256Hex(input.changeToken), now);
      if (!consumed.ok) {
        // Mensagem única: não distingue reuso/expiração para o atacante.
        throw new UnauthenticatedError(
          'INVALID_CHANGE_TOKEN',
          'Token de troca inválido ou expirado.',
        );
      }

      const user = await this.repo.findById(consumed.userId);
      if (!user || user.status !== 'ACTIVE') {
        throw new UnauthenticatedError('INVALID_CHANGE_TOKEN', 'Conta indisponível.');
      }

      const hash = await this.hasher.hash(input.newPassword);
      await this.repo.updatePassword(user.id, hash, now);
      await this.repo.clearMustChangePassword(user.id, now);
      await this.repo.revokeAllSessions(user.id, now);
      await this.repo.registerSuccessfulLogin(user.id);

      const session = await this.sessions.issue({ id: user.id }, context);
      return { session, userId: user.id, role: user.role, name: user.name };
    });
  }
}
