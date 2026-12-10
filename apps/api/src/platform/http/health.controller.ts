import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { TOKENS } from '../../modules/shared-kernel/public-api';
import type { Database } from '../../modules/shared-kernel/public-api';

@Controller()
export class HealthController {
  constructor(@Inject(TOKENS.DATABASE) private readonly db: Database) {}

  /** Liveness: o processo responde. */
  @Get('healthz')
  healthz(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Readiness: dependências (banco) disponíveis. */
  @Get('readyz')
  async readyz(): Promise<{ status: 'ready' }> {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('Banco indisponível');
    }
  }
}
