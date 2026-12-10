# F1.2 — Verificação de e-mail no cadastro (D-10)

> **Status:** concluída · **Data:** 2026-12-10 (sessão 3, parte 3) · **Módulo:** `identity` (M01) + `notifications`
> **Decisão-fonte:** D-10 (plano §18) — "Incluir verificação de e-mail e 2FA (TOTP) para a profissional (custo baixo, ganho alto em segurança)". Este plano cobre a verificação de e-mail; a F1.3 (TOTP) é plano próprio.
> **Padrão seguido:** ADR-0005 (tokens opacos com hash no banco, respostas neutras, outbox→handler em `notifications`).

## 1. Escopo

1. Envio automático do e-mail de verificação **no cadastro** (`POST /v1/auth/register`), na mesma transação do outbox.
2. `POST /v1/auth/email/verify` — consome o token e marca `identity.users.email_verified_at` (coluna já prevista na migração `0004`).
3. `POST /v1/auth/email/verify/resend` — reenvio neutro com cooldown por conta (espelha `password/forgot`).
4. `GET /v1/auth/me` passa a expor `emailVerifiedAt` (ISO string ou `null`) — o front usa para banners de pendência.
5. Notificação `identity.email-verification` (neutra, com link) via handler `OnEmailVerificationRequested` em `notifications`.
6. Configuração: `EMAIL_VERIFICATION_TTL_MIN` (default 1440 = 24 h) e `EMAIL_VERIFICATION_RESEND_COOLDOWN_SEC` (default 120).

## 2. Contrato

### Migração `0006_email_verification.sql`

```sql
CREATE TABLE identity.email_verification_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES identity.users(id),
  token_hash  text        NOT NULL UNIQUE,   -- sha256 (hex); o bruto só existe no e-mail
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,                   -- uso único
  created_at  timestamptz NOT NULL
);
CREATE INDEX evt_by_user_open ON identity.email_verification_tokens (user_id) WHERE used_at IS NULL;
```

Espelha `password_reset_tokens` (0004). Nada de colunas novas em `users` — `email_verified_at` já existe.

### Endpoints

| Endpoint                            | Corpo              | Sucesso                                             | Erros                                                           |
| ----------------------------------- | ------------------ | --------------------------------------------------- | --------------------------------------------------------------- |
| `POST /v1/auth/email/verify`        | `{token}` (20–200) | `204`                                               | `401 EMAIL_VERIFY_TOKEN_INVALID` / `EMAIL_VERIFY_TOKEN_EXPIRED` |
| `POST /v1/auth/email/verify/resend` | `{email}`          | `202 {status:'ok'}` **sempre neutro**               | `422` (validação de forma)                                      |
| `GET /v1/auth/me`                   | —                  | `user.emailVerifiedAt: string \| null` (novo campo) | —                                                               |

### Evento e notificação

- `EmailVerificationRequested.v1` — payload `{userId, verificationToken}` (mesmo regime do reset: token no payload é necessário para o e-mail; risco P-05 análogo, mitigado por TTL + uso único + hash; registrado no ADR-0005).
- Handler `notifications.email-verification-email` (`OnEmailVerificationRequested`), link `${APP_BASE_URL}/verificar-email?token=...`, `dedupe_key = email-verification:<userId>:<hash12>`.

## 3. Decisões

| #        | Decisão                                                                                | Motivo                                                                                                                                                                                               |
| -------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-F1.2-1 | Token idêntico ao de reset: 32 bytes opacos, SHA-256 no banco, **uso único**, TTL 24 h | Reuso do padrão validado (ADR-0005 §6); 24 h é janela confortável para o primeiro acesso sem estender o risco                                                                                        |
| D-F1.2-2 | Envio **automático no register**, na mesma transação                                   | Atomicidade do outbox: conta criada ⇒ e-mail garantido; falha do envio não perde o pedido (reenvio existe)                                                                                           |
| D-F1.2-3 | Reenvio **aberto por e-mail, resposta neutra**, cooldown 2 min por conta               | Espelha `password/forgot`; quem perdeu o e-mail pode nem ter sessão; enumeração de e-mails não é novo risco (o cadastro já revela existência por 409)                                                |
| D-F1.2-4 | Verificação **não bloqueia login** no MVP                                              | Usuário que perdeu o e-mail não fica trancado fora; `emailVerifiedAt` exposto para o front cobrar pendência; exigência efetiva (ex.: agendar) pode vir em F1.6/F3 como critério de negócio explícito |
| D-F1.2-5 | Já verificado + reenvio ⇒ no-op silencioso (202 neutro)                                | Nada a fazer; resposta neutra mantida                                                                                                                                                                |
| D-F1.2-6 | Token expirado distingue código de erro do inválido                                    | Mesma racional do reset: quem tem link legítimo merece saber por que falhou                                                                                                                          |

## 4. Segurança (análise)

- **Hash at-rest**: o banco nunca vê o token bruto; apenas o e-mail o carrega.
- **Uso único + expiração**: consumo atômico via `UPDATE ... WHERE used_at IS NULL RETURNING` (mesma técnica do reset).
- **Neutra do reenvio**: inexistente/verificado/cooldown ⇒ mesmo 202, sem token novo, sem e-mail — evita oracle e e-mail bombing.
- **Conteúdo neutro do e-mail** (spec §12): sem dados clínicos; assunto e corpo não revelam nada além do propósito.
- **Sem PII no evento**: payload só `{userId, verificationToken}` (userId é UUID v7).

## 5. Testes (integração, PG real — `src/__tests__/email-verification.int.test.ts`)

1. Cadastro dispara e-mail neutro de verificação (link com token; sem e-mail no corpo).
2. Verificação válida ⇒ 204 e `/me` com `emailVerifiedAt` preenchido.
3. Token de uso único (2º uso ⇒ `EMAIL_VERIFY_TOKEN_INVALID`).
4. Token expirado ⇒ `EMAIL_VERIFY_TOKEN_EXPIRED` (expiração forçada no banco).
5. Reenvio p/ e-mail inexistente ⇒ 202 neutro, zero tokens/notificações.
6. Cooldown: reenvio imediato pós-cadastro ⇒ 202, sem novo token/e-mail.
7. Cooldown vencido (created_at retroagido no banco) ⇒ novo token + novo e-mail.
8. Reenvio p/ conta já verificada ⇒ 202, sem novo token/e-mail.
9. Evento `EmailVerificationRequested.v1` sem PII no payload.

## 6. Achados da implementação

- `Register` passou a publicar os dois eventos numa única chamada (`UserRegistered.v1` + `EmailVerificationRequested.v1`) e ganhou o TTL de verificação como dependência — assinatura posicional alterada; únicos consumidores eram o wiring do módulo e nenhum teste direto (cobertura é via HTTP).
- O cooldown do reenvio consulta o token **aberto** mais recente (`used_at IS NULL AND expires_at > now()`); conta já verificada não consulta cooldown — sai antes, no-op direto.

## 7. Validação

- Pipeline completo verde (format/lint/typecheck/arch/test/build) com os novos testes.
- Smoke HTTP real na porta 3000: register → e-mail de verificação no log (console channel, token mascarado não é aplicável — o token vai no link por design) → verify 204 → `/me` com `emailVerifiedAt`.
