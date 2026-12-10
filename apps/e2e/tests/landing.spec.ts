import { expect, test } from '@playwright/test';

test.describe('landing (GET /)', () => {
  test('exibe o índice da API com links para as duas interfaces', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Serena API/);
    await expect(page.getByRole('heading', { name: 'Serena API' })).toBeVisible();

    const patientLink = page.getByRole('link', { name: 'Portal do Paciente' });
    await expect(patientLink).toHaveAttribute('href', '/app');
    const adminLink = page.getByRole('link', { name: 'Painel da Psicóloga' });
    await expect(adminLink).toHaveAttribute('href', '/admin');
  });

  test('health checks respondem', async ({ request }) => {
    expect((await request.get('/healthz')).ok()).toBe(true);
    expect((await request.get('/readyz')).ok()).toBe(true);
  });
});
