import { Body, Controller, Get, HttpCode, Inject, Patch, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { Request } from 'express';
import type { Actor } from '../../identity/public-api';
import { AuthGuard, RequireRole } from '../../identity/public-api';
import type { PatientRepository } from '../../patients/public-api';
import { NotFoundError, ValidationError } from '../../shared-kernel/public-api';
import type {
  GetNotificationPreferences,
  UpdateNotificationPreferences,
} from '../application/notification-preferences';
import { NOTIFICATION_TOKENS } from '../public-api';

/** D-12: o corpo aceita SOMENTE `remindersEnabled` — transacionais nunca se desligam. */
const patchBody = z.object({ remindersEnabled: z.boolean() });

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

/**
 * F5.1 (M11, spec §10): `GET/PATCH /v1/notifications/preferences` — preferências
 * do PACIENTE autenticado (D-09: resolve o cadastro mais recente do usuário).
 */
@Controller('v1/notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(
    @Inject(NOTIFICATION_TOKENS.GET_PREFERENCES)
    private readonly getPreferences: GetNotificationPreferences,
    @Inject(NOTIFICATION_TOKENS.UPDATE_PREFERENCES)
    private readonly updatePreferences: UpdateNotificationPreferences,
    @Inject('NOTIFICATIONS_PATIENTS') private readonly patients: PatientRepository,
  ) {}

  @Get('preferences')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async preferences(@Req() req: Request & { actor?: Actor }) {
    const actor = req.actor!;
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    const prefs = await this.getPreferences.execute(patient.id);
    return {
      preferences: {
        patientId: prefs.patientId,
        remindersEnabled: prefs.remindersEnabled,
      },
    };
  }

  @Patch('preferences')
  @RequireRole('PATIENT')
  @HttpCode(200)
  async update(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const actor = req.actor!;
    const patient = await this.patients.findLatestByUser(actor.userId);
    if (!patient) {
      throw new NotFoundError('PATIENT_PROFILE_NOT_FOUND', 'Cadastro de paciente não encontrado.');
    }
    const body = parseOrThrow(patchBody, raw);
    const prefs = await this.updatePreferences.execute({
      patientId: patient.id,
      remindersEnabled: body.remindersEnabled,
      updatedBy: `patient:${patient.id}`,
    });
    return {
      preferences: {
        patientId: prefs.patientId,
        remindersEnabled: prefs.remindersEnabled,
      },
    };
  }
}
