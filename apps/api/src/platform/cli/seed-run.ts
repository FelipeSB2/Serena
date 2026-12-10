/**
 * F1.4 (D-F1.4-8): seed da profissional única do MVP. Idempotente por e-mail.
 * Monta os componentes REAIS do shared-kernel (UnitOfWork, Outbox, EventFactory) e os
 * use cases do módulo — zero duplicação de lógica; `ProfessionalCreated` vai pelo outbox.
 * A senha inicial é gerada (se não informada) e impressa UMA vez no stdout do seed
 * (D-F1.4-9): a troca é OBRIGATÓRIA no primeiro login (must_change_password), então o
 * valor efêmero nunca vira credencial permanente nem entra em logs da API.
 */
import { Pool } from 'pg';
import {
  EventFactory,
  PgOutbox,
  PgUnitOfWork,
  SystemClock,
  UuidV7Generator,
} from '../../modules/shared-kernel/public-api';
import { Argon2PasswordHasher, PgIdentityRepository } from '../../modules/identity/public-api';
import type { Actor } from '../../modules/identity/public-api';
import {
  CreateProfessional,
  PgProfessionalsRepository,
} from '../../modules/professionals/public-api';
import type { UserDirectory } from '../../modules/professionals/public-api';
import { CreateTemplate, PgCatalogRepository } from '../../modules/catalog/public-api';

export interface SeedInput {
  email: string;
  displayName: string;
  registryCode?: string | null;
  timezone?: string;
  /** Senha inicial; quando ausente, gera aleatória e devolve para impressão única. */
  password?: string;
}

export interface SeedResult {
  created: boolean;
  reason?: 'professional-exists' | 'email-exists-different-role';
  userId?: string;
  professionalId?: string;
  /** Só presente quando o seed GEROU a senha (impressão única, nunca em logs). */
  generatedInitialPassword?: string;
  /** Modelos demo Essencial/Completo criados nesta execução (F1.6, idempotente). */
  demoTemplatesCreated?: number;
}

const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*';

/** 16 chars garantindo as 4 classes (evita caracteres ambíguos l/1/I/0/O). */
function generateInitialPassword(): string {
  const pick = (alphabet: string, n: number): string => {
    let out = '';
    const rnd = new Uint32Array(1);
    for (let i = 0; i < n; i++) {
      crypto.getRandomValues(rnd);
      const v = rnd[0] ?? 0;
      out += alphabet[v % alphabet.length];
    }
    return out;
  };
  return pick(LOWER, 5) + pick(UPPER, 4) + pick(DIGITS, 4) + pick(SYMBOLS, 3);
}

export async function seedProfessional(databaseUrl: string, input: SeedInput): Promise<SeedResult> {
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  try {
    const uow = new PgUnitOfWork(pool);
    const clock = new SystemClock();
    const ids = new UuidV7Generator(clock);
    const publisher = new PgOutbox(uow, uow, clock);
    const events = new EventFactory(ids, clock);
    const hasher = new Argon2PasswordHasher();
    const identityRepo = new PgIdentityRepository(uow);
    const professionalsRepo = new PgProfessionalsRepository(uow);
    const users: UserDirectory = {
      getUserForProfessional: async (userId) => {
        const u = await identityRepo.findById(userId);
        return u ? { id: u.id, role: u.role, status: u.status } : null;
      },
    };
    const createProfessional = new CreateProfessional(
      professionalsRepo,
      users,
      ids,
      clock,
      uow,
      publisher,
      events,
    );
    const catalogRepo = new PgCatalogRepository(uow);
    const createTemplate = new CreateTemplate(
      catalogRepo,
      professionalsRepo,
      ids,
      clock,
      uow,
      publisher,
      events,
    );

    const email = input.email.trim().toLowerCase();
    const existing = await identityRepo.findByEmail(email);
    let professionalId: string;
    let userId: string;
    let created: boolean;
    let reason: SeedResult['reason'];
    let generatedInitialPassword: string | undefined;

    if (existing) {
      const tenant = await professionalsRepo.findByUserId(existing.id);
      if (tenant) {
        userId = existing.id;
        professionalId = tenant.id;
        created = false;
        reason = 'professional-exists';
      } else if (existing.role !== 'PROFESSIONAL') {
        return { created: false, reason: 'email-exists-different-role' };
      } else {
        // Usuário PROFESSIONAL órfão (tenant falhou em execução anterior): só cria o tenant.
        const r = await createProfessional.execute({
          userId: existing.id,
          displayName: input.displayName,
          registryCode: input.registryCode,
          timezone: input.timezone,
        });
        userId = existing.id;
        professionalId = r.professionalId;
        created = true;
        reason = undefined;
      }
    } else {
      // Conta nova: senha inicial + troca obrigatória (D-F1.4-6/7).
      generatedInitialPassword = input.password ? undefined : generateInitialPassword();
      const initialPassword = input.password ?? generatedInitialPassword!;
      const now = clock.now();
      userId = ids.next();
      const passwordHash = await hasher.hash(initialPassword);

      // Transação única: user + tenant + evento no outbox (tudo ou nada).
      const r = await uow.run(async () => {
        const inserted = await identityRepo.insertUser({
          id: userId,
          email,
          name: input.displayName,
          role: 'PROFESSIONAL',
          status: 'ACTIVE',
          emailVerifiedAt: now, // e-mail institucional do seed nasce verificado
          failedAttempts: 0,
          lockedUntil: null,
          mustChangePassword: true,
          passwordHash,
          passwordChangedAt: now,
          now,
        });
        if (!inserted) throw new Error('seed: falha ao inserir o usuário (e-mail duplicado?)');
        return createProfessional.execute({
          userId,
          displayName: input.displayName,
          registryCode: input.registryCode,
          timezone: input.timezone,
        });
      });
      professionalId = r.professionalId;
      created = true;
      reason = undefined;
    }

    // F1.6: modelos demo Essencial/Completo (valores de demonstração, editáveis via API).
    const actor: Actor = { userId, role: 'PROFESSIONAL', professionalId, sessionId: 'seed' };
    let demoTemplatesCreated = 0;
    const demoTemplates = [
      {
        name: 'Essencial',
        description: 'Pacote inicial de demonstração (valores editáveis via API).',
        sessions: 4,
        sessionDurationMin: 50,
        totalPriceCents: 80000,
        validityDays: 90,
      },
      {
        name: 'Completo',
        description: 'Pacote estendido de demonstração (valores editáveis via API).',
        sessions: 8,
        sessionDurationMin: 50,
        totalPriceCents: 148000,
        validityDays: 180,
      },
    ];
    const existingTemplates = await catalogRepo.listByTenant(professionalId, { activeOnly: false });
    for (const t of demoTemplates) {
      if (existingTemplates.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) continue;
      try {
        await createTemplate.execute({ actor, ...t });
        demoTemplatesCreated++;
      } catch {
        // Conflito de corrida com outra execução: seed é best-effort idempotente.
      }
    }

    return {
      created,
      reason,
      userId,
      professionalId,
      generatedInitialPassword,
      demoTemplatesCreated,
    };
  } finally {
    await pool.end();
  }
}
