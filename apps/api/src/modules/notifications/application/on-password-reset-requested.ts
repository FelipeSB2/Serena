import { createHash } from 'node:crypto';
import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { RecipientDirectory } from './ports';

/** Consome `PasswordResetRequested.v1` (publicado pelo identity) — ADR-0005 §7. */
export const PASSWORD_RESET_REQUESTED_EVENT = 'PasswordResetRequested.v1';

/**
 * Enfileira o e-mail de redefinição de senha. Roda DENTRO da transação do dispatcher
 * (só trabalho de banco). O destinatário é resolvido pela porta `RecipientDirectory`
 * (implementação do identity, injetada no composition root — sem dependência de código
 * entre os módulos). `dedupe_key` deriva do hash do token: reprocessamentos at-least-once
 * e reenvios do mesmo token nunca duplicam o e-mail.
 */
export class OnPasswordResetRequested {
  static readonly HANDLER_NAME = 'notifications.password-reset-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly recipients: RecipientDirectory,
    private readonly resetPageUrl: (token: string) => string,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const { userId, resetToken } = event.payload as { userId: string; resetToken: string };
    if (typeof userId !== 'string' || typeof resetToken !== 'string') {
      throw new Error('Payload inválido para PasswordResetRequested.v1');
    }
    const email = await this.recipients.getContactEmail(userId);
    if (!email) return; // sem contato resolvível: não há o que enviar (evento permanece consumido)

    const tokenHash = createHash('sha256').update(resetToken).digest('hex');
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'identity.password-reset',
      payload: { link: this.resetPageUrl(resetToken) },
      dedupeKey: `password-reset:${userId}:${tokenHash.slice(0, 12)}`,
    });
  }
}
