/**
 * Servimento das SPAs no sandbox (plano F1.7, decisão D-W-3): o painel de preview expõe
 * apenas a porta 3000, onde corre ESTA API — portanto ela publica os `dist` de
 * `web-patient` (em /app) e `web-admin` (em /admin), com fallback de SPA para rotas
 * internas (history API). No deploy canônico (docker-compose) as SPAs seguem como apps
 * independentes; se os `dist` não existirem, este middleware simplesmente não faz nada.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';

interface SpaMount {
  /** Prefixo público (sem barra final). */
  prefix: '/app' | '/admin';
  /** Diretório do workspace com o `dist` (vite build). */
  appDir: 'web-patient' | 'web-admin';
}

const MOUNTS: SpaMount[] = [
  { prefix: '/app', appDir: 'web-patient' },
  { prefix: '/admin', appDir: 'web-admin' },
];

function resolveDist(appDir: SpaMount['appDir']): string | null {
  const candidates = [
    // Rodando a partir de apps/api (tsx dev, e2e, container monorepo).
    path.resolve(process.cwd(), '..', appDir, 'dist'),
    // Dists empacotados junto da API (layout de deploy enxuto).
    path.resolve(process.cwd(), 'public', appDir),
  ];
  return candidates.find((dir) => existsSync(path.join(dir, 'index.html'))) ?? null;
}

/** Registra estáticos + fallback SPA. Idempotente e degradável (sem dist ⇒ no-op). */
export function registerSpaApps(app: INestApplication): void {
  for (const { prefix, appDir } of MOUNTS) {
    const dist = resolveDist(appDir);
    if (!dist) continue;

    app.use(prefix, express.static(dist, { index: 'index.html', fallthrough: true }));

    // History API: qualquer GET "de página" sob o prefixo recebe o index.html da SPA.
    app.use((req: Request, res: Response, next: NextFunction) => {
      const wantsHtml = req.method === 'GET' && !path.extname(req.path);
      if (wantsHtml && (req.path === prefix || req.path.startsWith(`${prefix}/`))) {
        res.sendFile(path.join(dist, 'index.html'));
        return;
      }
      next();
    });
  }
}
