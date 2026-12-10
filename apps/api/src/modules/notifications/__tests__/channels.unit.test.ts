import { describe, expect, it } from 'vitest';
import { noopLogger } from '../../shared-kernel/public-api';
import {
  ConsoleEmailChannel,
  InMemoryEmailChannel,
  maskEmail,
} from '../infrastructure/email-channels';
import { describeNotificationChannelContract } from './notification-channel.contract';

describeNotificationChannelContract('InMemoryEmailChannel', () => new InMemoryEmailChannel());
describeNotificationChannelContract(
  'ConsoleEmailChannel',
  () => new ConsoleEmailChannel(noopLogger),
);

describe('InMemoryEmailChannel', () => {
  it('deduplica por idempotencyKey (como um provedor real)', async () => {
    const ch = new InMemoryEmailChannel();
    const m = { to: 'a@b.com', subject: 's', text: 't', idempotencyKey: 'x' };
    await ch.send(m);
    await ch.send(m);
    expect(ch.sent).toHaveLength(1);
  });
});

describe('maskEmail', () => {
  it('não expõe o endereço completo', () => {
    expect(maskEmail('joao.silva@exemplo.com.br')).toBe('j***@e***.com.br');
  });
});
