import type { Clock } from '../../shared-kernel/public-api';
import type { NotificationPreferences, NotificationRepository } from './ports';

/**
 * F5.1 (D-12) — preferências de notificação do paciente. Só LEMBRETES são
 * desativáveis; as transacionais (confirmação, pagamento…) seguem sempre —
 * o PATCH aceita unicamente `remindersEnabled`.
 */
export class GetNotificationPreferences {
  constructor(private readonly repo: NotificationRepository) {}

  async execute(patientId: string): Promise<NotificationPreferences> {
    const prefs = await this.repo.getPreferences(patientId);
    if (prefs) return prefs;
    // Sem linha = defaults (D-12): lembretes ativos. `updatedBy` vazio marca default.
    return { patientId, remindersEnabled: true, updatedAt: new Date(0), updatedBy: '' };
  }
}

export class UpdateNotificationPreferences {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly clock: Clock,
  ) {}

  async execute(input: {
    patientId: string;
    remindersEnabled: boolean;
    /** Rótulo do ator (ex.: `patient:<id>`) para a trilha da preferência. */
    updatedBy: string;
  }): Promise<NotificationPreferences> {
    return this.repo.upsertPreferences({
      patientId: input.patientId,
      remindersEnabled: input.remindersEnabled,
      updatedAt: this.clock.now(),
      updatedBy: input.updatedBy,
    });
  }
}
