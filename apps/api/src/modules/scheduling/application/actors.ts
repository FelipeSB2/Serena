/** Actores auditáveis do scheduling (mesma convenção do ledger de créditos). */
export function professionalActorFor(professionalId: string): string {
  return `professional:${professionalId}`;
}
