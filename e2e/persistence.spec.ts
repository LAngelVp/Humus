import { command, answer } from '../testing/confirm-action';
import { expect,test } from '@playwright/test';
import {transferPng} from '../testing/image-transfer';

test('recuerda la carpeta por navegador, pide permiso solo con gesto y no escribe en un catálogo ajeno', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => {
        sessionStorage.setItem('test-picker', String(1 + Number(sessionStorage.getItem('test-picker'))));
        return (await navigator.storage.getDirectory()).getDirectoryHandle('recordada', { create: true });
      },
    });
    Object.defineProperty(FileSystemDirectoryHandle.prototype, 'queryPermission', {
      value: async () => sessionStorage.getItem('test-permission') ?? 'granted',
    });
    Object.defineProperty(FileSystemDirectoryHandle.prototype, 'requestPermission', {
      value: async () => {
        sessionStorage.setItem('test-asked', 'yes');
        sessionStorage.setItem('test-permission', 'granted');
        return 'granted';
      },
    });
  });
  await page.goto('/');
  const open = () => page.getByRole('button', { name: 'Configuración', exact: true }).click(),
    panel = page.getByRole('dialog', { name: 'Configuración' });
  await open();
  await command(panel.getByRole('button', { name: 'Vincular carpeta' }), "Vincular carpeta");
  await expect(panel.getByLabel('Recordar esta carpeta en este navegador')).toBeChecked();
  await panel.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(panel.getByText('Carpeta recordada: recordada')).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Sincronización: Guardado en carpeta', exact: true }),
  ).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('test-permission', 'prompt'));
  await page.reload();
  await open();
  await expect(panel.getByRole('button', { name: 'Reautorizar carpeta' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('test-asked'))).toBeNull();
  await command(panel.getByRole('button', { name: 'Reautorizar carpeta' }), "Reautorizar carpeta");
  await expect(panel.getByRole('status').filter({ hasText: 'Guardado en carpeta' })).toBeVisible();
  expect(
    await page.evaluate(() => [sessionStorage.getItem('test-picker'), sessionStorage.getItem('test-asked')]),
  ).toEqual(['1', 'yes']);
  const foreign = await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('recordada'),
      handle = await dir.getFileHandle('hub-config.json'),
      catalog = JSON.parse(await (await handle.getFile()).text());
    catalog.vaultId = crypto.randomUUID();
    const text = JSON.stringify(catalog),
      writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
    return text;
  });
  await page.reload();
  await open();
  await expect(panel.getByRole('status').filter({ hasText: 'Conflicto' })).toBeVisible();
  expect(
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('recordada');
      return (await (await dir.getFileHandle('hub-config.json')).getFile()).text();
    }),
  ).toBe(foreign);
  await command(panel.getByRole('button', { name: 'Desvincular', exact: true }), "Desvincular carpeta");
  await expect(panel.getByRole('status').filter({ hasText: 'Solo local' })).toBeVisible();
  await page.reload();
  await open();
  await expect(panel.getByRole('button', { name: 'Reautorizar carpeta' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Desvincular', exact: true })).toHaveCount(0);
  await command(panel.getByRole('button', { name: 'Vincular carpeta' }), "Vincular carpeta");
  await panel.getByLabel('Recordar esta carpeta en este navegador').uncheck();
  await panel.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(panel.getByRole('status').filter({ hasText: 'Guardado en carpeta' })).toBeVisible();
  await page.reload();
  await open();
  await expect(panel.getByRole('status').filter({ hasText: 'Solo local' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Actualizar carpeta' })).toHaveCount(0);
});

test('soltar imagen escribe bytes reales en assets de la carpeta sin convertirlos a texto',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('imagenes-f9',{create:true})}));await page.goto('/');await page.getByRole('button',{name:'Configuración',exact:true}).click();const panel=page.getByRole('dialog',{name:'Configuración'});await command(panel.getByRole('button',{name:'Vincular carpeta'}), "Vincular carpeta");await panel.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(panel.getByRole('status').filter({hasText:'Guardado en carpeta'})).toBeVisible();await page.keyboard.press('Escape');await command(page.getByRole('button',{name:'Nueva nota',exact:true}), "Crear nota");const body=page.getByLabel('Markdown de la nota');const bytes=await transferPng(body,'drop');await expect(body).toHaveValue(/^!\[camara norte\]\(\.\.\/assets\/camara-norte-.*\.png\)$/);const path=(await body.inputValue()).split('../assets/')[1].slice(0,-1);await expect(page.getByRole('img',{name:'camara norte'})).toHaveJSProperty('naturalWidth',3);await command(page.getByRole('button',{name:'Guardar nota'}), "Guardar nota");await expect(page).toHaveURL(url=>url.pathname==='/boveda');await expect.poll(()=>page.evaluate(async filename=>{try{const root=await (await navigator.storage.getDirectory()).getDirectoryHandle('imagenes-f9'),dir=await root.getDirectoryHandle('assets'),file=await(await dir.getFileHandle(filename)).getFile();return btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));}catch{return null;}},path)).toBe(bytes);
});

