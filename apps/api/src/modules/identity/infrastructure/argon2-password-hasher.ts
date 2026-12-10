import { hash, verify } from '@node-rs/argon2';
import type { PasswordHasher } from '../application/ports';

/**
 * argon2id via binários napi-rs pré-compilados (ADR-0005 §3) — sem node-gyp, compatível
 * com node:22-slim do Dockerfile. Parâmetros OWASP: m=19456 KiB, t=2, p=1.
 * O algoritmo padrão de `hash` é argon2id (o enum `Algorithm` do pacote é `const enum`,
 * incompatível com isolatedModules — por isso não é passado explicitamente).
 */
export class Argon2PasswordHasher implements PasswordHasher {
  private static readonly OPTIONS = {
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  };

  async hash(password: string): Promise<string> {
    return hash(password, Argon2PasswordHasher.OPTIONS);
  }

  async verify(hashValue: string, password: string): Promise<boolean> {
    try {
      return await verify(hashValue, password);
    } catch {
      return false; // hash malformado → falha fechada
    }
  }

  async dummyHash(): Promise<string> {
    // Hash fixo pré-calculado (custo real de argon2id sem work por chamada):
    // iguala o tempo de resposta do caminho "e-mail não existe".
    if (!this.cached) this.cached = await hash('pm-dummy-do-not-use', Argon2PasswordHasher.OPTIONS);
    return this.cached;
  }

  private cached: string | undefined;
}
