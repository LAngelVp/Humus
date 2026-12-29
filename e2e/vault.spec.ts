import { command, answer } from '../testing/confirm-action';
import { expect,test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {saveAndReopen} from '../testing/note-navigation';

test.describe('lectura local de una bóveda v1', () => {
  test.use({ serviceWorkers: 'block' });
  test('marca v1, filtros intersectados e inspector con backlinks sin escrituras', async ({ page }, info) => {
    const traffic: string[] = [];
    await page.route('https://**/*', (route) => {
      traffic.push(new URL(route.request().url()).hostname);
      return route.abort();
    });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Nueva nota', exact: true })).toBeVisible();
    const initial = await page.evaluate(() => {
      const key = 'crimson-vault:v1',
        record = JSON.parse(localStorage.getItem(key)!),
        vault = record.snapshot,
        time = '2026-03-04T11:00:00.000Z';
      const note = (path: string, title: string, markdown: string) => ({
        id: crypto.randomUUID(),
        path,
        title,
        markdown,
        frontmatterSource: null,
        tags: [] as string[],
        aliases: [] as string[],
        createdAt: time,
        updatedAt: time,
      });
      const source = note(
          'Guiones/Serie/Apertura.md',
          'Apertura',
          '## Cuaderno\n\n**Rodaje** #serie. [[Ideas/Luz|Ver faro]] [[Foco]] [[Ausente|Buscar ausente]]\n\n![Portada](https://media.invalid/portada.png)',
        ),
        dest = note('Ideas/Luz.md', 'Luz del estudio', 'Una referencia de iluminación.');
      dest.aliases = ['Foco'];
      const lonely = note(
        'Inbox/Sola.md',
        'Nota aislada',
        '[[Sola]]\n\n```markdown\n[[Ausente]] ![Falsa](x.webm)\n```',
      );
      vault.notes = [source, dest, lonely];
      vault.config.hero.title = 'Crimson Vault';
      vault.pinnedNoteIds = [source.id];
      vault.pipeline = [
        {
          id: crypto.randomUUID(),
          createdAt: time,
          updatedAt: time,
          title: 'Episodio',
          description: '',
          stage: 'script',
          position: 0,
          noteId: source.id,
          inspirationId: null,
          checklist: [],
          scheduledFor: null,
        },
      ];
      record.revision++;
      localStorage.setItem(key, JSON.stringify(record));
      return { revision: record.revision, source: source.id };
    });
    await page.reload();
    await expect(page).toHaveTitle('Humus Inspiration · Espacio personal');
    await expect(page.getByRole('heading', { name: 'Humus Inspiration.' })).toBeVisible();
    await page.getByRole('link', { name: /Abrir bóveda/ }).click();
    const cards = page.getByRole('list', { name: 'Notas de la carpeta' }),
      filters = page.getByRole('group', { name: 'Filtros rápidos' });
    await page.getByRole('button', { name: 'Filtros', exact: true }).click();
    await filters.getByLabel('Carpeta actual').selectOption('Guiones');
    await page.getByLabel('Buscar notas').fill('Cuaderno');
    await page.getByRole('combobox', { name: 'Etiqueta', exact: true }).selectOption('serie');
    await filters.getByLabel('Solo fijadas').check();
    await filters.getByLabel('Tipo de medio').selectOption('image');
    await filters.getByLabel('Etapa editorial').selectOption('script');
    await filters.getByLabel('Estado de enlaces').selectOption('broken');
    await expect(cards.getByRole('listitem')).toHaveCount(1);
    await expect(cards).toContainText('1 enlace roto');
    await filters.getByLabel('Tipo de medio').selectOption('video');
    await expect(page.getByRole('heading', { name: 'Sin coincidencias' })).toBeVisible();
    await filters.getByLabel('Tipo de medio').selectOption('image');
    await cards.getByRole('checkbox', { name: 'Seleccionar Apertura' }).check();
    await expect(page.getByText('1 seleccionada', { exact: true })).toBeVisible();
    const eye = cards.getByRole('button', { name: 'Inspeccionar Apertura' });
    await eye.scrollIntoViewIfNeeded();
    const tree = page.getByRole('tree'),
      before = await tree.locator('[aria-expanded="true"]').count(),
      bounds = await tree.boundingBox();
    await eye.press('Enter');
    if (info.project.name === 'escritorio')
      await expect
        .poll(async () => {
          const box = await tree.boundingBox();
          return { x: box?.x, width: box?.width };
        })
        .toEqual({ x: bounds!.x, width: bounds!.width });
    const panel = page.getByRole('region', { name: 'Inspector de nota' });
    await expect(panel.getByRole('heading', { name: 'Apertura', exact: true })).toBeFocused();
    await expect(panel.locator('article strong')).toHaveText('Rodaje');
    await expect(panel.locator('time')).toHaveAttribute('datetime', '2026-03-04T11:00:00.000Z');
    await expect(panel.locator('dl')).toContainText('#serie');
    await expect(panel.locator('dl')).toContainText('Guion');
    await expect(panel).toContainText('Ausente · Destino ausente');
    await panel.getByRole('link', { name: 'Buscar ausente' }).click();
    await expect(page.locator('.app-toast').getByRole('status')).toHaveText('Destino ausente: Ausente');
    await panel.getByRole('link', { name: 'Ver faro' }).click();
    await expect(panel.getByRole('heading', { name: 'Luz del estudio' })).toBeFocused();
    const backlink = panel.getByRole('button', { name: /Apertura.*Guiones/ });
    await expect(backlink).toHaveCount(1);
    await backlink.click();
    await expect(panel.getByRole('heading', { name: 'Apertura', exact: true })).toBeFocused();
    const errors = await new AxeBuilder({ page })
      .include('cv-note-inspector')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(errors.violations.map((item) => item.id)).toEqual([]);
    await page.screenshot({ path: info.outputPath('inspector-relaciones.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(eye).toBeFocused();
    await expect(cards.getByRole('checkbox', { name: 'Seleccionar Apertura' })).toBeChecked();
    await expect(page.getByLabel('Buscar notas')).toHaveValue('Cuaderno');
    expect(await tree.locator('[aria-expanded="true"]').count()).toBe(before);
    await expect(filters.getByLabel('Carpeta actual')).toHaveValue('Guiones');
    await expect(page).toHaveURL(/\/boveda$/);
    await filters.getByRole('button', { name: 'Restablecer filtros' }).click();
    await filters.getByLabel('Carpeta actual').selectOption('');
    await filters.getByLabel('Estado de enlaces').selectOption('orphan');
    await expect(cards.getByRole('listitem')).toHaveCount(1);
    await expect(cards).toContainText('Nota aislada');
    await expect(cards).toContainText('Huérfana');
    await expect(cards).not.toContainText('enlace roto');
    await expect(page.getByRole('group', { name: 'Acciones en lote' })).toHaveCount(0);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('crimson-vault:v1')!));
    expect(stored.revision).toBe(initial.revision);
    expect(stored.snapshot.notes).toHaveLength(3);
    expect(stored.snapshot.config.hero.title).toBe('Crimson Vault');
    expect(traffic).toEqual([]);
  });
});

test('Hero editable, wikilink único, backlinks y grafo navegable',async({page},info)=>{
  await page.goto('/');await page.getByRole('button',{name:'Editar cabecera'}).click();await page.getByLabel('Título del centro').fill('Estudio Luz');await page.getByLabel('Enfoque semanal').fill('Serie semanal');await command(page.getByRole('button',{name:'Guardar cabecera'}), "Guardar cabecera");await page.reload();await expect(page.getByRole('heading',{name:'Estudio Luz.'})).toBeVisible();
  await command(page.getByRole('button',{name:'Nueva nota',exact:true}), "Crear nota");await page.getByLabel('Título',{exact:true}).fill('Origen');await page.getByLabel('Markdown de la nota').fill('[[Luz|Abrir luz]] y [[Luz]] #serie');await saveAndReopen(page);
  await command(page.getByRole('link',{name:'Abrir luz'}), "Crear nota enlazada");await expect(page.getByLabel('Título',{exact:true})).toHaveValue('Luz');await expect(page.getByRole('button',{name:'Origen',exact:true})).toHaveCount(1);
  await page.getByLabel('Markdown de la nota').fill('#serie');await command(page.getByRole('button',{name:'Guardar nota'}), "Guardar nota");await page.getByRole('link',{name:'Ver grafo',exact:true}).click();
  const canvas=page.locator('canvas');await expect(canvas).toBeVisible();
  const point=await canvas.evaluate(element=>{const ctx=element.getContext('2d')!,{data}=ctx.getImageData(0,0,element.width,element.height);let hit=-1,labels=0;for(let pixel=0;pixel<data.length;pixel+=4){if(data[pixel]===255&&data[pixel+1]===77&&data[pixel+2]===90&&data[pixel+3]===255)hit=pixel/4;if(data[pixel]===145&&data[pixel+1]===182&&data[pixel+2]===185)labels++;}if(hit<0||!labels)throw Error('Faltan nodos de nota o etiqueta');const box=element.getBoundingClientRect();return {x:box.x+(hit%element.width)*box.width/element.width,y:box.y+Math.floor(hit/element.width)*box.height/element.height};});
  await page.screenshot({path:info.outputPath('grafo.png')});await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+16,point.y+12,{steps:5});await page.mouse.up();await expect(page).toHaveURL(/\/grafo$/);await page.mouse.click(point.x+16,point.y+12);await expect(page).toHaveURL(/\/notas\//);
  await page.getByRole('link',{name:'Grafo',exact:true}).click();const alternative=page.getByRole('link',{name:'Origen',exact:true}).first();await alternative.focus();await page.keyboard.press('Enter');await expect(page.getByLabel('Título',{exact:true})).toHaveValue('Origen');
});

test('plantillas, filtros combinados, Zen y teleprompter',async({page},info)=>{
  await page.goto('/boveda');const folder=page.getByRole('tree').getByRole('button',{name:'Abrir carpeta Guiones',exact:true});
  for(const [name,section] of [['Nota en blanco',''],['Guion Short/TikTok','## Hook'],['Video YouTube','## Apertura'],['Hilo de X','## Entradas']]){
    if(info.project.name==='movil')await page.getByRole('button',{name:'Mostrar árbol',exact:true}).click();await folder.click();await page.locator('.templates summary').click();await command(page.getByRole('button',{name,exact:true}), "Crear nota desde plantilla");const body=page.getByLabel('Markdown de la nota');await expect(body).toBeVisible();expect(await body.inputValue()).toContain(section);await page.getByRole('link',{name:'Explorador',exact:true}).click();await expect(page.getByRole('heading',{name:'Bóveda de ideas',exact:true})).toBeVisible();}
  await page.getByRole('link',{name:/Guion Short\/TikTok/}).click();const body=page.getByLabel('Markdown de la nota');await body.fill('voz '.repeat(280));await page.getByLabel('Etiquetas',{exact:true}).fill('serie');await command(page.getByRole('button',{name:'Vista Previa',exact:true}), "Cambiar vista del editor");await expect(body).toHaveCount(0);await command(page.getByRole('button',{name:'Dividido',exact:true}), "Cambiar vista del editor");await expect(body).toHaveValue('voz '.repeat(280));
  await page.locator('summary').filter({hasText:'Plantillas'}).click();await command(page.getByRole('button',{name:'Nota en blanco',exact:true}),'Aplicar plantilla',false);await expect(body).toHaveValue('voz '.repeat(280));
  await page.getByRole('button',{name:'Zen',exact:true}).click();const reader=page.getByRole('dialog',{name:'Lectura inmersiva'});await expect(reader.getByText('280 palabras · 2:00')).toBeVisible();await reader.getByRole('button',{name:'Salir'}).click();
  await page.getByRole('button',{name:'Teleprompter',exact:true}).click();await expect(reader.getByRole('button',{name:'Reproducir'})).toBeVisible();await reader.getByLabel('Espejo').check();await expect(reader.locator('article')).toHaveCSS('transform','matrix(-1, 0, 0, 1, 0, 0)');await reader.getByRole('slider',{name:/Fuente/}).focus();await page.keyboard.press('End');await expect(reader.locator('article')).toHaveCSS('font-size','72px');await reader.getByRole('button',{name:'Reproducir'}).click();await expect.poll(()=>reader.locator('.reading-viewport').evaluate(element=>element.scrollTop)).toBeGreaterThan(0);await page.keyboard.press('Escape');await expect(reader).toBeHidden();await expect(page.getByRole('button',{name:'Teleprompter',exact:true})).toBeFocused();
  await page.getByRole('link',{name:'Explorador',exact:true}).click();await page.getByLabel('Buscar notas').fill('voz');await folder.click();await page.getByRole('combobox',{name:'Etiqueta',exact:true}).selectOption('serie');const results=page.getByRole('list',{name:'Notas de la carpeta'});await expect(results.getByRole('listitem')).toHaveCount(1);await expect(results).toContainText('Guion Short/TikTok');
});

test('árbol jerárquico, fijados y vistas conservan el contenido y el orden del catálogo',async({page},info)=>{
  await page.goto('/boveda');await expect(page.getByRole('heading',{name:'Bóveda de ideas'})).toBeVisible();
  await page.evaluate(()=>{
    const key='crimson-vault:v1',record=JSON.parse(localStorage.getItem(key)!),vault=record.snapshot;
    const words='Planos de apertura para el episodio con luz lateral y ambiente de estudio'.split(' ');
    const make=(path:string,title:string,markdown:string,tags:string[],day:number)=>({id:crypto.randomUUID(),path,title,markdown,tags,aliases:[],frontmatterSource:null,createdAt:'2026-12-01T10:00:00.000Z',updatedAt:`2026-12-${day}T10:00:00.000Z`});
    vault.notes=[make('Guiones/YouTube/2026/Apertura.md','Apertura del episodio',Array.from({length:280},(_,index)=>words[index%words.length]).join(' '),['rodaje','luz'],12),make('Ideas/Paleta.md','Paleta de luz','Una referencia de color para mantener la continuidad entre localizaciones.',['referencias'],20),make('Estrategia/Ritmo.md','Ritmo de publicación','Una semana.',['calendario'],15)];
    vault.pipeline=[{id:crypto.randomUUID(),createdAt:vault.notes[0].createdAt,updatedAt:vault.notes[0].updatedAt,title:'Episodio de invierno',description:'',stage:'recording',position:0,scheduledFor:null,noteId:vault.notes[0].id,inspirationId:null,checklist:[]}];record.revision++;localStorage.setItem(key,JSON.stringify(record));
  });await page.reload();const tree=page.getByRole('tree'),cards=page.getByRole('list',{name:'Notas de la carpeta'}),sort=page.getByRole('combobox',{name:'Ordenar'});
  await expect(cards.locator('h3').first()).toHaveText('Paleta de luz');const episode=cards.getByRole('listitem').filter({hasText:'Apertura del episodio'});await expect(episode).toContainText('2:00 de voz');await expect(episode).toContainText('#rodaje');await expect(episode).toContainText('Grabación');await expect(episode).toContainText('Planos de apertura');
  const search=page.getByRole('searchbox',{name:'Buscar notas'});await search.fill('apertura del episodio');await expect(tree.getByRole('treeitem',{name:'Guiones/YouTube/2026 · 1 nota',exact:true})).toBeVisible();await expect(tree.getByRole('button',{name:'Abrir carpeta Ideas',exact:true})).toHaveCount(0);await expect(cards.getByRole('listitem')).toHaveCount(1);await search.fill('');await expect(tree.getByRole('button',{name:'Abrir carpeta Guiones/YouTube',exact:true})).toHaveCount(0);
  if(info.project.name==='escritorio'){const nav=await page.getByRole('complementary',{name:'Explorar carpetas'}).boundingBox(),scope=await page.locator('.scope-title').boundingBox();expect(scope!.x).toBeGreaterThanOrEqual(nav!.x+nav!.width);expect(scope!.y).toBeLessThan(nav!.y+140);}
  await sort.selectOption('title').then(() => answer(page, "Cambiar orden de las notas"));await expect(cards.locator('h3').first()).toHaveText('Apertura del episodio');await command(episode.getByRole('button',{name:'Fijar Apertura del episodio'}), "Cambiar nota fijada");await expect(page.getByRole('link',{name:'Abrir nota fijada: Apertura del episodio'})).toBeVisible();await page.evaluate(()=>document.fonts.ready);
  if(info.project.name==='movil')await page.getByRole('button',{name:'Mostrar árbol',exact:true}).click();
  for(const path of ['Guiones','Guiones/YouTube','Guiones/YouTube/2026'])await tree.getByRole('button',{name:'Expandir '+path,exact:true}).click();
  const audit=await new AxeBuilder({page}).include('.vault-explorer').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();expect(audit.violations.map(item=>({rule:item.id,nodes:item.nodes.map(node=>node.target)}))).toEqual([]);
  if(info.project.name==='movil')await page.getByRole('button',{name:'Ocultar árbol',exact:true}).click();await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:info.outputPath('explorador-bento.png'),fullPage:true});
  await command(page.getByRole('button',{name:'Lista compacta'}), "Usar lista compacta");await sort.selectOption('spoken').then(() => answer(page, "Cambiar orden de las notas"));await expect(cards.locator('h3').first()).toHaveText('Ritmo de publicación');await page.reload();await expect(page.getByRole('button',{name:'Lista compacta'})).toHaveAttribute('aria-pressed','true');await expect(sort).toHaveValue('spoken');
  await page.locator('.pinned summary').click();await expect(page.getByRole('link',{name:'Abrir nota fijada: Apertura del episodio'})).toBeHidden();await page.locator('.pinned summary').click();await expect(page.getByRole('link',{name:'Abrir nota fijada: Apertura del episodio'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.getByRole('navigation',{name:'Ruta de la bóveda'}).getByRole('button',{name:'Bóveda',exact:true}).click();await command(page.getByRole('button',{name:'Nueva nota aquí',exact:true}), "Crear nota");await expect(page.locator('.feature-title .eyebrow')).toHaveText('Sin título.md');
});