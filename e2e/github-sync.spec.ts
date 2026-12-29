import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, Page, test } from '@playwright/test';
import { GitHubRepository, sandboxConfig } from '../testing/github-repository';

test.use({ serviceWorkers: 'block' });
const secretKey = 'crimson-vault:github:v1',
  vaultKey = 'crimson-vault:v1';

async function intercept(page: Page, repo: GitHubRepository) {
  await page.route('**/*', (route) =>
    ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request(),
      headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
        'access-control-allow-headers': 'authorization,accept,content-type,x-github-api-version',
      };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (repo.offline) {
      await route.abort('internetdisconnected');
      return;
    }
    const result = repo.respond(
      request.url(),
      request.method(),
      new Headers(await request.allHeaders()),
      request.postData() ?? undefined,
    );
    await route.fulfill({
      status: result.status,
      headers,
      ...(result.body === undefined
        ? {}
        : { contentType: 'application/json', body: JSON.stringify(result.body) }),
    });
  });
}
const card = (page: Page) =>
  page.getByRole('region', { name: 'Sincronización en la nube (GitHub)', exact: true });
async function form(page: Page, basePath = '', remember = true) {
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  const cloud = card(page);
  await expect(cloud.getByRole('textbox', { name: 'Rama', exact: true })).toHaveValue('main');
  await cloud.getByRole('textbox', { name: 'Usuario / Organización' }).fill(sandboxConfig.owner);
  await cloud.getByRole('textbox', { name: 'Repositorio', exact: true }).fill(sandboxConfig.repo);
  await cloud.getByRole('textbox', { name: 'Rama', exact: true }).fill('');
  await cloud.getByRole('textbox', { name: 'Carpeta base (opcional)' }).fill(basePath);
  const token = cloud.getByLabel('Fine-grained Personal Access Token');
  await expect(token).toHaveAttribute('type', 'password');
  await token.fill(sandboxConfig.token);
  await expect(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' })).toBeChecked();
  if (!remember) await cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }).uncheck();
  return cloud;
}

test('prueba y confirma GitHub, guarda Markdown, reanuda y resuelve un 409 con el SHA revisado', async ({
  page,
}) => {
  const repo = new GitHubRepository(),
    readme = repo.files.get('README.md');
  await intercept(page, repo);
  await page.goto('/');
  const cloud = await form(page);
  const token = cloud.getByLabel('Fine-grained Personal Access Token');
  await cloud.getByRole('button', { name: 'Mostrar token' }).click();
  await expect(token).toHaveAttribute('type', 'text');
  await cloud.getByRole('button', { name: 'Ocultar token' }).click();
  await cloud.getByRole('button', { name: 'Probar conexión' }).click();
  await expect(cloud.getByText('Lectura y permiso de escritura verificados en master.')).toBeVisible();
  await expect(cloud.getByLabel('Rama', { exact: true })).toHaveValue('master');
  expect(repo.writes).toHaveLength(0);
  await cloud.getByRole('button', { name: 'Conectar y sincronizar' }).click();
  await expect(cloud.getByText(/Se inicializará GitHub/)).toBeVisible();
  expect(repo.writes).toHaveLength(0);
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  expect(repo.writes.map((write) => write.path)).toEqual(['hub-config.json']);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Nueva nota', exact: true }).click();
  const body = page.getByRole('textbox', { name: 'Markdown de la nota' });
  await body.fill('Guion: ¡mañana! 🎥');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  const note = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).snapshot.notes[0] as { path: string; id: string },
    vaultKey,
  );
  await expect.poll(() => repo.files.get(note.path)?.text).toContain('Guion: ¡mañana! 🎥');
  await page.reload();
  await expect(body).toHaveValue('Guion: ¡mañana! 🎥');
  const before = repo.files.get(note.path)!.text,
    remote = before.replace('Guion: ¡mañana! 🎥', 'Edición desde GitHub');
  repo.race = { path: note.path, text: remote, status: 409 };
  const count = repo.writes.length;
  await body.fill('Versión local 📝');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText('conflicto 409');
  expect(repo.writes).toHaveLength(count);
  const badge = page.getByRole('button', { name: /Sincronización: GitHub Cloud · conflicto 409/ });
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  await expect(badge).toBeVisible();
  await page.reload();
  await expect(badge).toBeVisible();
  await badge.click();
  const review = card(page);
  await review.getByText('Comparar versiones', { exact: true }).click();
  await expect(review.locator('pre').first()).toContainText('Versión local 📝');
  await expect(review.locator('pre').last()).toContainText('Edición desde GitHub');
  const finalSha = repo.put(note.path, remote + ' de nuevo');
  await review.getByRole('button', { name: 'Conservar local' }).click();
  await expect(review.getByText(/409: conflicto/).first()).toBeVisible();
  await expect(review.locator('pre').last()).toContainText('de nuevo');
  expect(repo.writes).toHaveLength(count);
  await review.getByRole('button', { name: 'Conservar local' }).click();
  await expect(review.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  expect(repo.writes.at(-1)).toMatchObject({
    method: 'PUT',
    path: note.path,
    sha: finalSha,
    branch: 'master',
  });
  expect(repo.files.get(note.path)?.text).toContain('Versión local 📝');
  expect(repo.files.get('README.md')).toEqual(readme);
  const storage = await page.evaluate(
    ([vaultKey, secretKey]) => ({
      snapshot: localStorage.getItem(vaultKey),
      remembered: !!localStorage.getItem(secretKey),
      session: !!sessionStorage.getItem(secretKey),
    }),
    [vaultKey, secretKey],
  );
  expect(storage.remembered).toBe(true);
  expect(storage.session).toBe(false);
  expect(storage.snapshot).not.toContain(sandboxConfig.token);
  expect([...repo.files.values()].some((file) => file.text.includes(sandboxConfig.token))).toBe(false);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar respaldo', exact: true }).click(),
  ]);
  const backup = await readFile((await download.path())!, 'utf8');
  expect(backup).not.toContain(sandboxConfig.token);
  expect(JSON.parse(backup).snapshot.notes[0].markdown).toBe('Versión local 📝');
});

