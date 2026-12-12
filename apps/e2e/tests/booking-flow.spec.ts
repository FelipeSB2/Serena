import { expect, test } from '@playwright/test';

/**
 * F3.4 — fluxo de agendamento ponta a ponta (plano §1 F3.4): o paciente
 * escolhe dia/horário na grade REAL no /app (créditos concedidos pela
 * psicóloga via API), confirma e vê o agendamento; a psicóloga opera o
 * atendimento no /admin/agenda (registro de sessão realizada). A corrida de
 * concorrência e as bordas da política são cobertas na API (scheduling.int).
 */

const PROFESSIONAL = {
  email: 'e2e-psicologa@serena.local',
  initialPassword: 'Inicial#E2e-2026',
  newPassword: 'NovaSenha#E2e-2026',
};

const PATIENT = {
  name: 'Bruno Agendador',
  email: 'bruno.agendador@serena.local',
  password: 'SenhaForte#2026',
};

const MONTH_LABELS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

test.describe('fluxo de agendamento (F3.4)', () => {
  test.beforeEach(async ({ request }) => {
    // Normaliza a senha da profissional (mesma disciplina do purchase-flow).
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

    await request
      .post('/v1/auth/register', {
        data: { name: PATIENT.name, email: PATIENT.email, password: PATIENT.password },
      })
      .catch(() => undefined);
  });

  test('paciente agenda na grade real → psicóloga registra a sessão realizada', async ({
    page,
  }) => {
    test.setTimeout(150_000);

    // --- 1. Paciente entra e completa o cadastro clínico (perfil no tenant).
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible();

    await page.goto('/app/completar-cadastro');
    const phone = page.getByLabel('Telefone (opcional)');
    try {
      await phone.waitFor({ state: 'visible', timeout: 5_000 });
      await phone.fill('(11) 97654-3210');
      await page.getByText('Li e aceito os Termos de Uso').click();
      await page.getByRole('button', { name: 'Concluir cadastro' }).click();
    } catch {
      // Perfil já existe: redireciona sozinho.
    }
    await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible();

    // --- 2. Preparo pela API (estado, não fluxo sob teste): grade da
    //        profissional + créditos para o paciente. NOTA: os cookies de
    //        sessão são Secure (fix do preview embutido) e NEM o `request`
    //        fixture NEM `page.request` os enviam sobre HTTP — o setup roda
    //        via `page.evaluate` (fetch do PRÓPRIO browser, que envia cookies
    //        Secure em 127.0.0.1). A profissional entra pela UI primeiro.
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/admin\/agenda$/);

    const rules = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      startMinute: 480,
      endMinute: 1200,
    }));
    const putRules = (await page.evaluate(async (payload) => {
      const res = await fetch('/v1/availability/rules', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ rules: payload }),
      });
      return { ok: res.ok, status: res.status, body: await res.text() };
    }, rules)) as { ok: boolean; status: number; body: string };
    expect(putRules.ok, putRules.body).toBeTruthy();

    const adjustResult = (await page.evaluate(async (q) => {
      const listRes = await fetch(`/v1/patients?q=${encodeURIComponent(q)}`, {
        credentials: 'include',
      });
      const list = (await listRes.json()) as { items: Array<{ id: string; fullName: string }> };
      const patient = list.items.find((p) => p.fullName === 'Bruno Agendador');
      if (!patient) return { ok: false, detail: 'paciente não encontrado' };
      const res = await fetch('/v1/credits/manual-adjust', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ patientId: patient.id, quantity: 2, reason: 'E2E agendamento' }),
      });
      return { ok: res.ok, status: res.status, body: await res.text() };
    }, 'Bruno')) as { ok: boolean; status: number; body: string; detail?: string };
    expect(adjustResult.ok, adjustResult.detail ?? adjustResult.body).toBeTruthy();

    // --- 3. Paciente agenda: escolhe D+3, primeiro horário livre da grade.
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible();
    await page.goto('/app/agendar');
    await expect(page.getByRole('heading', { name: 'Escolha um dia' })).toBeVisible();
    await expect(page.getByText('2 sessões disponíveis')).toBeVisible();

    const target = new Date(Date.now() + 3 * 86_400_000);
    const targetMonth = target.getMonth();
    if (targetMonth !== new Date().getMonth()) {
      await page.getByRole('button', { name: 'Próximo mês' }).click();
    }
    await page
      .getByRole('button', { name: `Dia ${target.getDate()} de ${MONTH_LABELS[targetMonth]}` })
      .click();

    const slotsSection = page.locator('section[aria-label="Horários disponíveis"]');
    await expect(slotsSection).toBeVisible();
    const firstSlot = slotsSection.getByRole('button').first();
    await firstSlot.click();
    await page.getByRole('button', { name: 'Confirmar agendamento' }).click();

    // Confirmação com o horário REAL do agendamento criado.
    await expect(page.getByRole('heading', { name: 'Agendamento realizado!' })).toBeVisible({
      timeout: 15_000,
    });

    // A home mostra o próximo atendimento (dados reais).
    await page.getByRole('link', { name: 'Voltar para o início' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible();
    await expect(page.getByText('50 min · Agendado').first()).toBeVisible();

    // --- 4. Psicóloga opera: /admin/agenda no dia do atendimento → Realizar.
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/admin\/agenda$/);

    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Próximo dia' }).click();
    }
    const apptButton = page.getByRole('button', { name: new RegExp(PATIENT.name) });
    await expect(apptButton).toBeVisible({ timeout: 10_000 });
    await apptButton.click();

    // Card de ações com o preview da política (cancelamento pela profissional devolve).
    await expect(page.getByText(/Cancelamento agora:/)).toBeVisible();
    await page.getByRole('button', { name: 'Realizar' }).click();

    // O agendamento muda para Realizado na timeline.
    await expect(page.getByText('Realizado').first()).toBeVisible({ timeout: 10_000 });

    // --- 5. Paciente vê o histórico com o atendimento Realizado.
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('link', { name: 'Histórico' }).first().click();
    await expect(page.getByRole('heading', { name: 'Meu histórico' })).toBeVisible();
    await expect(page.getByText('Realizado').first()).toBeVisible();
  });
});
