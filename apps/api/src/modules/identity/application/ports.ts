import type { UserAccount } from '../domain/user';

/**
 * Cifra/decifra o secret TOTP em repouso (F1.3 D-F1.3-2). Porta no application —
 * a implementação (AES-256-GCM) vive em infrastructure e a chave só no processo.
 */
export interface TotpSecretBox {
  /** nonce(12B) || ciphertext || tag(16B). */
  seal(plaintext: string): Buffer;
  /** Lança quando o ciphertext foi adulterado ou a chave não corresponde. */
  open(sealed: Buffer): string;
}

/** Hash de senha (port). Implementação: argon2id (ADR-0005). Trocar não toca o domínio. */
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /** Hash fictício (cacheado pela implementação) p/ igualar o tempo quando o e-mail não existe. */
  dummyHash(): Promise<string>;
}

/**
 * Porta estrutural identity ← professionals (D-F1.4-5 do plano F1.4): preenche o tenant
 * do `Actor`. O composition root liga ao repositório de `professionals` — identity NUNCA
 * importa o módulo vizinho (padrão ADR-0005 §7).
 */
export interface TenantDirectory {
  /** id do tenant de profissional do usuário; null quando o usuário não tem tenant. */
  getProfessionalIdForUser(userId: string): Promise<string | null>;
}

/** Sessão emitida por login/refresh. Os valores brutos vão aos cookies; o banco guarda hashes. */
export interface IssuedSession {
  sessionId: string;
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface SessionSnapshot {
  id: string;
  userId: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export interface NewResetToken {
  id: string;
  tokenHash: string;
  expiresAt: Date;
}

/**
 * Porta de persistência do módulo (tabelas do schema `identity`).
 * Todas as mutações participam da transação corrente (TransactionManager).
 */
export interface IdentityRepository {
  // usuários
  insertUser(
    u: UserAccount & {
      passwordHash: string;
      passwordChangedAt: Date;
      now: Date;
      /** F1.4: seed/convite pode exigir troca no primeiro login. */
      mustChangePassword?: boolean;
    },
  ): Promise<boolean>;
  findByEmail(email: string): Promise<(UserAccount & { passwordHash: string }) | null>;
  findById(id: string): Promise<(UserAccount & { passwordHash: string }) | null>;
  updatePassword(userId: string, passwordHash: string, changedAt: Date): Promise<void>;
  /** Incrementa o contador atomicamente e devolve o novo valor (livre de corrida entre tentativas). */
  incrementFailedLogin(userId: string): Promise<number>;
  setLockUntil(userId: string, lockedUntil: Date): Promise<void>;
  registerSuccessfulLogin(userId: string): Promise<void>;
  getContactEmail(userId: string): Promise<string | null>;

  // sessões
  createSession(s: {
    id: string;
    userId: string;
    accessTokenHash: string;
    accessExpiresAt: Date;
    refreshTokenHash: string;
    refreshExpiresAt: Date;
    createdAt: Date;
    userAgent: string | null;
    createdIp: string | null;
  }): Promise<void>;
  findSessionByRefreshToken(refreshTokenHash: string): Promise<SessionSnapshot | null>;
  findSessionByAccessToken(accessTokenHash: string): Promise<SessionSnapshot | null>;
  rotateSessionTokens(
    sessionId: string,
    p: {
      accessTokenHash: string;
      accessExpiresAt: Date;
      refreshTokenHash: string;
      refreshExpiresAt: Date;
      now: Date;
    },
  ): Promise<void>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  revokeAllSessionsExcept(userId: string, keepSessionId: string, now: Date): Promise<void>;
  revokeAllSessions(userId: string, now: Date): Promise<void>;

  // recuperação de senha
  insertResetToken(userId: string, t: NewResetToken): Promise<void>;
  findOpenResetTokenForUser(userId: string): Promise<{ id: string; createdAt: Date } | null>;
  /** Consome o token (uso único) e devolve o dono — null se inválido. */
  consumeResetToken(
    tokenHash: string,
    now: Date,
  ): Promise<
    { ok: true; userId: string } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' }
  >;

  // verificação de e-mail (F1.2)
  insertEmailVerificationToken(userId: string, t: NewResetToken): Promise<void>;
  findOpenEmailVerificationTokenForUser(
    userId: string,
  ): Promise<{ id: string; createdAt: Date } | null>;
  /** Consome o token de verificação (uso único) e devolve o dono. */
  consumeEmailVerificationToken(
    tokenHash: string,
    now: Date,
  ): Promise<
    { ok: true; userId: string } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' }
  >;
  markEmailVerified(userId: string, now: Date): Promise<void>;

  // troca obrigatória de senha inicial (F1.4)
  insertInitialChangeToken(userId: string, t: NewResetToken): Promise<void>;
  /** Consome o token (uso único) e devolve o dono — mesmo contrato dos demais tokens. */
  consumeInitialChangeToken(
    tokenHash: string,
    now: Date,
  ): Promise<
    { ok: true; userId: string } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' }
  >;
  /** Limpa a obrigação de troca (após a senha nova ser persistida). */
  clearMustChangePassword(userId: string, now: Date): Promise<void>;

  // 2FA TOTP (F1.3)
  /** Grava/substitui o secret pendente (cifrado — D-F1.3-2). Não habilita. */
  savePendingTotpSecret(userId: string, secretEnc: Buffer, now: Date): Promise<void>;
  /** Estado 2FA da conta — null se o usuário não existir. */
  getTotpAuth(userId: string): Promise<{ secretEnc: Buffer | null; enabledAt: Date | null } | null>;
  /** Habilita o 2FA a partir do secret pendente (pendência criada por savePendingTotpSecret). */
  activateTotp(userId: string, now: Date): Promise<void>;
  /** Desativa e limpa TUDO (colunas em users, codes de recuperação e challenges). */
  clearTotp(userId: string, now: Date): Promise<void>;

  insertTotpChallenge(c: {
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    createdAt: Date;
  }): Promise<void>;
  /** Leitura do challenge (validação SEM consumir). null se inexistente. */
  findTotpChallenge(
    tokenHash: string,
  ): Promise<{ userId: string; expiresAt: Date; usedAt: Date | null } | null>;
  /** Claim atômico (uso único) — só o vencedor da corrida devolve true. */
  claimTotpChallenge(tokenHash: string, now: Date): Promise<string | null>;

  /** Substitui o lote inteiro de codes de recuperação (os antigos são apagados). */
  replaceRecoveryCodes(
    userId: string,
    codes: Array<{ id: string; codeHash: string; createdAt: Date }>,
  ): Promise<void>;
  /** Consome um code de recuperação (uso único). false se não casa ou já usado. */
  consumeRecoveryCode(userId: string, codeHash: string, now: Date): Promise<boolean>;
}
