import { command } from '../testing/confirm-action';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, Page } from '@playwright/test';
import { PNG } from 'pngjs';

test.use({ serviceWorkers: 'block' });

const luminance = (rgb: number[]) =>
  rgb
    .slice(0, 3)
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);
async function contrast(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const sample = await target.evaluate((node) => {
    const style = getComputedStyle(node),
      text = [...node.childNodes].find(
        (child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim(),
      );
    if (!text) throw Error('Texto no disponible');
    const range = document.createRange();
    range.selectNodeContents(text);
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillStyle = style.color;
    context.fillRect(0, 0, 1, 1);
    return {
      color: [...context.getImageData(0, 0, 1, 1).data].slice(0, 3),
      lines: [...range.getClientRects()].map((rect) => ({
        left: Math.ceil(rect.left),
        right: Math.floor(rect.right),
        top: Math.ceil(rect.top),
        bottom: Math.floor(rect.bottom),
      })),
    };
  });
  const image = PNG.sync.read(
      await page.screenshot({
        scale: 'css',
        style: `${selector},${selector} *{color:transparent!important;text-shadow:none!important}`,
      }),
    ),
    ink = luminance(sample.color);
  let lowest = Infinity;
  for (const line of sample.lines)
    for (let row = Math.max(0, line.top); row < Math.min(image.height, line.bottom); row++)
      for (let column = Math.max(0, line.left); column < Math.min(image.width, line.right); column++) {
        const offset = 4 * (row * image.width + column),
          bg = luminance([...image.data.subarray(offset, offset + 3)]);
        lowest = Math.min(lowest, (Math.max(bg, ink) + 0.05) / (Math.min(bg, ink) + 0.05));
      }
  expect(Number.isFinite(lowest)).toBe(true);
  return lowest;
}
async function axe(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    report.violations.map((item) => ({
      id: item.id,
      nodes: item.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })),
    })),
  ).toEqual([]);
}

