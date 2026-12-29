import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, Page, test } from '@playwright/test';
import { GitHubRepository, sandboxConfig } from '../testing/github-repository';
import {transferPng} from '../testing/image-transfer';
import {saveAndReopen} from '../testing/note-navigation';
import { command, answer } from '../testing/confirm-action';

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
async function centeredAction(page: Page, name: string) {
  const overlay = page.getByRole('progressbar', { name, exact: true });
  const spinner = overlay.locator('.action-spinner');
  await expect(spinner).toBeVisible();
  await expect(overlay.getByText(name, { exact: true })).toBeVisible();
  await expect(page.locator('.action-spinner:visible')).toHaveCount(1);
  expect(await overlay.evaluate(element => element.matches(':popover-open'))).toBe(true);
  expect(await spinner.evaluate(element => {
    const box = element.getBoundingClientRect();
    return Math.abs(box.x + box.width / 2 - innerWidth / 2) <= 1 &&
      Math.abs(box.y + box.height / 2 - innerHeight / 2) <= 1;
  })).toBe(true);
  return spinner;
}
async function form(page: Page, basePath = '', remember = true, repository = sandboxConfig.repo) {
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  const cloud = card(page);
  await expect(cloud.getByRole('textbox', { name: 'Rama', exact: true })).toHaveValue('main');
  await cloud.getByRole('textbox', { name: 'Usuario / Organización' }).fill(sandboxConfig.owner);
  await cloud.getByRole('textbox', { name: 'Repositorio', exact: true }).fill(repository);
  await cloud.getByRole('textbox', { name: 'Rama', exact: true }).fill('');
  await cloud.getByRole('textbox', { name: 'Carpeta base (opcional)' }).fill(basePath);
  const token = cloud.getByLabel('Fine-grained Personal Access Token');
  await expect(token).toHaveAttribute('type', 'password');
  await token.fill(sandboxConfig.token);
  await expect(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' })).toBeChecked();
  if (!remember) await command(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }), "Cambiar retención del acceso");
  return cloud;
}

test('guardar muestra progreso, espera el Markdown confirmado y vuelve a su carpeta', async ({ page }) => {
  const repo = new GitHubRepository(true, 'archivo-de-prueba'),
    path = 'Guiones/Serie/Prueba.md',
    id = randomUUID();
  repo.put(path, `---\ncv-id: ${id}\ntitle: Prueba\nexterno: azul # conservar\n---\nOriginal`);
  await intercept(page, repo);
  await page.goto('/');
  const cloud = await form(page, '', true, repo.repository);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  await page.keyboard.press('Escape');
  await page.goto('/notas/' + id);
  const body = page.getByLabel('Markdown de la nota'),
    save = page.getByRole('button', { name: 'Guardar nota', exact: true });
  await expect(body).toHaveValue('Original');
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const matcher = (url: URL) => decodeURIComponent(url.pathname).endsWith('/contents/' + path);
  await page.route(matcher, async (route) => {
    if (route.request().method() === 'PUT') await held;
    await route.fallback();
  });
  repo.writes.length = 0;
  try {
    await body.fill('## Confirmado\n\n`[[Literal]]`');
    await command(save, 'Guardar nota');
    const pending = page.getByRole('button', { name: 'Guardando…', exact: true });
    await expect(pending).toBeDisabled();
    await expect(pending).toHaveAttribute('aria-busy', 'true');
    const spinner = await centeredAction(page, 'Guardando nota…');
    await expect(spinner).toHaveCSS('animation-name', 'action-spin');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(spinner).toHaveCSS('animation-name', 'none');
    await expect(page).toHaveURL(new RegExp('/notas/' + id + '$'));
    expect(repo.files.get(path)!.text).toContain('Original');
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'Bóveda de ideas' })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Ruta de la bóveda' })
      .getByRole('button', { name: 'Serie', exact: true }),
  ).toHaveAttribute('aria-current', 'location');
  await expect(page.getByRole('status').filter({ hasText: 'Nota guardada: Prueba.' })).toBeVisible();
  expect(repo.writes.filter((write) => write.path === path)).toHaveLength(1);
  const raw = repo.files.get(path)!.text;
  expect(raw).toContain('externo: azul # conservar');
  expect(raw).toContain(id);
  expect(raw.endsWith('## Confirmado\n\n`[[Literal]]`')).toBe(true);
  await page.unroute(matcher);
  await page
    .getByRole('list', { name: 'Notas de la carpeta' })
    .getByRole('link', { name: 'Prueba', exact: true })
    .click();
  await expect(body).toHaveValue('## Confirmado\n\n`[[Literal]]`');
  let releaseNext!: () => void;
  const heldAgain = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  await page.route(matcher, async (route) => {
    if (route.request().method() === 'PUT') await heldAgain;
    await route.fallback();
  });
  try {
    await expect(page.locator('.action-overlay')).toBeHidden();
    const autosave = page.waitForRequest(request => request.method() === 'PUT' && matcher(new URL(request.url())));
    await body.fill('Primera edición');
    await autosave;
    await expect(page.locator('.action-overlay')).toBeHidden();
    await command(save, 'Guardar nota');
    await expect(page.getByRole('button', { name: 'Guardando…', exact: true })).toBeDisabled();
    await body.fill('Segunda edición durante el guardado');
  } finally {
    releaseNext();
  }
  await expect(page.getByRole('alert')).toContainText('Hay cambios posteriores');
  await expect(page).toHaveURL(new RegExp('/notas/' + id + '$'));
  await expect.poll(() => repo.files.get(path)!.text).toContain('Segunda edición durante el guardado');
  await expect(body).toHaveValue('Segunda edición durante el guardado');
  await command(save, 'Guardar nota');
  await expect(page).toHaveURL((url) => url.pathname === '/boveda');
  await page
    .getByRole('list', { name: 'Notas de la carpeta' })
    .getByRole('link', { name: 'Prueba', exact: true })
    .click();
  await expect(body).toHaveValue('Segunda edición durante el guardado');
  repo.offline = true;
  await body.fill('Última versión sin red');
  await command(save, 'Guardar nota');
  await expect(page.getByRole('alert')).toContainText('No se confirmó el guardado en el destino');
  await expect(page.locator('.action-overlay')).toBeHidden();
  await expect(page).toHaveURL(new RegExp('/notas/' + id + '$'));
  expect(repo.files.get(path)!.text).not.toContain('Última versión sin red');
  repo.offline = false;
  await command(save, 'Guardar nota');
  await expect(page).toHaveURL((url) => url.pathname === '/boveda');
  expect(repo.files.get(path)!.text.endsWith('Última versión sin red')).toBe(true);
});

