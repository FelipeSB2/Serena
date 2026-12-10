import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type { ProfessionalRepository } from '../../professionals/public-api';
import { PROFESSIONALS_TOKENS } from '../../professionals/public-api';
import type { ListTemplates } from '../application/list-templates';
import type { CreateTemplate } from '../application/create-template';
import { loadOwnTemplate } from '../application/create-template';
import type { UpdateTemplate } from '../application/update-template';
import type { CatalogRepository } from '../application/ports';
import { CATALOG_TOKENS } from './tokens';

const createBody = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  sessions: z.number().int().min(1),
  sessionDurationMin: z.number().int().min(1),
  totalPriceCents: z.number().int().min(0),
  validityDays: z.number().int().min(1),
});

const updateBody = z
  .object({
    name: z.string().min(1).max(80).optional(),
    description: z.string().max(500).optional(),
    sessions: z.number().int().min(1).optional(),
    sessionDurationMin: z.number().int().min(1).optional(),
    totalPriceCents: z.number().int().min(0).optional(),
    validityDays: z.number().int().min(1).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine(
    (b) =>
      b.name !== undefined ||
      b.description !== undefined ||
      b.sessions !== undefined ||
      b.sessionDurationMin !== undefined ||
      b.totalPriceCents !== undefined ||
      b.validityDays !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

const statusBody = z.object({ expectedVersion: z.number().int().min(1).optional() });

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * M04 — modelos de pacote. Psicóloga gerencia (CRUD do próprio tenant, anti-IDOR por
 * `loadOwnTemplate`); paciente só enxerga os ATIVOS do único tenant ativo (MVP).
 */
@Controller('v1/packages')
@UseGuards(AuthGuard)
export class CatalogController {
  constructor(
    @Inject(CATALOG_TOKENS.REPOSITORY) private readonly repo: CatalogRepository,
    @Inject(CATALOG_TOKENS.CREATE) private readonly createTemplate: CreateTemplate,
    @Inject(CATALOG_TOKENS.UPDATE) private readonly updateTemplate: UpdateTemplate,
    @Inject(CATALOG_TOKENS.LIST) private readonly listTemplates: ListTemplates,
    @Inject(PROFESSIONALS_TOKENS.REPOSITORY) private readonly professionals: ProfessionalRepository,
  ) {}

  @Post()
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  create(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(createBody, raw);
    return this.createTemplate.execute({ actor, ...body, description: body.description });
  }

  /** Paciente: ativos do único tenant ativo (MVP). Profissional: todos do próprio. */
  @Get()
  @HttpCode(200)
  async list(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    if (actor.role === 'PROFESSIONAL') {
      if (!actor.professionalId) {
        throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
      }
      const items = await this.listTemplates.listAllTemplates(actor.professionalId);
      return { items };
    }
    // PATIENT: tenant único ativo (mesma regra do autocadastro de pacientes).
    const active = await this.professionals.listActiveIds();
    if (active.length !== 1) {
      return { items: [] };
    }
    const items = await this.listTemplates.listActiveTemplates(active[0]!);
    return { items };
  }

  @Get(':id/terms')
  @HttpCode(200)
  async terms(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('TEMPLATE_NOT_FOUND', 'Modelo de pacote não encontrado.');
    }
    if (actor.role === 'PROFESSIONAL') {
      const template = await loadOwnTemplate(this.repo, this.professionals, actor, id);
      return {
        terms: await this.listTemplates.getTemplateTerms(template.id, { activeOnly: false }),
      };
    }
    return { terms: await this.listTemplates.getTemplateTerms(id, { activeOnly: true }) };
  }

  @Patch(':id')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async patch(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    const body = parseOrThrow(updateBody, raw);
    const current = await loadOwnTemplate(this.repo, this.professionals, actor, id);
    return this.updateTemplate.update({
      actor,
      templateId: current.id,
      expectedVersion: body.expectedVersion ?? current.version,
      patch: {
        name: body.name,
        description: body.description,
        sessions: body.sessions,
        sessionDurationMin: body.sessionDurationMin,
        totalPriceCents: body.totalPriceCents,
        validityDays: body.validityDays,
      },
    });
  }

  @Post(':id/activate')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async activate(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    const body = parseOrThrow(statusBody, raw);
    const current = await loadOwnTemplate(this.repo, this.professionals, actor, id);
    return this.updateTemplate.setStatus({
      actor,
      templateId: current.id,
      expectedVersion: body.expectedVersion ?? current.version,
      target: 'ACTIVE',
    });
  }

  @Post(':id/deactivate')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async deactivate(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    const body = parseOrThrow(statusBody, raw);
    const current = await loadOwnTemplate(this.repo, this.professionals, actor, id);
    return this.updateTemplate.setStatus({
      actor,
      templateId: current.id,
      expectedVersion: body.expectedVersion ?? current.version,
      target: 'INACTIVE',
    });
  }
}
