import type { Role } from './role';

export type UserStatus = 'ACTIVE' | 'DISABLED';

/** Registro de conta (D-09: User é global; Patient por profissional vive em M03). */
export interface UserAccount {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  failedAttempts: number;
  lockedUntil: Date | null;
  passwordChangedAt: Date;
  /** F1.4: senha inicial (seed/convite) — nenhuma sessão é emitida antes da troca. */
  mustChangePassword: boolean;
}

/** Normalização de e-mail — forma canônica usada em todas as consultas e no índice único. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
