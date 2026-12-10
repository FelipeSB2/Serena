import { createHash } from 'node:crypto';
import { Body, Controller, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { TOKENS, ValidationError } from '../../shared-kernel/public-api';
import type { IdempotencyService } from '../../shared-kernel/public-api';
import { CreateProbe } from '../application/create-probe';

const body = z.object({ email: z.email() });
export const CREATE_PROBE = Symbol('CreateProbe');

@Controller('v1/_skeleton')
export class SkeletonController {
  constructor(
    @Inject(CREATE_PROBE) private readonly createProbe: CreateProbe,
    @Inject(TOKENS.IDEMPOTENCY) private readonly idempotency: IdempotencyService,
  ) {}

  /** POST /v1/_skeleton/probes — dispara o fluxo ponta a ponta. Aceita `Idempotency-Key`. */
  @Post('probes')
  @HttpCode(201)
  async create(
    @Body() raw: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<{ probeId: string }> {
    const parsed = body.safeParse(raw);
    if (!parsed.success)
      throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
        issues: parsed.error.issues.map((i) => i.path.join('.')),
      });

    if (!idempotencyKey) return this.createProbe.execute(parsed.data);
    const requestHash = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex');
    const { result } = await this.idempotency.execute(
      { scope: 'POST /v1/_skeleton/probes', key: idempotencyKey, requestHash },
      () => this.createProbe.execute(parsed.data),
    );
    return result;
  }
}
