import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface RepoStatus {
  branch: string;
  sha: string;
  dirtyCount: number;
  lastCommits: { sha: string; subject: string }[];
}

async function run(repoPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', repoPath, ...args], {
    timeout: 15_000,
    killSignal: 'SIGKILL',
    maxBuffer: 1024 * 1024,
    env: {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: process.env.HOME ?? '/home/z',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      LC_ALL: 'C',
    },
  });
  return stdout;
}

/**
 * Estado do checkout local para exibição na página de status (sandbox).
 * Somente dados não sensíveis: branch, SHA, sujeira do working tree e últimos commits.
 */
export async function readRepoStatus(repoPath: string): Promise<RepoStatus> {
  const [branch, sha, porcelain, log] = await Promise.all([
    run(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']),
    run(repoPath, ['rev-parse', 'HEAD']),
    run(repoPath, ['status', '--porcelain']),
    run(repoPath, ['log', '-3', '--format=%h %s']),
  ]);
  const lastCommits = log
    .trim()
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => {
      const [hash, ...rest] = l.split(' ');
      return { sha: hash ?? '', subject: rest.join(' ').slice(0, 120) };
    });
  return {
    branch: branch.trim(),
    sha: sha.trim().slice(0, 12),
    dirtyCount: porcelain.trim().length === 0 ? 0 : porcelain.trim().split('\n').length,
    lastCommits,
  };
}