test('el navegador recuerda el destino probado sin token y reanuda solo la conexión confirmada con consentimiento', async ({
  page,
  context,
}) => {
  const repo = new GitHubRepository(true, 'archivo-de-prueba');
  await intercept(page, repo);
  await page.goto('/');
  const original = await form(page, 'datos', true, repo.repository);
  await command(original.getByRole('button', { name: 'Probar conexión' }), "Probar conexión");
  await expect(page.locator('.app-toast').getByRole('status')).toContainText('verificados en master');
  expect(repo.writes).toHaveLength(0);
  expect(
    await page.evaluate((key) => !!localStorage.getItem(key) || !!sessionStorage.getItem(key), secretKey),
  ).toBe(false);
  await page.close();
  const reopen = async () => {
    const tab = await context.newPage();
    await intercept(tab, repo);
    await tab.goto('/');
    await expect(tab.getByRole('heading', { name: 'Humus Inspiration.' })).toBeVisible();
    return tab;
  };
  const next = await reopen();
  await next.getByRole('button', { name: 'Configuración', exact: true }).click();
  const cloud = card(next);
  await expect(cloud.getByLabel('Repositorio', { exact: true })).toHaveValue(repo.repository);
  await expect(cloud.getByLabel('Carpeta base (opcional)')).toHaveValue('datos');
  await expect(cloud.getByLabel('Rama', { exact: true })).toHaveValue('master');
  await expect(cloud.getByLabel('Fine-grained Personal Access Token')).toHaveValue('');
  await cloud.getByLabel('Fine-grained Personal Access Token').fill(sandboxConfig.token);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  await next.close();
  const active = await reopen();
  await active.getByRole('button', { name: 'Sincronización: GitHub Cloud · conectado', exact: true }).click();
  const remembered = card(active);
  await expect(remembered.getByLabel('Repositorio', { exact: true })).toHaveValue(repo.repository);
  await expect(remembered.getByRole('checkbox', { name: 'Recordar en este navegador' })).toBeChecked();
  await command(remembered.getByLabel('Recordar en este navegador'), "Cambiar retención del acceso");
  expect(
    await active.evaluate((key) => [!!localStorage.getItem(key), !!sessionStorage.getItem(key)], secretKey),
  ).toEqual([false, true]);
  await active.close();
  const sessionEnded = await reopen();
  await sessionEnded.getByRole('button', { name: 'Configuración', exact: true }).click();
  const expired = card(sessionEnded);
  await expect(expired.getByLabel('Fine-grained Personal Access Token')).toHaveValue('');
  await expect(expired.getByLabel('Repositorio', { exact: true })).toHaveValue('');
  await expect(expired.getByRole('button', { name: 'Sincronizar ahora' })).toHaveCount(0);
  const count = repo.writes.length;
  await command(expired.getByRole('button', { name: 'Desconectar', exact: true }), "Desconectar GitHub");
  await expect(expired.getByRole('button', { name: 'Desconectar', exact: true })).toHaveCount(0);
  expect(repo.writes).toHaveLength(count);
  await sessionEnded.close();
});

