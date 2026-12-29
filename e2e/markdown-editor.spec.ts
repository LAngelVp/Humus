import { command, answer } from '../testing/confirm-action';
import { expect, Locator, Page, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { saveAndReopen } from '../testing/note-navigation';

test.use({ serviceWorkers: 'block' });
const source = (page: Page) => page.getByRole('textbox', { name: 'Markdown de la nota' });
const preview = (page: Page) => page.getByRole('article', { name: 'Vista previa Markdown', exact: true });
const tool = (page: Page, name: string) =>
  page.getByRole('button', { name: 'Insertar ' + name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.protocol === 'blob:' || ['127.0.0.1', 'localhost'].includes(url.hostname)
      ? route.continue()
      : route.abort();
  });
  await page.goto('/');
  await command(page.getByRole('button', { name: 'Nueva nota', exact: true }), "Crear nota");
  await expect(source(page)).toBeVisible();
});

async function select(body: Locator, text?: string) {
  await body.evaluate((element, word) => {
    const area = element as HTMLTextAreaElement;
    const start = word === undefined ? area.value.length : area.value.indexOf(word);
    if (start < 0) throw Error('Texto no encontrado');
    area.focus();
    area.setSelectionRange(start, start + (word?.length ?? 0));
  }, text);
}

test('guardar no cierra un título inválido o un Markdown sin durabilidad; permite corregir y reintentar', async ({
  page,
}) => {
  const body = source(page),
    title = page.getByLabel('Título', { exact: true }),
    button = page.getByRole('button', { name: 'Guardar nota', exact: true });
  const url = page.url();
  await title.fill(' ');
  await body.fill('## Borrador\n\nTexto con ñ.');
  await command(button, "Guardar nota");
  await expect(page.getByRole('alert')).toContainText('El título no puede estar vacío');
  await command(page.getByRole('button', { name: 'Revisar guardado' }), 'Reemplazar versión guardada', false);
  await expect(page).toHaveURL(url);
  await expect(body).toHaveValue('## Borrador\n\nTexto con ñ.');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'crimson-vault:v1' && sessionStorage.getItem('test-quota') === 'full')
        throw new DOMException('Cuota de prueba', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    sessionStorage.setItem('test-quota', 'full');
  });
  await title.fill('Nota recuperada');
  await command(button, "Guardar nota");
  await expect(page.getByRole('alert')).toContainText('No se pudo guardar');
  await expect(page).toHaveURL(url);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown,
    ),
  ).not.toContain('Borrador');
  await page.evaluate(() => sessionStorage.removeItem('test-quota'));
  await command(button, "Guardar nota");
  await expect(page).toHaveURL((location) => location.pathname === '/boveda');
  await expect(page.locator('.app-toast').getByRole('status')).toContainText('Nota guardada: Nota recuperada.');
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown,
    ),
  ).toBe('## Borrador\n\nTexto con ñ.');
});

async function diagramContains(article: Locator, label: string) {
  await expect
    .poll(
      () =>
        article.evaluate(async (host) => {
          const image = host.querySelector<HTMLImageElement>('.md-diagram img');
          if (!image?.complete || image.naturalWidth === 0)
            return host.querySelector('figcaption')?.textContent ?? '';
          const svg = new DOMParser().parseFromString(await (await fetch(image.src)).text(), 'image/svg+xml');
          return [...svg.querySelectorAll('text,title,desc')].map((node) => node.textContent).join(' ');
        }),
      { timeout: 17000, message: 'El diagrama dibujado debe conservar la etiqueta ' + label },
    )
    .toContain(label);
}

