import type { Database } from '../../shared-kernel/public-api';
import type { Role } from '../domain/role';
import type { UserAccount } from '../domain/user';
import type { IdentityRepository, SessionSnapshot } from '../application/ports';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: 'ACTIVE' | 'DISABLED';
  password_hash: string;
  email_verified_at: Date | null;
  failed_attempts: number;
  locked_until: Date | null;
  password_changed_at: Date;
}

function toAccount(r: UserRow): UserAccount & { passwordHash: string } {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    status: r.status,
    emailVerifiedAt: r.email_verified_at,
    failedAttempts: r.failed_attempts,
    lockedUntil: r.locked_until,
    passwordChangedAt: r.password_changed_at,
    passwordHash: r.password_hash,
  };
}

/** Implementação da porta sobre o schema `identity` (tabelas do próprio módulo). */
export class PgIdentityRepository implements IdentityRepository {
  constructor(private readonly db: Database) {}

  async insertUser(
    u: UserAccount & { passwordHash: string; passwordChangedAt: Date; now: Date },
  ): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO identity.users
         (id, email, name, role, status, password_hash, email_verified_at,
          failed_attempts, locked_until, password_changed_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
       ON CONFLICT (lower(email)) DO NOTHING`,
      [
        u.id,
        u.email,
        u.name,
        u.role,
        u.status,
        u.passwordHash,
        u.emailVerifiedAt,
        u.failedAttempts,
        u.lockedUntil,
        u.passwordChangedAt,
        u.now,
      ],
    );
    return res.rowCount === 1;
  }

  async findByEmail(email: string) {
    const { rows } = await this.db.query<UserRow>(
      `SELECT * FROM identity.users WHERE lower(email) = lower($1)`,
      [email],
    );
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async findById(id: string) {
    const { rows } = await this.db.query<UserRow>(`SELECT * FROM identity.users WHERE id = $1`, [
      id,
    ]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async updatePassword(userId: string, passwordHash: string, changedAt: Date): Promise<void> {
    await this.db.query(
      `UPDATE identity.users SET password_hash=$2, password_changed_at=$3, updated_at=$3 WHERE id=$1`,
      [userId, passwordHash, changedAt],
    );
  }

  async incrementFailedLogin(userId: string): Promise<number> {
    const res = await this.db.query<{ failed_attempts: number }>(
      `UPDATE identity.users
          SET failed_attempts = failed_attempts + 1, updated_at = now()
        WHERE id = $1
        RETURNING failed_attempts`,
      [userId],
    );
    return res.rows[0]?.failed_attempts ?? 0;
  }

  async setLockUntil(userId: string, lockedUntil: Date): Promise<void> {
    await this.db.query(
      `UPDATE identity.users SET locked_until = $2, updated_at = now() WHERE id = $1`,
      [userId, lockedUntil],
    );
  }

  async registerSuccessfulLogin(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE identity.users SET failed_attempts=0, locked_until=NULL, updated_at=now() WHERE id=$1`,
      [userId],
    );
  }

  async getContactEmail(userId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ email: string }>(
      `SELECT email FROM identity.users WHERE id=$1 AND status='ACTIVE'`,
      [userId],
    );
    return rows[0]?.email ?? null;
  }

  async createSession(s: {
    id: string;
    userId: string;
    accessTokenHash: string;
    accessExpiresAt: Date;
    refreshTokenHash: string;
    refreshExpiresAt: Date;
    createdAt: Date;
    userAgent: string | null;
    createdIp: string | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO identity.sessions
         (id, user_id, access_token_hash, access_expires_at, refresh_token_hash,
          refresh_expires_at, created_at, last_used_at, user_agent, created_ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9::inet)`,
      [
        s.id,
        s.userId,
        s.accessTokenHash,
        s.accessExpiresAt,
        s.refreshTokenHash,
        s.refreshExpiresAt,
        s.createdAt,
        s.userAgent,
        s.createdIp,
      ],
    );
  }

  async findSessionByRefreshToken(refreshTokenHash: string): Promise<SessionSnapshot | null> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      refresh_expires_at: Date;
      access_expires_at: Date;
    }>(
      `SELECT id, user_id, access_expires_at, refresh_expires_at
         FROM identity.sessions
        WHERE refresh_token_hash = $1 AND revoked_at IS NULL AND refresh_expires_at > now()`,
      [refreshTokenHash],
    );
    const r = rows[0];
    return r
      ? {
          id: r.id,
          userId: r.user_id,
          accessExpiresAt: r.access_expires_at,
          refreshExpiresAt: r.refresh_expires_at,
        }
      : null;
  }

  async findSessionByAccessToken(accessTokenHash: string): Promise<SessionSnapshot | null> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      refresh_expires_at: Date;
      access_expires_at: Date;
    }>(
      `SELECT id, user_id, access_expires_at, refresh_expires_at
         FROM identity.sessions
        WHERE access_token_hash = $1 AND revoked_at IS NULL AND access_expires_at > now()`,
      [accessTokenHash],
    );
    const r = rows[0];
    return r
      ? {
          id: r.id,
          userId: r.user_id,
          accessExpiresAt: r.access_expires_at,
          refreshExpiresAt: r.refresh_expires_at,
        }
      : null;
  }

  async rotateSessionTokens(
    sessionId: string,
    p: {
      accessTokenHash: string;
      accessExpiresAt: Date;
      refreshTokenHash: string;
      refreshExpiresAt: Date;
      now: Date;
    },
  ): Promise<void> {
    await this.db.query(
      `UPDATE identity.sessions
          SET access_token_hash=$2, access_expires_at=$3,
              refresh_token_hash=$4, refresh_expires_at=$5, last_used_at=$6
        WHERE id=$1 AND revoked_at IS NULL`,
      [
        sessionId,
        p.accessTokenHash,
        p.accessExpiresAt,
        p.refreshTokenHash,
        p.refreshExpiresAt,
        p.now,
      ],
    );
  }

  async touchSession(sessionId: string, now: Date): Promise<void> {
    await this.db.query(`UPDATE identity.sessions SET last_used_at=$2 WHERE id=$1`, [
      sessionId,
      now,
    ]);
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE identity.sessions SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL`,
      [sessionId, now],
    );
  }

  async revokeAllSessionsExcept(userId: string, keepSessionId: string, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE identity.sessions SET revoked_at=$3
        WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,
      [userId, keepSessionId, now],
    );
  }

  async revokeAllSessions(userId: string, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE identity.sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL`,
      [userId, now],
    );
  }

  async insertResetToken(userId: string, t: { id: string; tokenHash: string; expiresAt: Date }) {
    await this.db.query(
      `INSERT INTO identity.password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1,$2,$3,$4,now())`,
      [t.id, userId, t.tokenHash, t.expiresAt],
    );
  }

  async findOpenResetTokenForUser(userId: string) {
    const { rows } = await this.db.query<{ id: string; created_at: Date }>(
      `SELECT id, created_at FROM identity.password_reset_tokens
        WHERE user_id=$1 AND used_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    return rows[0] ? { id: rows[0].id, createdAt: rows[0].created_at } : null;
  }

  async consumeResetToken(
    tokenHash: string,
    now: Date,
  ): Promise<
    { ok: true; userId: string } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' }
  > {
    const claimed = await this.db.query<{
      user_id: string;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `UPDATE identity.password_reset_tokens SET used_at=$2
        WHERE token_hash=$1 AND used_at IS NULL
        RETURNING user_id, expires_at, used_at`,
      [tokenHash, now],
    );
    const row = claimed.rows[0];
    if (!row) {
      // Distingue reuso de inexistência para mensagem precisa (token em si é secreto).
      const existing = await this.db.query<{ expires_at: Date }>(
        `SELECT expires_at FROM identity.password_reset_tokens WHERE token_hash=$1`,
        [tokenHash],
      );
      if (existing.rows[0]) {
        return { ok: false, reason: existing.rows[0].expires_at <= now ? 'EXPIRED' : 'USED' };
      }
      return { ok: false, reason: 'NOT_FOUND' };
    }
    if (row.expires_at <= now) return { ok: false, reason: 'EXPIRED' };
    return { ok: true, userId: row.user_id };
  }

  // ---- verificação de e-mail (F1.2) — mesmas técnicas da recuperação de senha ----

  async insertEmailVerificationToken(
    userId: string,
    t: { id: string; tokenHash: string; expiresAt: Date },
  ) {
    await this.db.query(
      `INSERT INTO identity.email_verification_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1,$2,$3,$4,now())`,
      [t.id, userId, t.tokenHash, t.expiresAt],
    );
  }

  async findOpenEmailVerificationTokenForUser(userId: string) {
    const { rows } = await this.db.query<{ id: string; created_at: Date }>(
      `SELECT id, created_at FROM identity.email_verification_tokens
        WHERE user_id=$1 AND used_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    return rows[0] ? { id: rows[0].id, createdAt: rows[0].created_at } : null;
  }

  async consumeEmailVerificationToken(
    tokenHash: string,
    now: Date,
  ): Promise<
    { ok: true; userId: string } | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' }
  > {
    const claimed = await this.db.query<{
      user_id: string;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `UPDATE identity.email_verification_tokens SET used_at=$2
        WHERE token_hash=$1 AND used_at IS NULL
        RETURNING user_id, expires_at, used_at`,
      [tokenHash, now],
    );
    const row = claimed.rows[0];
    if (!row) {
      const existing = await this.db.query<{ expires_at: Date }>(
        `SELECT expires_at FROM identity.email_verification_tokens WHERE token_hash=$1`,
        [tokenHash],
      );
      if (existing.rows[0]) {
        return { ok: false, reason: existing.rows[0].expires_at <= now ? 'EXPIRED' : 'USED' };
      }
      return { ok: false, reason: 'NOT_FOUND' };
    }
    if (row.expires_at <= now) return { ok: false, reason: 'EXPIRED' };
    return { ok: true, userId: row.user_id };
  }

  async markEmailVerified(userId: string, now: Date) {
    await this.db.query(
      `UPDATE identity.users SET email_verified_at = $2, updated_at = now() WHERE id = $1`,
      [userId, now],
    );
  }
}