test('explorador avanzado mueve una nota por CDK, renombra la rama y conserva el wikilink en GitHub',async({page},info)=>{
  const repo=new GitHubRepository(true,'HumusData'),prefix='vault/',source='Inbox/Plano.md',reference='Ideas/Referencia.md';
  repo.put(prefix+source,'---\ntitle: Plan de rodaje\netiqueta-externa: conservar\n---\nSecuencia de apertura. #serie');
  repo.put(prefix+reference,'---\ntitle: Referencia principal\n---\nVéase [[Inbox/Plano|Abrir plano]]. Ejemplo: `[[Inbox/Plano]]`.');repo.put(prefix+'Ideas/adjunto.txt','intacto');
  await intercept(page,repo);await page.goto('/');const cloud=await form(page,'vault',false,repo.repository);await command(cloud.getByRole('button',{name:'Conectar y sincronizar'}), "Consultar destino de GitHub");await cloud.getByRole('button',{name:'Confirmar sincronización'}).click();await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');await page.keyboard.press('Escape');
  await page.getByRole('link',{name:/Abrir bóveda/}).click();const tree=page.getByRole('tree'),dialog=page.getByRole('dialog'),crumbs=page.getByRole('navigation',{name:'Ruta de la bóveda'}),cards=page.getByRole('list',{name:'Notas de la carpeta'});
  if(info.project.name==='movil')await page.getByRole('button',{name:'Mostrar árbol',exact:true}).click();
  const menu=async(path:string)=>{await tree.getByRole('button',{name:'Opciones de '+path,exact:true}).click();await expect(dialog.getByRole('heading',{name:'Organizar',exact:true})).toBeVisible();};
  const child=async(parent:string,name:string)=>{await menu(parent);await dialog.getByRole('button',{name:'Crear subcarpeta',exact:true}).click();await dialog.getByRole('textbox',{name:'Nombre de la subcarpeta'}).fill(name);await dialog.getByRole('button',{name:'Crear carpeta',exact:true}).click();await expect(dialog).toBeHidden();await expect(crumbs.getByRole('button',{name,exact:true})).toHaveAttribute('aria-current','location');};
  await child('Guiones','YouTube');await child('Guiones/YouTube','2026');const folder='Guiones/YouTube/2026',dest=folder+'/Plano.md';await menu(folder);await dialog.getByRole('button',{name:'Personalizar carpeta'}).click();await dialog.getByRole('button',{name:'Icono Vídeo',exact:true}).click();await dialog.getByRole('button',{name:'Color Cian',exact:true}).click();await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();await expect(dialog).toBeHidden();
  await menu(folder);await command(dialog.getByRole('button',{name:'Fijar carpeta',exact:true}), "Cambiar elemento fijado");await expect(dialog).toBeHidden();await expect(page.getByRole('button',{name:'Ir a carpeta fijada: '+folder})).toBeVisible();
  const catalog=()=>JSON.parse(repo.files.get(prefix+'hub-config.json')!.text);await expect.poll(()=>catalog().folderMeta[folder]).toMatchObject({icon:'video',color:'#79C8CE',pinned:true});const id=catalog().noteIndex.find((item:{path:string})=>item.path===source).id;
  expect(repo.files.has(prefix+dest)).toBe(false);const mobile=info.project.name==='movil';
  if(mobile)await tree.getByRole('button',{name:'Expandir Inbox',exact:true}).click();else await crumbs.getByRole('button',{name:'Bóveda',exact:true}).click();
  const handle=mobile?tree.getByRole('treeitem',{name:'Plan de rodaje',exact:true}).locator('.grip'):cards.getByRole('listitem').filter({has:page.getByRole('link',{name:'Plan de rodaje',exact:true})}).locator('.grip'),target=tree.locator(`[data-folder="${folder}"]`);
  await tree.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await handle.scrollIntoViewIfNeeded();await target.scrollIntoViewIfNeeded();const start=(await handle.boundingBox())!,end=(await target.boundingBox())!;
  const from={x:start.x+start.width/2,y:start.y+start.height/2},to={x:end.x+end.width/2,y:end.y+end.height/2};const sha=repo.files.get(prefix+source)!.sha;repo.writes.length=0;
  if(info.project.name==='movil'){const touch=await page.context().newCDPSession(page);try{await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});for(let step=1;step<=20;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(to.x-from.x)*step/20,y:from.y+(to.y-from.y)*step/20}]});await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}finally{await touch.detach();}}
  else{await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(from.x+9,from.y,{steps:4});await page.mouse.move(to.x,to.y,{steps:18});await page.mouse.up();}
  expect(repo.writes).toEqual([]);await answer(page,'Mover a carpeta');
  await expect.poll(()=>catalog().noteIndex.find((item:{id:string})=>item.id===id)?.path).toBe(dest);expect(repo.writes.map(write=>[write.method,write.path])).toEqual([['PUT',prefix+dest],['PUT',prefix+reference],['DELETE',prefix+source],['PUT',prefix+'hub-config.json']]);expect(repo.writes[0].sha).toBeUndefined();expect(repo.writes[2].sha).toBe(sha);
  await command(cards.getByRole('button',{name:'Fijar Plan de rodaje',exact:true}), "Cambiar nota fijada");await expect.poll(()=>catalog().pinnedNoteIds).toContain(id);await menu('Guiones/YouTube');await dialog.getByRole('button',{name:'Cambiar nombre',exact:true}).click();await dialog.getByRole('textbox',{name:'Nuevo nombre'}).fill('Canal');await dialog.getByRole('button',{name:'Guardar cambios',exact:true}).click();await expect(dialog).toBeHidden();
  await expect(page.getByRole('button',{name:'Ir a carpeta fijada: Guiones/Canal/2026'})).toBeVisible();expect(repo.files.get(prefix+reference)?.text).toContain('[[Guiones/Canal/2026/Plano|Abrir plano]]');expect(repo.files.get(prefix+reference)?.text).toContain('`[[Inbox/Plano]]`');expect(repo.files.get(prefix+'Guiones/Canal/2026/Plano.md')?.text).toContain('etiqueta-externa: conservar');expect(repo.files.get(prefix+'Ideas/adjunto.txt')?.text).toBe('intacto');
  await command(page.getByRole('button',{name:'Lista compacta'}), "Usar lista compacta");await page.reload();await expect(page.getByRole('button',{name:'Lista compacta'})).toHaveAttribute('aria-pressed','true');await cards.getByRole('link',{name:'Referencia principal'}).click();await page.getByRole('link',{name:'Abrir plano',exact:true}).click();await expect(page).toHaveURL(new RegExp('/notas/'+id+'$'));await expect(page.getByRole('textbox',{name:'Título',exact:true})).toHaveValue('Plan de rodaje');
});

