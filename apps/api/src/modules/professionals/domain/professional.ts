/**
 * Entidade `Professional` (M02): o tenant do sistema — identidade de exibição, fuso horário
 * (D-14) e situação. Configurações de negócio (disponibilidade M08, cancelamento M10,
 * carência M07) NÃO vivem aqui: cada módulo é dono das suas próprias configurações.
 */
import { RuleViolationError } from '../../shared-kernel/public-api';
export const PROFESSIONAL_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type ProfessionalStatus = (typeof PROFESSIONAL_STATUSES)[number];

/** D-14: fuso por profissional, padrão do Brasil (persistência de instantes continua em UTC). */
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export interface Professional {
  id: string;
  userId: string;
  displayName: string;
  registryCode: string | null;
  timezone: string;
  status: ProfessionalStatus;
  /** Bloqueio otimista (§8.3): incrementa a cada edição do perfil. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Contexto de tenant para serviços de negócio (spec §13 / plano §3.6). */
export interface TenantContext {
  professionalId: string;
  actorUserId: string;
}

const DISPLAY_NAME_MIN = 2;
const DISPLAY_NAME_MAX = 120;
const REGISTRY_MIN = 2;
const REGISTRY_MAX = 60;

/** Fuso IANA válido? Não confiamos em strings livres: testamos no próprio Intl. */
export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function assertValidTimezone(tz: string): void {
  if (!isValidIanaTimezone(tz)) {
    throw new RuleViolationError('INVALID_TIMEZONE', `Fuso horário inválido: "${tz}".`);
  }
}

export function assertValidDisplayName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < DISPLAY_NAME_MIN || trimmed.length > DISPLAY_NAME_MAX) {
    throw new RuleViolationError(
      'INVALID_DISPLAY_NAME',
      `Nome de exibição deve ter ${DISPLAY_NAME_MIN} a ${DISPLAY_NAME_MAX} caracteres.`,
    );
  }
  return trimmed;
}

/** Opcional; quando informado, 2–60 caracteres (ex.: "CRP 06/12345"). */
export function normalizeRegistryCode(code: string | null | undefined): string | null {
  if (code === null || code === undefined) return null;
  const trimmed = code.trim();
  if (trimmed === '') return null;
  if (trimmed.length < REGISTRY_MIN || trimmed.length > REGISTRY_MAX) {
    throw new RuleViolationError(
      'INVALID_REGISTRY_CODE',
      `Registro profissional deve ter ${REGISTRY_MIN} a ${REGISTRY_MAX} caracteres.`,
    );
  }
  return trimmed;
}

export function assertProfessionalStatus(s: string): ProfessionalStatus {
  if (!PROFESSIONAL_STATUSES.includes(s as ProfessionalStatus)) {
    throw new RuleViolationError('INVALID_STATUS', `Situação inválida: "${s}".`);
  }
  return s as ProfessionalStatus;
}
