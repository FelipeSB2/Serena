/** Portas do módulo `patients` (M03). Adapters escolhidos pelo módulo/composition root. */
import type { Patient, PatientStatus } from '../domain/patient';

/** §13.1: cifra por campo + índice cego. Implementação: AES-256-GCM + HMAC-SHA256. */
export interface FieldCipher {
  encrypt(plaintext: string): Buffer;
  decrypt(ciphertext: Buffer): string;
  /** Determinístico, não reversível — busca/dedup de CPF. */
  blindIndex(plaintext: string): string;
}

export interface PatientRepository {
  /** false quando a duplicidade por tenant vence (UNIQUE professional_id, lower(email)). */
  insert(
    p: {
      id: string;
      professionalId: string;
      userId: string | null;
      fullName: string;
      email: string;
      phone: string | null;
      cpfEnc: Buffer | null;
      cpfBlind: string | null;
      birthDate: string | null;
      status: PatientStatus;
    },
    now: Date,
  ): Promise<boolean>;
  /** Adota a linha offline (claim do autocadastro): null se nada foi atualizado. */
  claimOfflinePatient(
    tenantId: string,
    email: string,
    userId: string,
    now: Date,
  ): Promise<Patient | null>;
  findById(id: string): Promise<Patient | null>;
  findByUserAndTenant(userId: string, tenantId: string): Promise<Patient | null>;
  /** /me do paciente (D-09: pode ter cadastro em vários tenants — devolve o mais recente). */
  findLatestByUser(userId: string): Promise<Patient | null>;
  /** Busca no tenant: nome (ILIKE) e/ou e-mail exato; mais recentes primeiro. */
  search(
    tenantId: string,
    filter: { q?: string; status?: PatientStatus },
    limit: number,
    offset: number,
  ): Promise<Patient[]>;
  countByTenant(tenantId: string, filter: { q?: string; status?: PatientStatus }): Promise<number>;
  updateProfile(
    id: string,
    expectedVersion: number,
    patch: {
      fullName?: string;
      phone?: string | null;
      phoneSet?: boolean;
      birthDate?: string | null;
      birthDateSet?: boolean;
      cpfEnc?: Buffer | null;
      cpfBlind?: string | null;
      cpfSet?: boolean;
    },
    now: Date,
  ): Promise<Patient | null>;
  /** Transição de status condicional: null se a versão conflitou. */
  setStatus(
    id: string,
    expectedVersion: number,
    status: PatientStatus,
    now: Date,
  ): Promise<Patient | null>;
}
