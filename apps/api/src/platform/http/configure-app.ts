import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { TOKENS } from '../../modules/shared-kernel/public-api';
import type { Clock, Logger, RequestIdContext } from '../../modules/shared-kernel/public-api';
import type { AppConfig } from '../config/config';
import { PLATFORM_TOKENS } from '../tokens';
import { ProblemDetailsFilter } from './problem-details.filter';
import { registerSpaApps } from './spa.middleware';
import { SlidingWindowLimiter } from './sliding-window-limiter';

/** Rotas sensíveis ao rate limit por IP (F6.4, §13.1 — complementa o bloqueio por conta). */
const IP_LIMITED_PATHS = new Set([
  '/v1/auth/register',
  '/v1/auth/login',
  '/v1/auth/password/forgot',
  '/v1/auth/password/reset',
]);

/**
 * Configuração HTTP comum (produção e testes): request-id (envelopado no ALS
 * para o audit — F6.4), rate limit por IP nas rotas de autenticação, SPAs e
 * erros problem+json.
 */
export function configureApp(app: INestApplication): void {
  const logger = app.get<Logger>(TOKENS.LOGGER);
  const requestIds = app.get<RequestIdContext>(TOKENS.REQUEST_ID_CONTEXT);
  const clock = app.get<Clock>(TOKENS.CLOCK);
  const config = app.get<AppConfig>(PLATFORM_TOKENS.CONFIG);
  const limiter = new SlidingWindowLimiter(
    config.rateLimitIpWindowSec * 1000,
    config.rateLimitIpMax,
    () => clock.now().getTime(),
  );

  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    const requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    if (IP_LIMITED_PATHS.has(req.path) && !limiter.allow(`${req.ip ?? '?'}|${req.path}`)) {
      res
        .status(429)
        .setHeader('retry-after', String(limiter.retryAfterSec(`${req.ip ?? '?'}|${req.path}`)));
      res.json({
        type: 'about:blank',
        title: 'Muitas tentativas. Aguarde um instante e tente de novo.',
        status: 429,
        code: 'RATE_LIMITED',
        requestId,
      });
      return;
    }

    // O escopo ALS cobre todo o tratamento assíncrono da requisição (F6.4):
    // o audit lê o request_id daqui — coluna que existia gravada NULL desde a F4.1.
    requestIds.run({ requestId }, () => next());
  });

  registerSpaApps(app);
  app.useGlobalFilters(new ProblemDetailsFilter(logger));
}
