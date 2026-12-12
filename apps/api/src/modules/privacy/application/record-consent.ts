/**
 * privacy (M14, F6.2) — consentimentos.
 *
 * - `OnPatientRegistered`: consumidor do evento do CADASTRO (spec §13.2:
 *   "consentimento registrado no cadastro"). Registrado no dispatcher pelo
 *   composition root — privacy NÃO importa patients (ADR-0005 §7).
 * - `RecordConsent`: registro manual pela psicóloga (aceite em papel) e
 *   re-aceite de versão nova; instrumentado no audit.
 */
import type { DomainEvent } from '../../shared-kernel/public-api';
import { ForbiddenError, ValidationError } from '../../shared-kernel/public-api';
import type { AuditRecorder } from '../../audit/public-api';
import type { Actor } from '../../identity/public-api';
import type { ConsentDocument, ConsentOrigin } from '../domain/privacy';
import { CONSENT_DOCUMENTS } from '../domain/privacy';
import type { Clock } from '../../shared-kernel/public-api';
import type { PrivacyRepository } from './ports';

/** Nome LITERAL espelhando o publicador (patients) — nunca importado. */
export const PATIENT_REGISTERED_EVENT = 'PatientRegistered.v1';

interface PatientRegisteredShape {
  patientId: string;
  professionalId: string;
  hasUser: boolean;
  privacyConsent?: { termsVersion: number; privacyPolicyVersion: number };
}

export function parsePatientRegistered(event: DomainEvent): {
  patientId: string;
  privacyConsent?: { termsVersion: number; privacyPolicyVersion: number };
} {
  const p = event.payload as Partial<PatientRegisteredShape>;
  if (typeof p.patientId !== 'string') {
    throw new Error('Payload inválido para PatientRegistered.v1');
  }
  return { patientId: p.patientId, privacyConsent: p.privacyConsent };
}

/** Registra o aceite dado no autocadastro (payload traz as versões aceitas). */
export class OnPatientRegistered {
  static readonly HANDLER_NAME = 'privacy.on-patient-registered';

  constructor(
    private readonly repo: PrivacyRepository,
    private readonly clock: Clock,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const { patientId, privacyConsent } = parsePatientRegistered(event);
    if (!privacyConsent) return; // cadastro offline pela psicóloga: sem aceite
    if (!Number.isInteger(privacyConsent.termsVersion) || privacyConsent.termsVersion < 1) return;
    if (
      !Number.isInteger(privacyConsent.privacyPolicyVersion) ||
      privacyConsent.privacyPolicyVersion < 1
    )
      return;
    const at = this.clock.now();
    await this.repo.insertConsent({
      patientId,
      document: 'terms-of-use',
      version: privacyConsent.termsVersion,
      origin: 'SELF_SIGNUP',
      acceptedAt: at,
    });
    await this.repo.insertConsent({
      patientId,
      document: 'privacy-policy',
      version: privacyConsent.privacyPolicyVersion,
      origin: 'SELF_SIGNUP',
      acceptedAt: at,
    });
  }
}

/** Registro manual (aceite em papel / nova versão) — exclusivo da profissional. */
export class RecordConsent {
  constructor(
    private readonly repo: PrivacyRepository,
    private readonly clock: Clock,
    private readonly audit?: AuditRecorder,
  ) {}

  async execute(input: {
    actor: Actor;
    patientId: string;
    document: ConsentDocument;
    version: number;
    origin: Extract<ConsentOrigin, 'ADMIN' | 'INVITE'>;
    professionalId: string | null;
  }): Promise<{ consentId: string }> {
    if (input.actor.role !== 'PROFESSIONAL') {
      throw new ForbiddenError(
        'PROFESSIONAL_ONLY',
        'Consentimento é registrado pela profissional.',
      );
    }
    if (!CONSENT_DOCUMENTS.includes(input.document)) {
      throw new ValidationError('INVALID_DOCUMENT', 'Documento desconhecido.');
    }
    if (!Number.isInteger(input.version) || input.version < 1) {
      throw new ValidationError('INVALID_VERSION', 'Versão deve ser um inteiro ≥ 1.');
    }
    const at = this.clock.now();
    const record = await this.repo.insertConsent({
      patientId: input.patientId,
      document: input.document,
      version: input.version,
      origin: input.origin,
      acceptedAt: at,
    });
    await this.audit?.record({
      professionalId: input.professionalId ?? input.actor.userId,
      actor: { kind: 'professional', id: input.actor.userId, role: input.actor.role },
      action: 'privacy.consent.recorded',
      entityType: 'consent',
      entityId: record.id,
      after: { document: input.document, version: input.version, origin: input.origin },
      occurredAt: at,
      source: 'use-case',
    });
    return { consentId: record.id };
  }
}
