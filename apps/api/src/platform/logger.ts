import pino from 'pino';
import type { Logger } from './../modules/shared-kernel/public-api';

/**
 * Logger JSON (pino). Regra de ouro: sem PII, token, senha ou CPF nos campos.
 * `redact` é a garantia defensiva (F1.3 D-F1.3-9): mesmo que alguém loge um objeto
 * contendo esses caminhos, os valores são censurados — cobre sobretudo o fluxo 2FA
 * (`secret`/`otpauthUrl` carregam o secret TOTP; `recoveryCodes` são o socorro).
 */
const REDACT_PATHS = [
  'password',
  '*.password',
  'newPassword',
  '*.newPassword',
  'currentPassword',
  '*.currentPassword',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'challengeToken',
  '*.challengeToken',
  'secret',
  '*.secret',
  'otpauthUrl',
  '*.otpauthUrl',
  'recoveryCodes',
  '*.recoveryCodes',
  'code',
  '*.code',
];

export function createLogger(level: string): Logger {
  const p = pino({ level, base: { service: 'serena-api' }, redact: REDACT_PATHS });
  return {
    debug: (msg, fields) => p.debug(fields ?? {}, msg),
    info: (msg, fields) => p.info(fields ?? {}, msg),
    warn: (msg, fields) => p.warn(fields ?? {}, msg),
    error: (msg, fields) => p.error(fields ?? {}, msg),
  };
}
