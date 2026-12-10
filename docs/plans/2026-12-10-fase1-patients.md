# Plano F1.5 — módulo `patients` (M03)

> Data: 2026-12-10 · Origem: kanban §3 de `docs/PROJECT.md` · Fonte funcional: M03 (§6), spec §3, §3.6 (D-09), §8.2, §13.1
> Estado: **executado neste ciclo** · Dependências: F1.4 concluída (`professionals` é o tenant)

## 1. Objetivo

Cadastro e situação dos pacientes — **somente dados administrativos** (sem dados clínicos).
Fecha o "Pronto quando" do M03: psicóloga cadastra/edita/desativa; paciente edita apenas os
próprios dados; teste de vazamento entre tenants verde.

## 2. Decisões

| #         | Decisão                                                                                                                                                     | Justificativa                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| D-F1.5-1  | Tabela `patients.patients` com `professional_id` FK + `UNIQUE (professional_id, lower(email))`                                                              | Invariante do M03 / §8.2; D-09: `User` global, `Patient` por profissional                                                              |
| D-F1.5-2  | `user_id` NULLABLE (FK identity.users)                                                                                                                      | A psicóloga pode cadastrar paciente **sem conta**; o autocadastro posterior adota a linha (claim)                                      |
| D-F1.5-3  | CPF: `cpf_enc bytea` (AES-256-GCM, chave `FIELD_ENC_KEY` de config) + `cpf_blind text` (HMAC-SHA256 dos dígitos, chave derivada com separação de domínio)   | §13.1: cifra por campo **com índice cego** para busca; o CPF completo NUNCA sai da API — consultas devolvem máscara (`***.***.###-##`) |
| D-F1.5-4  | `FIELD_ENC_KEY` nova config obrigatória (base64 32 bytes)                                                                                                   | Chave dedicada ≠ `TOTP_ENC_KEY`: rotação e comprometimento independentes                                                               |
| D-F1.5-5  | Autocadastro (ator PATIENT) liga ao **único profissional ATIVO** (MVP); >1 ativo → 409 `AMBIGUOUS_PROFESSIONAL`                                             | O autocadastro precisa de tenant; no MVP existe 1 — a condição multi-profissional falha explícita (fail-fast)                          |
| D-F1.5-6  | Autocadastro com e-mail já cadastrado no tenant e `user_id NULL` → **adopta a linha** (claim: preenche `user_id`) em vez de 409                             | Fluxo real de consultório: a psicóloga cadastra offline, o paciente depois cria conta; preserva a invariante de duplicidade            |
| D-F1.5-7  | Superfície anti-IDOR: `GET/PATCH /v1/patients/:id` só para dono (user_id = actor) ou PROFESSIONAL do tenant; paciente estranho → 404 neutro                 | M03 "paciente A não lê paciente B"; 404 não revela existência                                                                          |
| D-F1.5-8  | Desativação/reativação só PROFESSIONAL (dono do tenant); sem DELETE físico                                                                                  | Invariante "nunca excluir fisicamente"                                                                                                 |
| D-F1.5-9  | Eventos sem PII: `PatientRegistered.v1 {patientId, professionalId, hasUser}`; `PatientDeactivated.v1` / `PatientReactivated.v1` {patientId, professionalId} | §14/observabilidade: sem PII desnecessária no outbox                                                                                   |
| D-F1.5-10 | `ProfessionalsModule` passa a `@Global` (precedente `IdentityModule` D-F1.4-13)                                                                             | `patients` (e depois `catalog`) consomem `assertProfessionalActive`/repositório no próprio contexto DI                                 |
| D-F1.5-11 | `ProfessionalRepository.listActiveIds()` novo                                                                                                               | D-F1.5-5 precisa detectar a ambiguidade                                                                                                |
| D-F1.5-12 | `InvitePatient` fica para quando houver template de convite em `notifications` (F1.7/OS da fase 2)                                                          | Fora do mínimo do "Pronto quando"; registrado como dívida                                                                              |

## 3. Migração `0010_patients_init.sql`

Schema `patients`; tabela com FKs, `UNIQUE (professional_id, lower(email))`, `status CHECK`,
`version`, timestamps; índice `(professional_id, lower(email))` implícito no unique; índice
de busca por nome (`professional_id, lower(full_name)`) para `searchPatients`.

## 4. Módulo `patients`

- `domain/patient.ts` — entidade + validações (nome 2–120, e-mail normalizado, telefone E.164
  relaxado `+?[\d\s\-()]{8,20}`, CPF 11 dígitos com validação de dígitos verificadores).
- `application/ports.ts` — `PatientRepository`, porta `FieldCipher` (encrypt/decrypt/blindIndex).
- `application/register-patient.ts` — psicóloga cadastra (user null) OU autocadastro (claim D-F1.5-6);
  valida tenant ativo via `assertProfessionalActive`; evento `PatientRegistered.v1`.
- `application/get-patient.ts` — `getPatient` + `assertPatientActive`.
- `application/search-patients.ts` — filtro por nome/e-mail (cursor simples `limit/offset` no MVP).
- `application/update-patient.ts` — edição (dono ou profissional); nascimento/telefone/CPF opcionais.
- `application/deactivate-patient.ts` / `reactivate-patient.ts` — transições com eventos.
- `infrastructure/field-cipher.ts` — AES-256-GCM + HMAC-SHA256 (mesma técnica do `AesGcmTotpSecretBox`).
- `infrastructure/pg-patients-repository.ts`.
- `interface/` — `GET/POST /v1/patients`, `GET/PATCH /v1/patients/:id`,
  `POST /v1/patients/:id/deactivate`, `POST /v1/patients/:id/reactivate`, `GET /v1/patients/me`.

## 5. Testes

Unit: CPF válido/inválido (dígitos verificadores), máscara, telefone, FieldCipher (round-trip,
tamper → falha, blind index estável). Integração: psicóloga cadastra (201 + evento), duplicidade
409, mesmo e-mail em outro tenant OK, autocadastro cria com tenant único, claim de patient
offline, vazamento (A→B 404), desativação preserva histórico + reativação, CPF nunca em claro
(banco `bytea` + API mascarada), autorização 401/403.

## 6. Pronto quando

- [x] Psicóloga cadastra/edita/desativa via API.
- [x] Paciente edita apenas os próprios dados (e não vê os alheios).
- [x] Testes de duplicidade e vazamento verdes; CPF cifrado com índice cego.