test('reflujo de todos los módulos con títulos, rutas y contenido largos', async ({ page }, info) => {
  const sizes =
    info.project.name === 'movil'
      ? [
          [320, 640],
          [390, 844],
          [740, 360],
        ]
      : [
          [768, 1024],
          [1024, 768],
          [1440, 900],
        ];
  const title = 'SecuenciaEditorial'.repeat(4);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Nueva nota', exact: true })).toBeVisible();
  const ids = await page.evaluate((title) => {
    const key = 'crimson-vault:v1',
      record = JSON.parse(localStorage.getItem(key)!),
      vault = record.snapshot;
    const entity = () => ({
      id: crypto.randomUUID(),
      createdAt: '2026-03-04T11:00:00Z',
      updatedAt: '2026-03-04T11:00:00Z',
    });
    const row = Array(8).fill(title).join(' | '),
      separators = Array(8).fill('---').join(' | ');
    const note = {
      ...entity(),
      title,
      path: `Guiones/${title}/${title}.md`,
      tags: [title],
      aliases: [],
      frontmatterSource: null,
      markdown: `# ${title}\n\n| ${row} |\n| ${separators} |\n| ${row} |`,
    };
    const link = {
      ...entity(),
      title,
      platform: 'youtube',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      adaptationNotes: title,
      collectionIds: [],
      favorite: true,
    };
    const piece = {
      ...entity(),
      title,
      description: title,
      stage: 'idea',
      position: 0,
      noteId: note.id,
      inspirationId: link.id,
      scheduledFor: '2027-01-03',
      checklist: [{ id: crypto.randomUUID(), text: title, done: false }],
    };
    vault.notes = [note];
    vault.pinnedNoteIds = [note.id];
    vault.links = [link];
    vault.pipeline = [piece];
    vault.hooks = [{ ...entity(), title, category: 'hook', content: title }];
    vault.config.editorView = 'split';
    vault.config.hero.title = title;
    vault.config.hero.weeklyFocus = title;
    record.revision++;
    localStorage.setItem(key, JSON.stringify(record));
    return { note: note.id, piece: piece.id, link: link.id };
  }, title);
  const views = [
    ['/', '.hero-copy'],
    ['/boveda', '.note-tile'],
    ['/notas/' + ids.note, '.editor-grid .md-table-scroll'],
    ['/grafo', 'canvas'],
    ['/inspiracion?enlace=' + ids.link, 'cv-link-card'],
    ['/recursos', '.resource-actions'],
    ['/pipeline?pieza=' + ids.piece, '.piece-detail'],
    ['/calendario?fecha=2027-01-03', '.event'],
    ['/share?url=https://example.org/ref&title=' + title, '.feature-page h2'],
    ['/no-disponible', '.feature-page h1'],
  ];
  const failures: string[] = [];
  for (const [route, ready] of views) {
    await page.goto(route);
    await expect(page.locator(ready).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const issues = await page.evaluate(() => {
        const issues: string[] = [],
          root = document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) {
          const offenders = [...document.querySelectorAll('main *')].filter(
            (node) => node.getBoundingClientRect().right > root.clientWidth + 1,
          );
          issues.push(
            `página ${root.scrollWidth}: ` +
              offenders
                .slice(0, 4)
                .map((node) => node.className || node.tagName)
                .join(', '),
          );
        }
        const calendar = document.querySelector('.calendar-scroll');
        if (calendar && calendar.scrollWidth > calendar.clientWidth + 1)
          issues.push('no caben los siete días');
        const sheet = document.querySelector('.editor-grid'),
          editor = sheet?.querySelector('textarea'),
          preview = sheet?.querySelector('.preview');
        if (editor && preview) {
          const sourceBox = editor.getBoundingClientRect(),
            previewBox = preview.getBoundingClientRect();
          if (innerWidth <= 700 ? previewBox.top < sourceBox.bottom : previewBox.left < sourceBox.right)
            issues.push('vista dividida superpuesta');
          const table = preview.querySelector('.md-table-scroll');
          if (innerWidth <= 390 && table) {
            table.scrollLeft = table.scrollWidth;
            if (!table.scrollLeft || table.getBoundingClientRect().right > previewBox.right + 1)
              issues.push('la tabla no tiene desplazamiento local');
          }
        }
        return issues;
      });
      if (issues.length) failures.push(`${route.split('?')[0]} ${width}×${height}: ${issues.join('; ')}`);
    }
    if (route.startsWith('/calendario')) {
      const [width, height] = sizes[0];
      await page.setViewportSize({ width, height });
      await command(page.getByRole('button', { name: 'Semana', exact: true }), "Usar vista semanal");
      const days = page.locator('.calendar-grid section');
      await expect(days).toHaveCount(7);
      const event = days.last().getByRole('button', { name: title, exact: true });
      if (width <= 600) {
        const first = (await days.first().boundingBox())!,
          last = (await days.last().boundingBox())!;
        expect(last.x).toBeCloseTo(first.x, 0);
        expect(last.y).toBeGreaterThan(first.y + first.height);
        expect(await event.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
      }
      await event.click();
      await expect(page.getByLabel('Título de la pieza')).toHaveValue(title);
    }
  }
  expect(failures).toEqual([]);
});

