import { describe, expect, it } from 'vitest';
import { SlidingWindowLimiter } from '../http/sliding-window-limiter';

/**
 * F6.4 (§13.1/P-06) — janela deslizante por ip|rota: limite, Retry-After e
 * recuperação após a janela (relógio falso, sem esperar 60 s).
 */

describe('PLATFORM F6.4 — SlidingWindowLimiter (rate limit por IP)', () => {
  it('permite até max e bloqueia o excedente com Retry-After decrescente', () => {
    let t = 0;
    const limiter = new SlidingWindowLimiter(10_000, 3, () => t);
    expect(limiter.allow('ip|rota')).toBe(true);
    expect(limiter.allow('ip|rota')).toBe(true);
    expect(limiter.allow('ip|rota')).toBe(true);
    expect(limiter.allow('ip|rota')).toBe(false);
    expect(limiter.retryAfterSec('ip|rota')).toBe(10);
    t += 3_000;
    expect(limiter.allow('ip|rota')).toBe(false); // ainda dentro
    expect(limiter.retryAfterSec('ip|rota')).toBe(7);
  });

  it('chaves distintas são independentes; janela velha é esquecida', () => {
    let t = 0;
    const limiter = new SlidingWindowLimiter(10_000, 2, () => t);
    expect(limiter.allow('a|/v1/auth/login')).toBe(true);
    expect(limiter.allow('b|/v1/auth/login')).toBe(true); // outro IP
    expect(limiter.allow('a|/v1/auth/login')).toBe(true);
    expect(limiter.allow('a|/v1/auth/login')).toBe(false);
    expect(limiter.allow('a|/v1/auth/register')).toBe(true); // outra rota
    t = 11_000; // a janela toda passou
    expect(limiter.allow('a|/v1/auth/login')).toBe(true);
    expect(limiter.retryAfterSec('a|/v1/auth/login')).toBe(0);
  });
});
