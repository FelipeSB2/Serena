/**
 * cancellation-policy (M10) — módulo de POLÍTICA PURA: decide o desfecho do
 * crédito em cancelamento/falta/remarcação. O scheduling EXECUTA a decisão;
 * a UI exibe a mesma função (previewOutcome = evaluate) — o cliente nunca
 * decide política (regra de ouro §13).
 *
 * Invariantes (spec §8):
 * - janela contada a partir do INÍCIO da sessão, em instantes UTC;
 * - EXATAMENTE a janela conta como "dentro do prazo" (≥ windowHours);
 * - cancelamento pela profissional NUNCA penaliza o paciente;
 * - a versão da política vai em cada decisão (rastreabilidade).
 */
import { ValidationError } from '../../shared-kernel/public-api';

export type PolicyInitiator = 'PATIENT' | 'PROFESSIONAL';
export type PolicyActionKind = 'CANCEL' | 'RESCHEDULE' | 'NO_SHOW';
export type CreditOutcome = 'RETURN' | 'CONSUME';

export interface CancellationPolicy {
  professionalId: string;
  /** 0 = política default em vigor (nunca persistida); ≥ 1 = linha gravada. */
  version: number;
  /** Janela livre de cancelamento pelo paciente (horas antes do início). */
  windowHours: number;
  /** Desfecho quando o paciente cancela dentro da janela (tarde). */
  lateCancelOutcome: CreditOutcome;
  /** Desfecho de falta (no-show). */
  noShowOutcome: CreditOutcome;
  /** Desfecho de cancelamento pela profissional — SEMPRE RETURN (invariante). */
  adminCancelOutcome: 'RETURN';
  /** Antecedência mínima para o PACIENTE remarcar sozinho (D-02). */
  rescheduleWindowHours: number;
}

export const DEFAULT_CANCELLATION_POLICY: Omit<CancellationPolicy, 'professionalId'> = {
  version: 0,
  windowHours: 24,
  lateCancelOutcome: 'CONSUME',
  noShowOutcome: 'CONSUME',
  adminCancelOutcome: 'RETURN',
  rescheduleWindowHours: 24,
};

export const POLICY_BOUNDS = {
  windowHours: { min: 1, max: 168 },
  rescheduleWindowHours: { min: 0, max: 168 },
} as const;

/** Política default do profissional (linha ausente no banco). */
export function defaultPolicyFor(professionalId: string): CancellationPolicy {
  return { professionalId, ...DEFAULT_CANCELLATION_POLICY };
}

export interface PolicyInput {
  initiator: PolicyInitiator;
  kind: PolicyActionKind;
  /** Início da sessão (instante UTC). */
  sessionStart: Date;
  /** Agora (Clock). */
  now: Date;
}

export interface PolicyDecision {
  permitted: boolean;
  /** RETURN | CONSUME quando o crédito se move; null = crédito intocado (remarcação). */
  creditOutcome: CreditOutcome | null;
  /** Código estável do motivo (UI traduz; nunca o texto). */
  reasonCode:
    | 'FREE_WINDOW'
    | 'LATE_BY_PATIENT'
    | 'NO_SHOW'
    | 'PROFESSIONAL_CANCELLED'
    | 'RESCHEDULE_IN_TIME'
    | 'RESCHEDULE_BY_PROFESSIONAL'
    | 'RESCHEDULE_TOO_LATE'
    | 'NO_SHOW_SELF_FORBIDDEN';
  /** Versão da política aplicada (gravada no histórico da decisão). */
  policyVersion: number;
  /** Antecedência real em ms (diagnóstico/preview). */
  leadMs: number;
}

/** Horas de diferença com tolerância de 1 s (relógios de parede vs. ms). */
const TOLERANCE_MS = 1_000;

/**
 * Avalia a política — a MESMA função serve ao servidor (cancelamento real) e
 * à UI (preview). Tabela (spec §9.4):
 * - paciente cancela com ≥ janela       → RETURN
 * - paciente cancela com < janela       → lateCancelOutcome (default CONSUME)
 * - falta (marcada pela profissional)   → noShowOutcome (default CONSUME)
 * - profissional cancela                → RETURN (invariante)
 * - remarcação: paciente ≥ rescheduleWindowHours ou profissional (D-05);
 *   crédito NÃO se move em nenhum caso (segue reservado).
 */
