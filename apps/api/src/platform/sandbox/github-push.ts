import { execFile } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { RuleViolationError, ValidationError } from '../../modules/shared-kernel/public-api';

const execFileAsync = promisify(execFile);

/**
 * Push de uma branch local para um remoto HTTPS do GitHub, SEM nunca persistir a credencial:
 *
 *  - o token NUNCA vai para argv (visível em /proc/PID/cmdline), nem para variáveis de
 *    ambiente (/proc/PID/environ), nem para .git/config, nem para logs;
 *  - ele existe apenas dentro de um script `credential helper` (modo 0700) em um diretório
 *    temporário 0700, criado no início da operação e REMOVIDO no `finally` — mesmo em erro
 *    ou timeout;
 *  - qualquer saída do git é sanitizada (ocorrências do token viram `***`) antes de seguir
 *    para resposta/log;
 *  - helpers de credencial configurados no ambiente são desativados (`credential.helper=`
 *    reseta a lista) para que nada seja gravado em chaveiros locais.
 */

export interface PushToRemoteOptions {
  repoPath: string;
  /** URL HTTPS do GitHub, sem credenciais embutidas (ex.: https://github.com/usuario/repo). */
  remoteUrl: string;
  branch: string;
  /** PAT fine-grained/clássico. Só [A-Za-z0-9_] — garante que não quebra o shell do helper. */
  token: string;
  timeoutMs?: number;
  /** APENAS testes: permite remoto local em disco em vez de URL do GitHub. */
  allowLocalRemote?: boolean;
  /** Diretório-raiz do temporário (testes verificam a limpeza). Default: os.tmpdir(). */
  tmpRoot?: string;
}

export interface PushToRemoteResult {
  localSha: string;
  remoteSha: string;
  durationMs: number;
}

const GITHUB_REMOTE = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const TOKEN = /^[A-Za-z0-9_]{10,255}$/;

/** Remove segredos de qualquer texto antes de expô-lo. Exportado para teste. */
export function sanitizeGitOutput(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s.length < 4) continue;
    out = out.split(s).join('***');
  }
  return out.slice(0, 2000);
}

function validate(options: PushToRemoteOptions): void {
  const { remoteUrl, branch, token, allowLocalRemote } = options;
  const okRemote = allowLocalRemote
    ? /^\/[^\s]*$/.test(remoteUrl) && !remoteUrl.split('/').includes('..')
    : GITHUB_REMOTE.test(remoteUrl);
  if (!okRemote) {
    throw new ValidationError(
      'SANDBOX_BAD_REMOTE',
      'Remoto inválido — use https://github.com/<usuario>/<repo> (sem usuário:senha na URL).',
      { field: 'remoteUrl' },
    );
  }
  if (!BRANCH.test(branch) || branch.includes('..')) {
    throw new ValidationError('SANDBOX_BAD_BRANCH', 'Branch inválida.', { field: 'branch' });
  }
  if (!TOKEN.test(token)) {
    throw new ValidationError(
      'SANDBOX_BAD_TOKEN',
      'Token inválido — use um PAT do GitHub (github_pat_… ou ghp_…).',
      { field: 'token' },
    );
  }
}

/** Env restrito: herda o mínimo necessário (nada de segredos vindos do processo pai). */
function childEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/home/z',
    GIT_TERMINAL_PROMPT: '0', // nunca travar esperando terminal
    GIT_CONFIG_NOSYSTEM: '1', // ignora /etc/gitconfig
    LC_ALL: 'C',
  };
}

async function writeCredentialHelper(dir: string, token: string): Promise<string> {
  const helper = path.join(dir, 'gh-cred.sh');
  // Heredoc com delimitador entre aspas: conteúdo literal, sem interpolação — o charset
  // estrito do token ([A-Za-z0-9_]) torna impossível escapar do heredoc ou do shell.
  const script = `#!/bin/sh\ncat <<'SERENAEOF'\nusername=x-access-token\npassword=${token}\nSERENAEOF\n`;
  await writeFile(helper, script, { mode: 0o700 });
  await chmod(helper, 0o700); // modo explícito, imune a umask
  return helper;
}

