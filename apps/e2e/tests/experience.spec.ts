import { expect, test } from '@playwright/test';

/**
 * Experiência Serena (plano de experiência visual, F7):
 * jardim generativo na home, reflexões locais (privacidade por design),
 * preferências de animação/sons/tátil no perfil e degradação calma
 * (prefers-reduced-motion ⇒ animações efetivamente desligadas).
 */

const PATIENT = {
  name: 'Iris Experiência',
  email: 'iris.experiencia@serena.local',
  password: 'SenhaForte#2026',
};

test.describe('experiência Serena (/app)', () => {
  test.beforeEach(async ({ request }) => {
    await request
      .post('/v1/auth/register', {
        data: { name: PATIENT.name, email: PATIENT.email, password: PATIENT.password },
      })
      .catch(() => undefined);
  });

  async function login(page: import('@playwright/test').Page): Promise<void> {
    await page.goto('/app/entrar');
    await page.getByLabel('E-mail').fill(PATIENT.email);
    await page.getByLabel('Senha', { exact: true }).fill(PATIENT.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: /^Olá, Iris!/ })).toBeVisible();
    // Onboarding pode já ter sido concluído por rodadas anteriores.
    await page.goto('/app/completar-cadastro');
    const phone = page.getByLabel('Telefone (opcional)');
    try {
      await phone.waitFor({ state: 'visible', timeout: 4_000 });
      await phone.fill('(11) 97654-3210');
      await page.getByText('Li e aceito os Termos de Uso').click();
      await page.getByRole('button', { name: 'Concluir cadastro' }).click();
      await expect(page.getByRole('heading', { name: /^Olá, Iris!/ })).toBeVisible();
    } catch {
      // perfil já completo
    }
  }

  test('home traz jardim generativo e atalho para reflexões (§4 + §5)', async ({ page }) => {
    await login(page);
    await page.goto('/app/');
    await expect(page.getByRole('heading', { name: 'Seu jardim' })).toBeVisible();
    // O jardim é arte acessível (svg com role=img e rótulo descritivo).
    await expect(
      page.getByRole('img', { name: /jardim generativo que cresce/i }),
    ).toBeVisible();
    await expect(page.getByText('sem metas nem pontuações')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reflexões' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver todas >' })).toBeVisible();
    // Navegação inferior inclui Reflexões (§5 — navegação intuitiva).
    const mainNav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(mainNav.getByRole('link', { name: 'Reflexões' })).toBeVisible();
  });

  test('reflexões: escrever, persistir no dispositivo e apagar (§5)', async ({ page }) => {
    await login(page);
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Reflexões' })
      .click();
    await expect(page.getByRole('heading', { name: 'Reflexões', level: 1 })).toBeVisible();

    // Aviso de privacidade é explícito (nada sai do dispositivo).
    await expect(page.getByText('somente neste dispositivo', { exact: false })).toBeVisible();

    const note = 'Reflexão de teste — momento de calma após a sessão.';
    await page.getByLabel('O que está pensando hoje?').fill(note);
    await page.getByRole('button', { name: 'Guardar reflexão' }).click();
    await expect(page.getByText(note)).toBeVisible();
    await expect(page.getByText('Suas reflexões (1)')).toBeVisible();

    // Persistência local: recarregar mantém a anotação.
    await page.reload();
    await expect(page.getByText(note)).toBeVisible();

    // Apagar remove a anotação.
    await page.getByRole('button', { name: /Apagar reflexão de/ }).click();
    await expect(page.getByText(note)).not.toBeVisible();
    await expect(page.getByText('Nada escrito ainda')).toBeVisible();
  });

  test('cada reflexão faz nascer uma lavanda no jardim (§4, sem métricas)', async ({ page }) => {
    await login(page);
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Reflexões' })
      .click();
    await page.getByLabel('O que está pensando hoje?').fill('Uma lavanda para o meu jardim.');
    await page.getByRole('button', { name: 'Guardar reflexão' }).click();
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Início' })
      .click();
    const garden = page.getByRole('img', { name: /jardim generativo que cresce/i });
    await expect(garden).toBeVisible();
    // A lavanda flutuante existe no SVG (classe de animação da reflexão).
    await expect(garden.locator('g.animate-float').first()).toBeVisible();
  });

  test('preferências de experiência: animações, sons e tátil configuráveis (§8)', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('link', { name: 'Perfil', exact: true }).click();
    await expect(page.getByText('Experiência', { exact: true }).first()).toBeVisible();

    const animations = page.getByLabel(/Animações/);
    const sounds = page.getByLabel(/Sons suaves/);
    const haptics = page.getByLabel(/Feedback tátil/);

    // Padrão calmo: animações ligadas, sons e tátil desligados (§8).
    await expect(animations).toBeChecked();
    await expect(sounds).not.toBeChecked();
    await expect(haptics).not.toBeChecked();

    // Desligar animações reflete no <html data-anim="off"> (degradação imediata).
    await animations.uncheck();
    await expect(page.locator('html[data-anim="off"]')).toBeVisible();
    await animations.check();
    await expect(page.locator('html[data-anim="on"]')).toBeVisible();
  });
});
