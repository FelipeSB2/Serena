import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../modules/shared-kernel/public-api';
import type { AppConfig } from '../config/config';
import { PLATFORM_TOKENS } from '../tokens';
import { pushToRemote } from '../sandbox/github-push';
import { readRepoStatus } from '../sandbox/repo-status';

const pushBody = z.object({
  remoteUrl: z.string().min(1).max(300),
  token: z.string().min(1).max(255),
  branch: z.string().min(1).max(100).default('main'),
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

/**
 * Ferramentas do sandbox (desenvolvimento) — controlador registrado SOMENTE quando
 * SANDBOX_TOOLS_ENABLED=true (ver PlatformModule.forRoot); em produção as rotas
 * nem existem. Não requer autenticação por design: só é ligado no ambiente privado
 * de desenvolvimento, e o push exige credencial do próprio GitHub fornecida no pedido.
 *
 * Garantia de segurança da credencial: o token existe apenas em memória durante a
 * requisição e dentro de um credential helper efêmero (ver sandbox/github-push.ts);
 * nunca é gravado, logado ou ecoado na resposta.
 */
@Controller('sandbox/github')
export class SandboxToolsController {
  constructor(@Inject(PLATFORM_TOKENS.CONFIG) private readonly config: AppConfig) {}

  /** Estado do checkout local (branch, SHA, sujeira, últimos commits) — sem segredos. */
  @Get('status')
  async status() {
    const repoPath = await this.resolveRepo();
    return readRepoStatus(repoPath);
  }

  /**
   * Push da branch local para o GitHub. Responde { localSha, remoteSha } APÓS conferir
   * o SHA no remoto (ls-remote). Em caso de falha, a saída do git é devolvida SANITIZADA.
   */
  @Post('push')
  @HttpCode(200)
  async push(@Body() raw: unknown): Promise<{
    ok: true;
    branch: string;
    localSha: string;
    remoteSha: string;
    durationMs: number;
  }> {
    const { remoteUrl, token, branch } = parseOrThrow(pushBody, raw);
    const repoPath = await this.resolveRepo();
    const result = await pushToRemote({ repoPath, remoteUrl, branch, token });
    // Log mínimo, sem segredo e sem URL completa (org/repo não é sensível, mas não precisa).
    return { ok: true, branch, ...result };
  }

  /** Valida SANDBOX_REPO_PATH: absoluto, existente e com .git. */
  private async resolveRepo(): Promise<string> {
    const p = this.config.sandboxRepoPath;
    if (!path.isAbsolute(p)) {
      throw new NotFoundError('SANDBOX_REPO_NOT_CONFIGURED', 'SANDBOX_REPO_PATH não configurada.');
    }
    try {
      await stat(path.join(p, '.git'));
      return p;
    } catch {
      throw new NotFoundError('SANDBOX_REPO_NOT_CONFIGURED', `SANDBOX_REPO_PATH inválida (${p}).`);
    }
  }
}
