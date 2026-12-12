import { expect, test } from '@playwright/test';

/**
 * F4.1–F4.3 — Relatórios e Auditoria REAIS no /admin (fim da fixture demo):
 * indicadores de /v1/dashboard alimentados por um agendamento REAL criado pela
 * profissional; trilha de auditoria com as ações administrativas do setup;
 * exportação CSV validada no fio (content-type + BOM).
 */

const PROFESSIONAL = {
  email: 'e2e-psicologa@serena.local',
  initialPassword: 'Inicial#E2e-2026',
  newPassword: 'NovaSenha#E2e-2026',
};

const PATIENT = {
  name: 'Clara Relatorista',
  email: 'clara.relatorista@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('relatórios e auditoria (F4.3)', () => {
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

  test('indicadores reais, CSV no fio e trilha de auditoria íntegra', async ({ page }) => {
    test.setTimeout(120_000);

    // --- 1. Profissional entra (cookies Secure exigem o browser real).
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/admin\/agenda$/);

    // --- 2. Setup via API no browser (estado, não fluxo sob teste): grade,
    //        créditos, pacote e um agendamento REAL pela profissional.
    const dateInDays = (days: number) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(Date.now() + days * 86_400_000));

    const setup = (await page.evaluate(
      async ({ patientName, patientEmail, targetDate }) => {
        const json = async (path: string, init?: RequestInit) => {
          const res = await fetch(path, {
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            ...init,
          });
          return { ok: res.ok, status: res.status, body: await res.text() };
        };

        // Grade (audit: availability.rules.replaced)
        const rules = Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          startMinute: 480,
          endMinute: 1200,
        }));
        const putRules = await json('/v1/availability/rules', {
          method: 'PUT',
          body: JSON.stringify({ rules }),
        });
        if (!putRules.ok) return { ok: false, detail: 'putRules', body: putRules.body };

        // Linha do paciente no tenant (criada pela profissional; conta não é
        // necessária neste fluxo — o alvo são os indicadores e a trilha).
        const created = await json('/v1/patients', {
          method: 'POST',
          body: JSON.stringify({ fullName: patientName, email: patientEmail }),
        });
        if (!created.ok) return { ok: false, detail: 'patients', body: created.body };
        const createdBody = JSON.parse(created.body) as { patientId: string };
        const patient = { id: createdBody.patientId as string };

        // Cortesia (audit: credits.lot.adjusted)
        const adjust = await json('/v1/credits/manual-adjust', {
          method: 'POST',
          body: JSON.stringify({ patientId: patient.id, quantity: 2, reason: 'E2E relatórios' }),
        });
        if (!adjust.ok) return { ok: false, detail: 'adjust', body: adjust.body };

        // Pacote próprio (audit: catalog.template.created)
        const pkg = await json('/v1/packages', {
          method: 'POST',
          body: JSON.stringify({
            name: 'Roteiro E2E',
            sessions: 2,
            sessionDurationMin: 50,
            totalPriceCents: 15000,
            validityDays: 90,
          }),
        });
        if (!pkg.ok) return { ok: false, detail: 'package', body: pkg.body };

        // Slot livre D+3 e agendamento pela profissional (origin ADMIN)
        const slotsRes = await fetch(`/v1/availability/slots?date=${targetDate}&durationMin=50`, {
          credentials: 'include',
        });
        const slots = (await slotsRes.json()) as {
          slots: Array<{ start: string; available: boolean }>;
        };
        const slot = slots.slots.find((s) => s.available);
        if (!slot) return { ok: false, detail: 'sem slot livre' };
        const book = await json('/v1/appointments', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': `e2e-reports-${Date.now()}`,
          },
          body: JSON.stringify({
            startsAt: slot.start,
            durationMin: 50,
            patientId: patient.id,
          }),
        });
        if (!book.ok) return { ok: false, detail: 'book', body: book.body };
        return { ok: true };
      },
      { patientName: PATIENT.name, patientEmail: PATIENT.email, targetDate: dateInDays(3) },
    )) as { ok: boolean; detail?: string; body?: string };
    expect(setup.ok, `${setup.detail}: ${setup.body}`).toBeTruthy();

    // --- 3. Relatórios com dados REAIS.
    await page.goto('/admin/relatorios');
    await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
    await expect(page.getByText('Atendimentos (próximos 7 dias)')).toBeVisible();
    await expect(page.getByText('Pacientes ativos')).toBeVisible();
    await expect(page.getByText(/sessões$/).first()).toBeVisible(); // créditos na carteira
    await expect(page.getByText('Nenhuma sessão vencida em aberto')).toBeVisible();

    // Exportações: âncora com format=csv; validação no fio (content-type + BOM).
    const csvLink = page.getByRole('link', { name: 'CSV atendimentos' });
    await expect(csvLink).toHaveAttribute('href', /format=csv/);
    const csvProbe = (await page.evaluate(
      async (href) => {
        const res = await fetch(href, { credentials: 'include' });
        const bytes = new Uint8Array(await res.arrayBuffer());
        return {
          type: res.headers.get('content-type'),
          bom: bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf,
          head: new TextDecoder().decode(bytes.subarray(3, 60)),
        };
      },
      await csvLink.getAttribute('href'),
    )) as {
      type: string | null;
      bom: boolean;
      head: string;
    };
    expect(csvProbe.type).toContain('text/csv');
    expect(csvProbe.bom).toBe(true);
    expect(csvProbe.head).toContain('Paciente;');

    // --- 4. Auditoria: trila com as ações do setup e cadeia íntegra.
    await page.goto('/admin/auditoria');
    await expect(page.getByRole('heading', { name: 'Auditoria' })).toBeVisible();
    await expect(page.getByText(/Cadeia íntegra/)).toBeVisible();
    await expect(page.getByText('Grade de horários atualizada').first()).toBeVisible();
    await expect(page.getByText('Créditos ajustados (cortesia)').first()).toBeVisible();
    await expect(page.getByText('Pacote criado').first()).toBeVisible();
    await expect(page.getByText('Profissional').first()).toBeVisible();
    await expect(page.getByText('Motivo / detalhe')).toBeVisible();
  });
});
