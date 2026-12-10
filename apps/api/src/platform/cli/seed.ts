/**
 * CLI de seed (F1.4): `pnpm --filter @serena/api seed`.
 * Idempotente — pode rodar a cada partida (run-api.sh roda após `migrate`).
 * Config: SEED_PROFESSIONAL_EMAIL / SEED_PROFESSIONAL_NAME / SEED_PROFESSIONAL_PASSWORD /
 * SEED_PROFESSIONAL_REGISTRY / SEED_PROFESSIONAL_TIMEZONE (defaults no próprio CLI).
 */
import 'reflect-metadata';
import { seedProfessional } from './seed-run';
import { loadConfig } from '../config/config';

async function main(): Promise<void> {
  const config = loadConfig(process.env);

  const email = process.env.SEED_PROFESSIONAL_EMAIL ?? 'psicologa@serena.local';
  const displayName = process.env.SEED_PROFESSIONAL_NAME ?? 'Dra. Serena (demonstração)';
  const registryCode = process.env.SEED_PROFESSIONAL_REGISTRY || null;
  const timezone = process.env.SEED_PROFESSIONAL_TIMEZONE || undefined;

  const result = await seedProfessional(config.databaseUrl, {
    email,
    displayName,
    registryCode,
    timezone,
    password: process.env.SEED_PROFESSIONAL_PASSWORD || undefined,
  });

  if (result.created) {
    console.log(
      `>> seed: profissional criada (tenant=${result.professionalId}, user=${result.userId})`,
    );
    if (result.generatedInitialPassword) {
      // Impressão ÚNICA no stdout do seed (D-F1.4-9). Troca obrigatória no 1º login.
      console.log(
        `>> seed: senha inicial de ${email}: ${result.generatedInitialPassword}\n` +
          `>> seed: troque-a no primeiro login (obrigatório) — este valor não aparece em logs.`,
      );
    }
  } else {
    console.log(`>> seed: nada a fazer (${result.reason})`);
  }
}

main().catch((e) => {
  console.error(`>> seed: falhou — ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
