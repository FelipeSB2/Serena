import type { Request, Response } from 'express';

/** Cookies de sessão (ADR-0005 §2): HttpOnly + SameSite=Lax; Secure via config. */
export const ACCESS_COOKIE = 'serena_access';
export const REFRESH_COOKIE = 'serena_refresh';

export interface CookieOptions {
  secure: boolean;
}

export function setSessionCookies(
  res: Response,
  session: {
    accessToken: string;
    accessExpiresAt: Date;
    refreshToken: string;
    refreshExpiresAt: Date;
  },
  options: CookieOptions,
): void {
  res.cookie(ACCESS_COOKIE, session.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.secure,
    path: '/',
    expires: session.accessExpiresAt,
  });
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.secure,
    // Path restrito às rotas de autenticação: o refresh não viaja em outras requisições.
    path: '/v1/auth',
    expires: session.refreshExpiresAt,
  });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { httpOnly: true, sameSite: 'lax', path: '/' });
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/v1/auth',
  });
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return undefined;
}
