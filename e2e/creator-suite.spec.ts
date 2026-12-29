import { command } from '../testing/confirm-action';
import { expect, test } from '@playwright/test';
import { parse } from 'yaml';
test.use({ serviceWorkers: 'block' });

test('suite de creador: B-Roll YAML, derivación idempotente, calendario y mapa de constancia', async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('creador-f10', { create: true }),
    }),
  );
  await page.goto('/');
  await page.evaluate(async () => {
    const root = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle('creador-f10', { create: true }),
      dir = await root.getDirectoryHandle('Guiones', { create: true }),
      writer = await (await dir.getFileHandle('Rodaje.md', { create: true })).createWritable();
    await writer.write(
      '---\ntitle: Rodaje\nexterno: azul # conservar\n---\n## Apertura\r\nTexto de producción.\r\n',
    );
    await writer.close();
  });
  const raw = () =>
    page.evaluate(async () => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('creador-f10'),
        dir = await root.getDirectoryHandle('Guiones');
      return (await (await dir.getFileHandle('Rodaje.md')).getFile()).text();
    });
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Configuración' });
  await command(settings.getByRole('button', { name: 'Vincular carpeta' }), "Vincular carpeta");
  await settings.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(settings.getByRole('status').filter({ hasText: 'Guardado en carpeta' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Abrir bóveda/ }).click();
  const noteLink = page
      .getByRole('list', { name: 'Notas de la carpeta' })
      .getByRole('link', { name: 'Rodaje' }),
    url = (await noteLink.getAttribute('href'))!;
  await noteLink.click();
  await expect(page).toHaveURL(new RegExp(url + '$'));
  const creator = page.getByRole('region', { name: 'Producción de la nota' });
  await creator.locator('summary').click();
  await creator.getByLabel('Nueva toma').fill('Plano del escenario');
  await command(creator.getByRole('button', { name: 'Añadir toma' }), "Añadir toma");
  const mark = creator.getByRole('checkbox', { name: 'Toma completada: Plano del escenario' });
  await command(mark, "Actualizar toma");
  await expect.poll(raw).toContain('done: true');
  const stored = await raw();
  expect(stored).toContain('externo: azul # conservar');
  expect(stored.endsWith('## Apertura\r\nTexto de producción.\r\n')).toBe(true);
  const yaml = parse(stored.split(/^---\s*$/m)[1]);
  expect(yaml['cv-b-roll']).toMatchObject([{ text: 'Plano del escenario', done: true }]);
  const derive = creator.getByRole('button', { name: 'Derivar piezas' });
  await command(derive, "Derivar piezas");
  await expect(page.getByText('Piezas creadas: 4.')).toBeVisible();
  await creator.getByRole('link', { name: '4 derivadas' }).click();
  const detail = page.getByRole('region', { name: 'Detalle de pieza' });
  await expect(detail.getByLabel('Título de la pieza')).toHaveValue('Rodaje · Short/Reel 1');
  await expect(page.locator('.board article')).toHaveCount(4);
  await detail.getByRole('combobox', { name: 'Etapa', exact: true }).selectOption('published');
  await detail.getByLabel('Fecha editorial').fill('2027-01-19');
  await command(detail.getByRole('button', { name: 'Guardar pieza' }), "Guardar pieza");
  await expect(page.getByText('Pieza guardada.')).toBeVisible();
  await page.getByRole('link', { name: 'Ver calendario' }).click();
  await expect(
    page
      .getByRole('region', { name: '2027-01-19', exact: true })
      .getByRole('button', { name: 'Rodaje · Short/Reel 1' }),
  ).toBeVisible();
  await page.goto(url);
  await creator.locator('summary').click();
  await expect(mark).toBeChecked();
  await command(derive, "Derivar piezas");
  await expect(page.getByText('Las cuatro piezas ya están vinculadas.')).toBeVisible();
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot);
  expect(data.pipeline).toHaveLength(4);
  expect(new Set(data.pipeline.map((piece: { noteId: string }) => piece.noteId))).toEqual(
    new Set([data.notes[0].id]),
  );
  expect(
    data.pipeline.find((piece: { stage: string }) => piece.stage === 'published').publishedAt,
  ).toBeTruthy();
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  const heat = page.getByRole('region', { name: 'Mapa de constancia' }),
    slider = heat.getByRole('slider', { name: 'Día de actividad' });
  await expect(heat.locator('[data-date]')).toHaveCount(84);
  await slider.focus();
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /Notas: 1 · Pomodoros: 0 · Publicaciones: 1/);
  await page.keyboard.press('ArrowUp');
  await expect(slider).toHaveAttribute('aria-valuenow', '83');
  await heat.locator('[data-date]').last().click();
  await expect(heat.getByRole('tooltip')).toContainText('Publicaciones: 1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await heat.screenshot({ path: info.outputPath('constancia.png') });
  const noon = await page.evaluate(() => new Date().setHours(12, 0, 0, 0));
  await page.clock.setFixedTime(new Date(noon));
  await page.getByRole('button', { name: /^Pomodoro: / }).click();
  const timer = page.getByRole('dialog', { name: 'Pomodoro', exact: true });
  await command(timer.getByRole('button', { name: 'Iniciar' }), "Iniciar Pomodoro");
  await expect(timer.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await page.clock.setFixedTime(new Date(noon + 1501000));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(timer.getByText('Descanso', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(slider).toHaveAttribute('aria-valuetext', /Notas: 1 · Pomodoros: 1 · Publicaciones: 1/);
});

test('teleprompter flotante reproduce en ventana y recupera el modal al bloquear ambas APIs', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await command(page.getByRole('button', { name: 'Nueva nota', exact: true }), "Crear nota");
  const body = page.getByLabel('Markdown de la nota');
  await body.fill('## Guion flotante\n\n' + ('Lectura en el estudio. '.repeat(24) + '\n\n').repeat(18));
  const trigger = page.getByRole('button', { name: 'Teleprompter flotante', exact: true });
  await page.evaluate(() =>
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      value: {
        requestWindow: async () => {
          throw new DOMException('No disponible', 'NotSupportedError');
        },
      },
    }),
  );
  const [child] = await Promise.all([context.waitForEvent('page'), command(trigger, "Abrir teleprompter flotante")]);
  await expect(child).toHaveTitle('Teleprompter · Humus Inspiration');
  await expect(child.locator('article')).toContainText('Guion flotante');
  await child.getByLabel('Espejo').check();
  await expect(child.locator('article')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)');
  await child.getByRole('slider', { name: 'Fuente' }).press('End');
  await expect(child.locator('article')).toHaveCSS('font-size', '72px');
  await child.getByRole('button', { name: 'Reproducir' }).click();
  await expect.poll(() => child.locator('main').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await child.getByRole('button', { name: 'Pausar' }).click();
  const closeButton = child.getByRole('button', { name: 'Cerrar' });
  const clicked = context.waitForEvent('console', message => message.page() === child && message.text() === 'test:prompter-close-click');
  await closeButton.evaluate(element => {
    element.addEventListener('click', event => {
      if (event.isTrusted) console.debug('test:prompter-close-click');
    }, { capture: true, once: true });
  });
  await Promise.all([clicked, child.waitForEvent('close'), closeButton.click().catch((error: unknown) => {
    if (!child.isClosed() || !(error instanceof Error) || !error.message.includes('Target page, context or browser has been closed')) throw error;
  })]);
  await page.bringToFront();
  const [next] = await Promise.all([context.waitForEvent('page'), command(trigger, "Abrir teleprompter flotante")]);
  await expect(next).toHaveTitle('Teleprompter · Humus Inspiration');
  await body.fill('Texto actualizado en directo');
  await expect(next.locator('article')).toHaveText('Texto actualizado en directo');
  const editorUrl = page.url();
  await Promise.all([
    next.waitForEvent('close'),
    page.getByRole('link', { name: 'Explorador', exact: true }).click(),
  ]);
  await page.goto(editorUrl);
  await page.evaluate(() => {
    Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: undefined });
    Object.defineProperty(window, 'open', { configurable: true, value: () => null });
  });
  await command(trigger, "Abrir teleprompter flotante");
  const modal = page.getByRole('dialog', { name: 'Lectura inmersiva' });
  await expect(modal.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  await modal.getByRole('button', { name: 'Salir' }).click();
  await expect(modal).toBeHidden();
  await expect(trigger).toBeFocused();
});
