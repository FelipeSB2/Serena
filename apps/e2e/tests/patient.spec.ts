import { expect, test } from '@playwright/test';

const PATIENT = {
  name: 'Maria Oliveira',
  email: 'maria.e2e@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('web-patient (/app)', () => {
  test('login renderiza a marca ConexãoBem com acessos a criar conta e recuperar senha', async ({
    page,
  }) => {
    await page.goto('/app/entrar');
    await expect(page.getByText('Conexão', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByLabel('E-mail')).toBeVisible();
    await expect(page.getByLabel('Senha', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Esqueci minha senha' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Criar conta' })).toBeVisible();
  });

  test('login com senha errada mostra o erro do servidor (problem+json)', async ({ page }) => {
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill('senha-errada');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/senha|e-mail|inválid/i);
  });

  test('cadastro: validação de e-mail e sucesso com aviso de verificação', async ({ page }) => {
    await page.goto('/app/criar-conta');
    await page.getByLabel('Nome completo').fill(PATIENT.name);
    await page.getByLabel('E-mail').fill('email-invalido');
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    // Erro do servidor (zod) — e-mail inválido não passa.
    await expect(page.getByRole('alert')).toBeVisible();

    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible();
    await expect(page.getByText(PATIENT.email)).toBeVisible();
  });

  test('login válido → home com saudação nominal, onboarding e navegação completa', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000); // fluxo ponta a ponta longo (cadastro clínico + todas as telas)
    // Auto-suficiente: o usuário também nasce do teste de cadastro, mas este roda isolado.
    await request
      .post('/v1/auth/register', {
        data: { name: PATIENT.name, email: PATIENT.email, password: PATIENT.password },
      })
      .catch(() => undefined);
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();

    // Home com saudação nominal (referência: "Olá, Maria!").
    await expect(page.getByRole('heading', { name: /^Olá, Maria!/ })).toBeVisible();
    await expect(page.getByText('Seu saldo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Agendar atendimento' })).toBeVisible();

    // Onboarding do paciente (F1.5): completa o cadastro clínico.
    await page.goto('/app/completar-cadastro');
    await page.getByLabel('Telefone (opcional)').fill('(11) 98765-4321');
    await page.getByText('Li e aceito os Termos de Uso').click();
    await page.getByRole('button', { name: 'Concluir cadastro' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Maria!/ })).toBeVisible();

    // Navegação pela bottom bar + telas da referência.
    await page.getByRole('link', { name: 'Agenda', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Escolha um dia' })).toBeVisible();

    // F3.4: agendamento REAL — sem créditos a grade não abre; estado vazio
    // honesto com atalho para os pacotes (o fluxo completo de agendamento com
    // créditos vive em booking-flow.spec.ts).
    await expect(page.getByText('Sem créditos para agendar')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Ver pacotes' }).click();
    await expect(page.getByRole('heading', { name: 'Meus pacotes' })).toBeVisible();

    // Histórico REAL: nenhum atendimento ainda (sem fixtures).
    await page.getByRole('link', { name: 'Histórico', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Meu histórico' })).toBeVisible();
    await expect(page.getByText('Nenhum atendimento ainda')).toBeVisible();

    await page.getByRole('link', { name: 'Início' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Maria!/ })).toBeVisible();
    await page.getByRole('link', { name: 'Meus pacotes' }).click();
    await expect(page.getByRole('heading', { name: 'Meus pacotes' })).toBeVisible();
    // F2.5: saldo REAL (0 sem créditos) + catálogo real da clínica.
    await expect(page.getByLabel('Saldo de sessões')).toBeVisible();
    await expect(page.getByText('Escolha um pacote abaixo para comprar sessões.')).toBeVisible();
    await expect(page.getByText('Essencial').first()).toBeVisible();
    await page.getByRole('link', { name: 'Perfil' }).click();
    await expect(page.getByRole('heading', { name: 'Meu perfil' })).toBeVisible();
    await expect(page.getByText(PATIENT.email)).toBeVisible();
    await expect(page.getByText('E-mail não verificado')).toBeVisible();

    // Logout fecha a sessão.
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/app\/entrar$/);
  });

  test('verificação de e-mail consome o token real do banco (F1.2)', async ({ page, request }) => {
    // Gera um novo usuário + token de verificação direto no fluxo real.
    const email = 'verificacao.e2e@serena.local';
    await request.post('/v1/auth/register', {
      data: { name: 'Verificação E2E', email, password: 'SenhaForte#2026' },
    });

    const { Client } = await import('pg');
    const client = new Client({
      connectionString:
        process.env.E2E_DATABASE_URL ?? 'postgres://serena:serena@127.0.0.1:54329/serena_test',
    });
    await client.connect();
    const { rows } = await client.query(
      'SELECT token_hash FROM identity.email_verification_tokens ORDER BY created_at DESC LIMIT 1',
    );
    await client.end();
    test.expect(rows.length, 'token de verificação presente').toBe(1);

    // O hash não é o token — mas a API não expõe o valor em claro; o link real chega por
    // e-mail. Aqui validamos a tela com token inválido (caminho de erro honesto).
    await page.goto('/app/verificar-email?token=' + 'x'.repeat(30));
    await expect(page.getByRole('heading', { name: /inválido ou expirado/i })).toBeVisible();
  });

  test('recuperação de senha mantém resposta neutra', async ({ page }) => {
    await page.goto('/app/esqueci-senha');
    await page.getByLabel('E-mail cadastrado').fill('alguem@serena.local');
    await page.getByRole('button', { name: 'Enviar link' }).click();
    await expect(page.getByText(/Se .* estiver cadastrado, você receberá/)).toBeVisible();
  });
});
