/**
 * privacy (M14, F6.2) — interface HTTP. Operações de titular (exportar/
 * anonimizar) e consentimentos são da profissional (DPO); as versões dos
 * documentos são leitura autenticada (o /app usa no aceite do cadastro).
 */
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
import { ValidationError } from '../../shared-kernel/public-api';
import type { CreateDataSubjectRequest } from '../application/data-subject-request';
import type { GetConsents } from '../application/get-requests';
import type { GetDataSubjectRequests } from '../application/get-requests';
import type { RecordConsent } from '../application/record-consent';
import { PRIVACY_TOKENS } from './tokens';

const documentBody = z.object({
  patientId: z.string().uuid(),
  document: z.enum(['terms-of-use', 'privacy-policy']),
  version: z.number().int().min(1).max(999),
  origin: z.enum(['ADMIN', 'INVITE']).default('ADMIN'),
});

const requestBody = z.object({
  patientId: z.string().uuid(),
  kind: z.enum(['EXPORT', 'ANONYMIZE']),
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

@Controller('v1/privacy')
@UseGuards(AuthGuard)
export class PrivacyController {
  constructor(
    @Inject(PRIVACY_TOKENS.DOCUMENTS)
    private readonly documents: { termsVersion: number; privacyPolicyVersion: number },
    @Inject(PRIVACY_TOKENS.GET_CONSENTS) private readonly getConsents: GetConsents,
    @Inject(PRIVACY_TOKENS.RECORD_CONSENT) private readonly recordConsent: RecordConsent,
    @Inject(PRIVACY_TOKENS.CREATE_REQUEST)
    private readonly createRequest: CreateDataSubjectRequest,
    @Inject(PRIVACY_TOKENS.GET_REQUESTS) private readonly getRequests: GetDataSubjectRequests,
  ) {}

  /** Versões correntes dos documentos (o /app envia no aceite do cadastro). */
  @Get('documents')
  @HttpCode(200)
  currentDocuments() {
    return {
      documents: {
        termsVersion: this.documents.termsVersion,
        privacyPolicyVersion: this.documents.privacyPolicyVersion,
      },
    };
  }

  @Get('consents')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async consents(@Query('patientId') patientId?: string) {
    if (!patientId) {
      throw new ValidationError('PATIENT_ID_REQUIRED', 'Informe patientId.');
    }
    const records = await this.getConsents.execute(patientId);
    return {
      consents: records.map((r) => ({
        document: r.document,
        version: r.version,
        origin: r.origin,
        acceptedAt: r.acceptedAt.toISOString(),
      })),
    };
  }

  /** Registro manual (aceite em papel / nova versão) — exclusive da profissional. */
  @Post('consents')
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  async record(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(documentBody, raw);
    const { consentId } = await this.recordConsent.execute({
      actor,
      patientId: body.patientId,
      document: body.document,
      version: body.version,
      origin: body.origin,
      professionalId: actor.professionalId ?? null,
    });
    return { consentId };
  }

  /** Executa e devolve o resultado completo (persistido em `result`). */
  @Post('requests')
  @RequireRole('PROFESSIONAL')
  @HttpCode(201)
  async create(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(requestBody, raw);
    return this.createRequest.execute({ actor, patientId: body.patientId, kind: body.kind });
  }

  @Get('requests')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async list(@Query('patientId') patientId?: string) {
    const requests = await this.getRequests.list(patientId || undefined);
    return {
      requests: requests.map((r) => ({
        requestId: r.id,
        patientId: r.patientId,
        kind: r.kind,
        status: r.status,
        requestedBy: r.requestedBy,
        requestedAt: r.requestedAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      })),
    };
  }

  @Get('requests/:id')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async detail(@Param('id') id: string) {
    const r = await this.getRequests.byId(id);
    return {
      request: {
        requestId: r.id,
        patientId: r.patientId,
        kind: r.kind,
        status: r.status,
        requestedBy: r.requestedBy,
        requestedAt: r.requestedAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      },
      result: r.result,
    };
  }
}
