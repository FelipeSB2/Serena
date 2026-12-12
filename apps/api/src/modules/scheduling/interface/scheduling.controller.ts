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
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import { TOKENS, ValidationError } from '../../shared-kernel/public-api';
import type { Clock, IdempotencyService } from '../../shared-kernel/public-api';
import type { Appointment, AppointmentStatus } from '../domain/appointment';
import type { BookAppointment } from '../application/book-appointment';
import type { RescheduleAppointment } from '../application/reschedule-appointment';
import type { CancelAppointment } from '../application/cancel-appointment';
import type { ResolveAppointment } from '../application/resolve-appointment';
import type { AwaitReschedule } from '../application/awaiting-reschedule';
import type { CorrectStatus } from '../application/correct-status';
import type { PreviewCancellation } from '../application/preview-cancellation';
import type { GetAppointments } from '../application/get-appointments';
import type { SchedulingActor } from '../application/load-for-actor';
import { SCHEDULING_TOKENS } from './tokens';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bookBody = z.object({
  startsAt: z.string().datetime({ offset: true }),
  durationMin: z.number().int().min(15).max(480),
  /** Agendamento pela profissional em nome do paciente (origin ADMIN). */
  patientId: z.string().regex(UUID_RE).optional(),
  /** D-05: override da profissional (ignora antecedência/grade) — exige motivo. */
  overrideReason: z.string().trim().min(3).max(200).optional(),
});

const rescheduleBody = z.object({
  startsAt: z.string().datetime({ offset: true }),
});

const cancelBody = z.object({
  reason: z.string().trim().min(3).max(200).optional(),
});

const awaitingBody = z.object({
  reason: z.string().trim().min(3).max(200),
});

