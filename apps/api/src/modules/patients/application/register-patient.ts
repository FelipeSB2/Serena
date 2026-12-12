import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ValidationError } from '../../shared-kernel/public-api';
import type { ProfessionalRepository } from '../../professionals/public-api';
import { GetProfessional } from '../../professionals/public-api';
import type { Actor } from '../../identity/public-api';
import { normalizeEmail } from '../../identity/public-api';
import {
  assertValidBirthDate,
  assertValidCpf,
  assertValidFullName,
  assertValidPhone,
  maskCpfDigits,
} from '../domain/patient';
import type { FieldCipher, PatientRepository } from './ports';

export const PATIENT_REGISTERED = 'PatientRegistered.v1';

export interface RegisteredPatient {
  patientId: string;
  professionalId: string;
  /** true quando uma linha offline criada pela psicóloga foi adotada (claim D-F1.5-6). */
  claimed: boolean;
  cpfMasked: string | null;
}

/** Porta estrutural p/ identity: e-mail da conta autenticada (ligada no composition root). */
export interface AccountDirectory {
  getEmail(userId: string): Promise<string | null>;
}

/**
 * M03: cria o paciente — pela psicóloga (linha offline, user_id NULL) OU autocadastro do
 * próprio usuário PATIENT. D-F1.5-5/6: autocadastro liga ao único profissional ATIVO
 * (>1 ativo → 409); e-mail já presente offline no tenant → adota a linha (claim).
 * Transação única: linha + evento SEM PII (D-F1.5-9) + CPF cifrado com índice cego.
 */
export class RegisterPatient {
  constructor(
    private readonly repo: PatientRepository,
    private readonly professionals: ProfessionalRepository,
    private readonly accounts: AccountDirectory,
    private readonly cipher: FieldCipher,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
  ) {}

  /** Decide o tenant pelo ator (nunca do corpo — anti-IDOR). */
  async execute(input: {
    actor: Actor;
    fullName: string;
    email?: string;
    phone?: string | null;
    cpf?: string | null;
    birthDate?: string | null;
    /** F6.2 (LGPD): vai no evento do autocadastro; o privacy registra o aceite. */
    privacyConsent?: { termsVersion: number; privacyPolicyVersion: number };
  }): Promise<RegisteredPatient> {
    const fullName = assertValidFullName(input.fullName);
    const phone = assertValidPhone(input.phone);
    const birthDate = assertValidBirthDate(input.birthDate);
    const cpfDigits = assertValidCpf(input.cpf);
    const cpfEnc = cpfDigits ? this.cipher.encrypt(cpfDigits) : null;
    const cpfBlind = cpfDigits ? this.cipher.blindIndex(cpfDigits) : null;
    const cpfMasked = cpfDigits ? maskCpfDigits(cpfDigits) : null;

    return this.txm.run(async () => {
      const now = this.clock.now();

      if (input.actor.role === 'PATIENT') {
        // Autocadastro: e-mail vem da CONTA autenticada; tenant = único profissional ativo.
        const active = await this.professionals.listActiveIds();
        if (active.length === 0) {
          throw new ConflictError(
            'NO_ACTIVE_PROFESSIONAL',
            'Nenhum profissional ativo disponível para o cadastro.',
          );
        }
        if (active.length > 1) {
          throw new ConflictError(
            'AMBIGUOUS_PROFESSIONAL',
            'Há mais de um profissional ativo; o paciente deve ser cadastrado por um deles.',
          );
        }
        const tenantId = active[0]!;
        const email = normalizeEmail((await this.accounts.getEmail(input.actor.userId)) ?? '');
        if (!email) {
          throw new ValidationError('ACCOUNT_EMAIL_MISSING', 'Conta sem e-mail.');
        }

        // Claim (D-F1.5-6): linha offline com o MESMO e-mail e sem user → adota.
        const claimed = await this.repo.claimOfflinePatient(
          tenantId,
          email,
          input.actor.userId,
          now,
        );
        if (claimed) {
          await this.publisher.publish([
            this.events.create(
              PATIENT_REGISTERED,
              {
                patientId: claimed.id,
                professionalId: tenantId,
                hasUser: true,
                privacyConsent: input.privacyConsent,
              },
              { tenantId },
            ),
          ]);
          return { patientId: claimed.id, professionalId: tenantId, claimed: true, cpfMasked };
        }

        const patientId = this.ids.next();
        const inserted = await this.repo.insert(
          {
            id: patientId,
            professionalId: tenantId,
            userId: input.actor.userId,
            fullName,
            email,
            phone,
            cpfEnc,
            cpfBlind,
            birthDate,
            status: 'ACTIVE',
          },
          now,
        );
        if (!inserted) {
          throw new ConflictError(
            'PATIENT_EMAIL_TAKEN',
            'Este e-mail já está cadastrado para este profissional.',
          );
        }
        await this.publisher.publish([
          this.events.create(
            PATIENT_REGISTERED,
            {
              patientId,
              professionalId: tenantId,
              hasUser: true,
              privacyConsent: input.privacyConsent,
            },
            { tenantId },
          ),
        ]);
        return { patientId, professionalId: tenantId, claimed: false, cpfMasked };
      }

      // ---- psicóloga cadastra (linha offline, user_id NULL; e-mail informado no corpo) ----
      if (input.actor.role !== 'PROFESSIONAL' || !input.actor.professionalId) {
        throw new ValidationError(
          'PROFESSIONAL_REQUIRED',
          'Cadastro de pacientes exige perfil de profissional.',
        );
      }
      const email = normalizeEmail(input.email ?? '');
      if (!email) {
        throw new ValidationError('EMAIL_REQUIRED', 'Informe o e-mail do paciente.');
      }
      const getProfessional = new GetProfessional(this.professionals);
      await getProfessional.assertProfessionalActive(input.actor.professionalId);

      const patientId = this.ids.next();
      const inserted = await this.repo.insert(
        {
          id: patientId,
          professionalId: input.actor.professionalId,
          userId: null,
          fullName,
          email,
          phone,
          cpfEnc,
          cpfBlind,
          birthDate,
          status: 'ACTIVE',
        },
        now,
      );
      if (!inserted) {
        throw new ConflictError(
          'PATIENT_EMAIL_TAKEN',
          'Este e-mail já está cadastrado para este profissional.',
        );
      }
      await this.publisher.publish([
        this.events.create(
          PATIENT_REGISTERED,
          { patientId, professionalId: input.actor.professionalId, hasUser: false },
          { tenantId: input.actor.professionalId },
        ),
      ]);
      return {
        patientId,
        professionalId: input.actor.professionalId,
        claimed: false,
        cpfMasked,
      };
    });
  }
}
