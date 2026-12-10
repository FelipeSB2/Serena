import { NotFoundError, RuleViolationError } from '../../shared-kernel/public-api';
import type { Patient, PatientStatus } from '../domain/patient';
import { maskCpfDigits } from '../domain/patient';
import type { FieldCipher, PatientRepository } from './ports';

/** Visão de API: igual à entidade, mas o CPF completo vira máscara (D-F1.5-3). */
export type PatientView = Patient & { cpfMasked: string | null; hasCpf: boolean };

/**
 * M03 contrato público de leitura: `getPatient` + `assertPatientActive` + `searchPatients`.
 * Nenhuma consulta devolve CPF em claro — a máscara decifra apenas para os 2 últimos
 * dígitos (LGPD minimização; o valor completo só existe para o índice cego e o export LGPD).
 */
export class GetPatient {
  constructor(
    private readonly repo: PatientRepository,
    private readonly cipher: FieldCipher,
  ) {}

  getPatient(patientId: string): Promise<Patient | null> {
    return this.repo.findById(patientId);
  }

  getPatientByUserAndTenant(userId: string, tenantId: string): Promise<Patient | null> {
    return this.repo.findByUserAndTenant(userId, tenantId);
  }

  getLatestPatientByUser(userId: string): Promise<Patient | null> {
    return this.repo.findLatestByUser(userId);
  }

  async assertPatientActive(patientId: string): Promise<Patient> {
    const patient = await this.repo.findById(patientId);
    if (!patient) {
      throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    }
    if (patient.status !== 'ACTIVE') {
      throw new RuleViolationError('PATIENT_INACTIVE', 'Paciente está inativo.');
    }
    return patient;
  }

  /** Busca no próprio tenant (cursor simples limit/offset no MVP). */
  async searchPatients(
    tenantId: string,
    filter: { q?: string; status?: PatientStatus },
    limit: number,
    offset: number,
  ): Promise<{ items: PatientView[]; total: number }> {
    const items = await this.repo.search(tenantId, filter, limit, offset);
    const total = await this.repo.countByTenant(tenantId, filter);
    return { items: items.map((p) => this.viewOf(p)), total };
  }

  viewOf(patient: Patient): PatientView {
    let cpfMasked: string | null = null;
    if (patient.cpfEnc) {
      try {
        cpfMasked = maskCpfDigits(this.cipher.decrypt(patient.cpfEnc));
      } catch {
        cpfMasked = null; // ciphertext inválido não deve derrubar a leitura
      }
    }
    return { ...patient, cpfMasked, hasCpf: patient.cpfEnc !== null };
  }
}
