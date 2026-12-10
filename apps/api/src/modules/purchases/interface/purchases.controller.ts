import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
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
import type { Purchase, PurchaseStatus } from '../domain/purchase';
import { PURCHASE_STATUSES } from '../domain/purchase';
import type { RequestPurchase } from '../application/request-purchase';
import type { ListPurchases } from '../application/list-purchases';
import type { PurchasesRepository } from '../application/ports';
import { PURCHASES_TOKENS } from './tokens';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requestBody = z.object({
  templateId: z.string().regex(UUID_RE),
  /** Versão que o paciente viu e aceitou — o servidor confere contra a atual. */
  acceptedTemplateVersion: z.number().int().min(1),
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

function toView(p: Purchase) {
  return {
    id: p.id,
    patientId: p.patientId,
    templateId: p.templateId,
    status: p.status,
    terms: p.termsSnapshot,
    termsAcceptedAt: p.termsAcceptedAt.toISOString(),
    activatedAt: p.activatedAt?.toISOString() ?? null,
    expiresAt: p.expiresAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}

/**
 * M05 (F2.3) — compras. O paciente compra (snapshot + aceite) e vê o histórico;
 * a psicóloga acompanha o funil do tenant. Confirmar/rejeitar/estornar vivem no
 * módulo payments (POST /v1/payments/:id/*) — a compra reage pelos eventos.
 */
@Controller()
@UseGuards(AuthGuard)
export class PurchasesController {
  constructor(
    @Inject(PURCHASES_TOKENS.REQUEST) private readonly requestPurchase: RequestPurchase,
    @Inject(PURCHASES_TOKENS.LIST) private readonly listPurchases: ListPurchases,
    @Inject(PURCHASES_TOKENS.REPOSITORY) private readonly repo: PurchasesRepository,
    @Inject('PURCHASES_PATIENTS') private readonly patients: PatientRepository,
  ) {}

  /** §9.1 passo 1: aceite dos termos → compra PENDING_PAYMENT + pagamento PENDING. */
  @Post('v1/patients/me/purchases')
  @RequireRole('PATIENT')
  @HttpCode(201)
  async create(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(requestBody, raw);
    const result = await this.requestPurchase.execute({
      userId: actor.userId,
      templateId: body.templateId,
      acceptedTemplateVersion: body.acceptedTemplateVersion,
    });
    return {
      purchase: toView(result.purchase),
      payment: {
        id: result.paymentId,
        amountCents: result.amountCents,
        currency: 'BRL',
        instructions: result.paymentInstructions,
      },
    };
  }

  /** Histórico do paciente autenticado. */
  @Get('v1/patients/me/purchases')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async mine(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    const items = await this.listPurchases.byPatient(patient.professionalId, patient.id);
    return { items: items.map(toView) };
  }

  /** Funil de compras do tenant (admin) — filtros por situação e paciente. */
  @Get('v1/purchases')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async list(
    @Req() req: Request & { actor?: Actor },
    @Query('status') status?: string,
    @Query('patientId') patientId?: string,
  ) {
    const actor = req.actor!;
    if (!actor.professionalId) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    let validatedStatus: PurchaseStatus | undefined;
    if (status) {
      if (!PURCHASE_STATUSES.includes(status as PurchaseStatus)) {
        throw new ValidationError('INVALID_STATUS', 'Situação de compra inválida.');
      }
      validatedStatus = status as PurchaseStatus;
    }
    if (patientId && !UUID_RE.test(patientId)) {
      throw new ValidationError('INVALID_PATIENT', 'Paciente inválido.');
    }
    const items = await this.listPurchases.byTenant(actor.professionalId, {
      status: validatedStatus,
      patientId,
    });
    return { items: items.map(toView) };
  }

  @Get('v1/purchases/:id')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async get(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id) || !actor.professionalId) {
      throw new NotFoundError('PURCHASE_NOT_FOUND', 'Compra não encontrada.');
    }
    const purchase = await this.repo.findById(id);
    if (!purchase || purchase.professionalId !== actor.professionalId) {
      throw new NotFoundError('PURCHASE_NOT_FOUND', 'Compra não encontrada.');
    }
    return { purchase: toView(purchase) };
  }
}