test('pegado de imagen offline y restauración histórica usan bytes y SHA vigentes en GitHub',async({page})=>{
  const repo=new GitHubRepository(true,'archivo-de-prueba'),path='vault/Inbox/Plano.md',id=randomUUID(),oldCommit='e'.repeat(40),oldBlob='d'.repeat(40),old=`---\ncv-id: ${id}\ntitle: Plano\nextra: mantener\n---\nGuion anterior`;repo.put(path,old.replace('anterior','actual'));await intercept(page,repo);
  let uploaded='',binaryPath='';let lists=0;await page.route('https://api.github.com/**',async route=>{const req=route.request(),url=new URL(req.url()),name=decodeURIComponent(url.pathname),headers={'access-control-allow-origin':'*'};if(req.method()==='OPTIONS')return route.fallback();if(repo.offline)return route.abort('internetdisconnected');let value:unknown;
    if(name.endsWith('/commits')){expect(url.searchParams.get('path')).toBe(path);expect(url.searchParams.get('sha')).toBe('master');lists++;value=[{sha:oldCommit,commit:{message:'Guion inicial',author:{date:'2026-01-02T00:00:00Z'}}}];}
    else if(name.includes('/contents/vault/assets/')){if(req.method()==='PUT'){const body=req.postDataJSON();expect(body.sha).toBeUndefined();uploaded=body.content;binaryPath=name.split('/contents/')[1];value={content:{sha:'c'.repeat(40)}};}else if(uploaded)value={type:'file',path:binaryPath,size:Buffer.from(uploaded,'base64').length,sha:'c'.repeat(40),encoding:'base64',content:uploaded};else return route.fulfill({status:404,headers});}
    else if(name.endsWith('/contents/'+path)&&req.method()==='GET'&&url.searchParams.get('ref')===oldCommit)value={type:'file',path,size:Buffer.byteLength(old),sha:oldBlob,encoding:'base64',content:Buffer.from(old).toString('base64')};else return route.fallback();return route.fulfill({status:200,headers,json:value});});
  await page.goto('/');const cloud=await form(page,'vault',false,repo.repository);await command(cloud.getByRole('button',{name:'Conectar y sincronizar'}), "Consultar destino de GitHub");await cloud.getByRole('button',{name:'Confirmar sincronización'}).click();await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');await page.keyboard.press('Escape');await page.goto('/notas/'+id);const body=page.getByLabel('Markdown de la nota');await expect(body).toHaveValue('Guion actual');await body.focus();await body.press('End');repo.offline=true;const original=await transferPng(body,'paste');await expect.poll(()=>body.inputValue()).toContain('Guion actual![camara norte](../assets/');await command(page.getByRole('button',{name:'Guardar nota'}), "Guardar nota");await expect(page.getByRole('main').getByRole('status').first()).toContainText('sin conexión');expect(uploaded).toBe('');await page.reload();await expect(page.getByRole('img',{name:'camara norte'})).toHaveJSProperty('naturalWidth',3);
  repo.offline=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));await expect.poll(()=>repo.files.get(path)?.text).toContain('![camara norte]');expect(uploaded).toBe(original);expect(binaryPath).toMatch(/^vault\/assets\/camara-norte-/);const live=repo.files.get(path)!.sha;
  await page.evaluate(async asset=>{const vault=JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot.vaultId;await new Promise<void>((resolve,reject)=>{const open=indexedDB.open('humus-vault-images');open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result,tr=db.transaction('images','readwrite');tr.objectStore('images').delete([vault,asset]);tr.oncomplete=()=>{db.close();resolve();};tr.onerror=()=>reject(tr.error);};});},binaryPath.slice('vault/'.length));
  const remoteRead=page.waitForRequest(req=>req.method()==='GET'&&new URL(req.url()).pathname.includes('/contents/vault/assets/'));await page.reload();await remoteRead;await expect(page.getByRole('img',{name:'camara norte'})).toHaveJSProperty('naturalWidth',3);
  await command(page.getByRole('button',{name:'Historial',exact:true}), "Consultar historial");const history=page.getByRole('dialog',{name:'Historial'});await history.getByRole('combobox',{name:'Versión',exact:true}).selectOption(oldCommit);await expect(history.locator('.diff .add')).toContainText(['Guion anterior']);await expect(history.locator('.diff .remove')).toContainText(['Guion actual']);await history.getByRole('button',{name:'Restaurar versión'}).click();await expect(history).toBeHidden();await expect(body).toHaveValue('Guion anterior');expect(lists).toBe(1);expect(repo.writes.filter(write=>write.path===path).at(-1)?.sha).toBe(live);expect(repo.files.get(path)?.text).toContain('extra: mantener');
});

