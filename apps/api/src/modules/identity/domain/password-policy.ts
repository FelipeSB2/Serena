import { ValidationError } from '../../shared-kernel/public-api';

/** Comprimento mínimo (NIST 800-63B: prioriza comprimento; sem regras de composição). */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Senhas triviais bloqueadas (subconjunto deliberadamente pequeno e embutido — sem chamada
 * externa a listas de vazamentos; a checagem online é extensão futura da porta PasswordHasher).
 */
const TRIVIAL_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '123456789012',
  'qwerty',
  'qwertyuiop',
  'qwertyuiop12',
  'abc123',
  'abcd1234',
  'abcd12345678',
  'letmein',
  'letmein12345',
  'admin',
  'administrator',
  'iloveyou',
  'senha',
  'senha123',
  'senha123456',
  'senhaforte',
  'psicomanager',
  'psicomanager1',
]);

/**
 * Política de senha (regra PURA — sem I/O). Levanta ValidationError com código estável
 * WEAK_PASSWORD; o controller traduz o código, nunca o texto (seção 10 do plano).
 */
export function assertAcceptablePassword(password: string): void {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw new ValidationError(
      'WEAK_PASSWORD',
      `A senha deve ter ao menos ${PASSWORD_MIN_LENGTH} caracteres.`,
      { min: PASSWORD_MIN_LENGTH },
    );
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new ValidationError(
      'WEAK_PASSWORD',
      `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
      { max: PASSWORD_MAX_LENGTH },
    );
  }
  if (TRIVIAL_PASSWORDS.has(password.toLowerCase())) {
    throw new ValidationError('WEAK_PASSWORD', 'Esta senha é fácil de adivinhar; escolha outra.');
  }
}