const correctBody = z.object({
  toStatus: z.enum(['COMPLETED', 'NO_SHOW', 'CANCELLED']),
  reason: z.string().trim().min(3).max(200),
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

function toView(a: Appointment) {
  return {
    appointmentId: a.id,
    status: a.status,
    professionalId: a.professionalId,
    patientId: a.patientId,
    creditLotId: a.creditLotId,
    startsAt: a.startsAt.toISOString(),
    endsAt: a.endsAt.toISOString(),
    sessionDurationMin: a.sessionDurationMin,
    origin: a.origin,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

function historyView(h: {
  transition: string;
  fromStatus: AppointmentStatus | null;
  toStatus: AppointmentStatus;
  actor: string;
  reason: string | null;
  policyVersion: number | null;
  creditOutcome: 'RETURN' | 'CONSUME' | null;
  startsAt: Date;
  occurredAt: Date;
}) {
  return {
    transition: h.transition,
    fromStatus: h.fromStatus,
    toStatus: h.toStatus,
    actor: h.actor,
    reason: h.reason,
    policyVersion: h.policyVersion,
    creditOutcome: h.creditOutcome,
    startsAt: h.startsAt.toISOString(),
    occurredAt: h.occurredAt.toISOString(),
  };
}

/**
 * M09 (F3.3) — superfície HTTP do agendamento: criar (idempotente), remarcar,
 * cancelar (com preview da política), fechar (realizado/falta), exigir
 * remaração, corrigir estado (D-08) e ler agenda/histórico.
 */
@Controller()
@UseGuards(AuthGuard)
export class SchedulingController {
  constructor(
    @Inject(SCHEDULING_TOKENS.BOOK) private readonly book: BookAppointment,
    @Inject(SCHEDULING_TOKENS.RESCHEDULE) private readonly rescheduleUseCase: RescheduleAppointment,
    @Inject(SCHEDULING_TOKENS.CANCEL) private readonly cancelUseCase: CancelAppointment,
    @Inject(SCHEDULING_TOKENS.RESOLVE) private readonly resolve: ResolveAppointment,
    @Inject(SCHEDULING_TOKENS.AWAITING) private readonly awaitingUseCase: AwaitReschedule,
    @Inject(SCHEDULING_TOKENS.CORRECT) private readonly correctUseCase: CorrectStatus,
    @Inject(SCHEDULING_TOKENS.PREVIEW) private readonly preview: PreviewCancellation,
    @Inject(SCHEDULING_TOKENS.QUERIES) private readonly queries: GetAppointments,
    @Inject(SCHEDULING_TOKENS.IDEMPOTENCY) private readonly idempotency: IdempotencyService,
    @Inject(TOKENS.CLOCK) private readonly clock: Clock,
  ) {}

  /** §9.2: POST idempotente — Idempotency-Key obrigatório (seção 10). */
  @Post('v1/appointments')
  @HttpCode(201)
  async create(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(bookBody, raw);
    const key = req.header('idempotency-key');
    if (!key || key.trim().length < 8) {
      throw new ValidationError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Header Idempotency-Key é obrigatório para agendar.',
      );
    }
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify([actor.userId, body.startsAt, body.durationMin, body.patientId ?? null]),
      )
      .digest('hex');

    const { result, replayed } = await this.idempotency.execute(
      { scope: 'appointments.book', key: key.trim(), requestHash },
      async () => {
        const { appointment } = await this.book.execute({
          actor: schedulingActor(req),
          startsAt: new Date(body.startsAt),
          durationMin: body.durationMin,
          patientId: body.patientId,
          overrideReason: body.overrideReason,
        });
        // A resposta ARMAZENADA é a view JSON (replay devolve idêntico — sem
        // entidades com Date que não sobrevivem à serialização).
        return { appointment: toView(appointment) };
      },
    );
    return { appointment: result.appointment, replayed };
  }

  /** Histórico do paciente autenticado. */
  @Get('v1/appointments/me')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async mine(@Req() req: Request & { actor?: Actor }) {
    const items = await this.queries.mine(req.actor!.userId);
    return { items: items.map(toView) };
  }

  /** Detalhe com histórico completo (dono ou profissional do tenant). */
  @Get('v1/appointments/:id')
  @HttpCode(200)
  async detail(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const { appointment, history } = await this.queries.detail(schedulingActor(req), id);
    return { appointment: toView(appointment), history: history.map(historyView) };
  }

  /** previewOutcome (§8): a MESMA decisão que o servidor aplicaria. */
  @Get('v1/appointments/:id/cancellation-preview')
  @HttpCode(200)
  async cancellationPreview(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const decision = await this.preview.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      now: this.clock.now(),
    });
    return decision;
  }

  /** §9.3: remarcação atômica (novo horário; rebook do AWAITING reserva de novo). */
  @Post('v1/appointments/:id/reschedule')
  @HttpCode(200)
  async reschedule(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const body = parseOrThrow(rescheduleBody, raw);
    const { appointment } = await this.rescheduleUseCase.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      startsAt: new Date(body.startsAt),
    });
    return toView(appointment);
  }

  /** §9.4: cancelamento com política (RETURN|CONSUME na MESMA transação). */
  @Post('v1/appointments/:id/cancel')
  @HttpCode(200)
  async cancel(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const body = raw === undefined || raw === null ? {} : parseOrThrow(cancelBody, raw);
    const { appointment } = await this.cancelUseCase.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      reason: body.reason,
    });
    return toView(appointment);
  }

  /** §9.5: sessão realizada — consome o crédito reservado. */
  @Post('v1/appointments/:id/complete')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async complete(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const { appointment } = await this.resolve.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      kind: 'COMPLETE',
    });
    return toView(appointment);
  }

  /** §9.5: falta registrada pela profissional — desfecho vem da política. */
  @Post('v1/appointments/:id/no-show')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async noShow(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const { appointment } = await this.resolve.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      kind: 'NO_SHOW',
    });
    return toView(appointment);
  }

  /** D-07/§9.5: profissional cancela e exige novo horário (crédito devolvido). */
  @Post('v1/appointments/:id/awaiting-reschedule')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async awaiting(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const body = parseOrThrow(awaitingBody, raw);
    const { appointment } = await this.awaitingUseCase.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      reason: body.reason,
    });
    return toView(appointment);
  }

  /** D-08: correção administrativa com motivo + compensação no ledger. */
  @Post('v1/appointments/:id/correct')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async correct(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    if (!UUID_RE.test(id)) {
      throw new ValidationError('INVALID_APPOINTMENT', 'Agendamento inválido.');
    }
    const body = parseOrThrow(correctBody, raw);
    const { appointment } = await this.correctUseCase.execute({
      actor: schedulingActor(req),
      appointmentId: id,
      toStatus: body.toStatus,
      reason: body.reason,
    });
    return toView(appointment);
  }

  /** Agenda da profissional no intervalo [from, to). */
  @Get('v1/agenda')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async agenda(
    @Req() req: Request & { actor?: Actor },
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const actor = req.actor!;
    if (!actor.professionalId) {
      throw new ValidationError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    const fromDate = new Date(from ?? '');
    const toDate = new Date(to ?? '');
    const items = await this.queries.agenda(actor.professionalId, fromDate, toDate);
    return { items: items.map(toView) };
  }
}

function schedulingActor(req: Request & { actor?: Actor }): SchedulingActor {
  const actor = req.actor!;
  return {
    userId: actor.userId,
    // STAFF sem perfil profissional cai no lado "professional" e recebe
    // PROFESSIONAL_NOT_FOUND — sem acesso a dados de paciente.
    role: actor.role === 'PATIENT' ? 'PATIENT' : 'PROFESSIONAL',
    professionalId: actor.professionalId ?? undefined,
  };
}
