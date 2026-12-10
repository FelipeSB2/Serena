import { Controller, Get, Inject } from '@nestjs/common';
import type { AppConfig } from '../config/config';
import { PLATFORM_TOKENS } from '../tokens';
import { renderStatusPage } from './status-page';

/**
 * Índice legível da API em `GET /` (para humanos e health checks de HTTP simples;
 * a API em si é JSON). Mantido estático de propósito: não consulta dependências —
 * para liveness/readiness use `/healthz` e `/readyz`.
 */
@Controller()
export class StatusController {
  constructor(@Inject(PLATFORM_TOKENS.CONFIG) private readonly config: AppConfig) {}

  @Get()
  status(): string {
    return renderStatusPage(this.config.sandboxToolsEnabled);
  }
}
