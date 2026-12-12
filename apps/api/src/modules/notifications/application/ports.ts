import type { Notification } from '../domain/notification';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  /** Permite ao provedor deduplicar entregas repetidas (mesmo `dedupe_key` da notificação). */
  idempotencyKey: string;
}

/**
 * Porta de canal (MVP: e-mail; V2: WhatsApp). Todo adapter deve passar na MESMA suíte de contrato
 * (`__tests__/notification-channel.contract.ts`). `send` rejeita em caso de falha — o chamador faz a retentativa.
 */
export interface NotificationChannel {
  send(message: OutgoingEmail): Promise<void>;
}

export interface NewNotification {
  id: string;
  recipient: string;
  templateKey: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
  sendAt: Date;
  now: Date;
}

export interface NotificationRepository {
  /** Insere se a `dedupeKey` ainda não existe. Retorna `false` quando era duplicata. */
  enqueue(n: NewNotification): Promise<boolean>;
  /** Reivindica notificações devidas (SKIP LOCKED) e adia seu `next_attempt_at` (visibility timeout). */
  claimDue(now: Date, limit: number, visibilityMs: number): Promise<Notification[]>;
  markSent(id: string, now: Date): Promise<void>;
  markFailure(
    id: string,
    params: { attempts: number; dead: boolean; nextAttemptAt: Date; error: string },
  ): Promise<void>;
}

/**
 * Resolve o e-mail de contato de um usuário por id (M11 — "RecipientDirectory").
 * Porta ESTRUTURAL: a implementação vem do composition root (identity) — assim
 * `notifications` não importa código de `identity` e o grafo permanece acíclico
 * (ADR-0005 §7). Retorna null quando não há contato: a notificação não é enfileirada.
 */
export interface RecipientDirectory {
  getContactEmail(userId: string): Promise<string | null>;
}

/**
 * F2.4: resolve o e-mail de contato de um PACIENTE por id (eventos de compra
 * carregam patientId, não userId). Mesma disciplina da porta acima — a
 * implementação (patients) é injetada pelo composition root.
 */
export interface PatientContactDirectory {
  getPatientContactEmail(patientId: string): Promise<string | null>;
}

/**
 * F3.4: fuso IANA da profissional (D-14) para formatar horários de sessão nos
 * e-mails. Implementação (professionals) injetada pelo composition root.
 */
export interface ProfessionalTimezoneDirectory {
  getTimezone(professionalId: string): Promise<string | null>;
}
