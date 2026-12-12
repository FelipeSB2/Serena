import { Controller, Get, HttpCode, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import type { Actor } from '../../identity/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import { TOKENS } from '../../shared-kernel/public-api';
import type { Clock } from '../../shared-kernel/public-api';
import type { GetDashboard } from '../application/get-dashboard';
import type { GetReport } from '../application/get-report';
import type { AppointmentReportRow, FinancialReportRow } from '../application/ports';
import { DASHBOARD_TOKENS } from './tokens';

const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DAY_MS = 86_400_000;

function parseInstant(value: string | undefined, label: string, fallback: () => Date): Date {
  if (!value) return fallback();
  if (!ISO_RE.test(value)) {
    throw new ValidationError('INVALID_DATE', `Data inválida para ${label}.`);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new ValidationError('INVALID_DATE', `Data inválida para ${label}.`);
  }
  return d;
}

function requireProfessional(actor: Actor): string {
  if (!actor.professionalId) {
    throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
  }
  return actor.professionalId;
}

/**
 * dashboard (M13, F4.2) — indicadores, relatórios e exportações (somente leitura).
 * CSV: BOM + ';' + datas no fuso da profissional + valores R$ pt-BR.
 */
@Controller('v1')
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(
    @Inject(DASHBOARD_TOKENS.SUMMARY) private readonly summary: GetDashboard,
    @Inject(DASHBOARD_TOKENS.REPORT) private readonly report: GetReport,
    @Inject(TOKENS.CLOCK) private readonly clock: Clock,
  ) {}

  @Get('dashboard')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async dashboard(@Req() req: Request & { actor?: Actor }) {
    const professionalId = requireProfessional(req.actor!);
    return this.summary.execute(professionalId);
  }

  @Get('reports/appointments')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async appointmentsReport(
    @Req() req: Request & { actor?: Actor },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    if (format && format !== 'csv' && format !== 'json') {
      throw new ValidationError('INVALID_FORMAT', "format deve ser 'json' ou 'csv'.");
    }
    const professionalId = requireProfessional(req.actor!);
    const now = this.clock.now().getTime();
    const result = await this.report.appointments(professionalId, {
      from: parseInstant(from, 'from', () => new Date(now - 30 * DAY_MS)),
      to: parseInstant(to, 'to', () => new Date(now + 30 * DAY_MS)),
    });
    if (format === 'csv' && res) {
      res
        .setHeader('content-type', 'text/csv; charset=utf-8')
        .setHeader('content-disposition', 'attachment; filename="atendimentos.csv"');
      res.send(result.csv);
      return;
    }
    return {
      period: { from: result.period.from.toISOString(), to: result.period.to.toISOString() },
      items: result.rows as AppointmentReportRow[],
    };
  }

  @Get('reports/financial')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async financialReport(
    @Req() req: Request & { actor?: Actor },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    if (format && format !== 'csv' && format !== 'json') {
      throw new ValidationError('INVALID_FORMAT', "format deve ser 'json' ou 'csv'.");
    }
    const professionalId = requireProfessional(req.actor!);
    const now = this.clock.now().getTime();
    const result = await this.report.financial(professionalId, {
      from: parseInstant(from, 'from', () => new Date(now - 30 * DAY_MS)),
      to: parseInstant(to, 'to', () => new Date(now + 30 * DAY_MS)),
    });
    if (format === 'csv' && res) {
      res
        .setHeader('content-type', 'text/csv; charset=utf-8')
        .setHeader('content-disposition', 'attachment; filename="financeiro.csv"');
      res.send(result.csv);
      return;
    }
    return {
      period: { from: result.period.from.toISOString(), to: result.period.to.toISOString() },
      items: result.rows as FinancialReportRow[],
    };
  }
}
