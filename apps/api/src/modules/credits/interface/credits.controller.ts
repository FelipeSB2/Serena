import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import type { PatientRepository } from '../../patients/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { LedgerEntry, CreditLot } from '../domain/credit';
import { LEDGER_OPERATIONS } from '../domain/credit';
import type { GetBalance } from '../application/get-balance';
import type { GetHistory } from '../application/get-balance';
import type { ManualAdjust } from '../application/manual-adjust';
import { CREDITS_TOKENS } from './tokens';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const adjustBody = z.object({
  patientId: z.string().regex(UUID_RE),
  quantity: z.number().int().min(1).max(1000),
  reason: z.string().min(3).max(200),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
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

function lotToView(l: CreditLot) {
  return {
    id: l.id,
    origin: l.origin,
    purchaseId: l.purchaseId,
    total: l.total,
    available: l.available,
    reserved: l.reserved,
    consumed: l.consumed,
    expired: l.expired,
    expiresAt: l.expiresAt?.toISOString() ?? null,
    createdAt: l.createdAt.toISOString(),
  };
}

function entryToView(e: LedgerEntry) {
  return {
    id: e.id,
    occurredAt: e.occurredAt.toISOString(),
    lotId: e.lotId,
    operation: e.operation,
    quantity: e.quantity,
    reason: e.reason,
    actor: e.actor,
    appointmentId: e.appointmentId,
  };
}

/**
 * M07 (F2.2) — créditos. O paciente vê o próprio saldo/histórico (`/me`); a
 * psicóloga concede ajustes manuais (cortesia). A concessão por compra nasce no
 * purchases (F2.3) via use case `GrantCredits`, não por HTTP.
 */
@Controller('v1/credits')
@UseGuards(AuthGuard)
export class CreditsController {
  constructor(
    @Inject(CREDITS_TOKENS.BALANCE) private readonly balance: GetBalance,
    @Inject(CREDITS_TOKENS.HISTORY) private readonly history: GetHistory,
    @Inject(CREDITS_TOKENS.ADJUST) private readonly adjust: ManualAdjust,
    @Inject('CREDITS_PATIENTS') private readonly patients: PatientRepository,
  ) {}

  @Get('me')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async me(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient)
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    const b = await this.balance.forPatient(patient.professionalId, patient.id);
    return {
      balance: {
        patientId: b.patientId,
        available: b.available,
        reserved: b.reserved,
        consumed: b.consumed,
        expired: b.expired,
      },
      lots: b.lots,
    };
  }

  @Get('me/history')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async meHistory(@Req() req: Request & { actor?: Actor }, @Query('limit') limit?: string) {
    const actor = req.actor!;
    let parsedLimit = 50;
    if (limit !== undefined) {
      const n = Number(limit);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        throw new ValidationError('INVALID_LIMIT', 'Limite deve ser inteiro de 1 a 200.');
      }
      parsedLimit = n;
    }
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient)
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    const entries = await this.history.forPatient(patient.professionalId, patient.id, parsedLimit);
    return { items: entries.map(entryToView), operations: LEDGER_OPERATIONS };
  }

  @Post('manual-adjust')
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  async manualAdjust(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(adjustBody, raw);
    const { lot } = await this.adjust.execute({
      actor,
      patientId: body.patientId,
      quantity: body.quantity,
      reason: body.reason,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    return { lot: lotToView(lot) };
  }
}
