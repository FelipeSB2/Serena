import pino from 'pino';
import type { Logger } from './../modules/shared-kernel/public-api';

/** Logger JSON (pino). Regra de ouro: sem PII, token, senha ou CPF nos campos. */
export function createLogger(level: string): Logger {
  const p = pino({ level, base: { service: 'psicomanager-api' } });
  return {
    debug: (msg, fields) => p.debug(fields ?? {}, msg),
    info: (msg, fields) => p.info(fields ?? {}, msg),
    warn: (msg, fields) => p.warn(fields ?? {}, msg),
    error: (msg, fields) => p.error(fields ?? {}, msg),
  };
}
