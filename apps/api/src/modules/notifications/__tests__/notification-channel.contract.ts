import { describe, expect, it } from 'vitest';
import type { NotificationChannel } from '../application/ports';

/**
 * SUÍTE DE CONTRATO: todo adapter de `NotificationChannel` (e-mail real, WhatsApp na V2…) deve passá-la.
 * Novo adapter = adicionar uma chamada a esta função em um *.unit.test.ts.
 */
export function describeNotificationChannelContract(
  name: string,
  factory: () => NotificationChannel,
): void {
  describe(`contrato NotificationChannel: ${name}`, () => {
    const valid = {
      to: 'paciente@exemplo.com',
      subject: 'Assunto neutro',
      text: 'Corpo neutro',
      idempotencyKey: 'k-1',
    };

    it('aceita uma mensagem válida', async () => {
      await expect(factory().send(valid)).resolves.toBeUndefined();
    });

    it('rejeita destinatário inválido', async () => {
      await expect(factory().send({ ...valid, to: 'sem-arroba' })).rejects.toThrow();
    });

    it('rejeita mensagem vazia', async () => {
      await expect(factory().send({ ...valid, text: '   ' })).rejects.toThrow();
    });

    it('reenviar a mesma idempotencyKey não falha', async () => {
      const channel = factory();
      await channel.send(valid);
      await expect(channel.send(valid)).resolves.toBeUndefined();
    });
  });
}
