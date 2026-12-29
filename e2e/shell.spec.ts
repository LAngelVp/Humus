import { expect, test } from '@playwright/test';
import { answer, command } from '../testing/confirm-action';

test.beforeEach(async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Humus Inspiration.' })).toBeVisible({ timeout: 45000 });
});

test('carga recursos locales, respeta el viewport y navega por anclas', async ({ page }, info) => {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Space Grotesk Variable"'))).toBe(true);
  await expect.poll(() => page.evaluate(() => [...document.images].every(image => image.complete && image.naturalWidth > 0))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('dashboard.png') });
  const mobile = info.project.name === 'movil';
  if (mobile) await page.getByLabel('Menú de secciones').click();
  const nav = page.getByRole('navigation', { name: mobile ? 'Secciones móviles' : 'Secciones', exact: true });
  await nav.getByRole('link', { name: 'Inspiración' }).click();
  await expect(page.locator('#inspiration')).toBeFocused();
  await expect(page).toHaveURL(/#inspiration$/);
  await expect.poll(() => page.evaluate(() => {
    const target = document.querySelector('#inspiration')!.getBoundingClientRect();
    return target.top >= document.querySelector('header.capsule')!.getBoundingClientRect().bottom - 1 && target.top < innerHeight;
  })).toBe(true);
  if (mobile) await page.getByLabel('Menú de secciones').click();
  await expect(nav.getByRole('link', { name: 'Inspiración' })).toHaveAttribute('aria-current','location');
});

test('panel con teclado, temas, opacidad, presets y recuperación del espacio vacío', async ({ page }, info) => {
  const trigger = page.getByRole('button', { name: 'Configuración', exact: true });
  await trigger.focus(); await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Configuración' }); await expect(panel).toBeVisible();
  await command(panel.getByRole('button', { name: 'Violeta', exact: true }), "Cambiar tema");
  await expect(page.locator('html')).toHaveAttribute('data-theme','violet');
  const range = panel.getByRole('slider'); await range.focus(); await page.keyboard.press('End');
  await answer(page,'Guardar opacidad');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim())).toBe('0.12');
  await command(panel.getByRole('button', { name: 'Producción', exact: true }), "Aplicar perfil del espacio");
  const move = panel.getByRole('button', { name: 'Subir Bóveda de ideas' }); await move.focus(); await page.keyboard.press('Enter');
  await answer(page,'Mover sección');
  await expect(panel.getByText('Personalizado')).toBeVisible();
  await page.screenshot({ path: info.outputPath('ajustes-violeta.png') });
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  expect(await page.locator('.destination').evaluateAll(nodes => nodes.map(node => node.id))).toEqual(['vault','pipeline','resources']);
  await trigger.click();
  for (const name of ['Bóveda de ideas','Pipeline editorial','Banco de hooks']) await command(panel.getByRole('switch', { name, exact: true }), "Ocultar sección");
  await page.keyboard.press('Escape'); await expect(page.getByRole('heading', { name: 'Tu espacio está vacío' })).toBeVisible();
  await page.getByRole('button', { name: 'Configurar espacio' }).click();
  await command(panel.getByRole('button', { name: 'Modo Completo' }), "Aplicar perfil del espacio"); await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused(); await expect(page.locator('.destination')).toHaveCount(5);
});

test('reacciona al movimiento del sistema y a la elección off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion','reduced');
  await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await command(page.getByRole('button', { name: 'Sin movimiento' }), "Cambiar movimiento"); await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('html')).toHaveAttribute('data-motion','off');
  await expect(page.locator('[data-reveal="waiting"]')).toHaveCount(0);
});

test('el arrastre reordena sin ocultar ni duplicar módulos', async ({ page }, info) => {
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  const rows = page.locator('dialog .section-row');
  const handle = (await rows.nth(1).locator('.handle').boundingBox())!;
  const destination = (await rows.nth(3).boundingBox())!;
  const horizontal = handle.x + 8, start = handle.y + 12, end = destination.y + destination.height - 4;
  if (info.project.name === 'movil') {
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: horizontal, y: start }] });
      for (let step = 1; step <= 16; step++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: horizontal, y: start + (end - start) * step / 16 }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally { await touch.detach(); }
  } else {
    await page.mouse.move(horizontal, start); await page.mouse.down();
    await page.mouse.move(horizontal, start + 15, { steps: 4 });
    await page.mouse.move(horizontal, end, { steps: 16 }); await page.mouse.up();
  }
  await answer(page,'Mover sección');
  await expect(rows.nth(3).locator('.row-name')).toHaveText('Bóveda de ideas');
  await page.keyboard.press('Escape');
  expect(await page.locator('.destination').evaluateAll(nodes => nodes.map(node => node.id))).toEqual(['hero','inspiration','resources','vault','pipeline']);
});

test('el cristal cambia en el panel y la cápsula durante el gesto y se conserva al abrir otra ruta', async ({
  page,
}) => {
  const settings = page.getByRole('button', { name: 'Configuración', exact: true });
  await settings.click();
  const panel = page.getByRole('dialog', { name: 'Configuración' }),
    range = panel.getByRole('slider');
  await range.press('Home');
  await answer(page,'Guardar opacidad');
  const colors = () =>
    page.evaluate(() =>
      ['cv-settings dialog', 'header.capsule', '.module-card'].map(
        (selector) => getComputedStyle(document.querySelector(selector)!).backgroundColor,
      ),
    );
  await expect(range).toHaveAttribute('aria-valuetext', '2%');
  const before = await colors();
  const stored = () =>
    page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('crimson-vault:v1')!);
      return [data.revision, data.snapshot.config.glassOpacity];
    });
  const [revision] = await stored();
  await range.evaluate((element) => {
    const input = element as HTMLInputElement;
    for (const value of ['5', '8', '12']) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect(range).toHaveAttribute('aria-valuetext', '12%');
  await expect.poll(async () => (await colors()).every((color, index) => color !== before[index])).toBe(true);
  expect(await stored()).toEqual([revision, 0.02]);
  await range.dispatchEvent('change');
  expect(await stored()).toEqual([revision, 0.02]);
  await answer(page,'Guardar opacidad');
  await expect.poll(stored).toEqual([revision + 1, 0.12]);
  const after = await colors();
  await page.reload();
  await settings.click();
  await expect(range).toHaveValue('12');
  expect(await colors()).toEqual(after);
  await page.goto('/boveda');
  await expect(page.getByRole('heading', { name: 'Bóveda de ideas' })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim(),
      ),
    )
    .toBe('0.12');
});