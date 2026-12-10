import type { UserAccount } from '../domain/user';

/** Hash de senha (port). Implementação: argon2id (ADR-0005). Trocar não toca o domínio. */
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /** Hash fictício (cacheado pela implementação) p/ igualar o tempo quando o e-mail não existe. */
  dummyHash(): Promise<string>;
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
    u: UserAccount & { passwordHash: string; passwordChangedAt: Date; now: Date },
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
}
