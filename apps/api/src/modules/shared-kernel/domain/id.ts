import { randomBytes } from 'node:crypto';
import type { Clock } from './clock';

/** Gerador de identificadores (UUIDv7: ordenáveis por tempo — convenção de IDs do plano, 8.3). */
export interface IdGenerator {
  next(): string;
}

/**
 * UUIDv7 (RFC 9562): 48 bits de timestamp em ms + versão + 74 bits aleatórios/sequência.
 * Monotônico dentro do mesmo processo: IDs gerados no mesmo ms usam um contador de 12 bits
 * (rand_a), garantindo ordenação estável mesmo em rajadas.
 */
export class UuidV7Generator implements IdGenerator {
  private lastMs = -1;
  private seq = 0;

  constructor(private readonly clock: Clock) {}

  next(): string {
    let ms = this.clock.now().getTime();
    if (ms <= this.lastMs) {
      // mesmo ms (ou relógio retrocedeu): mantém ordenação via contador
      ms = this.lastMs;
      this.seq += 1;
      if (this.seq > 0xfff) {
        ms += 1;
        this.seq = 0;
      }
    } else {
      this.seq = randomBytes(2).readUInt16BE() & 0x07ff; // começa na metade baixa: sobra espaço p/ o contador
    }
    this.lastMs = ms;

    const bytes = randomBytes(16);
    bytes.writeUIntBE(ms, 0, 6);
    bytes[6] = 0x70 | ((this.seq >> 8) & 0x0f);
    bytes[7] = this.seq & 0xff;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variante RFC 4122
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
}
