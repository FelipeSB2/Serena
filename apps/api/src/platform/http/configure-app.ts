import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { TOKENS } from '../../modules/shared-kernel/public-api';
import type { Logger } from '../../modules/shared-kernel/public-api';
import { ProblemDetailsFilter } from './problem-details.filter';
import { registerSpaApps } from './spa.middleware';

/** Configuração HTTP comum (produção e testes): request-id, SPAs e erros problem+json. */
export function configureApp(app: INestApplication): void {
  app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
    const incoming = req.header('x-request-id');
    req.requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', req.requestId);
    next();
  });
  registerSpaApps(app);
  app.useGlobalFilters(new ProblemDetailsFilter(app.get<Logger>(TOKENS.LOGGER)));
}
