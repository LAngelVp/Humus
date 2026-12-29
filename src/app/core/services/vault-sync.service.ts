import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { z } from 'zod';
import { fromFiles, IdentityConflict, writeNote } from '../adapters/markdown-file';
import { FolderScan, LOCAL_KEY, VAULT_IO, VaultFolder } from '../adapters/vault-io';
import { backupSchema, catalogPath, diskOf, emptyVault, Id, now, snapshotSchema, uid, validPath, VaultSnapshot } from '../models/vault';

export type SyncCode = 'cancelled'|'not-ready'|'unavailable'|'permission'|'quota'|'invalid-data'|'unsupported-version'|'stale-revision'|'conflict'|'io';
export interface SyncIssue { readonly code: SyncCode; readonly path: string | null; }
export interface SyncConflict { readonly id: Id<'conflict'>; readonly path: string; readonly kind: 'changed'|'removed'|'identity'; }
export interface SyncState { readonly backend:'memory'|'local'|'folder'; readonly phase:'starting'|'ready'|'saving'|'pending'|'conflict'|'error'; readonly permission:'unavailable'|'unlinked'|'prompt'|'denied'|'granted'; readonly revision:number; readonly pendingPaths:readonly string[]; readonly conflicts:readonly SyncConflict[]; readonly lastLocalSaveAt:string|null; readonly lastFolderWriteAt:string|null; readonly issue:SyncIssue|null; }
export type SyncResult<Value = void> = {readonly ok:true;readonly value:Value} | {readonly ok:false;readonly error:SyncIssue};
export interface Preview { readonly token:Id<'preview'>;readonly kind:'empty-folder'|'markdown-folder'|'vault-folder'|'backup';readonly counts:Readonly<Record<'notes'|'links'|'hooks'|'pipeline'|'collections',number>>; }
const success = <Value>(value: Value): SyncResult<Value> => ({ok:true,value});
const fail = (code:SyncCode,path:string|null=null): {ok:false;error:SyncIssue} => ({ok:false,error:{code,path}});
const same = (left:unknown,right:unknown) => JSON.stringify(left) === JSON.stringify(right);
const validFile = z.string().refine((value): boolean => value === catalogPath || validPath(value));
const journalSchema = z.strictObject({ owner:z.uuid().nullable(), base:z.record(validFile,z.string().regex(/^[a-f0-9]{64}$/)), pending:z.array(validFile) });
const envelope = z.strictObject({ revision:z.int().nonnegative(),snapshot:snapshotSchema,journal:journalSchema });
type Journal = z.infer<typeof journalSchema>;
const blank = ():Journal => ({owner:null,base:{},pending:[]});
type Ticket = { rev:number; snapshot:VaultSnapshot; info:Preview; folder?:VaultFolder; scan?:FolderScan; };
function codeOf(error:unknown): SyncCode {
  if (error instanceof IdentityConflict) return 'conflict';
  const name = typeof error==='object' && error!==null && 'name' in error ? String(error.name) : '', message = error instanceof Error ? error.message : '';
  if (name === 'AbortError') return 'cancelled'; if (name === 'QuotaExceededError') return 'quota';
  if (['NotAllowedError','SecurityError','NoModificationAllowedError'].includes(name)) return 'permission';
  if (error instanceof z.ZodError || error instanceof SyntaxError) return 'invalid-data';
  if (['invalid-data','unsupported-version','stale-revision','conflict','unavailable'].includes(message)) return message as SyncCode;
  return 'io';
}
async function digest(source:string|null):Promise<string|null> {
  if (source === null) return null;
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2,'0')).join('');
}
const fileValue = (vault:VaultSnapshot,path:string) => {
  if (path === catalogPath) return JSON.stringify(diskOf(vault),null,2)+'\n';
  const note = vault.notes.find(item => item.path === path); return note ? writeNote(note) : null;
};

