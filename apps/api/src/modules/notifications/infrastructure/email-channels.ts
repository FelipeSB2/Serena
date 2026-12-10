import type { Logger } from '../../shared-kernel/public-api';
import type { NotificationChannel, OutgoingEmail } from '../application/ports';

function assertValid(m: OutgoingEmail): void {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.to)) throw new Error('Destinatário inválido.');
  if (!m.subject.trim() || !m.text.trim()) throw new Error('Mensagem vazia.');
}

/** "joao.silva@exemplo.com" → "j***@e***.com" (para logs sem PII). */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  const [host = '', ...tld] = domain.split('.');
  return `${user.slice(0, 1)}***@${host.slice(0, 1)}***.${tld.join('.')}`;
}

/** Desenvolvimento local: não envia nada, apenas registra (mascarado). */
export class ConsoleEmailChannel implements NotificationChannel {
  constructor(private readonly logger: Logger) {}
  async send(message: OutgoingEmail): Promise<void> {
    assertValid(message);
    this.logger.info('email.console', { to: maskEmail(message.to), subject: message.subject });
  }
}

/** Testes: guarda as mensagens em memória; deduplica por `idempotencyKey` como um provedor real faria. */
export class InMemoryEmailChannel implements NotificationChannel {
  readonly sent: OutgoingEmail[] = [];
  async send(message: OutgoingEmail): Promise<void> {
    assertValid(message);
    if (this.sent.some((m) => m.idempotencyKey === message.idempotencyKey)) return;
    this.sent.push(message);
  }
}
