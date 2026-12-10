/**
 * Entidade `PackageTemplate` (M04) e o VO imutável `PackageTerms` (snapshot consumido
 * pelo M05: "alterar modelo não afeta pacotes já adquiridos").
 */
import { RuleViolationError } from '../../shared-kernel/public-api';

export const TEMPLATE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export interface PackageTemplate {
  id: string;
  professionalId: string;
  name: string;
  description: string;
  sessions: number;
  sessionDurationMin: number;
  /** Dinheiro em centavos (§8.3) — inteiro, nunca float. */
  totalPriceCents: number;
  validityDays: number;
  status: TemplateStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Condições comerciais congeladas na compra (M05 grava o snapshot). */
export interface PackageTerms {
  readonly templateId: string;
  readonly templateVersion: number;
  readonly name: string;
  readonly sessions: number;
  readonly sessionDurationMin: number;
  readonly totalPriceCents: number;
  readonly validityDays: number;
  /** Momento da geração do snapshot (ISO). */
  readonly issuedAt: string;
}

export const NAME_MIN = 2;
export const NAME_MAX = 80;
export const DESC_MAX = 500;

export function assertValidTemplateName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < NAME_MIN || trimmed.length > NAME_MAX) {
    throw new RuleViolationError(
      'INVALID_TEMPLATE_NAME',
      `Nome deve ter ${NAME_MIN} a ${NAME_MAX} caracteres.`,
    );
  }
  return trimmed;
}

export function assertValidTemplateDescription(desc: string | null | undefined): string {
  if (desc === null || desc === undefined) return '';
  const trimmed = desc.trim();
  if (trimmed.length > DESC_MAX) {
    throw new RuleViolationError(
      'INVALID_TEMPLATE_DESCRIPTION',
      `Descrição deve ter até ${DESC_MAX} caracteres.`,
    );
  }
  return trimmed;
}

/** Invariantes do M04: sessões > 0; duração > 0; validade > 0; valor ≥ 0. */
export function assertValidSessions(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 1000) {
    throw new RuleViolationError('INVALID_SESSIONS', 'Número de sessões deve ser inteiro > 0.');
  }
  return n;
}

export function assertValidSessionDuration(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 24 * 60) {
    throw new RuleViolationError(
      'INVALID_SESSION_DURATION',
      'Duração da sessão deve ser inteiro > 0 (minutos).',
    );
  }
  return n;
}

export function assertValidPrice(n: number): number {
  if (!Number.isInteger(n) || n < 0) {
    throw new RuleViolationError('INVALID_PRICE', 'Valor deve ser inteiro em centavos ≥ 0.');
  }
  return n;
}

export function assertValidValidityDays(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 3650) {
    throw new RuleViolationError('INVALID_VALIDITY_DAYS', 'Validade deve ser inteiro em dias > 0.');
  }
  return n;
}

export function assertTemplateStatus(s: string): TemplateStatus {
  if (!TEMPLATE_STATUSES.includes(s as TemplateStatus)) {
    throw new RuleViolationError('INVALID_STATUS', `Situação inválida: "${s}".`);
  }
  return s as TemplateStatus;
}

/** Snapshot imutável das condições (value object — M05 grava isto na compra). */
export function toPackageTerms(t: PackageTemplate): PackageTerms {
  return {
    templateId: t.id,
    templateVersion: t.version,
    name: t.name,
    sessions: t.sessions,
    sessionDurationMin: t.sessionDurationMin,
    totalPriceCents: t.totalPriceCents,
    validityDays: t.validityDays,
    issuedAt: t.updatedAt.toISOString(),
  };
}
