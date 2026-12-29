import { expect, Locator, Page } from '@playwright/test';

export async function answer(page: Page, title: string | RegExp, accept = true) {
  const modal = page.getByRole('alertdialog', { name: title, exact: typeof title === 'string' });
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: accept ? 'Confirmar' : 'Cancelar', exact: true }).click();
}

export async function command(control: Locator, title: string | RegExp, accept = true) {
  await control.click();
  await answer(control.page(), title, accept);
}
