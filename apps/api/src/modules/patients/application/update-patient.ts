import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { ConflictError, NotFoundError } from '../../shared-kernel/public-api';
import {
  assertValidBirthDate,
  assertValidCpf,
  assertValidFullName,
  assertValidPhone,
} from '../domain/patient';
import type { PatientView } from './get-patient';
import { GetPatient } from './get-patient';
import type { FieldCipher, PatientRepository } from './ports';

/**
 * Edição do paciente (M03): dono (user_id = actor) ou PROFESSIONAL dono do tenant
 * (o controller resolve a autorização de acesso; aqui ficam as regras de dados).
 * Campos de presença explícita limpam (`null`/""), ausentes não tocam. Bloqueio otimista.
 */
export class UpdatePatient {
  constructor(
    private readonly repo: PatientRepository,
    private readonly getPatient: GetPatient,
    private readonly cipher: FieldCipher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: {
    patientId: string;
    expectedVersion: number;
    patch: {
      fullName?: string;
      phone?: string | null;
      birthDate?: string | null;
      cpf?: string | null;
    };
  }): Promise<PatientView> {
    const patch: {
      fullName?: string;
      phone?: string | null;
      phoneSet?: boolean;
      birthDate?: string | null;
      birthDateSet?: boolean;
      cpfEnc?: Buffer | null;
      cpfBlind?: string | null;
      cpfSet?: boolean;
    } = {};
    if (input.patch.fullName !== undefined) {
      patch.fullName = assertValidFullName(input.patch.fullName);
    }
    if (input.patch.phone !== undefined) {
      patch.phone = assertValidPhone(input.patch.phone);
      patch.phoneSet = true;
    }
    if (input.patch.birthDate !== undefined) {
      patch.birthDate = assertValidBirthDate(input.patch.birthDate);
      patch.birthDateSet = true;
    }
    if (input.patch.cpf !== undefined) {
      const digits = assertValidCpf(input.patch.cpf); // ""/null → null (limpa)
      patch.cpfEnc = digits ? this.cipher.encrypt(digits) : null;
      patch.cpfBlind = digits ? this.cipher.blindIndex(digits) : null;
      patch.cpfSet = true;
    }

    return this.txm.run(async () => {
      const updated = await this.repo.updateProfile(
        input.patientId,
        input.expectedVersion,
        patch,
        this.clock.now(),
      );
      if (!updated) {
        const current = await this.repo.findById(input.patientId);
        if (!current) {
          throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
        }
        throw new ConflictError(
          'VERSION_CONFLICT',
          'O cadastro foi alterado por outra operação; recarregue e tente de novo.',
        );
      }
      return this.getPatient.viewOf(updated);
    });
  }
}
