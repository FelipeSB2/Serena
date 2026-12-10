import type { Request, Response } from 'express';

/**
 * Cookies de sessão (ADR-0005 §2): `HttpOnly` + `SameSite=None; Secure` — sempre.
 *
 * O None é obrigatório porque o produto roda embutido no painel de preview (iframe):
 * em contexto third-party o navegador NÃO anexa cookies `SameSite=Lax`, e a sessão
 * caía logo após o login (`/me` 401 → redirect ao login — bug real, coberto por
 * `apps/e2e/tests/embed.spec.ts`). None exige `Secure`; loopback (127.0.0.1/localhost)
 * é origem confiável, então `Secure` também vale no dev/teste em HTTP.
 * CSRF: ver ADR-0005 §2 (API exclusivamente JSON; sem CORS cross-origin).
 */
export const ACCESS_COOKIE = 'serena_access';
export const REFRESH_COOKIE = 'serena_refresh';

export function setSessionCookies(
  res: Response,
  session: {
    accessToken: string;
    accessExpiresAt: Date;
    refreshToken: string;
    refreshExpiresAt: Date;
  },
): void {
  res.cookie(ACCESS_COOKIE, session.accessToken, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    expires: session.accessExpiresAt,
  });
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    // Path restrito às rotas de autenticação: o refresh não viaja em outras requisições.
    path: '/v1/auth',
    expires: session.refreshExpiresAt,
  });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { httpOnly: true, sameSite: 'none', secure: true, path: '/' });
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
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
