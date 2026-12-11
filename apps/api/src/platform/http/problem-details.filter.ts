import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError } from '../../modules/shared-kernel/public-api';
import type { ErrorKind, Logger } from '../../modules/shared-kernel/public-api';

const STATUS: Record<ErrorKind, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RULE_VIOLATION: 422,
  INFRASTRUCTURE: 503,
};

/**
 * Erros no formato `application/problem+json` (RFC 9457) com `code` ESTÁVEL — o front traduz o código,
 * nunca o texto. Erros inesperados viram 500 genérico (sem vazar detalhes) e são logados.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request & { requestId?: string }>();

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let title = 'Erro interno';
    let extra: Record<string, unknown> | undefined;

    if (exception instanceof DomainError) {
      status = STATUS[exception.kind];
      code = exception.code;
      title = exception.message;
      extra = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = status === 404 ? 'NOT_FOUND' : `HTTP_${status}`;
      title = exception.message;
    } else {
      this.logger.error('http.unhandled', {
        requestId: req.requestId,
        error: exception instanceof Error ? exception.message : String(exception),
        stack: exception instanceof Error ? exception.stack : undefined,
      });
    }

    res
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title,
        status,
        code,
        requestId: req.requestId,
        ...(extra ? { details: extra } : {}),
      });
  }
}