test('eliminación de notas desde menú, lote y editor conserva adjuntos y publica el catálogo al final', async ({
  page,
}) => {
  const repo = new GitHubRepository(true, 'archivo-de-prueba');
  await intercept(page, repo);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Nueva nota', exact: true })).toBeVisible();
  const base = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).snapshot, vaultKey);
  const { notes, ...portable } = base;
  expect(notes).toHaveLength(0);
  const prefix = 'datos/',
    index = ['A', 'B', 'C', 'D', 'Referencia'].map((title) => ({
      id: randomUUID(),
      path: 'Guiones/' + title + '.md',
    })),
    time = '2026-03-01T10:00:00.000Z';
  const piece = {
    id: randomUUID(),
    createdAt: time,
    updatedAt: time,
    title: 'Pieza vinculada',
    description: '',
    scheduledFor: null,
    noteId: index[0].id,
    inspirationId: null,
    checklist: [],
    stage: 'idea',
    position: 0,
  };
  const shas = index.map((note, pos) =>
    repo.put(
      prefix + note.path,
      `---\ncv-id: ${note.id}\ntitle: ${pos === 4 ? 'Referencia' : String.fromCharCode(65 + pos)}\n---\n` +
        (pos === 4 ? '[[Guiones/A]] y `[[Guiones/A]]`' : 'Borrador'),
    ),
  );
  repo.put(
    prefix + 'hub-config.json',
    JSON.stringify({ ...portable, noteIndex: index, pipeline: [piece], pinnedNoteIds: [index[0].id] }),
  );
  repo.put(prefix + 'Guiones/Audio.wav', 'AUDIO SINTÉTICO');
  const reference = repo.files.get(prefix + index[4].path);
  const cloud = await form(page, 'datos', false, repo.repository);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Abrir bóveda/ }).click();
  const cards = page.getByRole('list', { name: 'Notas de la carpeta' }),
    dialog = page.getByRole('dialog'),
    catalog = () => JSON.parse(repo.files.get(prefix + 'hub-config.json')!.text);
  const menu = async () => {
    await cards.getByRole('button', { name: 'Organizar nota A', exact: true }).click();
    await dialog.getByRole('button', { name: 'Eliminar nota', exact: true }).click();
  };
  repo.writes.length = 0;
  await menu();
  await expect(dialog).toContainText(index[0].path);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  expect(repo.writes).toEqual([]);
  await menu();
  let releaseDelete!: () => void;
  const holdDelete = new Promise<void>(resolve => { releaseDelete = resolve; });
  await page.route(url => decodeURIComponent(url.pathname).endsWith('/contents/' + prefix + index[0].path), async route => {
    if (route.request().method() === 'DELETE') await holdDelete;
    await route.fallback();
  });
  try {
    await dialog.getByRole('button', { name: 'Confirmar eliminación' }).click();
    await centeredAction(page, 'Eliminando nota…');
    await expect(dialog.getByRole('progressbar', { name: 'Eliminando nota…' })).toBeVisible();
    expect(repo.writes).toEqual([]);
  } finally { releaseDelete(); }
  await expect(dialog).toBeHidden();
  expect(repo.writes.map((write) => [write.method, write.path])).toEqual([
    ['DELETE', prefix + index[0].path],
    ['PUT', prefix + 'hub-config.json'],
  ]);
  expect(repo.writes[0].sha).toBe(shas[0]);
  expect(catalog().pipeline[0]).toMatchObject({ id: piece.id, noteId: null });
  expect(catalog().pinnedNoteIds).toEqual([]);
  repo.writes.length = 0;
  for (const title of ['B', 'C'])
    await cards.getByRole('checkbox', { name: 'Seleccionar ' + title, exact: true }).check();
  await page.getByRole('button', { name: 'Eliminar selección' }).click();
  await expect(dialog).toContainText('Guiones/B.md');
  await expect(dialog).toContainText('Guiones/C.md');
  await dialog.getByRole('button', { name: 'Confirmar eliminación' }).click();
  await expect(dialog).toBeHidden();
  expect(
    repo.writes
      .slice(0, -1)
      .map((write) => [write.method, write.path, write.sha])
      .sort(),
  ).toEqual([1, 2].map((pos) => ['DELETE', prefix + index[pos].path, shas[pos]]).sort());
  expect(repo.writes.at(-1)?.path).toBe(prefix + 'hub-config.json');
  await cards.getByRole('link', { name: 'D', exact: true }).click();
  const body = page.getByLabel('Markdown de la nota');
  await body.fill('Cambio en curso');
  await command(page.getByRole('button', { name: 'Eliminar nota', exact: true }), 'Eliminar nota', false);
  await expect(body).toHaveValue('Cambio en curso');
  await command(page.getByRole('button', { name: 'Eliminar nota', exact: true }), 'Eliminar nota');
  await expect(page).toHaveURL(/\/boveda\?carpeta=Guiones$/);
  await expect(cards.getByRole('listitem')).toHaveCount(1);
  await expect(cards).toContainText('1 enlace roto');
  expect(catalog().noteIndex).toEqual([index[4]]);
  expect(repo.files.get(prefix + index[4].path)).toEqual(reference);
  expect(repo.files.get(prefix + 'Guiones/Audio.wav')?.text).toBe('AUDIO SINTÉTICO');
});

