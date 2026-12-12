import { Controller, Get, HttpCode, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import type { Actor } from '../../identity/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { GetAuditTrail } from '../application/get-audit-trail';
import type { VerifyAuditChain } from '../application/verify-chain';
import { AUDIT_TOKENS } from './tokens';

const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function parseDate(value: string | undefined, label: string): Date | undefined {
  if (!value) return undefined;
  if (!ISO_RE.test(value)) {
    throw new ValidationError('INVALID_DATE', `Data inválida para ${label}.`);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new ValidationError('INVALID_DATE', `Data inválida para ${label}.`);
  }
  return d;
}

/**
 * audit (M12, F4.1) — leitura da trilha e verificação da cadeia. Só a
 * profissional do tenant (anti-IDOR: filtro por tenant obrigatório).
 */
@Controller('v1/audit')
@UseGuards(AuthGuard)
export class AuditController {
  constructor(
    @Inject(AUDIT_TOKENS.TRAIL) private readonly trail: GetAuditTrail,
    @Inject(AUDIT_TOKENS.VERIFY_CHAIN) private readonly verifyChain: VerifyAuditChain,
  ) {}

  @Get()
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async list(
    @Req() req: Request & { actor?: Actor },
    @Query('limit') limit?: string,
    @Query('before') before?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('entityId') entityId?: string,
    @Query('action') action?: string,
  ) {
    const actor = req.actor!;
    if (!actor.professionalId) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    const n = limit ? Number.parseInt(limit, 10) : 50;
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      throw new ValidationError('INVALID_LIMIT', 'Limite deve ser entre 1 e 200.');
    }
    const result = await this.trail.list({
      professionalId: actor.professionalId,
      limit: n,
      before: parseDate(before, 'before'),
      from: parseDate(from, 'from'),
      to: parseDate(to, 'to'),
      entityId: entityId?.trim() || undefined,
      action: action?.trim() || undefined,
    });
    return {
      items: result.entries.map((e) => ({
        id: e.id,
        occurredAt: e.occurredAt.toISOString(),
        actorKind: e.actorKind,
        actorId: e.actorId,
        role: e.role,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        before: e.before,
        after: e.after,
        reason: e.reason,
        source: e.source,
      })),
      nextBefore: result.nextBefore,
    };
  }

  @Get('chain')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async chain(): Promise<{
    ok: boolean;
    checked: number;
    brokenAt: string | null;
    brokenWhy: string | null;
  }> {
    return this.verifyChain.execute();
  }
}