test('seis plantillas de diagramas, aviso de sintaxis en vivo y recuperación sin cambiar el Markdown', async ({
  page,
}, info) => {
  const body = source(page),
    article = preview(page);
  await expect(page.locator('iframe[title="Motor de diagramas"]')).toHaveCount(0);
  await tool(page, 'diagrama').click();
  const modal = page.getByRole('dialog', { name: 'Diagrama' }),
    sample = modal.getByRole('article', { name: 'Vista previa del bloque' });
  const kind = modal.getByRole('combobox', { name: 'Plantilla de diagrama' });
  for (const [type, label] of [
    ['flow', 'Rodaje'],
    ['sequence', 'Enviar borrador'],
    ['mindmap', 'Episodio'],
    ['architecture', 'Archivo'],
    ['timeline', 'Grabar'],
    ['states', 'Borrador'],
  ]) {
    await kind.selectOption(type);
    await diagramContains(sample, label);
  }
  const renderer = page.frameLocator('iframe[title="Motor de diagramas"]');
  expect(await renderer.locator('body').evaluate(() => self.origin)).toBe('null');
  await expect(page.locator('iframe[title="Motor de diagramas"]')).toHaveAttribute(
    'sandbox',
    'allow-scripts',
  );
  const custom = 'flowchart LR\n  Norte[Norte] --> Sur[Sur]';
  await modal.getByLabel('Fuente Mermaid').fill(custom);
  await diagramContains(sample, 'Norte');
  await expect(sample.getByRole('img', { name: /Diagrama Mermaid:.*Norte/ })).toBeVisible();
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown,
    ),
  ).toBe('');
  await page.screenshot({ path: info.outputPath('asistente-diagrama.png') });
  await modal.getByRole('button', { name: 'Insertar bloque' }).click();
  const valid = '```mermaid\n' + custom + '\n```';
  await expect(body).toHaveValue(valid);
  await diagramContains(article, 'Norte');
  const example = '\n\n````markdown\n```mermaid\nflowchart LR\nA --> B\n```\n````';
  const invalid = valid + '\n\n```mermaid\nflowchart LR\n  Norte[Sin cierre\n```' + example;
  await body.fill(invalid);
  await expect(article.locator('.md-diagram-error')).toContainText(/line|línea|parse|expect/i);
  await diagramContains(article, 'Norte');
  await expect(article.locator('pre:visible')).toHaveCount(2);
  await saveAndReopen(page);
  await page.reload();
  await expect(body).toHaveValue(invalid);
  await expect(article.locator('.md-diagram-error')).toBeVisible();
  await body.fill(valid + example);
  await diagramContains(article, 'Norte');
  await expect(article.locator('.md-diagram')).toHaveCount(1);
  await expect(article.locator('.md-diagram-error')).toHaveCount(0);
  await command(page.getByRole('button', { name: 'Vista Previa', exact: true }), "Cambiar vista del editor");
  await diagramContains(article, 'Norte');
  await expect(body).toHaveCount(0);
  const pixels = await article.locator('.md-diagram img').evaluate((node) => {
    const img = node as HTMLImageElement,
      canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 80;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 160, 80);
    return ctx.getImageData(0, 0, 160, 80).data.filter((value, index) => index % 4 === 3 && value > 50)
      .length;
  });
  expect(pixels).toBeGreaterThan(100);
  await command(page.getByRole('button', { name: 'Dividido', exact: true }), "Cambiar vista del editor");
  await expect(body).toHaveValue(valid + example);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('matriz de tabla, selección, cursor y acciones de texto conservan una única nota', async ({
  page,
}, info) => {
  const body = source(page),
    article = preview(page),
    initial = 'Antes 🎬\nMARCADOR\nDespués';
  await body.fill(initial);
  await select(body, 'MARCADOR');
  const modal = page.getByRole('dialog', { name: 'Tabla', exact: true });
  await tool(page, 'tabla').click();
  await modal.getByRole('radio', { name: '8 × 6' }).click();
  await expect(modal.getByRole('textbox', { name: 'Encabezado 6' })).toBeVisible();
  await modal.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(tool(page, 'tabla')).toBeFocused();
  await expect(body).toHaveValue(initial);
  await select(body, 'MARCADOR');
  await tool(page, 'tabla').press('Enter');
  const grid = modal.getByRole('radiogroup');
  await grid.getByRole('radio', { name: '2 × 3' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(grid.getByRole('radio', { name: '3 × 3' })).toBeChecked();
  for (const [index, name] of ['Plano | toma', 'Acción', 'Duración'].entries())
    await modal.getByRole('textbox', { name: `Encabezado ${index + 1}` }).fill(name);
  await modal.getByRole('combobox', { name: 'Alineación de columna 2' }).selectOption('center');
  await modal.getByRole('combobox', { name: 'Alineación de columna 3' }).selectOption('right');
  await expect(modal.getByRole('columnheader', { name: 'Plano | toma' })).toBeVisible();
  const audit = await new AxeBuilder({ page })
    .include('cv-markdown-tools dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    audit.violations.map((item) => ({ rule: item.id, nodes: item.nodes.map((node) => node.target) })),
  ).toEqual([]);
  expect(await modal.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('asistente-tabla.png') });
  await modal.getByRole('button', { name: 'Insertar bloque' }).click();
  await expect(body).toBeFocused();
  expect(
    await body.evaluate((node) => {
      const area = node as HTMLTextAreaElement;
      return [
        area.selectionStart === area.selectionEnd,
        area.value.slice(area.selectionStart - 2, area.selectionStart + 2),
      ];
    }),
  ).toEqual([true, '|  |']);
  await page.keyboard.insertText('Toma principal');
  await expect(article.locator('tbody tr')).toHaveCount(3);
  await expect(article.getByRole('cell', { name: 'Toma principal' })).toBeVisible();
  await expect(article.getByRole('columnheader', { name: 'Acción' })).toHaveCSS('text-align', 'center');
  await expect(article.getByRole('columnheader', { name: 'Duración' })).toHaveCSS('text-align', 'right');
  const written = await body.inputValue();
  expect(written.startsWith('Antes 🎬\n\n| Plano \\| toma')).toBe(true);
  expect(written.endsWith('\n\nDespués')).toBe(true);
  expect(written).not.toContain('MARCADOR');
  await select(body, 'Toma principal');
  await tool(page, 'wikilink').click();
  const wiki = page.getByRole('dialog', { name: 'Wikilink', exact: true });
  await wiki.getByLabel('Destino de bóveda').fill('Ideas/Rodaje');
  await wiki.getByRole('button', { name: 'Insertar bloque' }).click();
  await expect(article.locator('tbody tr').first().getByRole('cell')).toHaveCount(3);
  await expect(article.getByRole('link', { name: 'Toma principal' })).toBeVisible();
  expect(await body.inputValue()).toContain('[[Ideas/Rodaje\\|Toma principal]]');
  await select(body, 'Después');
  await command(tool(page, 'tarea'), "Insertar tarea");
  await expect(article.locator('li.md-task')).toHaveText(/Después/);
  await select(body);
  await command(tool(page, 'cita'), "Insertar cita");
  await page.keyboard.insertText('Voz de apertura');
  await expect(article.locator('blockquote')).toHaveText('Voz de apertura');
  await select(body);
  await tool(page, 'llamada').click();
  const callout = page.getByRole('dialog', { name: 'Llamada' });
  await callout.getByRole('combobox', { name: 'Tipo de llamada' }).selectOption('TIP');
  await callout.getByRole('textbox', { name: 'Texto de la llamada' }).fill('Grabar al amanecer.');
  await callout.getByRole('button', { name: 'Insertar bloque' }).click();
  await expect(article.locator('.md-callout')).toContainText('Consejo');
  await select(body);
  await tool(page, 'adjunto').click();
  const attachment = page.getByRole('dialog', { name: 'Adjunto' });
  await attachment.getByRole('textbox', { name: 'Ruta del adjunto en la bóveda' }).fill('../../fuera.pdf');
  await expect(attachment.getByRole('button', { name: 'Insertar bloque' })).toBeDisabled();
  await attachment
    .getByRole('textbox', { name: 'Ruta del adjunto en la bóveda' })
    .fill('Adjuntos/Cañón (1).pdf');
  await attachment.getByRole('textbox', { name: 'Texto del enlace (opcional)' }).fill('Plan visual');
  await attachment.getByRole('button', { name: 'Insertar bloque' }).click();
  const link = article.getByRole('link', { name: 'Plan visual' });
  await expect(link).toHaveAttribute('href', '../Adjuntos/Ca%C3%B1%C3%B3n%20%281%29.pdf');
  await link.click();
  await expect(page.getByText('Adjunto de la bóveda: Adjuntos/Cañón (1).pdf')).toBeVisible();
  const final = await body.inputValue();
  await saveAndReopen(page);
  await page.reload();
  await expect(body).toHaveValue(final);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes.length),
  ).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('atajos de Insertar conservan foco, rango y estructuras en Editor y Dividido', async ({ page }) => {
  const body = source(page),
    title = page.getByLabel('Título', { exact: true }),
    base = 'Antes\nMARCADOR\nDespués';
  await body.fill(base);
  await title.focus();
  await page.keyboard.press('Control+Shift+Digit4');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(body).toHaveValue(base);
  await select(body, 'MARCADOR');
  await page.keyboard.press('Control+Shift+Digit1');
  const table = page.getByRole('dialog', { name: 'Tabla', exact: true });
  await expect(table).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  await expect(body).toHaveValue(base);
  await command(page.getByRole('button', { name: 'Editor', exact: true }), "Cambiar vista del editor");
  await select(body, 'MARCADOR');
  await page.keyboard.press('Control+Shift+Digit4');
  const outline = page.getByRole('dialog', { name: 'Estructura' });
  await expect(outline.getByLabel('Texto inicial')).toHaveValue('MARCADOR');
  await expect(outline.getByRole('columnheader', { name: 'Plano', exact: true })).toBeVisible();
  await outline.getByLabel('Estructura de nota').selectOption('interview');
  await outline.getByLabel('Texto inicial').press('Control+Shift+Digit2');
  await expect(outline).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Diagrama' })).toHaveCount(0);
  await outline.getByRole('button', { name: 'Insertar bloque' }).click();
  await expect(body).toBeFocused();
  expect(
    await body.evaluate((node) => {
      const area = node as HTMLTextAreaElement;
      return area.value.slice(area.selectionStart, area.selectionEnd);
    }),
  ).toBe('MARCADOR');
  await page.keyboard.insertText('Entrevista local');
  await command(page.getByRole('button', { name: 'Dividido', exact: true }), "Cambiar vista del editor");
  await select(body, 'Después');
  await page.keyboard.press('Control+Shift+Digit3');
  await answer(page,'Insertar tarea');
  await expect(preview(page).locator('li.md-task').last()).toContainText('Después');
  const markdown = await body.inputValue();
  expect(markdown).toContain('Antes\n\n## Guía de entrevista');
  expect(markdown).toContain('Entrevista local');
  expect(markdown).toContain('- [ ] Después');
  expect(markdown).not.toContain('<');
  await saveAndReopen(page);
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Solo local');
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown),
    )
    .toBe(markdown);
  await page.reload();
  await expect(body).toHaveValue(markdown);
});

