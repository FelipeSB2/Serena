import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { UnauthenticatedError, ValidationError } from '../../shared-kernel/public-api';
import type { Actor } from '../domain/role';
import { ChangePassword } from '../application/change-password';
import { Login } from '../application/login';
import { Register } from '../application/register';
import { RequestPasswordReset } from '../application/request-password-reset';
import { ResetPassword } from '../application/reset-password';
import { SendEmailVerification } from '../application/send-email-verification';
import { SessionService } from '../application/session';
import { VerifyEmail } from '../application/verify-email';
import { StartTwoFaSetup } from '../application/start-totp-setup';
import { ActivateTwoFa } from '../application/activate-totp';
import { CompleteTwoFaChallenge } from '../application/complete-two-fa-challenge';
import { CompleteForcedPasswordChange } from '../application/complete-forced-password-change';
import { DisableTwoFa } from '../application/disable-two-fa';
import { RegenerateRecoveryCodes } from '../application/regenerate-recovery-codes';
import type { IdentityRepository } from '../application/ports';
import { AuthGuard } from './auth.guard';
import { IDENTITY_TOKENS } from './tokens';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearSessionCookies,
  readCookie,
  setSessionCookies,
} from './cookies';

const registerBody = z.object({
  name: z.string().min(1).max(200),
  email: z.email(),
  password: z.string().min(1).max(200),
});
const loginBody = z.object({ email: z.email(), password: z.string().min(1).max(200) });
const forgotBody = z.object({ email: z.email() });
const resetBody = z.object({
  token: z.string().min(20).max(200),
  newPassword: z.string().min(1).max(200),
});
const changeBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
});
const verifyEmailBody = z.object({ token: z.string().min(20).max(200) });
const resendVerificationBody = z.object({ email: z.email() });
const twoFaActivateBody = z.object({ code: z.string().min(6).max(32) });
const twoFaChallengeBody = z.object({
  challengeToken: z.string().min(20).max(200),
  code: z.string().min(6).max(32),
});
const twoFaDisableBody = z.object({
  password: z.string().min(1).max(200),
  code: z.string().min(6).max(32),
});
const recoveryCodesBody = z.object({ password: z.string().min(1).max(200) });
const initialChangeBody = z.object({
  changeToken: z.string().min(20).max(200),
  newPassword: z.string().min(1).max(200),
});

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError('INVALID_BODY', 'Corpo inválido.', {
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  return parsed.data;
}

@Controller('v1/auth')
export class AuthController {
  constructor(
    @Inject(IDENTITY_TOKENS.REGISTER) private readonly registerUser: Register,
    @Inject(IDENTITY_TOKENS.LOGIN) private readonly loginUser: Login,
    @Inject(IDENTITY_TOKENS.SESSIONS) private readonly sessions: SessionService,
    @Inject(IDENTITY_TOKENS.REQUEST_RESET) private readonly requestReset: RequestPasswordReset,
    @Inject(IDENTITY_TOKENS.RESET) private readonly resetPassword: ResetPassword,
    @Inject(IDENTITY_TOKENS.CHANGE_PASSWORD) private readonly changePassword: ChangePassword,
    @Inject(IDENTITY_TOKENS.VERIFY_EMAIL) private readonly verifyEmail: VerifyEmail,
    @Inject(IDENTITY_TOKENS.SEND_EMAIL_VERIFICATION)
    private readonly sendEmailVerification: SendEmailVerification,
    @Inject(IDENTITY_TOKENS.START_2FA_SETUP) private readonly startTwoFaSetup: StartTwoFaSetup,
    @Inject(IDENTITY_TOKENS.ACTIVATE_2FA)
    private readonly activateTwoFaUseCase: ActivateTwoFa,
    @Inject(IDENTITY_TOKENS.CHALLENGE_2FA)
    private readonly completeTwoFaChallenge: CompleteTwoFaChallenge,
    @Inject(IDENTITY_TOKENS.DISABLE_2FA) private readonly disableTwoFaUseCase: DisableTwoFa,
    @Inject(IDENTITY_TOKENS.REGENERATE_RECOVERY)
    private readonly regenerateRecovery: RegenerateRecoveryCodes,
    @Inject(IDENTITY_TOKENS.FORCED_CHANGE)
    private readonly completeForcedChange: CompleteForcedPasswordChange,
    @Inject(IDENTITY_TOKENS.REPOSITORY) private readonly repo: IdentityRepository,
    @Inject(IDENTITY_TOKENS.COOKIE_SECURE) private readonly cookieSecure: boolean,
  ) {}

  @Post('register')
  @HttpCode(201)
  register(@Body() raw: unknown): Promise<{ userId: string }> {
    return this.registerUser.execute(parseOrThrow(registerBody, raw));
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<
    | { user: { id: string; name: string; email: string; role: string } }
    | { twoFactorRequired: true; challengeToken: string }
    | { passwordChangeRequired: true; changeToken: string }
  > {
    const body = parseOrThrow(loginBody, raw);
    const result = await this.loginUser.execute(body, {
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
    if (result.kind === 'totp-challenge') {
      // Nenhum cookie de sessão é emitido antes do segundo fator (F1.3).
      return { twoFactorRequired: true as const, challengeToken: result.challengeToken };
    }
    if (result.kind === 'forced-password-change') {
      // F1.4: senha inicial de seed/convite — nenhuma sessão antes da troca.
      return { passwordChangeRequired: true as const, changeToken: result.changeToken };
    }
    setSessionCookies(res, result.session, { secure: this.cookieSecure });
    return {
      user: {
        id: result.userId,
        name: result.name,
        email: body.email.toLowerCase(),
        role: result.role,
      },
    };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: { id: string; role: string } }> {
    const token = readCookie(req, REFRESH_COOKIE);
    if (!token) throw new UnauthenticatedError('SESSION_EXPIRED', 'Sessão expirada.');
    const rotated = await this.sessions.rotate(token);
    if (!rotated) throw new UnauthenticatedError('SESSION_EXPIRED', 'Sessão expirada.');
    setSessionCookies(res, rotated.session, { secure: this.cookieSecure });
    return { user: { id: rotated.userId, role: rotated.role } };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = readCookie(req, ACCESS_COOKIE);
    if (token) await this.sessions.revokeByAccessToken(token);
    clearSessionCookies(res);
  }

  /** Resposta SEMPRE neutra — não revela se o e-mail existe (ADR-0005 §6). */
  @Post('password/forgot')
  @HttpCode(202)
  forgot(@Body() raw: unknown): Promise<{ status: 'ok' }> {
    return this.requestReset.execute(parseOrThrow(forgotBody, raw)).then(() => ({ status: 'ok' }));
  }

  @Post('password/reset')
  @HttpCode(204)
  reset(@Body() raw: unknown): Promise<void> {
    return this.resetPassword.execute(parseOrThrow(resetBody, raw));
  }

  /** F1.4: troca obrigatória da senha inicial (seed/convite). Token uso único ⇒ sessão. */
  @Post('password/initial-change')
  @HttpCode(200)
  async initialChange(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: { id: string; name: string; email: string; role: string } }> {
    const body = parseOrThrow(initialChangeBody, raw);
    const result = await this.completeForcedChange.execute(
      { changeToken: body.changeToken, newPassword: body.newPassword },
      { userAgent: req.headers['user-agent'], ip: req.ip },
    );
    setSessionCookies(res, result.session, { secure: this.cookieSecure });
    const email = await this.repo.getContactEmail(result.userId);
    return {
      user: { id: result.userId, name: result.name, email: email ?? '', role: result.role },
    };
  }

  @Post('password/change')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  change(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown): Promise<void> {
    const body = parseOrThrow(changeBody, raw);
    return this.changePassword.execute({
      userId: req.actor!.userId,
      currentSessionId: req.actor!.sessionId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
  }

  /** F1.2: consome o token do e-mail e marca a conta como verificada. */
  @Post('email/verify')
  @HttpCode(204)
  confirmEmail(@Body() raw: unknown): Promise<void> {
    return this.verifyEmail.execute(parseOrThrow(verifyEmailBody, raw));
  }

  /** Resposta SEMPRE neutra — não revela existência nem estado de verificação (F1.2 §3). */
  @Post('email/verify/resend')
  @HttpCode(202)
  resendEmailVerification(@Body() raw: unknown): Promise<{ status: 'ok' }> {
    return this.sendEmailVerification
      .execute(parseOrThrow(resendVerificationBody, raw))
      .then(() => ({ status: 'ok' }));
  }

  // ---- 2FA TOTP (F1.3) ----

  /** Passo 1 do enrolment: secret + URI otpauth (o front renderiza o QR). */
  @Post('2fa/setup')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  setupTwoFa(@Req() req: Request & { actor?: Actor }) {
    return this.startTwoFaSetup.execute(req.actor!.userId);
  }

  /** Passo 2 do enrolment: confirma um código e devolve os codes de recuperação (uma vez). */
  @Post('2fa/activate')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  activateTwoFa(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const body = parseOrThrow(twoFaActivateBody, raw);
    return this.activateTwoFaUseCase.execute({ userId: req.actor!.userId, code: body.code });
  }

  /** Etapa 2 do login: challengeToken + código ⇒ sessão (cookies). */
  @Post('2fa/challenge')
  @HttpCode(200)
  async twoFaChallenge(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: { id: string; name: string; email: string; role: string } }> {
    const body = parseOrThrow(twoFaChallengeBody, raw);
    const result = await this.completeTwoFaChallenge.execute(body, {
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
    setSessionCookies(res, result.session, { secure: this.cookieSecure });
    const email = await this.repo.getContactEmail(result.userId);
    return {
      user: { id: result.userId, name: result.name, email: email ?? '', role: result.role },
    };
  }

  /** Desativa o 2FA: exige senha + código (sessão roubada sozinha não desliga). */
  @Post('2fa/disable')
  @UseGuards(AuthGuard)
  @HttpCode(204)
  disableTwoFa(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown): Promise<void> {
    const body = parseOrThrow(twoFaDisableBody, raw);
    return this.disableTwoFaUseCase.execute({
      userId: req.actor!.userId,
      password: body.password,
      code: body.code,
    });
  }

  /** Novo lote de codes de recuperação (os antigos são apagados). Exige senha. */
  @Post('2fa/recovery-codes')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  newRecoveryCodes(@Req() req: Request & { actor?: Actor }, @Body() raw: unknown) {
    const body = parseOrThrow(recoveryCodesBody, raw);
    return this.regenerateRecovery.execute({ userId: req.actor!.userId, password: body.password });
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@Req() req: Request & { actor?: Actor }): Promise<{
    actor: Actor;
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      emailVerifiedAt: string | null;
      twoFactorEnabled: boolean;
    };
  }> {
    const actor = req.actor!;
    const user = await this.repo.findById(actor.userId);
    if (!user) throw new UnauthenticatedError('SESSION_EXPIRED', 'Sessão expirada.');
    const totp = await this.repo.getTotpAuth(user.id);
    return {
      actor,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        twoFactorEnabled: totp?.enabledAt != null,
      },
    };
  }
}