interface GitRun {
  stdout: string;
  stderr: string;
}

async function git(args: string[], helper: string, timeoutMs: number): Promise<GitRun> {
  const common = [
    '-c',
    'credential.helper=', // reseta helpers de system/global/local config…
    '-c',
    `credential.helper=${helper}`, // …e usa apenas o nosso, efêmero
  ];
  const { stdout, stderr } = await execFileAsync('git', [...common, ...args], {
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: 10 * 1024 * 1024,
    env: childEnv(),
  });
  return { stdout: stdout ?? '', stderr: stderr ?? '' };
}

/** Erro do git vindo do execFile → RuleViolationError com a saída (será sanitizada adiante). */
function toPushError(cause: unknown): RuleViolationError {
  const e = cause as { stdout?: string; stderr?: string; message?: string };
  const output = e.stderr || e.stdout || e.message || 'sem saída';
  return new RuleViolationError('SANDBOX_PUSH_FAILED', 'O git falhou.', { gitOutput: output });
}

/**
 * Empurra `branch` para `remoteUrl` e VERIFICA o resultado (ls-remote) antes de responder.
 * Lança ValidationError (400) para entradas ruins e RuleViolationError (422) se o git falhar.
 */
export async function pushToRemote(options: PushToRemoteOptions): Promise<PushToRemoteResult> {
  validate(options);
  const { repoPath, remoteUrl, branch, token } = options;
  const timeoutMs = options.timeoutMs ?? 120_000;
  // Relógio monotônico (não afetado por mudanças de relógio de parede) — mede apenas duração.
  const started = process.hrtime.bigint();

  const dir = await mkdtemp(path.join(options.tmpRoot ?? tmpdir(), 'serena-push-'));
  try {
    const helper = await writeCredentialHelper(dir, token);
    const cwdArgs = ['-C', repoPath];

    try {
      // 1) push com refspec explícito (nunca grava remote no .git/config; sem --force).
      await git(
        [...cwdArgs, 'push', remoteUrl, `${branch}:refs/heads/${branch}`],
        helper,
        timeoutMs,
      );

      // 2) verificação: SHA local × SHA remoto.
      const local = await git([...cwdArgs, 'rev-parse', 'HEAD'], helper, timeoutMs);
      const localSha = local.stdout.trim();
      const remote = await git(['ls-remote', remoteUrl, `refs/heads/${branch}`], helper, timeoutMs);
      const remoteSha = remote.stdout.trim().split('\t')[0] ?? '';
      if (!/^[0-9a-f]{40}$/.test(remoteSha) || remoteSha !== localSha) {
        throw new RuleViolationError(
          'SANDBOX_PUSH_UNVERIFIED',
          'Push executado, mas o SHA remoto não confere com o local.',
          { localSha, remoteSha: remoteSha || 'ausente' },
        );
      }
      return { localSha, remoteSha, durationMs: Number(process.hrtime.bigint() - started) / 1e6 };
    } catch (error) {
      // Defesa em profundidade: o token não deveria existir em saída nenhuma do git,
      // mas garantimos que NENHUM caminho de erro o devolva.
      if (error instanceof RuleViolationError || error instanceof ValidationError) throw error;
      throw sanitizeRuleViolation(toPushError(error), token);
    }
  } finally {
    // Remove o diretório com o helper (o único lugar onde o token existiu em disco).
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Recria um RuleViolationError com `details.gitOutput` sanitizado. */
function sanitizeRuleViolation(error: RuleViolationError, token: string): RuleViolationError {
  const gitOutput = (error.details as { gitOutput?: string } | undefined)?.gitOutput;
  if (!gitOutput) return error;
  return new RuleViolationError(error.code, error.message, {
    gitOutput: sanitizeGitOutput(gitOutput, [token]),
  });
}
