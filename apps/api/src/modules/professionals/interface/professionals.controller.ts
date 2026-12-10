import { Body, Controller, Get, HttpCode, Inject, Patch, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import { ValidationError, NotFoundError } from '../../shared-kernel/public-api';
import type { GetProfessional } from '../application/get-professional';
import type { UpdateOwnProfessional } from '../application/update-professional';
import { PROFESSIONALS_TOKENS } from './tokens';

const patchBody = z
  .object({
    displayName: z.string().optional(),
    registryCode: z.string().max(60).nullable().optional(),
    timezone: z.string().max(64).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine(
    (b) => b.displayName !== undefined || b.registryCode !== undefined || b.timezone !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

/**
 * Superfície /me do tenant (D-F1.4-11): resolve SEMPRE pelo ator autenticado —
 * nenhum id é aceito na rota, o que fecha IDOR por construção.
 */
@Controller('v1/professionals')
@UseGuards(AuthGuard)
export class ProfessionalsController {
  constructor(
    @Inject(PROFESSIONALS_TOKENS.GET) private readonly getProfessional: GetProfessional,
    @Inject(PROFESSIONALS_TOKENS.UPDATE)
    private readonly updateProfessional: UpdateOwnProfessional,
  ) {}

  @Get('me')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async me(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    // Profissional SEM tenant (ex.: conta criada antes do seed) → 404 estável.
    const professional = actor.professionalId
      ? await this.getProfessional.getProfessional(actor.professionalId)
      : await this.getProfessional.getProfessionalByUserId(actor.userId);
    if (!professional) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    return { professional };
  }

  @Patch('me')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async patchMe(
    @Req() req: Request & { actor?: Actor },
    @Body() raw: unknown,
  ): Promise<{ professional: { professionalId: string; version: number; timezone: string } }> {
    const actor = req.actor!;
    const current = actor.professionalId
      ? await this.getProfessional.getProfessional(actor.professionalId)
      : await this.getProfessional.getProfessionalByUserId(actor.userId);
    if (!current) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    const body = parseOrThrow(patchBody, raw);
    const updated = await this.updateProfessional.execute({
      professionalId: current.id,
      expectedVersion: body.expectedVersion ?? current.version,
      patch: {
        displayName: body.displayName,
        registryCode: body.registryCode,
        timezone: body.timezone,
      },
    });
    return { professional: updated };
  }
}
