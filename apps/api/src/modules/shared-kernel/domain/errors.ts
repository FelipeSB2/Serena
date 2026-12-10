/**
 * Hierarquia de erros de domínio. Cada erro carrega um `code` ESTÁVEL (ex.: SLOT_TAKEN):
 * o front traduz o código, nunca o texto (seção 10 do plano).
 */
export type ErrorKind =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'UNAUTHENTICATED'
  | 'RULE_VIOLATION'
  | 'INFRASTRUCTURE';

export class DomainError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super('VALIDATION', code, message, details);
  }
}
export class NotFoundError extends DomainError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super('NOT_FOUND', code, message, details);
  }
}
export class ConflictError extends DomainError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super('CONFLICT', code, message, details);
  }
}
export class ForbiddenError extends DomainError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super('FORBIDDEN', code, message, details);
  }
}
export class UnauthenticatedError extends DomainError {
  constructor(code = 'UNAUTHENTICATED', message = 'Autenticação necessária.') {
    super('UNAUTHENTICATED', code, message);
  }
}
/** Regra de negócio violada (ex.: NO_CREDITS, OUTSIDE_AVAILABILITY). */
export class RuleViolationError extends DomainError {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super('RULE_VIOLATION', code, message, details);
  }
}