test('lote en Bento y Lista conserva UUID, YAML y orden de publicación en GitHub simulado', async ({
  page,
}, info) => {
  const repo = new GitHubRepository(true, 'archivo-de-prueba'),
    prefix = 'datos/',
    source = 'Ideas/Luz.md',
    second = 'Guiones/Toma.md',
    reference = 'Guiones/Referencia.md',
    dest = 'Estrategia/';
  const firstId = randomUUID(),
    secondId = randomUUID(),
    one = repo.put(
      prefix + source,
      `---\ncv-id: ${firstId}\ntitle: Apertura\ntags: [azul]\nfuente-externa: conservar\n---\n[[Guiones/Toma|Siguiente]] #cuerpo`,
    ),
    two = repo.put(prefix + second, `---\ncv-id: ${secondId}\ntitle: Cobertura\n---\n[[Ideas/Luz|Anterior]]`),
    literal = '```md\n[[Ideas/Luz]]\n[[Guiones/Toma]]\n```';
  repo.put(prefix + reference, '[[Ideas/Luz|A]] y [[Guiones/Toma|B]]\n\n' + literal);
  repo.put(prefix + 'Inbox/Luz.md', 'Otra nota');
  repo.put(prefix + 'Adjuntos/guía.pdf', 'ADJUNTO DE PRUEBA');
  await intercept(page, repo);
  await page.goto('/');
  const cloud = await form(page, 'datos', false, repo.repository);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Abrir bóveda/ }).click();
  const cards = page.getByRole('list', { name: 'Notas de la carpeta' }),
    actions = page.getByRole('group', { name: 'Acciones en lote' }),
    modal = page.getByRole('dialog'),
    confirm = modal.getByRole('button', { name: 'Aplicar a la selección' }),
    catalog = () => JSON.parse(repo.files.get(prefix + 'hub-config.json')!.text);
  const select = async () => {
    await cards.getByRole('checkbox', { name: 'Seleccionar Apertura', exact: true }).check();
    await cards.getByRole('checkbox', { name: 'Seleccionar Cobertura', exact: true }).check();
  };
  await page.getByLabel('Ordenar').selectOption('title').then(() => answer(page, "Cambiar orden de las notas"));
  if (info.project.name === 'escritorio') {
    await cards.getByRole('checkbox', { name: 'Seleccionar Apertura' }).check();
    await cards.getByRole('checkbox', { name: 'Seleccionar Cobertura' }).click({ modifiers: ['Shift'] });
    const tile = cards
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'Referencia', exact: true }) });
    await tile.locator('time').click({ modifiers: ['Control'] });
    await expect(tile.getByRole('checkbox')).toBeChecked();
    await tile.locator('time').click({ modifiers: ['Control'] });
  } else await select();
  const switchView = page.getByRole('button', { name: 'Lista compacta' }),
    pinBatch = actions.getByRole('button', { name: 'Fijar selección', exact: true });
  await expect(switchView).toBeEnabled();
  const catalogUrl = (url: URL) =>
    url.hostname === 'api.github.com' &&
    decodeURIComponent(url.pathname).endsWith('/contents/' + prefix + 'hub-config.json');
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(catalogUrl, async (route) => {
    if (route.request().method() === 'PUT') await held;
    await route.fallback();
  });
  try {
    await Promise.all([
      page.waitForRequest((request) => request.method() === 'PUT' && catalogUrl(new URL(request.url()))),
      command(switchView, "Usar lista compacta"),
    ]);
    await expect(pinBatch).toBeDisabled();
    await centeredAction(page, 'Actualizando vista…');
  } finally {
    release();
  }
  await expect(cards.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await command(pinBatch, "Fijar selección");
  await expect.poll(() => catalog().pinnedNoteIds?.slice().sort()).toEqual([firstId, secondId].sort());
  await page.unroute(catalogUrl);
  await expect(actions).toHaveCount(0);
  await select();
  await actions.getByRole('button', { name: 'Editar etiquetas de la selección' }).click();
  await modal.getByLabel('Etiquetas separadas por comas').fill('rodaje, revisión');
  await confirm.click();
  await expect(modal).toBeHidden();
  await expect.poll(() => repo.files.get(prefix + second)?.text).toContain('rodaje');
  await expect(cards.getByRole('listitem').filter({ hasText: 'Apertura' })).toContainText('#cuerpo');
  await select();
  await actions.getByRole('button', { name: 'Editar etiquetas de la selección' }).click();
  await modal.getByLabel('Operación').selectOption('remove');
  await modal.getByLabel('Etiquetas separadas por comas').fill('revisión');
  await confirm.click();
  await expect(modal).toBeHidden();
  expect(repo.files.get(prefix + source)!.text).not.toContain('revisión');
  expect(repo.files.get(prefix + source)!.text).toContain('azul');
  await select();
  await actions.getByRole('button', { name: 'Cambiar etapa de la selección' }).click();
  await modal.getByLabel('Etapa de destino').selectOption('recording');
  await confirm.click();
  await expect(modal).toBeHidden();
  const pieces = catalog().pipeline;
  expect(pieces.map((piece: { noteId: string }) => piece.noteId).sort()).toEqual([firstId, secondId].sort());
  expect(pieces.map((piece: { stage: string }) => piece.stage)).toEqual(['recording', 'recording']);
  const prior = [source, second].map((path) => repo.files.get(prefix + path)!.sha);
  expect(prior).not.toEqual([one, two]);
  repo.writes.length = 0;
  await select();
  await actions.getByRole('button', { name: 'Mover selección' }).click();
  await modal.getByLabel('Carpeta de destino').selectOption('Inbox');
  await confirm.click();
  await expect(modal.getByRole('alert')).toBeVisible();
  expect(repo.writes).toEqual([]);
  await modal.getByLabel('Carpeta de destino').selectOption('Estrategia');
  await confirm.click();
  await expect(modal).toBeHidden();
  const writes = repo.writes;
  expect(
    writes
      .slice(0, 2)
      .map((write) => write.path)
      .sort(),
  ).toEqual([prefix + dest + 'Luz.md', prefix + dest + 'Toma.md']);
  expect(writes.slice(0, 2).every((write) => write.method === 'PUT' && write.sha === undefined)).toBe(true);
  expect(writes[2]).toMatchObject({ method: 'PUT', path: prefix + reference });
  expect(
    writes
      .slice(3, 5)
      .map((write) => [write.method, write.path, write.sha])
      .sort(),
  ).toEqual(
    [
      ['DELETE', prefix + source, prior[0]],
      ['DELETE', prefix + second, prior[1]],
    ].sort(),
  );
  expect(writes.slice(5).map((write) => write.path)).toEqual([prefix + 'hub-config.json']);
  expect(catalog().noteIndex).toEqual(
    expect.arrayContaining([
      { id: firstId, path: dest + 'Luz.md' },
      { id: secondId, path: dest + 'Toma.md' },
    ]),
  );
  expect(repo.files.get(prefix + reference)!.text).toContain('[[Estrategia/Luz|A]] y [[Estrategia/Toma|B]]');
  expect(repo.files.get(prefix + reference)!.text).toContain(literal);
  expect(repo.files.get(prefix + dest + 'Luz.md')!.text).toContain('fuente-externa: conservar');
  expect(repo.files.get(prefix + dest + 'Toma.md')!.text).toContain('[[Estrategia/Luz|Anterior]]');
  expect(repo.files.get(prefix + 'Adjuntos/guía.pdf')?.text).toBe('ADJUNTO DE PRUEBA');
  await select();
  await actions.getByRole('button', { name: 'Cambiar etapa de la selección' }).click();
  await modal.getByLabel('Etapa de destino').selectOption('none');
  await confirm.click();
  await expect(modal).toBeHidden();
  expect(catalog().pipeline.map((piece: { id: string }) => piece.id)).toEqual(
    pieces.map((piece: { id: string }) => piece.id),
  );
  expect(catalog().pipeline.every((piece: { noteId: string | null }) => piece.noteId === null)).toBe(true);
  await select();
  await command(actions.getByRole('button', { name: 'Desfijar selección', exact: true }), "Desfijar selección");
  await expect.poll(() => catalog().pinnedNoteIds).toEqual([]);
  await page.reload();
  await expect(cards.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(cards.getByRole('link', { name: 'Apertura', exact: true })).toHaveAttribute(
    'href',
    '/notas/' + firstId,
  );
});

