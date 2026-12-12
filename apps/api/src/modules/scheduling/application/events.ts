/** Eventos de domínio do scheduling (M09, F3.3) — publicados via outbox. */
export const APPOINTMENT_CORRECTED = 'AppointmentCorrected.v1';

export interface AppointmentCorrectedPayload {
  appointmentId: string;
  professionalId: string;
  patientId: string;
  fromStatus: string;
  toStatus: string;
  creditOutcome: 'RETURN' | 'CONSUME' | null;
  reason: string;
}
