# Contexto de build: raiz do monorepo (docker build -f apps/api/Dockerfile .)
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @psicomanager/api build \
 && pnpm --filter @psicomanager/api deploy --prod /out

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
# As migrações SQL vivem junto dos módulos e são aplicadas por `node dist/migrate.js` ANTES do código novo.
COPY --from=build /repo/apps/api/src/modules ./src/modules
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