test('bloques Markdown: guardar y renombrar conserva catálogo v1, UUID, YAML y ejemplos literales', async ({
  page,
}) => {
  const repo = new GitHubRepository(true, 'HumusData'),
    prefix = 'vault/',
    doc = 'Guiones/2026/Mapa.md',
    old = 'Ideas/Luz.md',
    next = 'Ideas/Faro.md';
  const docId = randomUUID(),
    targetId = randomUUID(),
    pieceId = randomUUID(),
    instant = '2026-03-01T10:00:00.000Z';
  await intercept(page, repo);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Nueva nota', exact: true })).toBeVisible();
  const base = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).snapshot, vaultKey);
  const { notes: unusedNotes, ...portable } = base;
  expect(unusedNotes).toHaveLength(0);
  const catalog = {
    ...portable,
    noteIndex: [
      { id: docId, path: doc },
      { id: targetId, path: old },
    ],
    folderMeta: { 'Guiones/2026': { icon: 'video', color: '#79C8CE', pinned: true } },
    pinnedNoteIds: [docId],
    pipeline: [
      {
        id: pieceId,
        title: 'Toma de luz',
        description: 'Revisar el encuadre',
        stage: 'recording',
        position: 0,
        noteId: docId,
        inspirationId: null,
        checklist: [],
        scheduledFor: '2027-01-03',
        createdAt: instant,
        updatedAt: instant,
      },
    ],
  };
  repo.put(prefix + 'hub-config.json', JSON.stringify(catalog));
  repo.put(
    prefix + doc,
    `---\ncv-id: ${docId}\ntitle: Guion breve\ntags: [rodaje, luz cálida]\ncv-created: ${instant}\ncv-updated: ${instant}\nfuente-externa: azul # conservar\n---\nAntes\r\n\r\nEJEMPLO\r\n\r\nEnlace: AQUÍ.\r\n`,
  );
  const sha = repo.put(prefix + old, `---\ncv-id: ${targetId}\ntitle: Luz\n---\nLa toma.`);
  repo.put(prefix + 'Adjuntos/hoja.txt', 'No administrado');
  const cloud = await form(page, 'vault', false, repo.repository);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /Abrir bóveda/ }).click();
  const list = page.getByRole('list', { name: 'Notas de la carpeta' });
  await list.getByRole('link', { name: 'Guion breve', exact: true }).click();
  const area = page.getByRole('textbox', { name: 'Markdown de la nota' });
  const selectWord = async (word: string) =>
    area.evaluate((node, value) => {
      const input = node as HTMLTextAreaElement,
        index = input.value.indexOf(value);
      if (index < 0) throw Error('Texto no encontrado');
      input.focus();
      input.setSelectionRange(index, index + value.length);
    }, word);
  await selectWord('EJEMPLO');
  await page.getByRole('button', { name: 'Insertar código', exact: true }).click();
  let modal = page.getByRole('dialog', { name: 'Código', exact: true });
  await modal.getByLabel('Lenguaje', { exact: true }).fill('markdown');
  const literal = '```mermaid\nflowchart LR\n  A --> B\n```\n[[Ideas/Luz|Literal]]';
  await modal.getByRole('textbox', { name: 'Contenido del código' }).fill(literal);
  await modal.getByRole('button', { name: 'Insertar bloque' }).click();
  await selectWord('AQUÍ');
  await page.getByRole('button', { name: 'Insertar wikilink' }).click();
  modal = page.getByRole('dialog', { name: 'Wikilink', exact: true });
  await modal.getByLabel('Destino de bóveda').fill('Ideas/Luz');
  await modal.getByRole('textbox', { name: 'Alias (opcional)' }).fill('Luz guía');
  await modal.getByRole('button', { name: 'Insertar bloque' }).click();
  const preview = page.getByRole('article', { name: 'Vista previa Markdown', exact: true });
  await expect(preview.getByRole('link',{name:'Luz guía'})).toBeVisible();
  await expect(preview.locator('figure')).toHaveCount(0);
  await expect(preview.getByRole('link', { name: 'Literal' })).toHaveCount(0);
  await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
  await expect
    .poll(() => repo.files.get(prefix + doc)?.text)
    .toContain('Enlace: [[Ideas/Luz|Luz guía]].\r\n');
  const fenced = '````markdown\r\n' + literal.replace(/\n/g, '\r\n') + '\r\n````';
  expect(repo.files.get(prefix + doc)!.text).toContain(fenced);
  await expect(page).toHaveURL(url=>url.pathname==='/boveda');
  await page
    .getByRole('navigation', { name: 'Ruta de la bóveda' })
    .getByRole('button', { name: 'Bóveda', exact: true })
    .click();
  await list.getByRole('button', { name: 'Organizar nota Luz', exact: true }).click();
  modal = page.getByRole('dialog');
  await modal.getByRole('button', { name: 'Cambiar nombre', exact: true }).click();
  await modal.getByRole('textbox', { name: 'Nuevo nombre' }).fill('Faro');
  repo.writes.length = 0;
  await modal.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
  await expect(modal).toBeHidden();
  expect(repo.writes.map((write) => [write.method, write.path])).toEqual([
    ['PUT', prefix + next],
    ['PUT', prefix + doc],
    ['DELETE', prefix + old],
    ['PUT', prefix + 'hub-config.json'],
  ]);
  expect(repo.writes[2].sha).toBe(sha);
  const raw = repo.files.get(prefix + doc)!.text,
    saved = JSON.parse(repo.files.get(prefix + 'hub-config.json')!.text);
  expect(raw).toContain(fenced);
  expect(raw).toContain('Enlace: [[Ideas/Faro|Luz guía]].\r\n');
  expect(raw).toContain('fuente-externa: azul # conservar');
  expect(raw).not.toContain('<svg');
  expect(saved).toMatchObject({
    schemaVersion: 1,
    folderMeta: catalog.folderMeta,
    pinnedNoteIds: [docId],
    pipeline: catalog.pipeline,
  });
  expect(saved.noteIndex).toContainEqual({ id: targetId, path: next });
  expect(repo.files.get(prefix + 'Adjuntos/hoja.txt')?.text).toBe('No administrado');
  const stored = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).snapshot.notes,
    vaultKey,
  );
  const record = stored.find((note: { id: string }) => note.id === docId);
  expect(record).toMatchObject({
    id: docId,
    path: doc,
    title: 'Guion breve',
    tags: ['rodaje', 'luz cálida'],
    createdAt: instant,
  });
  expect(new Date(record.updatedAt).toISOString()).toBe(record.updatedAt);
  expect(record.updatedAt).not.toBe(instant);
  await page.goto('/notas/' + docId);
  await preview.getByRole('link', { name: 'Luz guía' }).click();
  await expect(page).toHaveURL(new RegExp('/notas/' + targetId + '$'));
});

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
  await command(cloud.getByRole('button', { name: 'Probar conexión' }), "Probar conexión");
  await expect(page.locator('.app-toast').getByRole('status')).toHaveText('Lectura y permiso de escritura verificados en master.');
  await expect(cloud.getByLabel('Rama', { exact: true })).toHaveValue('master');
  expect(repo.writes).toHaveLength(0);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await expect(cloud.getByText(/Se inicializará GitHub/)).toBeVisible();
  expect(repo.writes).toHaveLength(0);
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  expect(repo.writes.map((write) => write.path)).toEqual(['hub-config.json']);
  await page.keyboard.press('Escape');
  await command(page.getByRole('button', { name: 'Nueva nota', exact: true }), "Crear nota");
  const body = page.getByRole('textbox', { name: 'Markdown de la nota' });
  await body.fill('Guion: ¡mañana! 🎥');
  await saveAndReopen(page);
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
  await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
  await expect(page.getByRole('main').getByRole('status')).toContainText('conflicto 409');
  await expect(page).toHaveURL(url=>url.pathname==='/notas/'+note.id);
  await expect(body).toHaveValue('Versión local 📝');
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
  await command(review.getByRole('button', { name: 'Conservar local' }), "Conservar versión local");
  await expect(review.getByText(/409: conflicto/).first()).toBeVisible();
  await expect(review.locator('pre').last()).toContainText('de nuevo');
  expect(repo.writes).toHaveLength(count);
  await command(review.getByRole('button', { name: 'Conservar local' }), "Conservar versión local");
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
    command(page.getByRole('button', { name: 'Exportar respaldo', exact: true }), "Exportar respaldo"),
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
  await command(page.getByRole('button', { name: 'Nueva nota', exact: true }), "Crear nota");
  await page.getByRole('textbox', { name: 'Markdown de la nota' }).fill('Solo en mi equipo');
  await command(page.getByRole('button', { name: 'Guardar nota' }), "Guardar nota");
  await expect(page).toHaveURL(url=>url.pathname==='/boveda');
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
  await command(cloud.getByRole('button', { name: 'Probar conexión' }), "Probar conexión");
  await expect(cloud.getByText(/403: acceso denegado/)).toBeVisible();
  repo.rejectProbe = false;
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await expect(cloud.getByText(/puede reemplazarse la copia local/)).toBeVisible();
  await cloud.getByRole('button', { name: 'Cancelar conexión' }).click();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).snapshot, vaultKey)).toEqual(
    local,
  );
  expect(repo.writes).toHaveLength(0);
  await command(cloud.getByRole('button', { name: 'Conectar y sincronizar' }), "Consultar destino de GitHub");
  await cloud.getByRole('button', { name: 'Confirmar sincronización' }).click();
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  const scopes = () =>
    page.evaluate((key) => [!!localStorage.getItem(key), !!sessionStorage.getItem(key)], secretKey);
  expect(await scopes()).toEqual([false, true]);
  await command(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }), "Cambiar retención del acceso");
  expect(await scopes()).toEqual([true, false]);
  await command(cloud.getByRole('checkbox', { name: 'Recordar en este navegador' }), "Cambiar retención del acceso");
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
    await command(cloud.getByRole('button', { name: 'Sincronizar ahora' }), "Sincronizar con GitHub");
    await expect(cloud.getByRole('button',{name:'Sincronizar ahora'})).toHaveAttribute('aria-busy','true');
    await centeredAction(page, 'Sincronizando con GitHub…');
    const modal = page.getByRole('dialog', { name: 'Configuración' });
    await expect(modal.getByRole('progressbar')).toHaveAccessibleName('Sincronizando con GitHub…');
    await modal.getByRole('button', { name: 'Cerrar configuración' }).focus();
    await page.keyboard.press('Tab');
    expect(await modal.evaluate(dialog => dialog.contains(document.activeElement) && !document.activeElement?.closest('[popover]'))).toBe(true);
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
    await command(cloud.getByRole('button', { name: 'Sincronizar ahora' }), "Sincronizar con GitHub");
    await expect(cloud.getByRole('status')).toContainText(String(status));
    await expect(page.locator('.action-overlay')).toBeHidden();
    await expect(page.locator('.sync-indicator')).toHaveAttribute(
      'aria-label',
      new RegExp(`GitHub Cloud · ${status}`),
    );
  }
  repo.deny = 0;
  repo.offline = true;
  await command(cloud.getByRole('button', { name: 'Sincronizar ahora' }), "Sincronizar con GitHub");
  await expect(cloud.getByRole('status')).toContainText('sin conexión');
  repo.offline = false;
  await command(cloud.getByRole('button', { name: 'Sincronizar ahora' }), "Sincronizar con GitHub");
  await expect(cloud.getByRole('status')).toHaveText('GitHub Cloud · conectado');
  const writes = repo.writes.length;
  await command(cloud.getByRole('button', { name: 'Desconectar', exact: true }), "Desconectar GitHub");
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