test('organiza una rama por teclado con handles reales y solo elimina archivos administrados',async({page},info)=>{
  await page.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('explorador-f7',{create:true})}));
  await page.goto('/');
  await page.evaluate(async()=>{
    const root=await(await navigator.storage.getDirectory()).getDirectoryHandle('explorador-f7',{create:true});
    const guiones=await root.getDirectoryHandle('Guiones',{create:true}),serie=await guiones.getDirectoryHandle('Temporada',{create:true}),inbox=await root.getDirectoryHandle('Inbox',{create:true});
    const put=async(dir:FileSystemDirectoryHandle,path:string,source:string)=>{const writer=await(await dir.getFileHandle(path,{create:true})).createWritable();await writer.write(source);await writer.close();};
    await put(serie,'Plano.md','---\nextra: azul # conservar\n---\nUna toma 🎬');await put(serie,'claqueta.txt','No administrado');await put(inbox,'Referencia.md','Abrir [[Guiones/Temporada/Plano|la toma]].');
  });
  await page.getByRole('button',{name:'Configuración',exact:true}).click();const settings=page.getByRole('dialog',{name:'Configuración'});await command(settings.getByRole('button',{name:'Vincular carpeta'}), "Vincular carpeta");await settings.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(settings.getByRole('status').filter({hasText:'Guardado en carpeta'})).toBeVisible();await page.keyboard.press('Escape');await page.getByRole('link',{name:/Abrir bóveda/}).click();
  const tree=page.getByRole('tree'),modal=page.getByRole('dialog'),crumbs=page.getByRole('navigation',{name:'Ruta de la bóveda'});
  if(info.project.name==='movil')await page.getByRole('button',{name:'Mostrar árbol'}).press('Enter');
  const guiones=tree.getByRole('treeitem',{name:'Guiones · 1 nota',exact:true});await guiones.focus();await page.keyboard.press('ArrowRight');await expect(guiones).toHaveAttribute('aria-expanded','true');await page.keyboard.press('ArrowRight');const serie=tree.getByRole('treeitem',{name:'Guiones/Temporada · 1 nota',exact:true});await expect(serie).toBeFocused();await page.keyboard.press('Shift+F10');
  await modal.getByRole('button',{name:'Mover a carpeta',exact:true}).press('Enter');await modal.getByRole('combobox',{name:'Carpeta de destino'}).selectOption('Ideas');await modal.getByRole('button',{name:'Mover',exact:true}).press('Enter');await expect(modal).toBeHidden();await expect(crumbs.getByRole('button',{name:'Temporada'})).toHaveAttribute('aria-current','location');
  const disk=()=>page.evaluate(async()=>{
    const root=await(await navigator.storage.getDirectory()).getDirectoryHandle('explorador-f7');
    const read=async(path:string)=>{let dir=root;const parts=path.split('/'),name=parts.pop()!;try{for(const part of parts)dir=await dir.getDirectoryHandle(part);return await(await(await dir.getFileHandle(name)).getFile()).text();}catch(error){if(error instanceof DOMException&&error.name==='NotFoundError')return null;throw error;}};
    return {old:await read('Guiones/Temporada/Plano.md'),next:await read('Ideas/Temporada/Plano.md'),newNote:await read('Ideas/Temporada/Sin título.md'),ref:await read('Inbox/Referencia.md'),originalAttachment:await read('Guiones/Temporada/claqueta.txt'),attachment:await read('Ideas/Temporada/audio.txt'),catalog:JSON.parse((await read('hub-config.json'))!)};
  });
  const moved=await disk();expect(moved.old).toBeNull();expect(moved.next).toContain('extra: azul # conservar');expect(moved.ref).toContain('[[Ideas/Temporada/Plano|la toma]]');expect(moved.originalAttachment).toBe('No administrado');
  await page.getByRole('button',{name:'Nueva nota aquí',exact:true}).press('Enter').then(() => answer(page, "Crear nota"));await expect(page.locator('.feature-title .eyebrow')).toHaveText('Ideas/Temporada/Sin título.md');await page.getByRole('link',{name:'Explorador',exact:true}).click();await expect(crumbs.getByRole('button',{name:'Temporada'})).toHaveAttribute('aria-current','location');
  await page.evaluate(async()=>{const root=await(await navigator.storage.getDirectory()).getDirectoryHandle('explorador-f7'),folder=await(await root.getDirectoryHandle('Ideas')).getDirectoryHandle('Temporada'),writer=await(await folder.getFileHandle('audio.txt',{create:true})).createWritable();await writer.write('Conservar audio');await writer.close();});
  if(info.project.name==='movil')await page.getByRole('button',{name:'Mostrar árbol'}).press('Enter');
  const remove=async()=>{const line=tree.getByRole('treeitem',{name:'Ideas/Temporada · 2 notas',exact:true});await line.focus();await page.keyboard.press('Shift+F10');await modal.getByRole('button',{name:'Eliminar carpeta',exact:true}).press('Enter');await expect(modal).toContainText('2 notas');};
  await remove();await modal.getByRole('button',{name:'Cancelar',exact:true}).press('Enter');await expect(modal).toBeHidden();expect((await disk()).next).not.toBeNull();await remove();await modal.getByRole('button',{name:'Confirmar eliminación'}).press('Enter');await expect(modal).toBeHidden();
  const deleted=await disk();expect(deleted.next).toBeNull();expect(deleted.newNote).toBeNull();expect(deleted.attachment).toBe('Conservar audio');expect(deleted.catalog.noteIndex.map((note:{path:string})=>note.path)).toEqual(['Inbox/Referencia.md']);expect(deleted.catalog.folderMeta).not.toHaveProperty('Ideas/Temporada');
});

