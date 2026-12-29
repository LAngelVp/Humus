import { TestBed } from '@angular/core/testing';
import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';
import { VAULT_IO, VaultFolder, VaultIO } from '../adapters/vault-io';
import { catalogPath, emptyVault, newNote, now, uid } from '../models/vault';
import { SyncResult, VaultSyncService } from './vault-sync.service';

const unwrap = <Value>(result:SyncResult<Value>):Value=>{if(!result.ok)throw Error(JSON.stringify(result.error));return result.value;};
describe('VaultSyncService',()=>{
  let local:string|null,quota:boolean,deny:string|null,service:VaultSyncService,io:VaultIO;
  let files:Map<string,string>,writes:string[],folder:VaultFolder;
  const boot=()=>{TestBed.resetTestingModule();TestBed.configureTestingModule({providers:[{provide:VAULT_IO,useValue:io}]});service=TestBed.inject(VaultSyncService);};
  const connect=async()=>{const preview=unwrap(await service.previewFolder());unwrap(await service.connectFolder(preview.token,preview.kind==='empty-folder'?'seed-empty':'open'));};
  beforeEach(()=>{vi.stubGlobal('crypto',webcrypto);local=null;quota=false;deny=null;files=new Map();writes=[];
    folder={async scan(){return {files:new Map(files),empty:!files.size};},async read(path){return files.get(path)??null;},async write(path,value){if(deny===path)throw new DOMException('rechazado','NotAllowedError');writes.push(path);if(value===null)files.delete(path);else files.set(path,value);},async roots(){}};
    io={get:()=>local,put:value=>{if(quota)throw new DOMException('lleno','QuotaExceededError');local=value;},pick:async()=>folder};boot();});
  afterEach(()=>vi.unstubAllGlobals());
  it('adopta Markdown externo sin reescribirlo y mantiene la identidad tras renombrado externo',async()=>{
    files.set('Ideas/Luz.md','---\npropia: 42 # conservar\n---\nLuz');await connect();expect(writes).toEqual([catalogPath]);
    const note=service.snapshot().notes[0];unwrap(await service.edit(v=>({...v,notes:[{...note,markdown:'Texto cambiado'}]})));
    const raw=files.get(note.path)!;expect(raw).toContain('propia: 42 # conservar');files.delete(note.path);files.set('Ideas/Nueva.md',raw);unwrap(await service.refresh());
    expect(service.snapshot().notes[0]).toMatchObject({id:note.id,path:'Ideas/Nueva.md'});
  });
  it('recupera nota cerrada y catálogo pendiente al revincular sin volver a escribir el .md',async()=>{
    await connect();writes.length=0;deny=catalogPath;const note=newNote('Inbox/Rayo.md','Rayo');
    unwrap(await service.edit(v=>({...v,notes:[note]})));expect(service.state().pendingPaths).toEqual([catalogPath]);expect(service.state().permission).toBe('denied');
    boot();expect(service.snapshot().notes[0].id).toBe(note.id);deny=null;await connect();expect(writes).toEqual([note.path,catalogPath]);expect(service.state().pendingPaths).toEqual([]);
  });
  it('muestra conflicto sin sobreescribir y revalida la versión antes de resolver',async()=>{
    const note=newNote('Inbox/Foco.md','Foco','base');unwrap(await service.edit(v=>({...v,notes:[note]})));await connect();
    const remote=files.get(note.path)!.replace(/base$/,'externa');files.set(note.path,remote);
    unwrap(await service.edit(v=>({...v,notes:[{...v.notes[0],markdown:'local'}]})));expect(service.label()).toBe('Conflicto');expect(files.get(note.path)).toBe(remote);
    const first=service.state().conflicts[0];files.set(note.path,remote+' nueva');expect((await service.resolveConflict(first.id,'keep-local')).ok).toBe(false);
    unwrap(await service.resolveConflict(service.state().conflicts[0].id,'use-folder'));expect(service.snapshot().notes[0].markdown).toBe('externa nueva');
  });
  it('desvincula sin escribir ni perder pendientes y confirma el Markdown al elegir el mismo destino',async()=>{
    await connect();const note=newNote('Inbox/Pendiente.md','Pendiente','Texto del borrador');deny=note.path;unwrap(await service.edit(v=>({...v,notes:[note]})));expect(service.destinationConfirmed()).toBe(false);
    const count=writes.length;unwrap(await service.disconnectFolder());expect(writes).toHaveLength(count);expect(service.state().backend).toBe('local');expect(service.state().pendingPaths).toContain(note.path);expect(service.destinationConfirmed()).toBe(true);
    deny=null;await connect();expect(service.destinationConfirmed()).toBe(true);expect(files.get(note.path)).toContain('Texto del borrador');expect(service.state().pendingPaths).toEqual([]);
  });
  it('rechaza revisiones antiguas de otra pestaña sin reemplazar su escritura',async()=>{
    const disk=JSON.parse(local!);disk.revision+=1;disk.snapshot.config.theme='violet';local=JSON.stringify(disk);
    expect(await service.save(service.snapshot(),service.state().revision)).toMatchObject({ok:false,error:{code:'stale-revision'}});
    unwrap(await service.refresh());expect(service.snapshot().config.theme).toBe('violet');
  });
  it('conserva memoria exportable sin cuota y no sustituye la instantánea si falla una importación',async()=>{
    quota=true;const note=newNote('Inbox/Local.md','Local');expect((await service.edit(v=>({...v,notes:[note]}))).ok).toBe(false);
    expect(service.label()).toBe('No guardado');const raw=await unwrap(service.exportBackup()).text();expect(JSON.parse(raw).snapshot.notes[0].id).toBe(note.id);
    const other=emptyVault(),preview=unwrap(await service.previewImport(new Blob([JSON.stringify({format:'crimson-vault',exportedAt:now(),snapshot:other})])));
    expect((await service.confirmImport(preview.token)).ok).toBe(false);expect(service.snapshot().vaultId).not.toBe(other.vaultId);
  });
  it('valida antes de restaurar, hace tokens de un uso y desvincula sin escrituras de carpeta',async()=>{
    await connect();const time=now(),note=newNote('Ideas/Serie.md','Serie'),group=uid<'collection'>(),reference=uid<'link'>();
    unwrap(await service.edit(v=>({...v,config:{...v.config,theme:'violet'},notes:[note],collections:[{id:group,name:'Estudio',createdAt:time,updatedAt:time}],links:[{id:reference,url:'https://example.org/ref',platform:'web',title:'Referencia',adaptationNotes:'Adaptar',collectionIds:[group],favorite:true,createdAt:time,updatedAt:time}],hooks:[{id:uid<'resource'>(),category:'cta',title:'Cierre',content:'Comparte tu idea',createdAt:time,updatedAt:time}],pipeline:[{id:uid<'piece'>(),title:'Piloto',description:'[[Serie]]',stage:'script',position:0,scheduledFor:'2027-01-03',noteId:note.id,inspirationId:reference,checklist:[{id:uid<'check'>(),text:'Revisar',done:true}],createdAt:time,updatedAt:time}],pomodoro:{...v.pomodoro,completedFocusIds:[uid<'interval'>()]}})));
    const previous=service.snapshot(),raw=JSON.parse(await unwrap(service.exportBackup()).text());
    for(const broken of ['{',JSON.stringify({...raw,snapshot:{...raw.snapshot,schemaVersion:9}}),JSON.stringify({...raw,snapshot:{...raw.snapshot,pipeline:[{...raw.snapshot.pipeline[0],noteId:uid()}]}})]){
      expect((await service.previewImport(new Blob([broken]))).ok).toBe(false);expect(service.snapshot()).toBe(previous);}
    const backup=new Blob([JSON.stringify(raw)]);const cancelled=unwrap(await service.previewImport(backup));service.cancelPreview();expect((await service.confirmImport(cancelled.token)).ok).toBe(false);
    const valid=unwrap(await service.previewImport(backup)),count=writes.length;unwrap(await service.confirmImport(valid.token));expect(service.state().backend).toBe('local');expect(writes.length).toBe(count);
    expect((await service.confirmImport(valid.token)).ok).toBe(false);expect(service.snapshot()).toEqual(previous);
  });
  it('cancelar selector o no tener API conserva la bóveda y el guardado local',async()=>{
    const id=service.snapshot().vaultId;io.pick=async()=>{throw new DOMException('cancelado','AbortError');};expect((await service.previewFolder())).toMatchObject({ok:false,error:{code:'cancelled'}});
    io.pick=undefined;boot();expect(await service.previewFolder()).toMatchObject({ok:false,error:{code:'unavailable'}});expect(service.snapshot().vaultId).toBe(id);
  });
  it('un reintento idéntico requiere durabilidad y nunca anuncia guardado al fallar ambas capas',async()=>{
    const note=newNote('Inbox/Pendiente.md','Pendiente');quota=true;expect((await service.edit(v=>({...v,notes:[note]}))).ok).toBe(false);const revision=service.state().revision;
    expect((await service.save(service.snapshot(),revision)).ok).toBe(false);quota=false;unwrap(await service.save(service.snapshot(),revision));expect(JSON.parse(local!).snapshot.notes[0].id).toBe(note.id);expect(service.state().revision).toBe(revision);
    await connect();quota=true;deny=note.path;expect((await service.edit(v=>({...v,notes:[{...v.notes[0],markdown:'No perder'}]}))).ok).toBe(false);expect(service.label()).toBe('No guardado');expect(JSON.parse(await unwrap(service.exportBackup()).text()).snapshot.notes[0].markdown).toBe('No perder');
    deny=null;unwrap(await service.save(service.snapshot(),service.state().revision));expect(files.get(note.path)).toContain('No perder');
  });
  it('un traslado interrumpido conserva el origen, comprueba el destino al reabrir y publica el índice al final',async()=>{
    const old='Ideas/Original.md',dest='Guiones/Serie/Original.md' as const;
    files.set(old,'---\nextra: azul # conservar\n---\nToma');await connect();const note=service.snapshot().notes[0];writes.length=0;deny=dest;
    unwrap(await service.edit(v=>({...v,folderMeta:{'Guiones/Serie':{pinned:true}},notes:[{...note,path:dest}]})));
    expect(writes).toEqual([]);expect(files.has(old)).toBe(true);expect(service.state().pendingPaths).toContain(dest);
    deny=old;expect((await service.flush()).ok).toBe(false);expect(writes).toEqual([dest]);expect(files.get(dest)).toContain('extra: azul # conservar');
    files.delete(dest);deny=null;boot();const preview=unwrap(await service.previewFolder());expect((await service.connectFolder(preview.token,'open')).ok).toBe(false);
    expect(service.state().conflicts[0].path).toBe(dest);expect(files.has(old)).toBe(true);expect((await service.resolveConflict(service.state().conflicts[0].id,'use-folder')).ok).toBe(false);
    unwrap(await service.resolveConflict(service.state().conflicts[0].id,'keep-local'));expect(writes).toEqual([dest,dest,old,catalogPath]);
    expect(files.has(old)).toBe(false);expect(service.snapshot().notes).toHaveLength(1);expect(service.snapshot().notes[0].id).toBe(note.id);expect(JSON.parse(files.get(catalogPath)!).folderMeta['Guiones/Serie'].pinned).toBe(true);
  });
});