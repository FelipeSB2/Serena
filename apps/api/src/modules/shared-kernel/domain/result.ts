/** Resultado explícito para falhas esperadas (regras de negócio), sem exceções para fluxo de controle. */
export type Result<T, E = import('./errors').DomainError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/** Extrai o valor ou lança o erro (uso em bordas: controllers, testes). */
export function unwrap<T, E extends Error>(result: Result<T, E>): T {
  if (result.ok) return result.value;
  throw result.error;
}