test('adopta Markdown en un directorio real de origen sin modificar adjuntos; recarga y restaura',async({page})=>{
  await page.addInitScript(()=>{Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('fase2',{create:true})});});
  await page.goto('/');
  await page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2',{create:true});
    for(const [name,value] of [['Luz.md','---\ncolor: azul # privado\n---\nUna idea'],['adjunto.txt','intacto']]){const writer=await(await dir.getFileHandle(name,{create:true})).createWritable();await writer.write(value);await writer.close();}});
  const open=()=>page.getByRole('button',{name:'Configuración',exact:true}).click();await open();
  const panel=page.getByRole('dialog',{name:'Configuración'});await command(panel.getByRole('button',{name:'Vincular carpeta'}), "Vincular carpeta");await expect(panel.getByText('Abrir carpeta',{exact:true})).toBeVisible();
  await panel.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(panel.getByRole('status').filter({hasText:'Guardado en carpeta'})).toBeVisible();
  await command(panel.getByRole('button',{name:'Violeta',exact:true}), "Cambiar tema");await expect.poll(()=>page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2');return JSON.parse(await(await(await dir.getFileHandle('hub-config.json')).getFile()).text()).config.theme;})).toBe('violet');
  const snapshot=await page.evaluate(()=>JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','violet');await open();
  const input=panel.locator('input[type=file]');await input.setInputFiles({name:'mal.json',mimeType:'application/json',buffer:Buffer.from('{')}).then(() => answer(page, "Importar JSON"));await expect(panel.getByText('El archivo o sus referencias no son válidos.')).toBeVisible();
  await input.setInputFiles({name:'copia.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'crimson-vault',exportedAt:new Date().toISOString(),snapshot}))}).then(() => answer(page, "Importar JSON"));await panel.getByRole('button',{name:'Confirmar',exact:true}).click();
  await expect(panel.getByRole('status').filter({hasText:'Solo local'})).toBeVisible();
  const onDisk=await page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2');const read=async(name:string)=>(await(await dir.getFileHandle(name)).getFile()).text();return [await read('Luz.md'),await read('adjunto.txt')];});expect(onDisk).toEqual(['---\ncolor: azul # privado\n---\nUna idea','intacto']);
});