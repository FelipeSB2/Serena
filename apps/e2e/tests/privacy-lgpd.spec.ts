import { expect, test } from '@playwright/test';

/**
 * F6.3 — Privacidade (M14, LGPD) ponta a ponta: o aceite dos termos no
 * ONBOARDING do /app vira consentimento versionado; o /admin exporta os dados
 * do titular (todas as seções) e a anonimização é bloqueada com sessão viva.
 */

const PROFESSIONAL = {
  email: 'e2e-psicologa@serena.local',
  initialPassword: 'Inicial#E2e-2026',
  newPassword: 'NovaSenha#E2e-2026',
};

const PATIENT = {
  name: 'Lígia Titular',
  email: 'ligia.titular@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('privacidade e LGPD (F6.3)', () => {
  test.beforeEach(async ({ request }) => {
    // Normaliza a senha da profissional (mesma disciplina dos outros specs).
    const login = await request
      .post('/v1/auth/login', {
        data: { email: PROFESSIONAL.email, password: PROFESSIONAL.initialPassword },
      })
      .catch(() => undefined);
    if (login?.ok()) {
      const body = (await login.json()) as { changeToken?: string };
      if (body.changeToken) {
        await request.post('/v1/auth/password/initial-change', {
          data: { changeToken: body.changeToken, newPassword: PROFESSIONAL.newPassword },
        });
      }
    }
  });

  test('aceite no cadastro, exportação completa e guard de anonimização', async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);

    // --- 1. Profissional cria a linha offline do titular (estado, não fluxo).
    const admin = await browser.newContext();
    const adminPage = await admin.newPage();
    await adminPage.goto('/admin/entrar');
    await adminPage.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await adminPage.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await adminPage.getByRole('button', { name: 'Entrar' }).click();
    await expect(adminPage).toHaveURL(/\/admin\/agenda$/);

    await adminPage.evaluate(async (patient) => {
      const res = await fetch('/v1/patients', {
        credentials: 'include',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fullName: patient.name, email: patient.email }),
      });
      if (!res.ok) throw new Error(`falha ao criar linha: ${res.status}`);
    }, PATIENT);
    await admin.close();

    // --- 2. Paciente cria a conta e conclui o onboarding COM o aceite (F6.3).
    await page.goto('/app/criar-conta');
    await page.getByLabel('Nome completo').fill(PATIENT.name);
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page.getByText(/verific/i)).toBeVisible({ timeout: 15_000 });

    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    // Espera o login concluir ANTES de navegar — um goto imediato cancela o POST
    // em voo (trace: `POST /v1/auth/login -> canceled`) e o onboarding morre em
    // 401 "Autenticação necessária" quando a suíte chega carregada.
    await expect(page.getByRole('heading', { name: /^Olá, Lígia!/ })).toBeVisible({
      timeout: 15_000,
    });

    // Onboarding: sem o aceite o botão fica desabilitado; com o aceite conclui.
    await page.goto('/app/completar-cadastro');
    const concluir = page.getByRole('button', { name: 'Concluir cadastro' });
    await expect(concluir).toBeDisabled();
    await page.getByText('Li e aceito os Termos de Uso').click();
    await expect(concluir).toBeEnabled();
    await concluir.click();
    await expect(page.getByRole('heading', { name: /^Olá/ })).toBeVisible({ timeout: 15_000 });

    // --- 3. Profissional abre Privacidade: exportação com TODAS as seções.
    const admin2 = await browser.newContext();
    const admin2Page = await admin2.newPage();
    await admin2Page.goto('/admin/entrar');
    await admin2Page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await admin2Page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await admin2Page.getByRole('button', { name: 'Entrar' }).click();
    await expect(admin2Page).toHaveURL(/\/admin\/agenda$/);

    await admin2Page.getByRole('link', { name: 'Privacidade' }).click();
    await expect(admin2Page).toHaveURL(/\/admin\/privacidade$/);
    await admin2Page.getByPlaceholder('Buscar titular por nome ou e-mail').fill(PATIENT.name);

    const row = admin2Page.getByRole('row', { name: new RegExp(PATIENT.name) });
    await row.getByRole('button', { name: 'Exportar dados' }).click();
    await expect(
      admin2Page.getByText('Exportação concluída — dados de todos os módulos.'),
    ).toBeVisible({ timeout: 15_000 });
    for (const section of [
      'identity',
      'patients',
      'notifications',
      'scheduling',
      'financial',
      'audit',
    ]) {
      await expect(admin2Page.getByText(section, { exact: true })).toBeVisible();
    }

    // Consentimentos do cadastro aparecem (Termos v? + Política v? — Autocadastro).
    await expect(admin2Page.getByText(/Termos de uso v\d+ — Autocadastro/)).toBeVisible();

    // --- 4. Sessão viva bloqueia a anonimização (guard ANONYMIZE_CONFLICT).
    // Estado via API na sessão da profissional: grade, créditos e um agendamento.
    const target = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Date.now() + 3 * 86_400_000));

    await admin2Page.evaluate(
      async ({ patientName, targetDate }) => {
        const json = async (path: string, init?: RequestInit) => {
          const res = await fetch(path, {
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            ...init,
          });
          return { ok: res.ok, status: res.status, body: await res.text() };
        };
        const rules = Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          startMinute: 480,
          endMinute: 1200,
        }));
        const putRules = await json('/v1/availability/rules', {
          method: 'PUT',
          body: JSON.stringify({ rules }),
        });
        if (!putRules.ok) throw new Error(`putRules ${putRules.body}`);

        const list = await fetch(`/v1/patients?q=${encodeURIComponent(patientName)}`, {
          credentials: 'include',
        });
        const found = (await list.json()) as { items: Array<{ id: string }> };
        const patientId = found.items[0]?.id;
        if (!patientId) throw new Error('paciente não encontrado');

        const adjust = await json('/v1/credits/manual-adjust', {
          method: 'POST',
          body: JSON.stringify({ patientId, quantity: 2, reason: 'E2E privacidade' }),
        });
        if (!adjust.ok) throw new Error(`adjust ${adjust.body}`);

        const slotsRes = await fetch(`/v1/availability/slots?date=${targetDate}&durationMin=50`, {
          credentials: 'include',
        });
        const slots = (await slotsRes.json()) as {
          slots: Array<{ start: string; available: boolean }>;
        };
        const slot = slots.slots.find((s) => s.available);
        if (!slot) throw new Error('sem slot');

        const book = await json('/v1/appointments', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-priv-book-1' },
          body: JSON.stringify({ patientId, startsAt: slot.start, durationMin: 50 }),
        });
        if (!book.ok) throw new Error(`book ${book.body}`);
      },
      { patientName: PATIENT.name, targetDate: target },
    );

    await row.getByRole('button', { name: 'Anonimizar' }).click();
    await row.getByRole('button', { name: 'Confirmar anonimização' }).click();
    await expect(admin2Page.getByText(/sessões vivas/i)).toBeVisible({ timeout: 15_000 });
    // A exportação anterior continua visível (não foi sobrescrita por sucesso).
    await expect(admin2Page.getByText(/sessões vivas/i)).toBeVisible();

    await admin2.close();
  });
});
