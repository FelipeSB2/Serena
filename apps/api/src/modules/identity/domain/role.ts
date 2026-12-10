/** Papéis (spec §2). `STAFF` é reservado para a V2 (múltiplos profissionais). */
export const ROLES = ['PATIENT', 'PROFESSIONAL', 'STAFF'] as const;
export type Role = (typeof ROLES)[number];

/** Quem está agindo: derivado do token autenticado, nunca do corpo da requisição. */
export interface Actor {
  userId: string;
  role: Role;
  /** Profissional (tenant) em cujo contexto a ação acontece. */
  professionalId: string;
}