test('escritura visual: formato, lista, tabla editable y archivo Markdown tras recargar', async ({
  page,
}, info) => {
  const body = source(page),
    table = '| Plano |\n| :--- |\n| Norte |',
    literal = '````markdown\n```mermaid\n[[Ideas/Luz|Literal]]\n```\n````';
  const original = [
    '## Jornada',
    'Texto inicial',
    '1. Uno\n2. Dos',
    table,
    '[[Ideas/Luz|Faro]]',
    literal,
  ].join('\n\n');
  await body.fill(original);
  await command(page.getByRole('button', { name: 'Editor', exact: true }), "Cambiar vista del editor");
  await expect(preview(page)).toHaveCount(0);
  const disk = () => page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!));
  const initial = await disk();
  await command(page.getByRole('button', { name: 'Escribir en vista previa' }), "Cambiar modo de edición");
  const rich = page.getByRole('textbox', { name: 'Escritura visual de la nota' });
  await expect(body).toHaveCount(0);
  await expect(rich.getByRole('heading', { name: 'Jornada' })).toBeVisible();
  await expect(rich.getByRole('cell', { name: 'Norte' })).toBeVisible();
  expect((await disk()).snapshot.notes[0]).toEqual(initial.snapshot.notes[0]);
  await rich.getByText('Texto inicial', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+b');
  await page.keyboard.insertText(' Rodaje');
  await page.keyboard.press('Control+b');
  await expect(rich.locator('strong')).toHaveText(/Rodaje/);
  await rich.locator('ol li').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Intermedia');
  await expect(rich.locator('ol li')).toHaveText(['Uno', 'Intermedia', 'Dos']);
  await command(page.getByRole('button', { name: 'Añadir párrafo al final' }), "Añadir párrafo");
  await page.getByLabel('Estilo del párrafo').selectOption('2').then(() => answer(page, "Cambiar estilo del párrafo"));
  await page.keyboard.insertText('Cierre visual');
  await expect(rich.getByRole('heading', { name: 'Cierre visual', level: 2 })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(rich.getByRole('heading', { name: 'Cierre visual' })).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(rich.getByRole('heading', { name: 'Cierre visual' })).toBeVisible();
  const editTable = rich
    .locator('.visual-source-block')
    .filter({ has: page.getByRole('table') })
    .getByRole('button', { name: 'Editar bloque' });
  await editTable.click();
  const modal = page.getByRole('dialog', { name: 'Editar bloque Markdown' });
  await expect(modal.getByLabel('Fuente del bloque')).toHaveValue(table);
  await modal.getByLabel('Fuente del bloque').fill('Reemplazo cancelado');
  await modal.getByRole('button', { name: 'Cancelar' }).click();
  await expect(rich.getByRole('cell', { name: 'Norte' })).toBeVisible();
  await editTable.click();
  await modal.getByLabel('Fuente del bloque').fill(table.replace('Norte', 'Este'));
  await modal.getByRole('button', { name: 'Aplicar bloque' }).click();
  await expect(rich.getByRole('cell', { name: 'Este' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Solo local');
  const saved = (await disk()).snapshot.notes[0];
  expect(saved.id).toBe(initial.snapshot.notes[0].id);
  expect(saved.markdown).toContain('Texto inicial **Rodaje**');
  expect(saved.markdown).toMatch(/1\. Uno\s+2\. Intermedia\s+3\. Dos/);
  expect(saved.markdown).toContain(table.replace('Norte', 'Este'));
  expect(saved.markdown).toContain(literal);
  expect(saved.markdown).toContain('[[Ideas/Luz|Faro]]');
  expect(saved.markdown).not.toContain('<strong>');
  const audit = await new AxeBuilder({ page })
    .include('cv-visual-editor')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    audit.violations.map((issue) => ({ rule: issue.id, nodes: issue.nodes.map((node) => node.target) })),
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await rich.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('editor-visual.png') });
  await saveAndReopen(page);
  await page.reload();
  await expect(preview(page).getByRole('heading', { name: 'Cierre visual' })).toBeVisible();
  await command(page.getByRole('button', { name: 'Editor', exact: true }), "Cambiar vista del editor");
  await expect(body).toHaveValue(saved.markdown);
});

test('el editor visual no reaplica un bloque abierto contra una revisión externa', async ({ page }) => {
  const body = source(page);
  await body.fill('| A |\n|---|\n| Uno |');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Solo local');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown)).toBe('| A |\n|---|\n| Uno |');
  await command(page.getByRole('button', { name: 'Escribir en vista previa' }), "Cambiar modo de edición");
  await page.getByRole('button', { name: 'Editar bloque', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Editar bloque Markdown' });
  await modal.getByLabel('Fuente del bloque').fill('Borrador del bloque');
  await page.evaluate(() => {
    const key = 'crimson-vault:v1',
      record = JSON.parse(localStorage.getItem(key)!);
    record.revision++;
    record.snapshot.notes[0].markdown = 'Nuevo cuerpo de otra pestaña';
    record.snapshot.notes[0].updatedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(record));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  await expect(modal.getByRole('alert')).toContainText('La nota cambió');
  await expect(modal.getByRole('button', { name: 'Aplicar bloque' })).toBeDisabled();
  await modal.getByRole('button', { name: 'Cancelar' }).click();
  await expect(body).toHaveValue('Nuevo cuerpo de otra pestaña');
  await expect(page.getByRole('textbox', { name: 'Escritura visual de la nota' })).toHaveText(
    'Nuevo cuerpo de otra pestaña',
  );
});

test('una revisión externa no recibe una inserción preparada sobre el cuerpo anterior', async ({ page }) => {
  const body = source(page);
  await body.fill('Borrador original');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Solo local');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.notes[0].markdown)).toBe('Borrador original');
  await select(body, 'original');
  await tool(page, 'tabla').click();
  const modal = page.getByRole('dialog', { name: 'Tabla', exact: true });
  await expect(modal).toBeVisible();
  await page.evaluate(() => {
    const key = 'crimson-vault:v1',
      record = JSON.parse(localStorage.getItem(key)!);
    record.revision++;
    record.snapshot.notes[0].markdown = 'Cambio en otra pestaña';
    record.snapshot.notes[0].updatedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(record));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  await expect(body).toHaveValue('Cambio en otra pestaña');
  await modal.getByRole('button', { name: 'Insertar bloque' }).click();
  await expect(page.getByText('La nota cambió. Vuelve a seleccionar el punto de inserción.')).toBeVisible();
  await expect(body).toHaveValue('Cambio en otra pestaña');
  await page.reload();
  await expect(body).toHaveValue('Cambio en otra pestaña');
});

test.describe('motor local disponible sin conexión', () => {
  test.use({ serviceWorkers: 'allow' });
  test('primer diagrama tras preparar la caché y desconectar la red', async ({ page, context }) => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const files = ['frame.html', 'mermaid.min.js'];
          return (
            await Promise.all(
              files.map((name) => caches.match(new URL('diagramas/' + name, document.baseURI))),
            )
          ).every(Boolean);
        }),
      )
      .toBe(true);
    await context.setOffline(true);
    try {
      const markdown = '```mermaid\nflowchart LR\n  A[Local] --> B[Sin red]\n```';
      await source(page).fill(markdown);
      await diagramContains(preview(page), 'Sin red');
      await saveAndReopen(page);
      await expect(source(page)).toHaveValue(markdown);
      await select(source(page));
      await page.keyboard.press('Control+Shift+Digit2');
      const diagram = page.getByRole('dialog', { name: 'Diagrama', exact: true });
      await diagram.getByLabel('Plantilla de diagrama').selectOption('timeline');
      await diagramContains(diagram, 'Publicar');
      await diagram.getByRole('button', { name: 'Insertar bloque' }).click();
      await saveAndReopen(page);
      const written = await source(page).inputValue();
      expect(written).toContain('```mermaid\ntimeline');
      expect(written).not.toContain('<svg');
      await command(page.getByRole('button', { name: 'Escribir en vista previa' }), "Cambiar modo de edición");
      const rich = page.getByRole('textbox', { name: 'Escritura visual de la nota' });
      await expect(rich.locator('.md-diagram img')).toHaveCount(2);
      await expect(rich).toBeFocused();
      await page.keyboard.insertText('Escritura visual sin red');
      await expect(source(page)).toHaveValue(written + '\n\nEscritura visual sin red');
      await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
      await expect(page).toHaveURL(url=>url.pathname==='/boveda');
      await page.getByRole('button', { name: 'Inspeccionar Sin título', exact: true }).click();
      const panel = page.getByRole('region', { name: 'Inspector de nota' });
      await expect(panel.locator('.md-diagram img')).toHaveCount(2);
      await expect(panel.getByRole('img', { name: /Diagrama Mermaid:.*Sin red/ })).toBeVisible();
      await expect(panel.locator('.md-diagram img').last()).toHaveJSProperty('complete', true);
    } finally {
      await context.setOffline(false);
    }
  });
});
