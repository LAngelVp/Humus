import { command, answer } from '../testing/confirm-action';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

interface VoiceHarness {
  denied: boolean;
  active: boolean;
  emit(text: string, final: boolean): void;
}
declare global {
  interface Window {
    cvVoice: VoiceHarness;
  }
}

test('navega a otra ficha desde la misma ruta y abre módulos sin red antes de visitarlos', async ({
  page,
  context,
}) => {
  await page.goto('/inspiracion');
  const input = page.getByRole('textbox', { name: 'URL de inspiración' });
  for (const name of ['primera', 'segunda']) {
    await input.fill('https://example.org/' + name);
    await command(page.getByRole('button', { name: 'Guardar enlace' }), "Guardar enlace");
    await page.getByRole('textbox', { name: 'Título del enlace' }).fill(name);
    await command(page.getByRole('button', { name: 'Guardar ficha' }), "Guardar ficha");
  }
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
  await palette.getByRole('combobox').fill('primera');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Título del enlace' })).toHaveValue('primera');
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const manifest = await (await fetch('/ngsw.json')).json();
        const urls: string[] = manifest.assetGroups[0].urls;
        return (await Promise.all(urls.map((url) => caches.match(new URL(url, location.href))))).every(
          Boolean,
        );
      }),
    )
    .toBe(true);
  await context.setOffline(true);
  try {
    await command(page.getByRole('button', { name: 'Nueva nota', exact: true }), "Crear nota");
    await page
      .getByRole('textbox', { name: 'Markdown de la nota' })
      .fill('Sin red desde la primera apertura.');
    await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
    await page.getByRole('link', { name: 'Ver grafo', exact: true }).click();
    await expect(page.locator('canvas')).toBeVisible();
    await page.getByRole('link', { name: 'Explorador', exact: true }).click();
    await expect(page.getByRole('link', { name: /Sin título/ })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('paleta por botón y ambos atajos; habilitar destinos es explícito y Escape devuelve foco', async ({
  page,
}) => {
  await page.goto('/');
  const settings = page.getByRole('button', { name: 'Configuración', exact: true });
  await settings.click();
  await command(page.getByRole('button', { name: 'Solo Escritura', exact: true }), "Aplicar perfil del espacio");
  await page.keyboard.press('Escape');
  const trigger = page.getByRole('button', { name: 'Paleta de comandos', exact: true });
  await trigger.click();
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' }),
    search = palette.getByRole('combobox');
  await search.fill('Hub de inspiración');
  await page.keyboard.press('Enter');
  await expect(palette.getByRole('button', { name: 'Habilitar y abrir' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('#inspiration')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await search.fill('tema');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await answer(page, 'Cambiar tema');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'violet');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Meta+k');
  await search.fill('Hub de inspiración');
  await page.keyboard.press('Enter');
  await palette.getByRole('button', { name: 'Habilitar y abrir' }).click();
  await expect(page).toHaveURL(/\/inspiracion$/);
  await expect(page.getByRole('heading', { name: 'Hub de inspiración' })).toBeVisible();
});

test('dicta sin duplicar, cancela, rechaza callbacks tardíos y conserva captura manual', async ({ page }) => {
  await page.addInitScript(() => {
    type Delivery = (event: {
      resultIndex: number;
      results: { 0: { transcript: string }; length: number; isFinal: boolean }[];
    }) => void;
    let saved: Delivery | undefined;
    window.cvVoice = {
      denied: false,
      active: false,
      emit(text, final) {
        saved?.({ resultIndex: 0, results: [{ 0: { transcript: text }, length: 1, isFinal: final }] });
      },
    };
    class Fake {
      onstart?: () => void;
      onend?: () => void;
      onresult?: Delivery;
      onerror?: (event: { error: string }) => void;
      start() {
        if (window.cvVoice.denied) {
          this.onerror?.({ error: 'not-allowed' });
          return;
        }
        saved = this.onresult;
        window.cvVoice.active = true;
        this.onstart?.();
      }
      stop() {
        window.cvVoice.active = false;
        this.onend?.();
      }
      abort() {
        window.cvVoice.active = false;
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: Fake, configurable: true });
  });
  await page.goto('/recursos');
  const capture = page.getByRole('dialog', { name: 'Captura rápida' }),
    open = page.getByRole('button', { name: 'Capturar en Inbox' });
  await open.click();
  const text = capture.getByRole('textbox', { name: 'Idea para Inbox' });
  await text.fill('Texto manual');
  await command(capture.getByRole('button', { name: 'Dictar por voz' }), "Activar micrófono");
  await page.evaluate(() => window.cvVoice.emit('provis', false));
  await expect(capture.getByText('provis', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.cvVoice.emit('voz final', true);
    window.cvVoice.emit('voz final', true);
  });
  await expect(text).toHaveValue('Texto manual voz final');
  await command(capture.getByRole('button', { name: 'Guardar en Inbox' }), "Guardar captura en Inbox");
  await expect(capture).toBeHidden();
  expect(await page.evaluate(() => window.cvVoice.active)).toBe(false);
  await page.goto('/inspiracion');
  await open.click();
  await command(capture.getByRole('button', { name: 'Dictar por voz' }), "Activar micrófono");
  await capture.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.evaluate(() => {
    window.cvVoice.emit('tardío', true);
    window.cvVoice.denied = true;
  });
  await open.click();
  await command(capture.getByRole('button', { name: 'Dictar por voz' }), "Activar micrófono");
  await expect(capture.getByText(/Permiso denegado/)).toBeVisible();
  await expect(text).toHaveValue('');
  await text.fill('Otra manual');
  await command(capture.getByRole('button', { name: 'Guardar en Inbox' }), "Guardar captura en Inbox");
  await expect(capture).toBeHidden();
  const notes = await page.evaluate(
    () => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes,
  );
  expect(notes.map((note: { markdown: string }) => note.markdown)).toEqual([
    'Texto manual voz final',
    'Otra manual',
  ]);
});

test('el Pomodoro reconcilia el plazo real al volver y tras recargar sin duplicar sprints', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Date.now.bind(Date);
    Date.now = () => original() + Number(sessionStorage.getItem('cv-clock') ?? 0);
  });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: /^Pomodoro: \d\d:\d\d$/ }),
    panel = page.getByRole('dialog', { name: 'Pomodoro' });
  await trigger.click();
  await command(panel.getByRole('button', { name: 'Iniciar' }), "Iniciar Pomodoro");
  await command(panel.getByRole('button', { name: 'Pausar' }), "Pausar Pomodoro");
  await command(panel.getByRole('button', { name: 'Reanudar' }), "Reanudar Pomodoro");
  await page.evaluate(() => {
    sessionStorage.setItem('cv-clock', '1501000');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(panel.getByText('Descanso', { exact: true })).toBeVisible();
  await expect(panel.getByText('05:00', { exact: true })).toBeVisible();
  await page.reload();
  await page.reload();
  await trigger.click();
  await expect(panel.getByText('1 sprints completados')).toBeVisible();
  await command(panel.getByRole('button', { name: 'Reanudar' }), "Reanudar Pomodoro");
  await page.evaluate(() => {
    sessionStorage.setItem('cv-clock', '1802000');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(panel.getByText('Concentración', { exact: true })).toBeVisible();
  await command(panel.getByRole('button', { name: 'Restablecer' }), "Restablecer Pomodoro");
  await page.keyboard.press('Escape');
  await expect(
    page.locator('dt').filter({ hasText: 'Sprints completados' }).locator('..').locator('dd'),
  ).toHaveText('1');
});

test('Inbox a calendario, descarga real, restauración completa y edición local sin red', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition'])
      Object.defineProperty(window, key, { configurable: true, value: undefined });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Capturar en Inbox' }).click();
  const capture = page.getByRole('dialog', { name: 'Captura rápida' });
  await expect(capture.getByRole('button', { name: 'Dictar por voz' })).toBeDisabled();
  await capture.getByRole('textbox', { name: 'Título de captura' }).fill('Idea del episodio');
  await capture.getByRole('textbox', { name: 'Idea para Inbox' }).fill('Primera escena.');
  await command(capture.getByRole('button', { name: 'Guardar en Inbox' }), "Guardar captura en Inbox");
  await expect(capture).toBeHidden();
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('Idea del episodio');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Markdown de la nota' })).toHaveValue('Primera escena.');
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  await page.getByRole('link', { name: 'Guardar link' }).click();
  await page.getByRole('textbox', { name: 'URL de inspiración' }).fill('https://example.org/episodio');
  await command(page.getByRole('button', { name: 'Guardar enlace' }), "Guardar enlace");
  await page.getByRole('textbox', { name: 'Título del enlace' }).fill('Referencia episodio');
  await command(page.getByRole('button', { name: 'Guardar ficha' }), "Guardar ficha");
  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('Referencia episodio');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/enlace=/);
  await page.keyboard.press('Control+k');
  await palette.getByRole('combobox').fill('Pipeline editorial');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: 'Nueva pieza' }).fill('Episodio');
  await command(page.getByRole('button', { name: 'Crear pieza' }), "Crear pieza");
  const detail = page.getByRole('region', { name: 'Detalle de pieza' });
  await detail.getByRole('combobox', { name: 'Nota vinculada' }).selectOption({ label: 'Idea del episodio' });
  await detail
    .getByRole('combobox', { name: 'Inspiración vinculada' })
    .selectOption({ label: 'Referencia episodio' });
  await detail.getByLabel('Fecha editorial').fill('2027-01-07');
  await command(detail.getByRole('button', { name: 'Guardar pieza' }), "Guardar pieza");
  await detail.getByRole('textbox', { name: 'Nueva tarea' }).fill('Publicar');
  await command(detail.getByRole('button', { name: 'Añadir tarea' }), "Añadir tarea");
  await page.getByRole('link', { name: 'Ver calendario' }).click();
  await expect(
    page.getByRole('region', { name: '2027-01-07' }).getByRole('button', { name: 'Episodio' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Configuración' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    command(settings.getByRole('button', { name: 'Exportar respaldo' }), "Exportar respaldo"),
  ]);
  const bytes = await readFile((await download.path())!),
    backup = JSON.parse(bytes.toString('utf8'));
  expect(backup.snapshot.pipeline[0].noteId).toBe(backup.snapshot.notes[0].id);
  expect(backup.snapshot.pipeline[0].inspirationId).toBe(backup.snapshot.links[0].id);
  await command(settings.getByRole('button', { name: 'Violeta', exact: true }), "Cambiar tema");
  await settings
    .locator('input[type=file]')
    .setInputFiles({ name: 'restaurar.json', mimeType: 'application/json', buffer: bytes }).then(() => answer(page, "Importar JSON"));
  await settings.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', backup.snapshot.config.theme);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot)).toEqual(
    backup.snapshot,
  );
  await page.keyboard.press('Escape');
  await context.setOffline(true);
  try {
    await page.keyboard.press('Control+k');
    await palette.getByRole('combobox').fill('Idea del episodio');
    await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: 'Markdown de la nota' }).fill('Edición sin conexión.');
    await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
    await expect(page).toHaveURL(url=>url.pathname==='/boveda');
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown,
      ),
    ).toBe('Edición sin conexión.');
  } finally {
    await context.setOffline(false);
  }
});
