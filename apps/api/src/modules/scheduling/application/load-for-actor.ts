import { NotFoundError } from '../../shared-kernel/public-api';
import type { PatientRepository } from '../../patients/public-api';
import type { Appointment } from '../domain/appointment';
import type { SchedulingRepository } from './ports';

export interface SchedulingActor {
  userId: string;
  role: 'PATIENT' | 'PROFESSIONAL';
  professionalId?: string;
}

export interface LoadedAppointment {
  appointment: Appointment;
  /** Iniciador da política (§8): quem pediu a operação. */
  initiator: 'PATIENT' | 'PROFESSIONAL';
  /** Actor auditável (ledger/histórico): `patient:<id>` | `professional:<uuid>`. */
  actorLabel: string;
}

/**
 * Carrega o agendamento com a checagem de acesso: paciente só enxerga o SEU
 * agendamento (404 caso contrário — não vaza existência); profissional só o
 * do próprio tenant. Devolve também o iniciador/ator para a política e o
 * histórico — os casos de uso não repetem essa lógica.
 */
export async function loadAppointmentForActor(
  repo: SchedulingRepository,
  patients: PatientRepository,
  actor: SchedulingActor,
  appointmentId: string,
): Promise<LoadedAppointment> {
  const appointment = await repo.findById(appointmentId);
  if (!appointment) {
    throw new NotFoundError('APPOINTMENT_NOT_FOUND', 'Agendamento não encontrado.');
  }

  if (actor.role === 'PATIENT') {
    const patient = await patients.findLatestByUser(actor.userId);
    if (!patient || patient.id !== appointment.patientId) {
      throw new NotFoundError('APPOINTMENT_NOT_FOUND', 'Agendamento não encontrado.');
    }
    return { appointment, initiator: 'PATIENT', actorLabel: `patient:${patient.id}` };
  }

  if (!actor.professionalId || appointment.professionalId !== actor.professionalId) {
    throw new NotFoundError('APPOINTMENT_NOT_FOUND', 'Agendamento não encontrado.');
  }
  return {
    appointment,
    initiator: 'PROFESSIONAL',
    actorLabel: `professional:${actor.professionalId}`,
  };
}
