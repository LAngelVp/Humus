import { command } from './confirm-action';
import { expect, Page } from '@playwright/test';

export async function saveAndReopen(page: Page) {
  const path = new URL(page.url()).pathname;
  expect(path).toMatch(/^\/notas\/[\da-f-]{36}$/);
  await command(page.getByRole('button', { name: 'Guardar nota', exact: true }), 'Guardar nota');
  await expect(page).toHaveURL((url) => url.pathname === '/boveda');
  await page.getByRole('list', { name: 'Notas de la carpeta' }).locator(`a[href="${path}"]`).click();
  await expect(page).toHaveURL((url) => url.pathname === path);
}
