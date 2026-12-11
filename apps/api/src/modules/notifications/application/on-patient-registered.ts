import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { PatientContactDirectory } from './ports';

/** Consome `PatientRegistered.v1` (patients) — nome declarado aqui (ADR-0005 §7). */
export const PATIENT_REGISTERED_EVENT = 'PatientRegistered.v1';

/**
 * F1.5 (resto D-F1.5-12): quando a psicóloga cadastra um paciente offline (linha sem
 * conta), o sistema convida a pessoa a criar a conta. O link é permanente (a página de
 * cadastro não expira); a conexão conta↔perfil acontece pelo MESMO e-mail (claim
 * D-F1.5-6), por isso o texto pede explicitamente para cadastrar com este e-mail.
 * Neutro (spec §12): nada de dados clínicos nem o motivo do acompanhamento.
 */
export class OnPatientRegistered {
  static readonly HANDLER_NAME = 'notifications.patient-invite-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly patients: PatientContactDirectory,
    private readonly signupPageUrl: () => string,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const p = event.payload as {
      patientId: string;
      professionalId: string;
      hasUser: boolean;
    };
    if (typeof p.patientId !== 'string') {
      throw new Error('Payload inválido para PatientRegistered.v1');
    }
    // Só a linha OFFLINE (sem conta) precisa de convite; autocadastro/claim já tem conta.
    if (p.hasUser !== false) return;

    const email = await this.patients.getPatientContactEmail(p.patientId);
    if (!email) return; // sem contato resolvível: nada a enviar (evento permanece consumido)

    await this.enqueue.execute({
      recipient: email,
      templateKey: 'patients.invite',
      payload: { link: this.signupPageUrl() },
      dedupeKey: `patient-invite:${p.patientId}`,
    });
  }
}
