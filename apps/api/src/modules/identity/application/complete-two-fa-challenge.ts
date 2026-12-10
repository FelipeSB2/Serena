import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { lockDurationFor } from '../domain/lockout-policy';
import { sha256Hex } from '../domain/tokens';
import type { IdentityRepository, IssuedSession, TotpSecretBox } from './ports';
import type { SessionService } from './session';
import { verifyTwoFaCode } from './two-fa-code-verify';

export interface TotpChallengeResult {
  session: IssuedSession;
  userId: string;
  role: string;
  name: string;
}

/**
 * Etapa 2 do login quando a conta tem 2FA ativo (F1.3): troca `challengeToken`
 * (emitido no login após a senha correta) + `code` por uma sessão de verdade.
 *
 * Nota transacional: verificação do código (incl. consumo de recovery code), claim do
 * challenge, zerar o contador de falhas e emitir a sessão acontecem numa ÚNICA
 * transação — claim perdido ou erro no caminho de sucesso não desperdiça recovery
 * code. Erro de código incrementa `failed_attempts` em transação PRÓPRIA (precisa
 * sobreviver ao throw — mesma técnica do `Login`), acionando o bloqueio progressivo
 * da conta (ADR-0005 §5).
 */
export class CompleteTwoFaChallenge {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly box: TotpSecretBox,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly sessions: SessionService,
  ) {}

  async execute(
    input: { challengeToken: string; code: string },
    context: { userAgent?: string; ip?: string } = {},
  ): Promise<TotpChallengeResult> {
    const now = this.clock.now();
    const tokenHash = sha256Hex(input.challengeToken);

    const challenge = await this.repo.findTotpChallenge(tokenHash);
    if (!challenge || challenge.usedAt) {
      throw new UnauthenticatedError(
        'TOTP_CHALLENGE_INVALID',
        'Desafio inválido — faça login novamente.',
      );
    }
    if (challenge.expiresAt <= now) {
      throw new UnauthenticatedError(
        'TOTP_CHALLENGE_EXPIRED',
        'Desafio expirado — faça login novamente.',
      );
    }

    const user = await this.repo.findById(challenge.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthenticatedError(
        'TOTP_CHALLENGE_INVALID',
        'Desafio inválido — faça login novamente.',
      );
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      throw new RuleViolationError('ACCOUNT_LOCKED', 'Conta temporariamente bloqueada.', {
        retryAfter: user.lockedUntil.toISOString(),
      });
    }

    const totp = await this.repo.getTotpAuth(user.id);
    if (!totp?.enabledAt || !totp.secretEnc) {
      // Challenge existe mas o 2FA sumiu (desativado em outra sessão): invalida o desafio.
      throw new UnauthenticatedError(
        'TOTP_CHALLENGE_INVALID',
        'Desafio inválido — faça login novamente.',
      );
    }

    try {
      // Sucesso: verificação + claim + zerar contador + sessão — tudo atômico.
      return await this.txm.run(async () => {
        await verifyTwoFaCode(
          { repo: this.repo, box: this.box },
          { userId: user.id, code: input.code, secretEnc: totp.secretEnc!, now },
        );
        const claimedUserId = await this.repo.claimTotpChallenge(tokenHash, now);
        if (claimedUserId !== user.id) {
          throw new UnauthenticatedError(
            'TOTP_CHALLENGE_INVALID',
            'Desafio inválido — faça login novamente.',
          );
        }
        await this.repo.registerSuccessfulLogin(user.id);
        const session = await this.sessions.issue({ id: user.id }, context);
        return { session, userId: user.id, role: user.role, name: user.name };
      });
    } catch (err) {
      // Falha de código: contador em transação própria (sobrevive ao throw) + bloqueio.
      if (err instanceof UnauthenticatedError && err.code === 'TOTP_CODE_INVALID') {
        const failedAttempts = await this.txm.run(() => this.repo.incrementFailedLogin(user.id));
        const lockMs = lockDurationFor(failedAttempts);
        if (lockMs !== null) {
          const lockedUntil = new Date(now.getTime() + lockMs);
          await this.txm.run(() => this.repo.setLockUntil(user.id, lockedUntil));
        }
      }
      throw err;
    }
  }
}
