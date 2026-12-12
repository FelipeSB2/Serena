import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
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
import type { PatientStatus } from '../domain/patient';
import type { RegisterPatient } from '../application/register-patient';
import type { GetPatient, PatientView } from '../application/get-patient';
import type { UpdatePatient } from '../application/update-patient';
import type { SetPatientStatus } from '../application/set-patient-status';
import { PATIENTS_TOKENS } from './tokens';

const createBody = z.object({
  fullName: z.string().min(1).max(200),
  /** No autocadastro (PATIENT) o e-mail vem da conta; na psicóloga é obrigatório. */
  email: z.email().optional(),
  phone: z.string().max(30).nullable().optional(),
  cpf: z.string().max(20).nullable().optional(),
  birthDate: z.string().max(10).nullable().optional(),
  /** F6.2 (LGPD): aceite dos termos no autocadastro — versões exibidas ao titular. */
  privacyConsent: z
    .object({
      termsVersion: z.number().int().min(1),
      privacyPolicyVersion: z.number().int().min(1),
    })
    .optional(),
});

const updateBody = z
  .object({
    fullName: z.string().min(1).max(200).optional(),
    phone: z.string().max(30).nullable().optional(),
    birthDate: z.string().max(10).nullable().optional(),
    cpf: z.string().max(20).nullable().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine(
    (b) =>
      b.fullName !== undefined ||
      b.phone !== undefined ||
      b.birthDate !== undefined ||
      b.cpf !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

const searchQuery = z.object({
  q: z.string().max(120).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * M03 — superfície de pacientes. Autorização por endpoint (matriz do plano §10):
 *  - POST /patients: PATIENT (autocadastro) ou PROFESSIONAL (cadastro pelo consultório);
 *  - GET /patients, GET/PATCH /patients/:id, deactivate/reactivate: dono OU profissional
 *    do MESMO tenant — paciente de outro tenant é 404 NEUTRO (anti-IDOR/anti-enumeração).
 */
@Controller('v1/patients')
@UseGuards(AuthGuard)
export class PatientsController {
  constructor(
    @Inject(PATIENTS_TOKENS.REGISTER) private readonly registerPatient: RegisterPatient,
    @Inject(PATIENTS_TOKENS.GET) private readonly getPatient: GetPatient,
    @Inject(PATIENTS_TOKENS.UPDATE) private readonly updatePatient: UpdatePatient,
    @Inject(PATIENTS_TOKENS.SET_STATUS) private readonly setPatientStatus: SetPatientStatus,
  ) {}

  @Post()
  @HttpCode(201)
  create(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const body = parseOrThrow(createBody, raw);
    return this.registerPatient.execute({
      actor,
      fullName: body.fullName,
      email: body.email,
      phone: body.phone ?? undefined,
      cpf: body.cpf ?? undefined,
      birthDate: body.birthDate ?? undefined,
      privacyConsent: body.privacyConsent,
    });
  }

  @Get('me')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async me(@Req() req: Request & { actor?: Actor }): Promise<{ patient: PatientView }> {
    const actor = req.actor!;
    // D-09: o paciente pode ter cadastro em vários tenants — /me devolve o mais recente.
    const patient = await this.getPatient.getLatestPatientByUser(actor.userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    return { patient: this.getPatient.viewOf(patient) };
  }

  @Get()
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async list(
    @Req() req: Request & { actor?: Actor },
    @Query() raw: Record<string, string>,
  ): Promise<{ items: PatientView[]; total: number }> {
    const actor = req.actor!;
    if (!actor.professionalId) {
      throw new NotFoundError('PROFESSIONAL_NOT_FOUND', 'Perfil de profissional não encontrado.');
    }
    const q = parseOrThrow(searchQuery, raw);
    const result = await this.getPatient.searchPatients(
      actor.professionalId,
      { q: q.q, status: q.status as PatientStatus | undefined },
      q.limit,
      q.offset,
    );
    return result;
  }

  @Get(':id')
  @HttpCode(200)
  async detail(@Req() req: Request & { actor?: Actor }, @Param('id') id: string) {
    const actor = req.actor!;
    if (!UUID_RE.test(id)) {
      throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    }
    const patient = await this.getPatient.getPatient(id);
    if (!patient) throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    this.assertCanAccess(actor, patient);
    return { patient: this.getPatient.viewOf(patient) };
  }

  @Patch(':id')
  @HttpCode(200)
  async patch(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    const patient = await this.getPatient.getPatient(id);
    if (!patient) throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    this.assertCanAccess(actor, patient);
    const body = parseOrThrow(updateBody, raw);
    const updated = await this.updatePatient.execute({
      patientId: patient.id,
      expectedVersion: body.expectedVersion ?? patient.version,
      patch: {
        fullName: body.fullName,
        phone: body.phone,
        birthDate: body.birthDate,
        cpf: body.cpf,
      },
    });
    return { patient: updated };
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
    const patient = await this.getPatient.getPatient(id);
    if (!patient) throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    if (patient.professionalId !== actor.professionalId) {
      // Outro tenant: resposta neutra (não revela existência).
      throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    }
    const body = (raw ?? {}) as { expectedVersion?: number };
    const updated = await this.setPatientStatus.deactivate(
      patient.id,
      body.expectedVersion ?? patient.version,
      actor,
    );
    return { patient: updated };
  }

  @Post(':id/reactivate')
  @RequireRole('PROFESSIONAL')
  @HttpCode(200)
  async reactivate(
    @Req() req: Request & { actor?: Actor },
    @Param('id') id: string,
    @Body() raw: unknown,
  ) {
    const actor = req.actor!;
    const patient = await this.getPatient.getPatient(id);
    if (!patient) throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    if (patient.professionalId !== actor.professionalId) {
      throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
    }
    const body = (raw ?? {}) as { expectedVersion?: number };
    const updated = await this.setPatientStatus.reactivate(
      patient.id,
      body.expectedVersion ?? patient.version,
      actor,
    );
    return { patient: updated };
  }

  /** Regra do M03: dono do cadastro (mesmo user) OU profissional do MESMO tenant. */
  private assertCanAccess(
    actor: Actor,
    patient: { professionalId: string; userId: string | null },
  ): void {
    if (actor.role === 'PATIENT') {
      if (patient.userId !== actor.userId) {
        // Paciente A não lê/edita paciente B (404 neutro — anti-IDOR).
        throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
      }
      return;
    }
    if (actor.role === 'PROFESSIONAL') {
      if (patient.professionalId !== actor.professionalId) {
        throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
      }
      return;
    }
    throw new NotFoundError('PATIENT_NOT_FOUND', 'Paciente não encontrado.');
  }
}
