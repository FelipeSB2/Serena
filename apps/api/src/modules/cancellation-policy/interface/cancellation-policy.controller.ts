import { Body, Controller, Get, HttpCode, Inject, Put, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { CancellationPolicy } from '../domain/policy';
import { defaultPolicyFor } from '../domain/policy';
import type { UpdatePolicy } from '../application/update-policy';
import type { CancellationPolicyRepository } from '../application/ports';
import { CANCELLATION_POLICY_TOKENS } from './tokens';

const outcome = z.enum(['RETURN', 'CONSUME']);

const policyBody = z.object({
  windowHours: z.number().int().min(1).max(168).optional(),
  lateCancelOutcome: outcome.optional(),
  noShowOutcome: outcome.optional(),
  /** Passa pelo corpo, mas o domínio barra qualquer valor ≠ RETURN (invariante §8.2). */
  adminCancelOutcome: outcome.optional(),
  rescheduleWindowHours: z.number().int().min(0).max(168).optional(),
});

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

function view(p: CancellationPolicy) {
  return {
    version: p.version,
    windowHours: p.windowHours,
    lateCancelOutcome: p.lateCancelOutcome,
    noShowOutcome: p.noShowOutcome,
    adminCancelOutcome: p.adminCancelOutcome,
    rescheduleWindowHours: p.rescheduleWindowHours,
  };
}

/**
 * M10 (F3.2) — política de cancelamento versionada da profissional. O
 * `previewOutcome` que a UI consome vem por agendamento (avalia a MESMA
 * função `evaluate` com a política vigente — F3.3).
 */
@Controller()
@UseGuards(AuthGuard)
export class CancellationPolicyController {
  constructor(
    @Inject(CANCELLATION_POLICY_TOKENS.UPDATE) private readonly updatePolicy: UpdatePolicy,
    @Inject(CANCELLATION_POLICY_TOKENS.REPOSITORY)
    private readonly repo: CancellationPolicyRepository,
  ) {}

  @Get('v1/cancellation-policy')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async get(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const stored = await this.repo.find(professionalId);
    const policy = stored ?? defaultPolicyFor(professionalId);
    return { policy: view(policy), isDefault: stored === null };
  }

  @Put('v1/cancellation-policy')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async put(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const patch = parseOrThrow(policyBody, raw);
    const saved = await this.updatePolicy.execute({ professionalId, patch }, actor);
    return { policy: view(saved) };
  }
}

function requireProfessionalId(actor: Actor): string {
  if (!actor.professionalId) {
    throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
  }
  return actor.professionalId;
}
