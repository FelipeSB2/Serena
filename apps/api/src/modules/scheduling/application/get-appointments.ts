import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { Appointment, AppointmentHistoryEntry } from '../domain/appointment';
import { loadAppointmentForActor } from './load-for-actor';
import type { SchedulingActor } from './load-for-actor';
import type { SchedulingRepository } from './ports';

/**
 * M09 (F3.3) — leituras: agenda da profissional (intervalo), histórico do
 * paciente autenticado e detalhe com o histórico completo (transições com
 * ator, motivo, versão da política e desfecho do crédito — §9.5).
 */
export class GetAppointments {
  constructor(
    private readonly repo: SchedulingRepository,
    private readonly patients: PatientRepository,
  ) {}

  /** GET /v1/agenda?from&to — profissional (F3.4 consome na UI da agenda). */
  async agenda(professionalId: string, from: Date, to: Date): Promise<Appointment[]> {
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
      throw new ValidationError('INVALID_RANGE', 'Intervalo da agenda inválido.');
    }
    return this.repo.listInRange(professionalId, from, to);
  }

  /** GET /v1/appointments/me — paciente autenticado. */
  async mine(userId: string): Promise<Appointment[]> {
    const patient = await this.patients.findLatestByUser(userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    return this.repo.listByPatient(patient.professionalId, patient.id);
  }

  /** GET /v1/appointments/:id — paciente (dono) ou profissional (tenant). */
  async detail(
    actor: SchedulingActor,
    appointmentId: string,
  ): Promise<{ appointment: Appointment; history: AppointmentHistoryEntry[] }> {
    const { appointment } = await loadAppointmentForActor(
      this.repo,
      this.patients,
      actor,
      appointmentId,
    );
    const history = await this.repo.listHistory(appointment.id);
    return { appointment, history };
  }
}
