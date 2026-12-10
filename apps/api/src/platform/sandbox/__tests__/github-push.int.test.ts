import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pushToRemote, sanitizeGitOutput } from '../github-push';

const exec = promisify(execFile);

/**
 * Integração do executor de push (git real, remoto local em disco via allowLocalRemote).
 * Cobre: push + verificação de SHA, validação anti-injeção, limpeza do helper efêmero
 * e sanitização de saída. O caminho HTTPS/GitHub é validado ao vivo no ambiente sandbox.
 */

let work: string;
let origin: string;
let repo: string;
let tmpRoot: string;

beforeAll(async () => {
  work = await mkdtemp(path.join(tmpdir(), 'serena-git-test-'));
  origin = path.join(work, 'origin.git');
  repo = path.join(work, 'repo');
  tmpRoot = path.join(work, 'tmp');
  await mkdir(tmpRoot);
  await exec('git', ['init', '--bare', '-b', 'main', origin]);
  await exec('git', ['init', '-b', 'main', repo]);
  await exec('git', ['-C', repo, 'config', 'user.email', 'teste@serena.local']);
  await exec('git', ['-C', repo, 'config', 'user.name', 'Teste']);
  await writeFile(path.join(repo, 'README.md'), '# teste\n');
  await exec('git', ['-C', repo, 'add', '.']);
  await exec('git', ['-C', repo, 'commit', '-m', 'commit inicial']);
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

/** Nenhum resíduo do helper de credenciais (o único lugar onde o token tocou o disco). */
async function expectNoHelperLeftovers(): Promise<void> {
  const leftovers = (await readdir(tmpRoot)).filter((p) => p.startsWith('serena-push-'));
  expect(leftovers).toEqual([]);
}

const TOKEN = 'github_pat_TesteTokenSeguro123';

describe('pushToRemote', () => {
  it('empurra a branch, verifica o SHA remoto e não deixa resíduo do helper', async () => {
    const result = await pushToRemote({
      repoPath: repo,
      remoteUrl: origin,
      branch: 'main',
      token: TOKEN,
      allowLocalRemote: true,
      tmpRoot,
    });

    const local = (await exec('git', ['-C', repo, 'rev-parse', 'HEAD'])).stdout.trim();
    expect(result.localSha).toBe(local);
    expect(result.remoteSha).toBe(local);

    // A branch existe mesmo no remoto.
    const refs = (await exec('git', ['ls-remote', origin, 'refs/heads/main'])).stdout;
    expect(refs).toContain(local);

    await expectNoHelperLeftovers();
  });

  it('não grava remote no .git/config do checkout', async () => {
    const config = (await exec('git', ['-C', repo, 'config', '--local', '--list'])).stdout;
    expect(config).not.toContain('origin');
    expect(config).not.toContain('github.com');
  });

  it('rejeita token com caracteres fora do charset (anti-escape do helper)', async () => {
    await expect(
      pushToRemote({
        repoPath: repo,
        remoteUrl: origin,
        branch: 'main',
        token: "abc'def1234",
        allowLocalRemote: true,
        tmpRoot,
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_BAD_TOKEN' });
    await expectNoHelperLeftovers();
  });

  it('rejeita URL com credenciais embutidas e URL que não é github.com', async () => {
    for (const bad of [
      'https://user:pass@github.com/usuario/repo',
      'https://evil.example.com/usuario/repo',
      'git@github.com:usuario/repo.git',
      'https://github.com/usuario/repo;rm -rf /',
    ]) {
      await expect(
        pushToRemote({ repoPath: repo, remoteUrl: bad, branch: 'main', token: TOKEN, tmpRoot }),
      ).rejects.toMatchObject({ code: 'SANDBOX_BAD_REMOTE' });
    }
  });

  it('rejeita branch que parece opção do git (injeção de argumento)', async () => {
    await expect(
      pushToRemote({
        repoPath: repo,
        remoteUrl: origin,
        branch: '--exec=comando',
        token: TOKEN,
        allowLocalRemote: true,
        tmpRoot,
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_BAD_BRANCH' });
  });

  it('remoto inexistente vira erro SANDBOX_PUSH_FAILED com helper limpo no finally', async () => {
    await expect(
      pushToRemote({
        repoPath: repo,
        remoteUrl: path.join(work, 'nao-existe.git'),
        branch: 'main',
        token: TOKEN,
        allowLocalRemote: true,
        tmpRoot,
      }),
    ).rejects.toMatchObject({ code: 'SANDBOX_PUSH_FAILED' });
    await expectNoHelperLeftovers();
  });
});

describe('sanitizeGitOutput', () => {
  it('remove todas as ocorrências do segredo e preserva o resto', () => {
    const out = sanitizeGitOutput(
      `fatal: Authentication failed for https://github.com/x/y\npassword=${TOKEN}\ntoken ${TOKEN} negado`,
      [TOKEN],
    );
    expect(out).not.toContain(TOKEN);
    expect(out.split('***').length - 1).toBe(2);
    expect(out).toContain('Authentication failed');
  });

  it('trunca saídas gigantes', () => {
    expect(sanitizeGitOutput('x'.repeat(10_000), [TOKEN]).length).toBe(2000);
  });
});
