import { expect, test } from '@playwright/test';

/**
 * F5.3 — preferências de notificação no /app (D-12): o paciente desativa os
 * lembretes no perfil e a preferência PERSISTE (o GET volta a refletir o PATCH).
 * O efeito sobre a fila de lembretes (sem lembrete quando desligado, transacionais
 * intactas) é coberto nos testes de integração da API — aqui é a jornada da UI.
 *
 * O toggle é otimista e o servidor confirma na sequência: por isso o teste
 * espera a RESPOSTA do PATCH (determinístico) em vez de sondar o estado do DOM.
 */

const PATIENT = {
  name: 'Bruno Preferências',
  email: 'bruno.preferencias@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('preferências de notificação (F5.3)', () => {
  test.beforeEach(async ({ request }) => {
    // Paciente único do teste (idempotente entre retentativas).
    await request
      .post('/v1/auth/register', {
        data: { name: PATIENT.name, email: PATIENT.email, password: PATIENT.password },
      })
      .catch(() => undefined);
  });

  test('paciente desativa lembretes no perfil e a preferência persiste', async ({ page }) => {
    test.setTimeout(90_000);

    // --- 1. Entra e completa o cadastro clínico (se ainda não existir).
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible();

    await page.goto('/app/completar-cadastro');
    const phone = page.getByLabel('Telefone (opcional)');
    try {
      // Sem perfil: o formulário aparece (após o "Verificando cadastro…").
      await phone.waitFor({ state: 'visible', timeout: 5_000 });
      await phone.fill('(11) 97654-3210');
      await page.getByText('Li e aceito os Termos de Uso').click();
      await page.getByRole('button', { name: 'Concluir cadastro' }).click();
      await expect(page.getByRole('heading', { name: /^Olá, Bruno!/ })).toBeVisible({
        timeout: 15_000,
      });
    } catch {
      // Perfil já existe: a tela redireciona sozinha para o início.
    }

    // --- 2. Perfil: cartão de Notificações com lembretes LIGADOS (default).
    await page.goto('/app/perfil');
    const toggle = page.getByLabel('Lembretes de sessão');
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeChecked();

    // --- 3. Desativa: PATCH confirmado pelo servidor, sem erro na tela.
    const [patchOff] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes('/v1/notifications/preferences') && r.request().method() === 'PATCH',
      ),
      toggle.click(),
    ]);
    expect(patchOff.status()).toBe(200);
    expect((await patchOff.json()).preferences.remindersEnabled).toBe(false);
    await expect(page.getByText('Não foi possível salvar')).toHaveCount(0);

    // --- 4. Persistência: recarrega e o toggle continua desligado (GET real).
    await page.reload();
    const reloaded = page.getByLabel('Lembretes de sessão');
    await expect(reloaded).toBeVisible();
    await expect(reloaded).not.toBeChecked();

    // --- 5. Reativa e volta a persistir.
    const [patchOn] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes('/v1/notifications/preferences') && r.request().method() === 'PATCH',
      ),
      reloaded.click(),
    ]);
    expect(patchOn.status()).toBe(200);
    expect((await patchOn.json()).preferences.remindersEnabled).toBe(true);
    await page.reload();
    await expect(page.getByLabel('Lembretes de sessão')).toBeChecked();
  });
});