@Injectable({providedIn:'root'})
export class VaultSyncService {
  private readonly io = inject(VAULT_IO);
  private readonly data = signal<VaultSnapshot>(emptyVault());
  readonly snapshot = this.data.asReadonly();
  private readonly status = signal<SyncState>({backend:'memory',phase:'starting',permission:this.io.pick?'unlinked':'unavailable',revision:0,pendingPaths:[],conflicts:[],lastLocalSaveAt:null,lastFolderWriteAt:null,issue:null});
  readonly state = this.status.asReadonly();
  readonly label = computed(() => { const s=this.state(); return s.phase==='conflict'?'Conflicto':s.phase==='error'?'No guardado':s.phase==='saving'?'Guardando':s.pendingPaths.length?'Pendiente de carpeta':s.backend==='folder'?'Guardado en carpeta':'Solo local'; });
  private journal = blank(); private folder?:VaultFolder; private ticket?:Ticket;
  private seen = new Map<string,string|null>(); private stamp:number|null=null; private storedVault:string|null=null;
  private chain:Promise<unknown>=Promise.resolve(); private queued=0; private initialized=false; private corrupt=false;
  private unsaved=false;
  constructor() {
    void this.initialize();
    const focus=()=>{void this.refresh();}, storage=(event:StorageEvent)=>{if(event.key===LOCAL_KEY)void this.refresh();};
    window.addEventListener('focus',focus); window.addEventListener('storage',storage);
    inject(DestroyRef).onDestroy(()=>{window.removeEventListener('focus',focus);window.removeEventListener('storage',storage);});
  }
  private patch(change:Partial<SyncState>):void { this.status.update(previous=>({...previous,...change,pendingPaths:[...this.journal.pending]})); }
  private queue<Value>(work:()=>Promise<SyncResult<Value>>):Promise<SyncResult<Value>> {
    this.queued++; const next=this.chain.then(work).catch(error=>this.problem(error));
    this.chain=next.finally(()=>{this.queued--;}); return next;
  }
  private problem(error:unknown,path:string|null=null) {
    const code=codeOf(error);const result=fail(code,path);
    if(error instanceof IdentityConflict) this.patch({phase:'conflict',issue:result.error,conflicts:[{id:uid<'conflict'>(),path:error.path,kind:'identity'}]});
    else if(code!=='cancelled') this.patch({phase:code==='conflict'?'conflict':this.journal.pending.length?'pending':'error',issue:result.error,...(code==='permission'?{permission:'denied' as const}:{})});
    return result;
  }
  async initialize():Promise<SyncResult> {
    if(this.initialized)return success(undefined);this.initialized=true;
    try { const raw=this.io.get();if(raw!==null)this.load(raw);else this.persist();this.patch({backend:'local',phase:this.journal.pending.length?'pending':'ready'});return success(undefined); }
    catch(error){this.corrupt=codeOf(error)==='invalid-data';return this.problem(error);}
  }
  private load(raw:string):void {
    const record=envelope.parse(JSON.parse(raw));if(record.journal.owner && record.journal.owner!==record.snapshot.vaultId)throw Error('invalid-data');
    this.journal=record.journal;this.data.set(record.snapshot);this.stamp=record.revision;this.storedVault=record.snapshot.vaultId;this.unsaved=false;
    this.patch({revision:record.revision,backend:this.folder?'folder':'local',phase:this.journal.pending.length?'pending':'ready',issue:null});
  }
  private assertCurrent():void {
    if(this.corrupt)throw Error('invalid-data');const raw=this.io.get();
    if(raw===null){if(this.stamp!==null)throw Error('stale-revision');return;}
    const disk=JSON.parse(raw);if(disk.revision!==this.stamp || disk.snapshot?.vaultId!==this.storedVault)throw Error('stale-revision');
  }
  private persist(snapshot=this.snapshot(),revision=this.state().revision,journal=this.journal):void {
    this.io.put(JSON.stringify({snapshot,revision,journal}));this.stamp=revision;this.storedVault=snapshot.vaultId;this.unsaved=false;this.patch({lastLocalSaveAt:now()});
  }
  edit(change:(vault:VaultSnapshot)=>VaultSnapshot):Promise<SyncResult> {return this.submit(()=>this.apply(change(this.snapshot()),this.state().revision));}
  save(next:VaultSnapshot,expectedRevision:number):Promise<SyncResult>{return this.submit(()=>this.apply(next,expectedRevision));}
  private submit(work:()=>Promise<SyncResult>) {return this.folder||this.queued?this.queue(work):work().catch(error=>this.problem(error));}
  private async apply(next:VaultSnapshot,revision:number):Promise<SyncResult> {
    if(revision!==this.state().revision || next.vaultId!==this.snapshot().vaultId)return fail('stale-revision');
    try {this.assertCurrent();}catch(error){if(!['quota','permission'].includes(codeOf(error)))return this.problem(error);}
    const vault=snapshotSchema.parse(next),old=this.snapshot(),changed=!same(old,vault);if(!changed&&!this.unsaved&&this.state().backend!=='memory')return success(undefined);
    if(this.journal.owner===vault.vaultId){
      const dirty=new Set(this.journal.pending);
      for(const path of new Set([...old.notes,...vault.notes].map(item=>item.path)))if(!same(old.notes.find(item=>item.path===path),vault.notes.find(item=>item.path===path)))dirty.add(path);
      if(!same(diskOf(old),diskOf(vault)))dirty.add(catalogPath);this.journal={...this.journal,pending:[...dirty]};
    }
    this.unsaved=true;this.data.set(vault);this.patch({revision:revision+Number(changed),phase:'saving',issue:null});
    let local=true;try{this.persist();}catch(error){local=false;this.problem(error);}
    if(this.folder){const issue=this.state().issue;const disk=await this.reconcile().catch(error=>this.problem(error));if(!local&&disk.ok&&issue)this.patch({issue});if(!local&&!disk.ok&&this.unsaved)this.patch({phase:'error',issue:disk.error});return local||!this.unsaved?success(undefined):disk;}
    if(!local){this.patch({backend:'memory',phase:'error'});return fail(this.state().issue?.code??'io');}
    this.patch({backend:'local',phase:this.journal.pending.length?'pending':'ready'});return success(undefined);
  }
  private preview(vault:VaultSnapshot,kind:Preview['kind'],rev:number,folder?:VaultFolder,scan?:FolderScan):SyncResult<Preview> {
    const info:Preview={kind,token:uid<'preview'>(),counts:{notes:vault.notes.length,links:vault.links.length,hooks:vault.hooks.length,pipeline:vault.pipeline.length,collections:vault.collections.length}};
    this.ticket={snapshot:vault,rev,folder,scan,info};return success(info);
  }
  cancelPreview():void {this.ticket=undefined;}
  private take(token:Id<'preview'>,backup:boolean):Ticket|null {const ticket=this.ticket;if(!ticket||ticket.info.token!==token)return null;this.ticket=undefined;return ticket.rev===this.state().revision && (ticket.info.kind==='backup')===backup?ticket:null;}
  async previewFolder():Promise<SyncResult<Preview>> {
    if(!this.io.pick)return fail('unavailable');this.ticket=undefined;const rev=this.state().revision;
    try{const folder=await this.io.pick(),scan=await folder.scan();const raw=scan.files.get(catalogPath);
      if(raw && JSON.parse(raw).schemaVersion!==1)return fail('unsupported-version',catalogPath);
      const own=raw && JSON.parse(raw).vaultId===this.journal.owner;
      const vault=scan.empty?this.snapshot():own?this.snapshot():fromFiles(scan.files,emptyVault());
      return this.preview(vault,scan.empty?'empty-folder':raw?'vault-folder':'markdown-folder',rev,folder,scan);
    }catch(error){return this.problem(error);}
  }
  connectFolder(token:Id<'preview'>,action:'open'|'seed-empty'):Promise<SyncResult>{return this.queue(async()=>{
    const ticket=this.take(token,false);if(!ticket?.folder||!ticket.scan)return fail('stale-revision');this.assertCurrent();
    const scan=await ticket.folder.scan();if(scan.empty!==ticket.scan.empty||scan.files.size!==ticket.scan.files.size||[...scan.files].some(([key,value])=>ticket.scan!.files.get(key)!==value))return fail('stale-revision');
    if((action==='seed-empty')!==scan.empty)return fail('invalid-data');
    const vault=ticket.snapshot,owned=!scan.empty && !!scan.files.get(catalogPath) && JSON.parse(scan.files.get(catalogPath)!).vaultId===this.journal.owner;
    if(!owned){const base:Record<string,string>={};for(const [path,value]of scan.files)base[path]=(await digest(value))!;
      const journal={owner:vault.vaultId,base,pending:scan.empty?[...vault.notes.map(note=>note.path),catalogPath]:scan.files.has(catalogPath)?[]:[catalogPath]};
      const rev=this.state().revision+1;this.persist(vault,rev,journal);this.journal=journal;this.data.set(vault);this.patch({revision:rev});}
    this.folder=ticket.folder;this.patch({backend:'folder',permission:'granted',conflicts:[],issue:null});
    await this.folder.roots();return this.reconcile();
  });}
  disconnectFolder():Promise<SyncResult>{return this.queue(async()=>{this.folder=undefined;this.seen.clear();this.patch({backend:this.stamp===null?'memory':'local',permission:this.io.pick?'unlinked':'unavailable',phase:this.journal.pending.length?'pending':'ready',conflicts:[],issue:null});return success(undefined);});}
  exportBackup():SyncResult<Blob>{return success(new Blob([JSON.stringify({format:'crimson-vault',exportedAt:now(),snapshot:this.snapshot()},null,2)],{type:'application/json'}));}
  async previewImport(file:Blob):Promise<SyncResult<Preview>> {
    this.ticket=undefined;const rev=this.state().revision;
    try{const raw=JSON.parse(await file.text());if(raw?.snapshot?.schemaVersion!==undefined&&raw.snapshot.schemaVersion!==1)return fail('unsupported-version');
      return this.preview(backupSchema.parse(raw).snapshot,'backup',rev);
    }catch(error){return fail(codeOf(error));}
  }
  confirmImport(token:Id<'preview'>):Promise<SyncResult>{return this.queue(async()=>{
    const ticket=this.take(token,true);if(!ticket)return fail('stale-revision');if(!this.corrupt)this.assertCurrent();
    const rev=this.state().revision+1,journal=blank();this.persist(ticket.snapshot,rev,journal);this.journal=journal;this.folder=undefined;this.corrupt=false;
    this.data.set(ticket.snapshot);this.patch({revision:rev,backend:'local',phase:'ready',permission:this.io.pick?'unlinked':'unavailable',issue:null,conflicts:[],lastFolderWriteAt:null});return success(undefined);
  });}
  refresh():Promise<SyncResult>{return this.queue(async()=>{
    const raw=this.io.get();if(raw && (JSON.parse(raw).revision!==this.stamp || JSON.parse(raw).snapshot.vaultId!==this.storedVault)){
      if(this.unsaved)return fail('stale-revision');
      if(JSON.parse(raw).snapshot.vaultId!==this.snapshot().vaultId)this.folder=undefined;this.load(raw);
    }return this.folder?this.reconcile():success(undefined);
  });}
  flush():Promise<SyncResult>{return this.queue(async()=>this.folder?this.reconcile():this.journal.pending.length?fail('unavailable'):success(undefined));}
  resolveConflict(id:Id<'conflict'>,choice:'use-folder'|'keep-local'):Promise<SyncResult>{return this.queue(async()=>{
    const conflict=this.state().conflicts.find(item=>item.id===id);
    if(!conflict||conflict.kind==='identity'||!this.folder)return fail('conflict');this.assertCurrent();
    const remote=await this.folder.read(conflict.path);if(remote!==this.seen.get(conflict.path))return this.reconcile();
    const hash=await digest(remote);if(hash)this.journal.base[conflict.path]=hash;else delete this.journal.base[conflict.path];
    if(choice==='use-folder')this.journal.pending=this.journal.pending.filter(path=>path!==conflict.path);
    this.persist();return this.reconcile();
  });}
  private async reconcile():Promise<SyncResult>{
    const folder=this.folder;if(!folder)return fail('unavailable');this.assertCurrent();
    const {files}=await folder.scan(),current=this.snapshot(),pending=new Set(this.journal.pending),merged=new Map(files),conflicts:SyncConflict[]=[];
    const diskCatalog=files.get(catalogPath);if(diskCatalog && JSON.parse(diskCatalog).vaultId!==current.vaultId)throw new IdentityConflict(catalogPath);
    this.seen.clear();
    for(const path of pending){const remote=files.get(path)??null,local=fileValue(current,path);
      if(remote!==local && await digest(remote)!==(this.journal.base[path]??null)){conflicts.push({id:uid<'conflict'>(),path,kind:remote===null?'removed':'changed'});this.seen.set(path,remote);}
      if(local===null)merged.delete(path);else merged.set(path,local);
    }
    if(conflicts.length){this.patch({phase:'conflict',issue:{code:'conflict',path:conflicts[0].path},conflicts});return fail('conflict',conflicts[0].path);}
    if(!merged.has(catalogPath) && this.journal.base[catalogPath] && !pending.has(catalogPath))throw new IdentityConflict(catalogPath);
    const next=fromFiles(merged,current),indexed=diskOf(next),catalog=merged.get(catalogPath);
    if(!catalog || !same(JSON.parse(catalog).noteIndex,indexed.noteIndex)){pending.add(catalogPath);merged.set(catalogPath,JSON.stringify(indexed,null,2)+'\n');}
    const rev=this.state().revision+(same(current,next)?0:1);this.assertCurrent();this.data.set(next);this.journal.pending=[...pending];
    this.patch({revision:rev,phase:'saving',conflicts:[],issue:null});
    let localIssue:SyncIssue|null=null;const checkpoint=()=>{try{this.assertCurrent();this.persist();}catch(error){if(codeOf(error)==='stale-revision')throw error;localIssue=fail(codeOf(error)).error;}};
    checkpoint();
    for(const path of [...pending].sort((left,right)=>Number(left===catalogPath)-Number(right===catalogPath))){
      const desired=merged.get(path)??null,seen=files.get(path)??null;this.assertCurrent();
      if(await folder.read(path)!==seen){return this.reconcile();}
      if(desired!==seen)try{await folder.write(path,desired);}catch(error){return this.problem(error,path);}
      if(desired===null)delete this.journal.base[path];else this.journal.base[path]=(await digest(desired))!;
      this.journal.pending=this.journal.pending.filter(item=>item!==path);checkpoint();
    }
    const base:Record<string,string>={};for(const [path,value]of merged)base[path]=(await digest(value))!;this.journal.base=base;checkpoint();
    this.unsaved=false;this.patch({backend:'folder',phase:'ready',permission:'granted',lastFolderWriteAt:pending.size?now():this.state().lastFolderWriteAt,issue:localIssue});return success(undefined);
  }
}