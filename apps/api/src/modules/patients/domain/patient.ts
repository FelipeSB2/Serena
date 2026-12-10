/**
 * Entidade `Patient` (M03): SOMENTE dados administrativos — nada clínico vive aqui.
 * Invariantes: e-mail único por tenant; nunca excluir fisicamente; CPF só existe cifrado.
 */
import { RuleViolationError } from '../../shared-kernel/public-api';
export const PATIENT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type PatientStatus = (typeof PATIENT_STATUSES)[number];

export interface Patient {
  id: string;
  professionalId: string;
  /** null = paciente offline cadastrado pela psicóloga (claim no autocadastro). */
  userId: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  /** CPF SEMPRE cifrado (AES-256-GCM) — o valor em claro só materializa no FieldCipher. */
  cpfEnc: Buffer | null;
  birthDate: string | null; // ISO 'YYYY-MM-DD'
  status: PatientStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const NAME_MIN = 2;
const NAME_MAX = 120;
const PHONE_PATTERN = /^\+?[\d\s\-()]{8,20}$/;

export function assertValidFullName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < NAME_MIN || trimmed.length > NAME_MAX) {
    throw new RuleViolationError(
      'INVALID_NAME',
      `Nome deve ter ${NAME_MIN} a ${NAME_MAX} caracteres.`,
    );
  }
  return trimmed;
}

export function assertValidPhone(phone: string | null | undefined): string | null {
  if (phone === null || phone === undefined) return null;
  const trimmed = phone.trim();
  if (trimmed === '') return null;
  if (!PHONE_PATTERN.test(trimmed)) {
    throw new RuleViolationError('INVALID_PHONE', 'Telefone inválido (ex.: +55 11 91234-5678).');
  }
  return trimmed;
}

/** Extrai dígitos; null se vazio. */
export function cpfDigits(input: string | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  const digits = input.replace(/\D+/g, '');
  return digits === '' ? null : digits;
}

/** Validação real dos dígitos verificadores do CPF (mod 11). */
export function isValidCpf(input: string): boolean {
  const digits = cpfDigits(input);
  if (!digits || digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const calc = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += Number(digits[i]) * (len + 1 - i);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(digits[9]) && calc(10) === Number(digits[10]);
}

export function assertValidCpf(input: string | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  const trimmed = input.trim();
  if (trimmed === '') return null;
  if (!isValidCpf(trimmed)) {
    throw new RuleViolationError('INVALID_CPF', 'CPF inválido.');
  }
  return cpfDigits(trimmed)!;
}

/** Máscara conservadora: apenas os 2 últimos dígitos visíveis (LGPD minimização). */
export function maskCpfDigits(digits: string): string {
  return `***.***.***-${digits.slice(-2)}`;
}

/** 'YYYY-MM-DD' válido (passthrough para o date do PG). */
export function assertValidBirthDate(date: string | null | undefined): string | null {
  if (date === null || date === undefined) return null;
  const trimmed = date.trim();
  if (trimmed === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || Number.isNaN(Date.parse(trimmed))) {
    throw new RuleViolationError('INVALID_BIRTH_DATE', 'Data de nascimento inválida (YYYY-MM-DD).');
  }
  return trimmed;
}

export function assertPatientStatus(s: string): PatientStatus {
  if (!PATIENT_STATUSES.includes(s as PatientStatus)) {
    throw new RuleViolationError('INVALID_STATUS', `Situação inválida: "${s}".`);
  }
  return s as PatientStatus;
}
