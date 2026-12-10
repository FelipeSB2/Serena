-- Remoção do walking-skeleton (F1.1 — docs/plans/2026-12-10-fase1-identity.md):
-- o primeiro fluxo real de e-mail (recuperação de senha, identity + notifications)
-- substituiu a sonda temporária da Fase 0.
-- Base nova (do zero): o schema `skeleton` nunca chega a existir — o IF EXISTS torna isto no-op.
-- Base existente (Fase 0): a migração 0003 (aplicada e registrada no histórico) criou o schema;
-- o arquivo foi removido junto com o módulo, e AQUI o schema é descartado de fato.
DROP SCHEMA IF EXISTS skeleton CASCADE;
