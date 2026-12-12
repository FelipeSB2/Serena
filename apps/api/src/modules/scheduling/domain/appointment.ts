/**
 * scheduling (M09) — máquina de estados do agendamento (spec §9.5):
 *
 *   SCHEDULED ── completar ──▶ COMPLETED          (profissional)
 *   SCHEDULED ── falta ──────▶ NO_SHOW            (profissional)
 *   SCHEDULED ── cancelar ───▶ CANCELLED          (paciente ou profissional)
 *   SCHEDULED ── exige novo ─▶ AWAITING_RESCHEDULE (profissional; crédito devolvido)
 *   AWAITING_RESCHEDULE ─ novo horário ▶ SCHEDULED (reserva crédito de novo)
 *   AWAITING_RESCHEDULE ─ encerrar ────▶ CANCELLED (crédito intocado — já devolvido)
 *
 * Estados são INDEPENDENTES do financeiro (§7): o efeito no crédito é decisão
 * da política (cancellation-policy.evaluate) executada na transição — nunca
 * derivado do estado sozinho. Correções administrativas (D-08) passam por
 * `AdminCorrectStatus` com motivo obrigatório e lançamentos compensatórios.
 */
import { RuleViolationError } from '../../shared-kernel/public-api';

export const APPOINTMENT_STATUSES = [
  'SCHEDULED',
  'AWAITING_RESCHEDULE',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Quem agendou (D-05: profissional tem override de antecedência/grade). */
export type AppointmentOrigin = 'PATIENT' | 'ADMIN';

export interface Appointment {
  id: string;
  professionalId: string;
  patientId: string;
  creditLotId: string;
  startsAt: Date;
  endsAt: Date;
  /** Fim do intervalo bloqueado na agenda (endsAt + gapMin). */
  blockedEnd: Date;
  gapMin: number;
  sessionDurationMin: number;
  status: AppointmentStatus;
  origin: AppointmentOrigin;
  rescheduledFrom: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AppointmentHistoryEntry {
  id: string;
  appointmentId: string;
  transition:
    | 'BOOKED'
    | 'RESCHEDULED'
    | 'CANCELLED'
    | 'COMPLETED'
    | 'NO_SHOW'
    | 'AWAITING_RESCHEDULE'
    | 'CORRECTED';
  fromStatus: AppointmentStatus | null;
  toStatus: AppointmentStatus;
  actor: string;
  reason: string | null;
  policyVersion: number | null;
  creditOutcome: 'RETURN' | 'CONSUME' | null;
  startsAt: Date;
  occurredAt: Date;
}

export const BOOKING_TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  SCHEDULED: ['COMPLETED', 'NO_SHOW', 'CANCELLED', 'AWAITING_RESCHEDULE'],
  AWAITING_RESCHEDULE: ['SCHEDULED', 'CANCELLED'],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

/** Estados vivos (bloqueiam horário na agenda via EXCLUDE parcial). */
export function isLive(status: AppointmentStatus): boolean {
  return status === 'SCHEDULED';
}

/** Transição estrutural permitida (máquina §9.5)? */
export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return BOOKING_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: AppointmentStatus, to: AppointmentStatus): void {
  if (!canTransition(from, to)) {
    throw new RuleViolationError('INVALID_TRANSITION', `Transição inválida: ${from} → ${to}.`);
  }
}

/** Actor auditável (mesma convenção do ledger de créditos). */
export function patientActor(patientId: string): string {
  return `patient:${patientId}`;
}
