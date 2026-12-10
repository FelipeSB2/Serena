/** Papéis (spec §2). `STAFF` é reservado para a V2 (múltiplos profissionais). */
export const ROLES = ['PATIENT', 'PROFESSIONAL', 'STAFF'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Quem está agindo: derivado do token autenticado, nunca do corpo da requisição.
 * `professionalId` é o tenant (spec §13); fica `null` até o módulo `professionals`
 * existir e vincular o usuário (P-07 em docs/PROJECT.md).
 */
export interface Actor {
  userId: string;
  role: Role;
  professionalId: string | null;
  /** Sessão autenticada que originou o ator (logout/revogação direcionada). */
  sessionId: string;
}