test('confirmación de reemplazo, sesión exclusiva, errores de cápsula y desconexión sin borrados', async ({
  page,
}) => {
  const repo = new GitHubRepository();
  await intercept(page, repo);
  await page.goto('/');
  await page.getByRole('button', { name: 'Nueva nota', exact: true }).click();
  await page.getByRole('textbox', { name: 'Markdown de la nota' }).fill('Solo en mi equipo');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await page.getByRole('link', { name: 'Centro de mando' }).click();
  const local = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).snapshot, vaultKey);
  const { notes, ...catalog } = local;
  expect(notes).toHaveLength(1);
  const remoteId = randomUUID();
  repo.put(
    'vault/hub-config.json',
    JSON.stringify({
      ...catalog,
      vaultId: randomUUID(),
      noteIndex: [{ id: remoteId, path: 'Ideas/Remota.md' }],
    }),
  );
  repo.put('vault/Ideas/Remota.md', 'Otra bóveda');
  repo.put('fuera.md', 'Ajeno');
  const cloud = await form(page, 'vault', false);
  repo.rejectProbe = true;
  await cloud.getByRole('button', { name: 'Probar conexión' }).click();
  await expect(cloud.getByText(/403: acceso denegado/)).toBeVisible();
  repo.rejectProbe = false;
  await cloud.getByRole('button', { name: 'Conectar y sincronizar' }).click();
  await expect(cloud.getByText(/puede reemplazarse la copia local/)).toBeVisible();
  await cloud.getByRole('button', { name: 'Cancelar conexión' }).click();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).snapshot, vaultKey)).toEqual(
    local,
  );
  expect(repo.writes).toHaveLength(0);
  await cloud.getByRole('button', { name: 'Conectar y sincronizar' }).click();
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  const scopes = () =>
    page.evaluate((key) => [!!localStorage.getItem(key), !!sessionStorage.getItem(key)], secretKey);
  expect(await scopes()).toEqual([false, true]);
  await cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }).check();
  expect(await scopes()).toEqual([true, false]);
  await cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }).uncheck();
  expect(await scopes()).toEqual([false, true]);
  await page.reload();
  await page.getByRole('button', { name: 'Sincronización: GitHub Cloud · conectado', exact: true }).click();
  await expect(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' })).not.toBeChecked();
  await expect(cloud.getByLabel('Fine-grained Personal Access Token')).toHaveAttribute('type', 'password');
  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    'https://api.github.com/**/branches/master',
    async (route) => {
      await paused;
      await route.fallback();
    },
    { times: 1 },
  );
  try {
    await cloud.getByRole('button', { name: 'Sincronizar ahora' }).click();
    await expect(page.locator('.sync-indicator')).toHaveAttribute(
      'aria-label',
      'Sincronización: GitHub Cloud · sincronizando',
    );
  } finally {
    release();
  }
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  for (const status of [401, 403, 404]) {
    repo.deny = status;
    await cloud.getByRole('button', { name: 'Sincronizar ahora' }).click();
    await expect(cloud.getByRole('status')).toContainText(String(status));
    await expect(page.locator('.sync-indicator')).toHaveAttribute(
      'aria-label',
      new RegExp(`GitHub Cloud · ${status}`),
    );
  }
  repo.deny = 0;
  repo.offline = true;
  await cloud.getByRole('button', { name: 'Sincronizar ahora' }).click();
  await expect(cloud.getByRole('status')).toContainText('sin conexión');
  repo.offline = false;
  await cloud.getByRole('button', { name: 'Sincronizar ahora' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  const writes = repo.writes.length;
  await cloud.getByRole('button', { name: 'Desconectar', exact: true }).click();
  await expect(cloud.getByRole('button', { name: 'Sincronizar ahora' })).toHaveCount(0);
  expect(await scopes()).toEqual([false, false]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sincronización: Solo local' })).toBeVisible();
  expect(repo.writes).toHaveLength(writes);
  const restored = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).snapshot.notes,
    vaultKey,
  );
  expect(restored).toHaveLength(1);
  expect(restored[0]).toMatchObject({ id: remoteId, markdown: 'Otra bóveda' });
});
