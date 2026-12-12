import { expect, test } from '@playwright/test';

/**
 * F2.5 — fluxo de compra ponta a ponta (plano §5): o paciente pede um pacote no
 * /app (aceite dos termos), a psicóloga confirma o pagamento no /admin/pagamentos
 * e o paciente vê o saldo de sessões e o pedido ATIVO. A corrida de dupla
 * confirmação é coberta na API (race por UI não é determinístico).
 */

const PROFESSIONAL = {
  email: 'e2e-psicologa@serena.local',
  initialPassword: 'Inicial#E2e-2026',
  newPassword: 'NovaSenha#E2e-2026',
};

const PATIENT = {
  name: 'Ana Compradora',
  email: 'ana.compradora@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('fluxo de compra (F2.5)', () => {
  test.beforeEach(async ({ request }) => {
    // Normaliza o estado da senha da profissional: se a troca obrigatória ainda
    // não aconteceu (suite isolada), faz agora pela API — daí o login da UI é
    // sempre com a senha nova, em qualquer ordem de execução.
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

    // Paciente único do teste (idempotente entre retentativas).
    await request
      .post('/v1/auth/register', {
        data: { name: PATIENT.name, email: PATIENT.email, password: PATIENT.password },
      })
      .catch(() => undefined);
  });

  test('paciente pede pacote → psicóloga confirma → saldo e pedido ativos', async ({ page }) => {
    test.setTimeout(120_000);

    // --- 1. Paciente entra e completa o cadastro clínico (perfil no tenant —
    //        sem perfil não há compra; a tela redireciona sozinha se já existe).
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Ana!/ })).toBeVisible();

    await page.goto('/app/completar-cadastro');
    const phone = page.getByLabel('Telefone (opcional)');
    try {
      // Sem perfil: o formulário aparece (após o "Verificando cadastro…").
      await phone.waitFor({ state: 'visible', timeout: 5_000 });
      await phone.fill('(11) 97654-3210');
      await page.getByText('Li e aceito os Termos de Uso').click();
      await page.getByRole('button', { name: 'Concluir cadastro' }).click();
    } catch {
      // Perfil já existe: a tela redireciona sozinha para o início.
    }
    await expect(page.getByRole('heading', { name: /^Olá, Ana!/ })).toBeVisible();

    // --- 2. Catálogo: saldo zero + pedido do Essencial com aceite dos termos.
    await page.getByRole('link', { name: 'Pacotes' }).click();
    await expect(page.getByRole('heading', { name: 'Meus pacotes' })).toBeVisible();

    const balance = page.getByLabel('Saldo de sessões');
    await expect(balance).toBeVisible();
    await expect(balance.getByText('0')).toBeVisible();

    // Aceite explícito dos termos do Essencial (checkbox do card com preço único).
    const acceptEssencial = page.getByRole('checkbox', {
      name: /4 sessões de 50 min por R\$ 800,00/,
    });
    // O botão de pedir começa desabilitado sem o aceite explícito dos termos.
    const orderButtons = page.getByRole('button', { name: 'Pedir este pacote' });
    await expect(orderButtons.first()).toBeDisabled();
    await acceptEssencial.check();
    const orderButton = page
      .locator('button', {
        hasText: 'Pedir este pacote',
      })
      .and(page.locator(':enabled'));
    await orderButton.click();

    // Confirmação do pedido com as instruções de pagamento (provider manual).
    await expect(page.getByText(/Pedido criado — Essencial!/)).toBeVisible();
    await expect(page.getByText(/Pagamento combinado com a psicóloga/)).toBeVisible();
    await expect(page.getByText('Aguardando pagamento')).toBeVisible();

    // --- 3. Psicóloga vê o pagamento PENDENTE e confirma.
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/admin\/agenda$/);

    await page.getByRole('link', { name: 'Pagamentos' }).click();
    await expect(page.getByRole('heading', { name: 'Pagamentos' })).toBeVisible();
    await expect(page.getByText('Ana Compradora')).toBeVisible();
    await expect(page.getByText('R$ 800,00').first()).toBeVisible();

    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Pagamento confirmado')).toBeVisible();
    await expect(page.getByText('Estornar').first()).toBeVisible();

    // --- 4. Paciente vê o saldo de 4 sessões e o pedido ATIVO (ativação via outbox).
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('link', { name: 'Pacotes' }).click();

    // O dispatcher do outbox ativa a compra em ~1s; recarregar traz o dado fresco
    // (a tela não faz polling — usuário real volta à tela ou recarrega).
    await expect
      .poll(
        async () => {
          await page.reload();
          const text = await page.getByLabel('Saldo de sessões').innerText();
          return /\b4\b/.test(text) ? 1 : 0;
        },
        {
          timeout: 30_000,
        },
      )
      .toBeGreaterThan(0);
    await expect(page.getByText('Ativo', { exact: true })).toBeVisible();
  });
});
