/**
 * ÚNICO ponto importável do patients pelos outros módulos e pelo composition root (P4).
 * F1.5 cria o cadastro de pacientes (M03) — docs/plans/2026-12-10-fase1-patients.md.
 */
export { PATIENT_STATUSES } from './domain/patient';
export type { Patient, PatientStatus } from './domain/patient';
export {
  assertValidFullName,
  assertValidPhone,
  assertValidCpf,
  assertValidBirthDate,
  cpfDigits,
  isValidCpf,
  maskCpfDigits,
} from './domain/patient';
export { PATIENT_REGISTERED } from './application/register-patient';
export { PATIENT_DEACTIVATED, PATIENT_REACTIVATED } from './application/set-patient-status';
export type { PatientView } from './application/get-patient';
export { GetPatient } from './application/get-patient';
export type { PatientRepository, FieldCipher } from './application/ports';
export type { AccountDirectory } from './application/register-patient';
export { RegisterPatient } from './application/register-patient';
export { UpdatePatient } from './application/update-patient';
export { SetPatientStatus } from './application/set-patient-status';
export { PATIENTS_TOKENS } from './interface/tokens';
export { PatientsModule } from './patients.module';
export type { PatientsModuleOptions } from './patients.module';
export { AesGcmFieldCipher, parseFieldEncKey } from './infrastructure/field-cipher';
export { PgPatientsRepository } from './infrastructure/pg-patients-repository';
