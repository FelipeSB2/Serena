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
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { Payment } from '../domain/payment';
import { PAYMENT_STATUSES } from '../domain/payment';
import type { ListPayments } from '../application/list-payments';
import type { ConfirmPayment } from '../application/confirm-payment';
import type { RejectPayment } from '../application/reject-payment';
import type { CancelPayment } from '../application/cancel-payment';
import type { RefundPayment } from '../application/refund-payment';
import { loadOwnPayment } from '../application/confirm-payment';
import type { PaymentsRepository } from '../application/ports';
import { PAYMENTS_TOKENS } from './tokens';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rejectBody = z.object({ reason: z.string().min(3).max(200) });

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

function toView(p: Payment) {
  return {
    id: p.id,
    patientId: p.patientId,
    reference: { type: p.referenceType, id: p.referenceId },
    kind: p.kind,
    amountCents: p.amountCents,
    currency: p.currency,
    method: p.method,
    status: p.status,
    instructions: p.instructions,
    requestedAt: p.requestedAt.toISOString(),
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
    rejectedReason: p.rejectedReason,
    refundedAt: p.refundedAt?.toISOString() ?? null,
  };
}

/**
 * M06 (F2.1) — pagamentos do tenant da psicóloga. A criação NÃO é HTTP: o pagamento
 * nasce dentro da transação do RequestPurchase (F2.3, §9.1). Aqui: histórico,
 * confirmação manual, rejeição, desistência e estorno.
 */
@Controller('v1/payments')
@UseGuards(AuthGuard)
export class PaymentsController {
  constructor(
    @Inject(PAYMENTS_TOKENS.REPOSITORY) private readonly repo: PaymentsRepository,
    @Inject(PAYMENTS_TOKENS.LIST) private readonly listPayments: ListPayments,
    @Inject(PAYMENTS_TOKENS.CONFIRM) private readonly confirmPayment: ConfirmPayment,
    @Inject(PAYMENTS_TOKENS.REJECT) private readonly rejectPayment: RejectPayment,
    @Inject(PAYMENTS_TOKENS.CANCEL) private readonly cancelPayment: CancelPayment,
    @Inject(PAYMENTS_TOKENS.REFUND) private readonly refundPayment: RefundPayment,
  ) {}

  @Get()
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
    let validatedStatus: Payment['status'] | undefined;
    if (status) {
      if (!PAYMENT_STATUSES.includes(status as Payment['status'])) {
        throw new ValidationError('INVALID_STATUS', 'Situação de pagamento inválida.');
      }
      validatedStatus = status as Payment['status'];
    }
    if (patientId && !UUID_RE.test(patientId)) {
      throw new ValidationError('INVALID_PATIENT', 'Paciente inválido.');
    }
    const items = await this.listPayments.listByTenant(actor.professionalId, {
      status: validatedStatus,
      patientId,
    });
    return { items: items.map(toView) };
  }

  @Get(':id')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async get(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
    }
    const payment = await loadOwnPayment(this.repo, actor, id);
    return { payment: toView(payment) };
  }

  @Post(':id/confirm')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async confirm(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
    }
    const { payment, changed } = await this.confirmPayment.execute({ actor, paymentId: id });
    return { payment: toView(payment), changed };
  }

  @Post(':id/reject')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async reject(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
    }
    const body = parseOrThrow(rejectBody, raw);
    const { payment, changed } = await this.rejectPayment.execute({
      actor,
      paymentId: id,
      reason: body.reason,
    });
    return { payment: toView(payment), changed };
  }

  @Post(':id/cancel')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async cancel(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
    }
    const { payment, changed } = await this.cancelPayment.execute({ actor, paymentId: id });
    return { payment: toView(payment), changed };
  }

  @Post(':id/refund')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async refund(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
    }
    const { payment, changed } = await this.refundPayment.execute({ actor, paymentId: id });
    return { payment: toView(payment), changed };
  }
}