test('menús y diálogos alcanzables en horizontal con poca altura', async ({ page }, info) => {
  await page.setViewportSize(
    info.project.name === 'movil' ? { width: 640, height: 280 } : { width: 820, height: 300 },
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByLabel('Menú de secciones').click();
  const menu = page.getByRole('navigation', { name: 'Secciones móviles' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  const links = menu.getByRole('link');
  for (const link of await links.all()) {
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
  }
  await expect(links.last()).toBeInViewport({ ratio: 1 });
  await links.last().press('Enter');
  await expect(menu).toBeHidden();
  const settings = page.getByRole('button', { name: 'Configuración', exact: true });
  await settings.click();
  const panel = page.getByRole('dialog', { name: 'Configuración' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  const branch = panel.getByRole('textbox', { name: 'Rama', exact: true });
  await branch.focus();
  await expect(branch).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
  await expect(palette.getByRole('combobox')).toBeFocused();
  expect(await palette.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
  const last = palette.getByRole('option').last();
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(palette.getByRole('heading')).toBeInViewport({ ratio: 1 });
});

test('temas, contraste renderizado, foco y lector virtual sobre el DOM real', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Humus Inspiration.' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.route('**/__test_reader.mjs', (route) =>
    route.fulfill({
      path: require.resolve('@guidepup/virtual-screen-reader/browser.js'),
      contentType: 'text/javascript',
    }),
  );
  const spoken = await page.evaluate(async () => {
    const modulePath = '/__test_reader.mjs';
    const { virtual } = await import(modulePath);
    await virtual.start({ container: document.body });
    try {
      for (let index = 0; index < 250; index++) {
        if ((await virtual.lastSpokenPhrase()) === 'end of document') break;
        await virtual.next();
      }
      return (await virtual.spokenPhraseLog()) as string[];
    } finally {
      await virtual.stop();
    }
  });
  for (const name of ['Humus Inspiration', 'Paleta de comandos', 'Pomodoro', 'Bóveda de ideas'])
    expect(spoken.join('\n')).toContain(name);
  for (const theme of ['crimson', 'violet']) {
    if (theme === 'violet') {
      await page.getByRole('button', { name: 'Configuración', exact: true }).click();
      await command(page.getByRole('button', { name: 'Violeta', exact: true }), "Cambiar tema");
      await axe(page);
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await axe(page);
    const measurements: Record<string, number> = {};
    for (const [selector, minimum] of [
      ['.hero-copy h1', 3],
      ['.hero-copy h1 span', 3],
      ['.hero-copy p', 4.5],
      ['.hero-actions .primary', 4.5],
      ['.card-body h3', 4.5],
    ] as const) {
      measurements[selector] = await contrast(page, selector);
      expect(measurements[selector], `${theme} ${selector}`).toBeGreaterThanOrEqual(minimum);
    }
    await info.attach('contrastes-' + theme, {
      body: JSON.stringify(measurements),
      contentType: 'application/json',
    });
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await axe(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath(theme + '.png') });
  }
});

test('zoom de página y reflujo a 200% sin desbordamiento ni controles superpuestos', async ({
  page,
}, info) => {
  const screen = page.viewportSize()!;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Humus Inspiration.' })).toBeVisible();
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  expect(await page.evaluate(() => visualViewport!.scale)).toBeCloseTo(2, 1);
  await devtools.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await devtools.detach();
  await page.setViewportSize({ width: Math.floor(screen.width / 2), height: Math.floor(screen.height / 2) });
  for (const theme of ['Carmesí', 'Violeta']) {
    const trigger = page.getByRole('button', { name: 'Configuración', exact: true });
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Configuración' });
    await command(panel.getByRole('button', { name: theme, exact: true }), "Cambiar tema");
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    const geometry = await page.evaluate(() => {
      const toolbar = document.querySelector('header.capsule')!,
        controls = [...toolbar.querySelectorAll('button, summary')]
          .filter((node) => node.getBoundingClientRect().width > 0)
          .map((node) => node.getBoundingClientRect());
      return {
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
        fits: controls.every((rect) => rect.left >= 0 && rect.right <= innerWidth + 1),
        overlap: controls.some((rect, index) =>
          controls
            .slice(index + 1)
            .some(
              (other) =>
                Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > 1 &&
                Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > 1,
            ),
        ),
      };
    });
    expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
    expect(geometry.fits).toBe(true);
    expect(geometry.overlap).toBe(false);
    await page.screenshot({ path: info.outputPath('zoom-' + theme + '.png') });
  }
});
