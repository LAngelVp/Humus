import { expect,test } from '@playwright/test';

test.use({serviceWorkers:'block'});

test('edita y elimina recursos, colecciones, ligas desde tarjetas y piezas desde calendario', async ({
  page,
}) => {
  const vault = () => page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot);
  await page.goto('/recursos');
  const shown = await page.locator('cv-action-overlay [popover]').evaluateHandle(layer => {
    const labels = new Set<string>();
    new MutationObserver(() => {
      const label = layer.getAttribute('aria-label');
      if (label && layer.matches(':popover-open')) labels.add(label);
    }).observe(layer, { attributes: true, attributeFilter: ['aria-label', 'data-visible'] });
    return labels;
  });
  await page.getByLabel('Nombre del recurso').fill('Gancho');
  await page.getByLabel('Contenido', { exact: true }).fill('Primera línea');
  await page.getByRole('button', { name: 'Crear recurso' }).click();
  await expect(page.getByText('Recurso creado.')).toBeVisible();
  const initial = (await vault()).hooks[0];
  await page.getByRole('button', { name: 'Editar recurso: Gancho' }).click();
  await page.getByLabel('Nombre del recurso').fill('Borrador');
  await page.getByRole('button', { name: 'Cancelar edición' }).click();
  await expect(page.locator('.record-list strong')).toHaveText('Gancho');
  const resourceName = page.getByLabel('Nombre del recurso');
  await resourceName.evaluate((element) => {
    const field = element as HTMLInputElement;
    field.addEventListener('focus', () => (field.dataset['onFocus'] = field.value), { once: true });
  });
  await page.getByRole('button', { name: 'Editar recurso: Gancho' }).click();
  await expect(resourceName).toHaveAttribute('data-on-focus', 'Gancho');
  await resourceName.fill('Cierre');
  await page.getByLabel('Categoría del recurso').selectOption('cta');
  await page.getByLabel('Contenido', { exact: true }).fill('Línea uno\nLínea dos');
  await page.getByRole('button', { name: 'Guardar recurso' }).click();
  await expect(page.getByText('Recurso actualizado.')).toBeVisible();
  expect((await vault()).hooks[0]).toMatchObject({
    id: initial.id,
    createdAt: initial.createdAt,
    title: 'Cierre',
    category: 'cta',
    content: 'Línea uno\nLínea dos',
  });
  const trash = page.getByRole('button', { name: 'Eliminar recurso: Cierre' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await trash.click();
  await expect(trash).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await trash.click();
  await expect(page.getByText('Recurso eliminado.')).toBeVisible();
  await expect.poll(() => shown.evaluate(labels => [...labels])).toEqual(
    expect.arrayContaining(['Creando recurso…', 'Editando recurso…', 'Guardando recurso…', 'Eliminando recurso…']),
  );
  await shown.dispose();
  await page.goto('/inspiracion');
  await page.getByLabel('URL de inspiración').fill('https://example.org/ref');
  await page.getByRole('button', { name: 'Guardar enlace' }).click();
  await page.getByLabel('Nueva colección').fill('Color');
  await page.getByRole('button', { name: 'Crear colección' }).click();
  await page.getByRole('checkbox', { name: 'Color', exact: true }).check();
  const groups = page.getByRole('combobox', { name: 'Colección', exact: true });
  await groups.selectOption({ label: 'Color' });
  await page.getByLabel('Nombre de la colección').fill('Paleta');
  await page.getByRole('button', { name: 'Renombrar colección' }).click();
  await expect(groups.locator('option:checked')).toHaveText('Paleta');
  const link = (await vault()).links[0];
  expect(link.collectionIds).toHaveLength(1);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar colección' }).click();
  await expect(page.getByText('Colección eliminada.')).toBeVisible();
  expect((await vault()).links[0]).toMatchObject({ id: link.id, collectionIds: [] });
  await page.goto('/pipeline');
  await page.getByLabel('Nueva pieza').fill('Piloto');
  await page.getByRole('button', { name: 'Crear pieza' }).click();
  await page.getByLabel('Inspiración vinculada').selectOption(link.id);
  await page.getByLabel('Fecha editorial').fill('2027-01-19');
  await page.getByRole('button', { name: 'Guardar pieza' }).click();
  await expect(page.getByText('Pieza guardada.')).toBeVisible();
  const piece = (await vault()).pipeline[0];
  await page.goto('/inspiracion');
  const cardTrash = page.getByRole('article').getByRole('button', { name: 'Eliminar enlace: example.org' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await cardTrash.click();
  await expect(cardTrash).toBeVisible();
  await page.getByRole('button', { name: 'Carrusel', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await cardTrash.click();
  await expect(page.getByRole('article')).toHaveCount(0);
  expect((await vault()).pipeline[0]).toMatchObject({ id: piece.id, inspirationId: null });
  await page.goto('/calendario?fecha=2027-01-19');
  await page.getByRole('button', { name: 'Piloto', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar pieza' }).click();
  await expect(page.getByText('Pieza eliminada.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Piloto', exact: true })).toHaveCount(0);
  expect(await vault()).toMatchObject({ pipeline: [], links: [], collections: [], hooks: [] });
});

test('previews bajo clic, duplicados, colecciones y carrusel persistente',async({page})=>{
  await page.route('https://i.ytimg.com/**',route=>route.fulfill({path:'public/prints/inspiration.png',contentType:'image/png'}));
  let requested=0, release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('https://www.youtube-nocookie.com/**',async route=>{requested++;await held;await route.abort();});
  await page.goto('/inspiracion');const url=page.getByRole('textbox',{name:'URL de inspiración'}),save=page.getByRole('button',{name:'Guardar enlace',exact:true});
  await url.fill('https://youtu.be/dQw4w9WgXcQ');await save.click();await expect(page.locator('cv-link-card img')).toBeVisible();expect(requested).toBe(0);
  const preview = page.getByRole('progressbar',{name:'Cargando previsualización…'});
  try {
    await page.getByRole('button',{name:'Ver previsualización'}).click();
    await expect.poll(()=>requested).toBe(1);
    await expect(preview).toBeVisible();
  } finally { release(); }
  await expect(preview).toBeHidden();await expect(page.getByRole('link',{name:/Abrir original/})).toBeVisible();
  await url.fill('https://www.youtube.com/shorts/dQw4w9WgXcQ');await save.click();await expect(page.getByText('Ya existe. Ficha abierta.')).toBeVisible();await expect(page.locator('cv-link-card')).toHaveCount(1);
  for(const name of ['Color','Montaje']){await page.getByRole('textbox',{name:'Nueva colección'}).fill(name);await page.getByRole('button',{name:'Crear colección'}).click();await page.getByRole('checkbox',{name,exact:true}).check();}
  await page.getByRole('textbox',{name:'Título del enlace'}).fill('Estudio de luz');await page.getByRole('textbox',{name:/Qué adaptar/}).fill('Ritmo y encuadre');await page.getByRole('button',{name:'Guardar ficha'}).click();await page.getByRole('button',{name:'Favorito',exact:true}).click();
  await page.getByRole('checkbox',{name:'Solo favoritos'}).check();await page.getByRole('combobox',{name:'Plataforma'}).selectOption('youtube');await page.getByRole('button',{name:'Carrusel',exact:true}).click();await expect(page.locator('.link-carousel cv-link-card')).toHaveCount(1);await page.reload();await expect(page.locator('.link-carousel')).toBeVisible();await expect(page.getByText('Ritmo y encuadre')).toBeVisible();await page.getByRole('button',{name:'Editar ficha'}).click();await expect(page.getByRole('checkbox',{name:'Montaje',exact:true})).toBeChecked();
});

test('crea las cuatro categorías y permite copiar manualmente ante denegación',async({page})=>{
  let writes = 0, release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.exposeFunction('holdClipboard', async () => { writes++; await held; });
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{
    await (window as Window & { holdClipboard(): Promise<void> }).holdClipboard();
    throw new DOMException('denegado','NotAllowedError');
  }}}));await page.goto('/recursos');
  for(const name of ['Hooks','CTAs','Miniaturas','Hashtags']){await page.getByRole('button',{name,exact:true}).click();await page.getByRole('textbox',{name:'Nombre del recurso'}).fill(name+' local');await page.getByRole('textbox',{name:'Contenido'}).fill('Línea uno\nLínea dos');await page.getByRole('button',{name:'Crear recurso'}).click();await expect(page.locator('.record-list strong')).toHaveText(name+' local');}
  const copy = page.getByRole('button',{name:'Copiar',exact:true});
  try {
    await copy.click();
    await expect(page.getByRole('progressbar', {name:'Copiando recurso…'})).toBeVisible();
    await copy.click();
    await expect.poll(()=>writes).toBe(1);
    await expect(page.locator('.action-spinner:visible')).toHaveCount(1);
  } finally { release(); }
  await expect(page.getByRole('main').getByRole('status')).toContainText('copia manual');
  await expect(page.locator('.action-overlay')).toBeHidden();
  expect(writes).toBe(1);
  expect(await page.evaluate(()=>getSelection()?.toString())).toBe('Línea uno\nLínea dos');
});

test('tablero y calendario comparten ID, vínculos, progreso y día civil',async({page},info)=>{
  await page.goto('/');await page.getByRole('button',{name:'Nueva nota',exact:true}).click();await page.getByRole('textbox',{name:'Título',exact:true}).fill('Documento guía');await page.getByRole('button',{name:'Guardar nota'}).click();await expect(page).toHaveURL(url=>url.pathname==='/boveda');await page.getByRole('link',{name:'Centro de mando'}).click();await page.getByRole('link',{name:'Guardar link'}).click();await page.getByRole('textbox',{name:'URL de inspiración'}).fill('https://example.org/ref');await page.getByRole('button',{name:'Guardar enlace'}).click();
  await page.goto('/pipeline');await page.getByRole('textbox',{name:'Nueva pieza'}).fill('Piloto');await page.getByRole('button',{name:'Crear pieza'}).click();const detail=page.getByRole('region',{name:'Detalle de pieza'});
  await detail.getByRole('combobox',{name:'Nota vinculada'}).selectOption({label:'Documento guía'});await detail.getByRole('combobox',{name:'Inspiración vinculada'}).selectOption({label:'example.org'});await detail.getByLabel('Fecha editorial').fill('2027-03-31');await detail.getByRole('combobox',{name:'Etapa'}).selectOption('script');await detail.getByRole('button',{name:'Guardar pieza'}).click();
  for(const name of ['Título','Audio','Portada']){await detail.getByRole('textbox',{name:'Nueva tarea'}).fill(name);await detail.getByRole('button',{name:'Añadir tarea'}).click();}await detail.getByRole('checkbox',{name:'Título',exact:true}).check();await detail.getByRole('checkbox',{name:'Audio',exact:true}).check();await expect(detail.getByText('2 de 3 · 67%')).toBeVisible();
  if(info.project.name==='escritorio'){const handle=page.getByRole('region',{name:'Guion',exact:true}).locator('.drag-handle'),zone=page.getByRole('region',{name:'Grabación',exact:true}).locator('.drop-zone');await handle.scrollIntoViewIfNeeded();const start=(await handle.boundingBox())!,end=(await zone.boundingBox())!;await page.mouse.move(start.x+8,start.y+8);await page.mouse.down();await page.mouse.move(start.x+22,start.y+8,{steps:4});await page.mouse.move(end.x+end.width/2,end.y+24,{steps:16});await page.mouse.up();await expect(zone.getByRole('button',{name:'Piloto',exact:true})).toBeVisible();}
  await page.getByRole('link',{name:'Ver calendario'}).click();const march=page.getByRole('region',{name:'2027-03-31',exact:true});await expect(march.getByRole('button',{name:'Piloto'})).toBeVisible();await page.getByRole('button',{name:'Semana',exact:true}).click();await expect(march.getByRole('button',{name:'Piloto'})).toBeVisible();await march.getByRole('button',{name:'Piloto'}).click();await expect(detail.getByRole('combobox',{name:'Nota vinculada'}).locator('option:checked')).toHaveText('Documento guía');await expect(detail.getByRole('combobox',{name:'Inspiración vinculada'}).locator('option:checked')).toHaveText('example.org');await detail.getByLabel('Fecha editorial').fill('2027-04-01');await detail.getByRole('button',{name:'Guardar pieza'}).click();await expect(page.getByRole('region',{name:'2027-04-01',exact:true}).getByRole('button',{name:'Piloto'})).toBeVisible();
  await page.getByRole('link',{name:'Ver tablero'}).click();await expect(detail.getByLabel('Fecha editorial')).toHaveValue('2027-04-01');await detail.getByLabel('Fecha editorial').fill('');await detail.getByRole('button',{name:'Guardar pieza'}).click();await expect(page.getByRole('link',{name:'Abrir nota vinculada'})).toBeVisible();await page.getByRole('link',{name:'Ver calendario'}).click();await expect(page.locator('.calendar-grid .event')).toHaveCount(0);await expect(detail.getByRole('textbox',{name:'Título de la pieza'})).toHaveValue('Piloto');
});