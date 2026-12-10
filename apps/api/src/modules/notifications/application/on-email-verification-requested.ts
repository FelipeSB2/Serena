import { createHash } from 'node:crypto';
import type { DomainEvent } from '../../shared-kernel/public-api';
import type { EnqueueNotification } from './enqueue-notification';
import type { RecipientDirectory } from './ports';

/** Consome `EmailVerificationRequested.v1` (publicado pelo identity) — F1.2, ADR-0005 §7 análogo. */
export const EMAIL_VERIFICATION_REQUESTED_EVENT = 'EmailVerificationRequested.v1';

/**
 * Enfileira o e-mail de verificação de e-mail. Roda DENTRO da transação do dispatcher
 * (só trabalho de banco). Destinatário resolvido pela porta `RecipientDirectory`.
 * `dedupe_key` deriva do hash do token: reprocessamentos at-least-once e reenvios
 * do mesmo token nunca duplicam o e-mail.
 */
export class OnEmailVerificationRequested {
  static readonly HANDLER_NAME = 'notifications.email-verification-email';

  constructor(
    private readonly enqueue: EnqueueNotification,
    private readonly recipients: RecipientDirectory,
    private readonly verifyPageUrl: (token: string) => string,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    const { userId, verificationToken } = event.payload as {
      userId: string;
      verificationToken: string;
    };
    if (typeof userId !== 'string' || typeof verificationToken !== 'string') {
      throw new Error('Payload inválido para EmailVerificationRequested.v1');
    }
    const email = await this.recipients.getContactEmail(userId);
    if (!email) return; // sem contato resolvível: não há o que enviar (evento permanece consumido)

    const tokenHash = createHash('sha256').update(verificationToken).digest('hex');
    await this.enqueue.execute({
      recipient: email,
      templateKey: 'identity.email-verification',
      payload: { link: this.verifyPageUrl(verificationToken) },
      dedupeKey: `email-verification:${userId}:${tokenHash.slice(0, 12)}`,
    });
  }
}
