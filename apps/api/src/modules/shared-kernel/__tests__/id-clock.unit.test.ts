import { describe, expect, it } from 'vitest';
import { FixedClock } from '../domain/clock';
import { UuidV7Generator } from '../domain/id';
import { backoffDelayMs } from '../application/backoff';

describe('UuidV7Generator', () => {
  const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('gera UUIDv7 válidos que embutem o instante do Clock', () => {
    const clock = new FixedClock('2026-12-09T12:00:00.000Z');
    const id = new UuidV7Generator(clock).next();
    expect(id).toMatch(UUID_V7);
    const ms = parseInt(id.replace(/-/g, '').slice(0, 12), 16);
    expect(ms).toBe(Date.parse('2026-12-09T12:00:00.000Z'));
  });

  it('é estritamente crescente mesmo com milhares de IDs no mesmo milissegundo', () => {
    const gen = new UuidV7Generator(new FixedClock('2026-12-09T12:00:00Z'));
    const ids = Array.from({ length: 10_000 }, () => gen.next());
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('continua ordenado quando o relógio avança', () => {
    const clock = new FixedClock('2026-12-09T12:00:00Z');
    const gen = new UuidV7Generator(clock);
    const a = gen.next();
    clock.advance(1);
    const b = gen.next();
    expect(a < b).toBe(true);
  });
});

describe('FixedClock', () => {
  it('avança e define o instante, devolvendo cópias', () => {
    const clock = new FixedClock('2026-12-09T12:00:00Z');
    clock.advance(60_000);
    expect(clock.now().toISOString()).toBe('2026-12-09T12:01:00.000Z');
    const copy = clock.now();
    copy.setFullYear(1999);
    expect(clock.now().getUTCFullYear()).toBe(2026);
  });
});

describe('backoffDelayMs', () => {
  it('cresce exponencialmente e respeita o teto', () => {
    expect(backoffDelayMs(0)).toBe(0);
    expect(backoffDelayMs(1)).toBe(1_000);
    expect(backoffDelayMs(2)).toBe(2_000);
    expect(backoffDelayMs(4)).toBe(8_000);
    expect(backoffDelayMs(50)).toBe(15 * 60_000);
  });
});
