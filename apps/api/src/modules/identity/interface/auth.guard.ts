import { Injectable, Inject, SetMetadata } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Actor, Role } from '../domain/role';
import type { SessionService } from '../application/session';
import { ForbiddenError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { IDENTITY_TOKENS } from './tokens';
import { ACCESS_COOKIE, readCookie } from './cookies';

export const ROLES_KEY = 'identity:required-roles';

/**
 * AuthGuard (M01): resolve o Actor a partir do cookie de acesso e o anexa à requisição.
 * Combine com @RequireRole(...) para restringir papéis. Sem o decorator, qualquer ator
 * autenticado passa — a propriedade do recurso é verificada por endpoint (anti-IDOR).
 * Erros são DomainError ⇒ problem+json com código estável.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(IDENTITY_TOKENS.SESSIONS) private readonly sessions: SessionService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { actor?: Actor }>();
    const token = readCookie(req, ACCESS_COOKIE);
    if (!token) throw new UnauthenticatedError();

    const actor = await this.sessions.resolveActor(token);
    if (!actor) {
      throw new UnauthenticatedError('SESSION_EXPIRED', 'Sessão inválida ou expirada.');
    }

    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required && !required.includes(actor.role)) {
      throw new ForbiddenError('FORBIDDEN_ROLE', 'Papel não autorizado para esta operação.');
    }

    req.actor = actor;
    return true;
  }
}

/** Restringe o endpoint aos papéis informados (matriz de autorização, plano §10). */
export const RequireRole = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
