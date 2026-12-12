import { expect, test } from '@playwright/test';

const PROFESSIONAL = {
  email: 'e2e-psicologa@serena.local',
  initialPassword: 'Inicial#E2e-2026',
  newPassword: 'NovaSenha#E2e-2026',
};

test.describe('web-admin (/admin)', () => {
  test('login renderiza o painel da psicóloga', async ({ page }) => {
    await page.goto('/admin/entrar');
    await expect(page.getByText('Painel da Psicóloga')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  test('credenciais inválidas mostram erro do servidor', async ({ page }) => {
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill('errada');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('fluxo completo: troca de senha obrigatória (F1.4) → agenda → pacientes reais → pacotes → logout', async ({
    page,
  }) => {
    test.setTimeout(90_000); // fluxo ponta a ponta longo (login forçado + CRUD real)
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.initialPassword);

    // O seed define senha provisória com troca obrigatória no 1º login.
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Defina sua nova senha' })).toBeVisible();

    await page.getByLabel('Nova senha').fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();

    // Agenda como área central (referência "Minha Agenda").
    await expect(page).toHaveURL(/\/admin\/agenda$/);
    await expect(page.getByRole('heading', { name: 'Minha Agenda' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Semana' })).toBeVisible();
    // F3.4: agenda REAL — sem fixtures, o dia começa vazio (o fluxo com
    // atendimento real vive em booking-flow.spec.ts).
    await expect(page.getByText('Nenhum atendimento neste dia.')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Dra. E2E', { exact: false }).first()).toBeVisible();

    // Pacientes: lista vazia honesta → cadastro real (POST /v1/patients).
    await page.getByRole('link', { name: 'Pacientes' }).click();
    await expect(page.getByRole('heading', { name: 'Pacientes' })).toBeVisible();
    await expect(page.getByText('Nenhum paciente encontrado')).toBeVisible();

    await page.getByRole('button', { name: 'Novo paciente' }).click();
    await page.getByLabel('Nome completo').fill('João Santos E2E');
    await page.getByLabel('E-mail').fill('joao.e2e@serena.local');
    await page.getByRole('button', { name: 'Cadastrar', exact: true }).click();
    await expect(page.getByText('Paciente cadastrado com sucesso!')).toBeVisible();

    // Fecha o dialog e vê o paciente na lista.
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByText('João Santos E2E')).toBeVisible();
    await expect(page.getByText('1 paciente(s) na sua clínica')).toBeVisible();

    // Detalhe do paciente (referência "Detalhes do Paciente").
    await page.getByRole('link', { name: /João Santos E2E/ }).click();
    await expect(page.getByRole('heading', { name: 'João Santos E2E' })).toBeVisible();
    await expect(page.getByText('joao.e2e@serena.local')).toBeVisible();
    await expect(page.getByText('Pacote Essencial').first()).toBeVisible();

    // Pacotes: o seed cria os modelos demo (Essencial/Completo — F1.6); criamos um real.
    await page.getByRole('link', { name: 'Pacotes' }).click();
    await expect(page.getByRole('heading', { name: 'Pacotes', exact: true })).toBeVisible();
    await expect(page.getByText('Essencial').first()).toBeVisible();
    await expect(page.getByText('Completo').first()).toBeVisible();

    await page.getByRole('button', { name: 'Novo pacote' }).click();
    await page.getByLabel('Nome').fill('Pacote Foco Semestral');
    await page.getByLabel('Descrição (opcional)').fill('8 sessões individuais de 50 min');
    await page.getByLabel('Preço total (R$)').fill('700,00');
    await page.getByRole('button', { name: 'Criar pacote' }).click();
    await expect(page.getByText('Pacote criado!')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByText('Pacote Foco Semestral').first()).toBeVisible();
    await expect(page.getByText('R$ 700,00').first()).toBeVisible();

    // Relatórios REAIS (F4.3): indicadores do /v1/dashboard + exportação CSV.
    await page.getByRole('link', { name: 'Relatórios' }).click();
    await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
    await expect(page.getByText('Atendimentos (próximos 7 dias)')).toBeVisible();
    await expect(page.getByText('Pacientes ativos')).toBeVisible();
    await expect(page.getByText('Créditos na carteira')).toBeVisible();
    await expect(page.getByText('Pendências de fechamento').first()).toBeVisible();
    await expect(page.getByText('Evolução dos Atendimentos (12 meses)')).toBeVisible();
    await expect(page.getByRole('link', { name: 'CSV atendimentos' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'CSV financeiro' })).toBeVisible();

    await page.getByRole('link', { name: 'Notificações', exact: false }).click();
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    await expect(page.getByText('Novo agendamento')).toBeVisible();
    await page.getByRole('button', { name: 'Marcar todas como lidas' }).click();

    // Configurações: perfil profissional real (F1.4).
    await page.getByRole('link', { name: 'Configurações' }).click();
    await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible();
    await expect(page.getByText('America/Sao_Paulo')).toBeVisible();

    // Logout encerra a sessão.
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/admin\/entrar$/);
  });

  test('deep-link em rota interna da SPA (fallback de history API)', async ({ page }) => {
    await page.goto('/admin/relatorios');
    // Sem sessão → o guard da SPA redireciona para o login (client-side).
    await expect(page).toHaveURL(/\/admin\/entrar$/);
  });

  test('profissional autenticada acessa a agenda por deep-link', async ({ page }) => {
    // Login direto (senha já trocada no fluxo completo anterior).
    await page.goto('/admin/entrar');
    await page.getByLabel('E-mail').fill(PROFESSIONAL.email);
    await page.getByLabel('Senha', { exact: true }).fill(PROFESSIONAL.newPassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/admin\/agenda$/);

    await page.goto('/admin/notificacoes');
    await expect(page.getByRole('heading', { name: 'Notificações' })).toBeVisible();
  });
});
