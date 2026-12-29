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
      await page.getByRole('button', { name: 'Violeta', exact: true }).click();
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
    await panel.getByRole('button', { name: theme, exact: true }).click();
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
