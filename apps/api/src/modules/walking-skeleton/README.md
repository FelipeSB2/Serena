# walking-skeleton (TEMPORÁRIO)

**Responsabilidade:** provar a arquitetura ponta a ponta (critério de saída da Fase 0):
endpoint → módulo → DB → outbox → job → e-mail de teste.
**Spec:** n/a (infraestrutura). **Plano:** Fase 0.
**Contrato público:** `CreateProbe`, `OnProbeCreated`.
**Eventos:** publica ➜ `SkeletonProbeCreated.v1` · consome ⬅ —
**Depende de:** `shared-kernel`, `notifications`.
**Tabelas (schema `skeleton`):** `probes`.
**Remoção:** apagar este módulo (código, migração via nova migração `DROP SCHEMA skeleton`, rota e registro no `app.module.ts`)
quando `identity` + `notifications` tiverem o primeiro fluxo real (recuperação de senha, Fase 1).
