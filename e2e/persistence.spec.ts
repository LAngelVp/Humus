import { expect,test } from '@playwright/test';

test('adopta Markdown en un directorio real de origen sin modificar adjuntos; recarga y restaura',async({page})=>{
  await page.addInitScript(()=>{Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('fase2',{create:true})});});
  await page.goto('/');
  await page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2',{create:true});
    for(const [name,value] of [['Luz.md','---\ncolor: azul # privado\n---\nUna idea'],['adjunto.txt','intacto']]){const writer=await(await dir.getFileHandle(name,{create:true})).createWritable();await writer.write(value);await writer.close();}});
  const open=()=>page.getByRole('button',{name:'Configuración',exact:true}).click();await open();
  const panel=page.getByRole('dialog',{name:'Configuración'});await panel.getByRole('button',{name:'Vincular carpeta'}).click();await expect(panel.getByText('Abrir carpeta',{exact:true})).toBeVisible();
  await panel.getByRole('button',{name:'Confirmar',exact:true}).click();await expect(panel.getByRole('status').filter({hasText:'Guardado en carpeta'})).toBeVisible();
  await panel.getByRole('button',{name:'Violeta',exact:true}).click();await expect.poll(()=>page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2');return JSON.parse(await(await(await dir.getFileHandle('hub-config.json')).getFile()).text()).config.theme;})).toBe('violet');
  const snapshot=await page.evaluate(()=>JSON.parse(localStorage.getItem('crimson-vault:v1')!).snapshot);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','violet');await open();
  const input=panel.locator('input[type=file]');await input.setInputFiles({name:'mal.json',mimeType:'application/json',buffer:Buffer.from('{')});await expect(panel.getByText('El archivo o sus referencias no son válidos.')).toBeVisible();
  await input.setInputFiles({name:'copia.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'crimson-vault',exportedAt:new Date().toISOString(),snapshot}))});await panel.getByRole('button',{name:'Confirmar',exact:true}).click();
  await expect(panel.getByRole('status').filter({hasText:'Solo local'})).toBeVisible();
  const onDisk=await page.evaluate(async()=>{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('fase2');const read=async(name:string)=>(await(await dir.getFileHandle(name)).getFile()).text();return [await read('Luz.md'),await read('adjunto.txt')];});expect(onDisk).toEqual(['---\ncolor: azul # privado\n---\nUna idea','intacto']);
});