export function evaluate(policy: CancellationPolicy, input: PolicyInput): PolicyDecision {
  const leadMs = input.sessionStart.getTime() - input.now.getTime();
  const base = { policyVersion: policy.version, leadMs };

  if (input.kind === 'NO_SHOW') {
    if (input.initiator !== 'PROFESSIONAL') {
      return {
        ...base,
        permitted: false,
        creditOutcome: null,
        reasonCode: 'NO_SHOW_SELF_FORBIDDEN',
      };
    }
    return { ...base, permitted: true, creditOutcome: policy.noShowOutcome, reasonCode: 'NO_SHOW' };
  }

  if (input.kind === 'RESCHEDULE') {
    if (input.initiator === 'PROFESSIONAL') {
      // D-05: a profissional remarca livremente (override) — crédito intocado.
      return {
        ...base,
        permitted: true,
        creditOutcome: null,
        reasonCode: 'RESCHEDULE_BY_PROFESSIONAL',
      };
    }
    const inTime = leadMs >= policy.rescheduleWindowHours * 3_600_000 - TOLERANCE_MS;
    return inTime
      ? { ...base, permitted: true, creditOutcome: null, reasonCode: 'RESCHEDULE_IN_TIME' }
      : { ...base, permitted: false, creditOutcome: null, reasonCode: 'RESCHEDULE_TOO_LATE' };
  }

  // CANCEL
  if (input.initiator === 'PROFESSIONAL') {
    return {
      ...base,
      permitted: true,
      creditOutcome: policy.adminCancelOutcome,
      reasonCode: 'PROFESSIONAL_CANCELLED',
    };
  }
  const inFreeWindow = leadMs >= policy.windowHours * 3_600_000 - TOLERANCE_MS;
  return inFreeWindow
    ? { ...base, permitted: true, creditOutcome: 'RETURN', reasonCode: 'FREE_WINDOW' }
    : {
        ...base,
        permitted: true,
        creditOutcome: policy.lateCancelOutcome,
        reasonCode: 'LATE_BY_PATIENT',
      };
}

export interface PolicyUpdateInput {
  windowHours?: number;
  lateCancelOutcome?: CreditOutcome;
  noShowOutcome?: CreditOutcome;
  /** Só RETURN é aceito — a invariante (spec §8.2) é checada em validatePolicyUpdate. */
  adminCancelOutcome?: CreditOutcome;
  rescheduleWindowHours?: number;
}

/**
 * Valida uma atualização parcial contra os limites e invariantes. Devolve a
 * política EFETIVA pós-update (para o caso de uso aplicar + versionar).
 */
export function validatePolicyUpdate(
  current: CancellationPolicy,
  patch: PolicyUpdateInput,
): Omit<CancellationPolicy, 'professionalId' | 'version'> {
  const merged = {
    windowHours: patch.windowHours ?? current.windowHours,
    lateCancelOutcome: patch.lateCancelOutcome ?? current.lateCancelOutcome,
    noShowOutcome: patch.noShowOutcome ?? current.noShowOutcome,
    adminCancelOutcome: 'RETURN' as const,
    rescheduleWindowHours: patch.rescheduleWindowHours ?? current.rescheduleWindowHours,
  };
  if (
    !Number.isInteger(merged.windowHours) ||
    merged.windowHours < POLICY_BOUNDS.windowHours.min ||
    merged.windowHours > POLICY_BOUNDS.windowHours.max
  ) {
    throw new ValidationError(
      'INVALID_POLICY',
      `windowHours deve ser um inteiro entre ${POLICY_BOUNDS.windowHours.min} e ${POLICY_BOUNDS.windowHours.max}.`,
    );
  }
  if (
    !Number.isInteger(merged.rescheduleWindowHours) ||
    merged.rescheduleWindowHours < POLICY_BOUNDS.rescheduleWindowHours.min ||
    merged.rescheduleWindowHours > POLICY_BOUNDS.rescheduleWindowHours.max
  ) {
    throw new ValidationError(
      'INVALID_POLICY',
      `rescheduleWindowHours deve ser um inteiro entre ${POLICY_BOUNDS.rescheduleWindowHours.min} e ${POLICY_BOUNDS.rescheduleWindowHours.max}.`,
    );
  }
  if (patch.adminCancelOutcome !== undefined && patch.adminCancelOutcome !== 'RETURN') {
    throw new ValidationError(
      'ADMIN_OUTCOME_IMMUTABLE',
      'Cancelamento pela profissional nunca penaliza o paciente (fixo em RETURN).',
    );
  }
  if (
    (patch.lateCancelOutcome !== undefined &&
      !['RETURN', 'CONSUME'].includes(patch.lateCancelOutcome)) ||
    (patch.noShowOutcome !== undefined && !['RETURN', 'CONSUME'].includes(patch.noShowOutcome))
  ) {
    throw new ValidationError('INVALID_POLICY', 'Desfecho deve ser RETURN ou CONSUME.');
  }
  return merged;
}
