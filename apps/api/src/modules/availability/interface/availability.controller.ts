import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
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
import type { AvailabilitySettings, SlotCandidate } from '../domain/availability';
import { DEFAULT_AVAILABILITY_SETTINGS, minutesToHHMM } from '../domain/availability';
import type { PutRules } from '../application/put-rules';
import type { PutSettings } from '../application/put-settings';
import type { CreateTimeOff } from '../application/create-time-off';
import type { CreateBlock } from '../application/create-block';
import type { GetSlots } from '../application/get-slots';
import type { AvailabilityRepository } from '../application/ports';
import { AVAILABILITY_TOKENS } from './tokens';

const ruleBody = z.object({
  weekday: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
});

const rulesBody = z.object({ rules: z.array(ruleBody).max(70) });

const settingsBody = z.object({
  slotStepMin: z.number().int().min(5).max(120).optional(),
  interSessionGapMin: z.number().int().min(0).max(120).optional(),
  minLeadHours: z.number().int().min(0).max(720).optional(),
  maxLeadDays: z.number().int().min(1).max(365).optional(),
});

const timeOffBody = z.object({
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(3).max(200),
});

const blockBody = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().min(3).max(200),
});

const slotsQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationMin: z.coerce.number().int().min(15).max(480),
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

function ruleView(r: { weekday: number; startMinute: number; endMinute: number }) {
  return {
    weekday: r.weekday,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
    start: minutesToHHMM(r.startMinute),
    end: minutesToHHMM(r.endMinute),
  };
}

function settingsView(s: AvailabilitySettings) {
  return { ...s };
}

function slotView(s: SlotCandidate) {
  return {
    time: s.time,
    start: s.start.toISOString(),
    end: s.end.toISOString(),
    available: s.available,
    reason: s.reason,
  };
}

/**
 * M08 (F3.1) — disponibilidade da profissional: regras semanais, ajustes da
 * grade, afastamentos, bloqueios pontuais e a grade de horários do dia.
 * Configuração é papel PROFESSIONAL; a grade (slots) é lida por paciente
 * (tenant do cadastro mais recente — D-09) e pela própria profissional.
 */
@Controller()
@UseGuards(AuthGuard)
export class AvailabilityController {
  constructor(
    @Inject(AVAILABILITY_TOKENS.PUT_RULES) private readonly putRules: PutRules,
    @Inject(AVAILABILITY_TOKENS.PUT_SETTINGS) private readonly putSettings: PutSettings,
    @Inject(AVAILABILITY_TOKENS.CREATE_TIME_OFF) private readonly createTimeOff: CreateTimeOff,
    @Inject(AVAILABILITY_TOKENS.CREATE_BLOCK) private readonly createBlock: CreateBlock,
    @Inject(AVAILABILITY_TOKENS.GET_SLOTS) private readonly getSlots: GetSlots,
    @Inject(AVAILABILITY_TOKENS.REPOSITORY) private readonly repo: AvailabilityRepository,
    @Inject('AVAILABILITY_PATIENTS') private readonly patients: PatientRepository,
  ) {}

  @Get('v1/availability/rules')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async listRules(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const rules = await this.repo.listRules(professionalId);
    return { items: rules.map(ruleView) };
  }

  @Put('v1/availability/rules')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async replaceRules(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const body = parseOrThrow(rulesBody, raw);
    const saved = await this.putRules.execute({ professionalId, rules: body.rules }, actor);
    return { items: saved.map(ruleView) };
  }

  @Get('v1/availability/settings')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async getSettings(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const stored = await this.repo.findSettings(professionalId);
    return { settings: settingsView(stored ?? DEFAULT_AVAILABILITY_SETTINGS) };
  }

  @Put('v1/availability/settings')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async replaceSettings(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const body = parseOrThrow(settingsBody, raw);
    const saved = await this.putSettings.execute({ professionalId, settings: body }, actor);
    return { settings: settingsView(saved) };
  }

  @Post('v1/availability/time-off')
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  async postTimeOff(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const body = parseOrThrow(timeOffBody, raw);
    const created = await this.createTimeOff.execute({ professionalId, ...body }, actor);
    return {
      timeOff: {
        id: created.id,
        startsOn: created.startsOn,
        endsOn: created.endsOn,
        reason: created.reason,
      },
    };
  }

  @Post('v1/availability/blocks')
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  async postBlock(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const professionalId = requireProfessionalId(actor);
    const body = parseOrThrow(blockBody, raw);
    const { block, conflicts } = await this.createBlock.execute({ professionalId, ...body }, actor);
    return {
      block: {
        id: block.id,
        startsAt: block.startsAt.toISOString(),
        endsAt: block.endsAt.toISOString(),
        reason: block.reason,
      },
      conflicts,
    };
  }

  /** Grade do dia (D-01: duração vem do pacote; grade vem da disponibilidade). */
  @Get('v1/availability/slots')
  @HttpCode(200)
  async slots(@Req() req: Request & { actor?: Actor }, @Query() raw: Record<string, string>) {
    const actor = req.actor!;
    const query = parseOrThrow(slotsQuery, raw);
    const professionalId = await this.resolveTenant(actor);
    const result = await this.getSlots.execute({
      professionalId,
      date: query.date,
      durationMin: query.durationMin,
    });
    return {
      date: result.date,
      timeZone: result.timeZone,
      settings: settingsView(result.settings),
      slots: result.slots.map(slotView),
    };
  }

  /** PROFESSIONAL = ela mesma; PATIENT = profissional do cadastro mais recente (D-09). */
  private async resolveTenant(actor: Actor): Promise<string> {
    if (actor.role === 'PROFESSIONAL') {
      if (!actor.professionalId) {
        throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
      }
      return actor.professionalId;
    }
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    return patient.professionalId;
  }
}

function requireProfessionalId(actor: Actor): string {
  if (!actor.professionalId) {
    throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
  }
  return actor.professionalId;
}
