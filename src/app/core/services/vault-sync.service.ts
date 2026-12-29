import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { z } from 'zod';
import { fromFiles, IdentityConflict, writeNote } from '../adapters/markdown-file';
import {ImageCache} from '../adapters/image-cache';
import {checkImage,imageKey,imageName,imageType} from '../models/vault-image';
import { BrowserFolder, FolderScan, LOCAL_KEY, VAULT_IO, VaultFolder } from '../adapters/vault-io';
import { FolderConnectionStore } from '../adapters/folder-connection-store';
import { GITHUB_FETCH, GitHubVaultProvider } from '../adapters/github-vault-provider';
import { GITHUB_KEY, GitHubConnectionStore } from '../adapters/github-connection-store';
import { destinationKey, gitSha, GitHubAccess, GitHubCode, GitHubFault, GitHubSyncConfig } from '../models/github-sync';
import { backupSchema, catalogPath, diskOf, diskSchema, emptyVault, Id, now, snapshotSchema, uid, validPath, VaultSnapshot } from '../models/vault';

export type SyncCode = GitHubCode|'cancelled'|'not-ready'|'unavailable'|'permission'|'quota'|'invalid-data'|'unsupported-version'|'stale-revision'|'conflict'|'io';
export interface SyncIssue { readonly code: SyncCode; readonly path: string | null; }
export interface SyncConflict { readonly id: Id<'conflict'>; readonly path: string; readonly kind: 'changed'|'removed'|'identity'; }
export interface SyncState { readonly backend:'memory'|'local'|'folder'|'github'; readonly phase:'starting'|'ready'|'saving'|'pending'|'conflict'|'error'; readonly permission:'unavailable'|'unlinked'|'prompt'|'denied'|'granted'; readonly revision:number; readonly pendingPaths:readonly string[]; readonly conflicts:readonly SyncConflict[]; readonly lastLocalSaveAt:string|null; readonly lastFolderWriteAt:string|null; readonly lastGitHubSyncAt:string|null; readonly issue:SyncIssue|null; }
export type SyncResult<Value = void> = {readonly ok:true;readonly value:Value} | {readonly ok:false;readonly error:SyncIssue};
export interface Preview { readonly token:Id<'preview'>;readonly kind:'empty-folder'|'markdown-folder'|'vault-folder'|'backup';readonly counts:Readonly<Record<'notes'|'links'|'hooks'|'pipeline'|'collections',number>>; }
export interface GitHubPreview extends Preview { readonly access:GitHubAccess; readonly destination:string; }
const success = <Value>(value: Value): SyncResult<Value> => ({ok:true,value});
const fail = (code:SyncCode,path:string|null=null): {ok:false;error:SyncIssue} => ({ok:false,error:{code,path}});
const same = (left:unknown,right:unknown) => JSON.stringify(left) === JSON.stringify(right);
const validFile = z.string().refine((value): boolean => value === catalogPath || validPath(value));
const journalSchema = z.strictObject({ owner:z.uuid().nullable(), base:z.record(validFile,z.string().regex(/^[a-f0-9]{64}$/)), pending:z.array(validFile), movedFrom:z.record(z.string().refine((value):boolean=>validPath(value)),z.uuid()).optional(), folderLink:z.uuid().optional(), github:z.strictObject({ target:z.string(), shas:z.record(validFile,gitSha), blocked:z.array(validFile) }).optional() }).refine(journal=>!(journal.github&&journal.folderLink));
const envelope = z.strictObject({ revision:z.int().nonnegative(),snapshot:snapshotSchema,journal:journalSchema });
type Journal = z.infer<typeof journalSchema>;
const blank = ():Journal => ({owner:null,base:{},pending:[]});
type Ticket = { rev:number; snapshot:VaultSnapshot; info:Preview; folder?:VaultFolder; scan?:FolderScan; };
function codeOf(error:unknown): SyncCode {
  if (error instanceof GitHubFault) return error.code;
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
  private readonly folders=inject(FolderConnectionStore);
  readonly canRememberFolder=!!this.io.pick && this.folders.available;
  private readonly retained=signal<{key:string;folder:BrowserFolder}|null>(null);
  readonly folderMemoryNotice=signal('');
  readonly rememberedFolderName=computed(()=>this.retained()?.folder.root.name??'');
  readonly hasRememberedFolder=computed(()=>{this.state();return !!this.journal.folderLink;});
  readonly hasGitHubLink=computed(()=>{this.state();return !!this.journal.github;});
  private readonly images=inject(ImageCache);
  private readonly delivered=new WeakMap<VaultFolder,Set<string>>();
  async stageImage(file:File){const vault=this.snapshot().vaultId,entry=imageName(file.name,file.type,crypto.randomUUID());await checkImage(file,file.type);const bitmap=await createImageBitmap(file);try{if(bitmap.width*bitmap.height>32_000_000)throw Error('La imagen supera 32 megapíxeles.');}finally{bitmap.close();}await this.images.put({vault,path:entry.path,blob:file});if(this.snapshot().vaultId!==vault)throw Error('La bóveda cambió.');return entry;}
  async imageBlob(path:string){if(imageKey(path)!==path)return null;const vault=this.snapshot().vaultId,folder=this.folder,cached=await this.images.get(vault,path);if(this.snapshot().vaultId!==vault)return null;if(cached)return cached.blob;await this.assertCloudTarget();const blob=await folder?.readImage?.(path);if(!blob||!folder||this.snapshot().vaultId!==vault||this.folder!==folder)return null;await checkImage(blob,imageType(path));const raster=blob.slice(0,blob.size,imageType(path));await this.images.put({vault,path,blob:raster});const sent=this.delivered.get(folder)??new Set<string>();sent.add(path);this.delivered.set(folder,sent);return raster;}
  private async sendImages(folder:VaultFolder,vault:VaultSnapshot){if(!folder.createImage||!vault.notes.some(note=>note.markdown.includes('assets/')))return;
    if(typeof indexedDB==='undefined')return;const sent=this.delivered.get(folder)??new Set<string>();this.delivered.set(folder,sent);for(const [,path] of await this.images.keys(vault.vaultId)){if(sent.has(path)||!vault.notes.some(note=>note.markdown.includes(path)))continue;const entry=await this.images.get(vault.vaultId,path);if(!entry)continue;this.assertCurrent();await this.assertCloudTarget();await folder.createImage(path,entry.blob);sent.add(path);}}
  async versions(path:string,page:number){await this.assertCloudTarget();if(!this.cloud)throw Error('Conecta GitHub para consultar versiones.');return this.cloud.history(path,page);}
  async versionFile(path:string,sha:string){await this.assertCloudTarget();if(!this.cloud)throw Error('GitHub no está conectado.');return this.cloud.historicalFile(path,sha);}
  private readonly githubFetch = inject(GITHUB_FETCH);
  private readonly credentials = inject(GitHubConnectionStore);
  private readonly data = signal<VaultSnapshot>(emptyVault());
  readonly snapshot = this.data.asReadonly();
  private readonly status = signal<SyncState>({backend:'memory',phase:'starting',permission:this.io.pick?'unlinked':'unavailable',revision:0,pendingPaths:[],conflicts:[],lastLocalSaveAt:null,lastFolderWriteAt:null,lastGitHubSyncAt:null,issue:null});
  readonly state = this.status.asReadonly();
  readonly label = computed(() => {
    const state=this.state();
    if(state.backend==='github') {
      const code=state.issue?.code;
      const description=state.phase==='saving'?'sincronizando':state.phase==='conflict'||code==='github-409'?'conflicto 409':code==='github-offline'?'sin conexión':
        code==='github-401'?'401 · token inválido':code==='github-403'?'403 · sin permiso o límite':code==='github-404'?'404 · destino inaccesible':
        code==='github-429'?'429 · límite de API':state.phase==='error'?'error':code==='quota'&&state.phase==='ready'?'conectado · sin respaldo local':code||state.pendingPaths.length?'pendiente':'conectado';
      return 'GitHub Cloud · '+description;
    }
    return state.phase==='conflict'?'Conflicto':state.phase==='error'?'No guardado':state.phase==='saving'?'Guardando':state.pendingPaths.length?(this.journal.github?'Solo local · pendiente de GitHub':'Pendiente de carpeta'):state.backend==='folder'?'Guardado en carpeta':this.journal.folderLink?'Solo local · carpeta sin autorizar':this.journal.github?'Solo local · reconecta GitHub':'Solo local';
  });
  private journal = blank(); private folder?:VaultFolder; private ticket?:Ticket;
  private seen = new Map<string,string|null>(); private stamp:number|null=null; private storedVault:string|null=null;
  private seenVersions = new Map<string,string|null>();
  private get cloud() {return this.folder instanceof GitHubVaultProvider?this.folder:undefined;}
  private get backend():SyncState['backend'] {return this.cloud?'github':this.folder?'folder':this.stamp===null?'memory':'local';}
  private chain:Promise<unknown>=Promise.resolve(); private queued=0; private initialization?:Promise<SyncResult>; private corrupt=false;
  private unsaved=false;
  constructor() {
    void this.initialize();
    const focus=()=>{void this.refresh();}, storage=(event:StorageEvent)=>{if(event.key===LOCAL_KEY||event.key===GITHUB_KEY)void this.refresh();};
    const online=()=>{if(this.cloud)void this.refresh();},offline=()=>{if(this.cloud)this.problem(new GitHubFault('github-offline'));};
    window.addEventListener('focus',focus); window.addEventListener('storage',storage);
    window.addEventListener('online',online);window.addEventListener('offline',offline);
    inject(DestroyRef).onDestroy(()=>{window.removeEventListener('focus',focus);window.removeEventListener('storage',storage);window.removeEventListener('online',online);window.removeEventListener('offline',offline);});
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
  initialize():Promise<SyncResult> {return this.initialization??=this.openSavedVault();}
  private async openSavedVault():Promise<SyncResult> {
    try { const raw=this.io.get();if(raw!==null)this.load(raw);else this.persist();this.patch({backend:'local',phase:this.journal.pending.length?'pending':'ready'}); }
    catch(error){this.corrupt=codeOf(error)==='invalid-data';return this.problem(error);}
    if(this.journal.github)return this.queue(async()=>{if(await this.restoreGitHub()){this.patch({backend:'github',phase:'saving'});return this.reconcile();}return success(undefined);});
    const key=this.journal.folderLink;return key?this.queue(()=>this.resumeFolder(key)):success(undefined);
  }
  destinationConfirmed():boolean {
    const state=this.state();if(this.unsaved||state.conflicts.length)return false;
    if(state.backend==='local'&&!this.journal.github&&!this.journal.folderLink)return state.phase==='ready'||state.phase==='pending';
    return (state.backend==='github'||state.backend==='folder')&&state.phase==='ready'&&!state.pendingPaths.length;
  }
  confirmDestination():Promise<SyncResult>{return this.queue(async()=>{this.assertCurrent();return this.folder?this.reconcile():this.destinationConfirmed()?success(undefined):fail('unavailable');});}
  private async resumeFolder(key:string,granted?:PermissionState):Promise<SyncResult>{
    const vaultId = this.snapshot().vaultId;
    if (key !== this.journal.folderLink || this.journal.owner !== vaultId || this.journal.github)
      return fail('stale-revision');
    this.assertCurrent();
    this.folder = undefined;
    this.patch({backend:'local', permission:'prompt', phase:this.journal.pending.length?'pending':'ready'});
    const saved = this.retained();
    if (saved?.key !== key) this.retained.set(null);
    const folder = saved?.key === key ? saved.folder : await this.folders.load(key, vaultId);
    this.assertCurrent();
    if (!folder) {
      this.folderMemoryNotice.set('Selecciona de nuevo la carpeta para recuperar su autorización.');
      return fail('unavailable');
    }
    this.retained.set({key, folder});
    const permission = granted ?? await folder.access();
    if (permission !== 'granted') {
      this.patch({permission, issue:{code:'permission',path:null}});
      return fail('permission');
    }
    const raw = await folder.read(catalogPath);
    const catalog = raw ? diskSchema.safeParse(JSON.parse(raw)) : null;
    if (!catalog?.success || catalog.data.vaultId !== vaultId) return this.problem(new IdentityConflict(catalogPath));
    this.assertCurrent();
    this.folder = folder;
    this.folderMemoryNotice.set('');
    this.patch({backend:'folder',permission:'granted',phase:'saving',issue:null});
    return this.reconcile();
  }
  async authorizeFolder():Promise<SyncResult>{
    const saved = this.retained();
    if (!saved || saved.key !== this.journal.folderLink || this.cloud) return fail('not-ready');
    try {
      this.assertCurrent();
      const permission = await saved.folder.access(true);
      return this.queue(()=>this.resumeFolder(saved.key,permission));
    } catch (error) { return this.problem(error); }
  }
  private async forgetFolderLink(key:string|undefined){
    if (!key) return;
    try { await this.folders.forget(key); }
    catch { this.folderMemoryNotice.set('No se reabrirá automáticamente. El navegador no pudo eliminar la referencia local a la carpeta.'); }
  }
  private async restoreGitHub(): Promise<boolean> {
    const github=this.journal.github,vaultId=this.snapshot().vaultId;if(!github||this.journal.owner!==vaultId)return false;
    for(const record of this.credentials.candidates())if(record.vaultId===vaultId&&github.target===await digest(destinationKey(record.config))){
      this.assertCurrent();this.folder=new GitHubVaultProvider(record.config,this.githubFetch);return true;
    }return false;
  }
  githubSettings(): GitHubSyncConfig | null { return this.cloud?.config ?? null; }
  githubFormSettings():GitHubSyncConfig|null{return this.githubSettings()??this.credentials.form(this.snapshot().vaultId);}
  rememberTestedDestination(config:GitHubSyncConfig):SyncResult{try{this.credentials.saveProfile(config,this.snapshot().vaultId);return success(undefined);}catch(error){return fail(codeOf(error));}}
  forgetTestedDestination():void {this.credentials.forgetProfile();}
  rememberGitHub(rememberToken:boolean):SyncResult {
    const provider=this.cloud;if(!provider)return fail('not-ready');
    try{const config={...provider.config,rememberToken};this.credentials.save(config,this.snapshot().vaultId);provider.setRetention(rememberToken);return success(undefined);}catch(error){return fail(codeOf(error));}
  }
  private async assertCloudTarget():Promise<void> {
    const cloud=this.cloud;if(!cloud)return; const record=this.credentials.read(this.snapshot().vaultId,cloud.target);
    if(!record || record.vaultId!==this.snapshot().vaultId || destinationKey(record.config)!==cloud.target || this.journal.github?.target!==await digest(cloud.target))throw Error('stale-revision');
  }
  private load(raw:string):void {
    const record=envelope.parse(JSON.parse(raw));if(record.journal.owner && record.journal.owner!==record.snapshot.vaultId)throw Error('invalid-data');
    this.journal=record.journal;this.data.set(record.snapshot);this.stamp=record.revision;this.storedVault=record.snapshot.vaultId;this.unsaved=false;
    this.patch({revision:record.revision,backend:this.backend,phase:this.journal.pending.length?'pending':'ready',issue:null});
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
    if(this.cloud?.containsCredential(JSON.stringify(next)))return this.problem(new GitHubFault('github-secret'));
    try {this.assertCurrent();}catch(error){if(!['quota','permission'].includes(codeOf(error)))return this.problem(error);}
    const vault=snapshotSchema.parse(next),old=this.snapshot(),changed=!same(old,vault);if(!changed&&!this.unsaved&&this.state().backend!=='memory')return success(undefined);
    if(this.journal.owner===vault.vaultId){
      const dirty=new Set(this.journal.pending);
      const previousPaths=new Map(old.notes.map(note=>[note.id,note.path])), nextPaths=new Map(vault.notes.map(note=>[note.id,note.path]));
      const before=new Map(old.notes.map(note=>[note.path,note])),after=new Map(vault.notes.map(note=>[note.path,note]));
      const movedFrom={...this.journal.movedFrom};
      for(const note of vault.notes){const previous=previousPaths.get(note.id);if(previous&&previous!==note.path&&Object.hasOwn(this.journal.base,previous))movedFrom[previous]=note.id;}
      for(const path of new Set([...before.keys(),...after.keys()])){
        if(same(before.get(path),after.get(path)))continue;
        if(!after.has(path)&&!Object.hasOwn(this.journal.base,path)){
          dirty.delete(path);if(this.journal.github)this.journal.github.blocked=this.journal.github.blocked.filter(blocked=>blocked!==path);
        }else dirty.add(path);
      }
      for(const [path,id]of Object.entries(movedFrom)){const destination=nextPaths.get(id as Id<'note'>);if(!destination||destination===path)delete movedFrom[path];}
      if(Object.keys(movedFrom).length)this.journal.movedFrom=movedFrom;else delete this.journal.movedFrom;
      if(!same(diskOf(old),diskOf(vault)))dirty.add(catalogPath);this.journal={...this.journal,pending:[...dirty]};
    }
    this.unsaved=true;this.data.set(vault);this.patch({revision:revision+Number(changed),phase:'saving',issue:null});
    let local=true;try{this.persist();}catch(error){local=false;this.problem(error);}
    if(!local&&this.journal.movedFrom){this.patch({phase:'error'});return fail(this.state().issue?.code??'io');}
    if(this.folder){const issue=this.state().issue;const disk=await this.reconcile().catch(error=>this.problem(error));if(!local&&disk.ok&&issue)this.patch({issue});if(!local&&!disk.ok&&this.unsaved)this.patch({phase:'error',issue:disk.error});return local||!this.unsaved?success(undefined):disk;}
    if(!local){this.patch({backend:'memory',phase:'error'});return fail(this.state().issue?.code??'io');}
    this.patch({backend:'local',phase:this.journal.pending.length?'pending':'ready'});return success(undefined);
  }
  private preview(vault:VaultSnapshot,kind:Preview['kind'],rev:number,folder?:VaultFolder,scan?:FolderScan):SyncResult<Preview> {
    const info:Preview={kind,token:uid<'preview'>(),counts:{notes:vault.notes.length,links:vault.links.length,hooks:vault.hooks.length,pipeline:vault.pipeline.length,collections:vault.collections.length}};
    this.ticket={snapshot:vault,rev,folder,scan,info};return success(info);
  }
  cancelPreview(token?:Id<'preview'>):void {if(!token||this.ticket?.info.token===token)this.ticket=undefined;}
  private take(token:Id<'preview'>,kind:'backup'|'folder'|'github'):Ticket|null {const ticket=this.ticket;if(!ticket||ticket.info.token!==token)return null;this.ticket=undefined;const actual=ticket.info.kind==='backup'?'backup':ticket.folder instanceof GitHubVaultProvider?'github':'folder';return ticket.rev===this.state().revision && actual===kind?ticket:null;}
  private async owns(folder:VaultFolder,scan:FolderScan):Promise<boolean> {
    const key=folder instanceof GitHubVaultProvider?await digest(folder.target):undefined;
    if(key!==this.journal.github?.target || this.journal.owner!==this.snapshot().vaultId)return false;
    const raw=scan.files.get(catalogPath);return raw!==undefined?JSON.parse(raw).vaultId===this.journal.owner:!!key;
  }
  private async previewSource(folder:VaultFolder,scan:FolderScan,revision:number):Promise<SyncResult<Preview>> {
    const raw=scan.files.get(catalogPath);if(raw!==undefined && JSON.parse(raw).schemaVersion!==1)return fail('unsupported-version',catalogPath);
    const vault=scan.empty||await this.owns(folder,scan)?this.snapshot():fromFiles(scan.files,emptyVault());
    if(folder instanceof GitHubVaultProvider && folder.containsCredential(JSON.stringify(vault)))return fail('github-secret');
    return this.preview(vault,scan.empty?'empty-folder':raw!==undefined?'vault-folder':'markdown-folder',revision,folder,scan);
  }
  async testGitHub(config:GitHubSyncConfig):Promise<SyncResult<GitHubAccess>> {
    try{return success(await new GitHubVaultProvider(config,this.githubFetch).testConnection());}catch(error){return fail(codeOf(error));}
  }
  async previewGitHub(config:GitHubSyncConfig):Promise<SyncResult<GitHubPreview>> {
    const rev=this.state().revision;this.ticket=undefined;
    try{const provider=new GitHubVaultProvider(config,this.githubFetch),access=await provider.testConnection();
      const preview=await this.previewSource(provider,await provider.scan(),rev);if(!preview.ok)return preview;
      const {owner,repo,branch,basePath}=provider.config;return success({...preview.value,access,destination:`${owner}/${repo} · ${branch} · ${basePath||'raíz'}`});
    }catch(error){return fail(codeOf(error));}
  }
  async previewFolder():Promise<SyncResult<Preview>> {
    if(!this.io.pick)return fail('unavailable');this.ticket=undefined;const rev=this.state().revision;
    try{const folder=await this.io.pick();return await this.previewSource(folder,await folder.scan(),rev);}catch(error){return this.problem(error);}
  }
  connectFolder(token:Id<'preview'>,action:'open'|'seed-empty',remember=this.canRememberFolder):Promise<SyncResult>{return this.queue(()=>this.connect(this.take(token,'folder'),action,remember));}
  connectGitHub(token:Id<'preview'>):Promise<SyncResult>{return this.queue(()=>this.connect(this.take(token,'github')));}
  private async connect(ticket:Ticket|null,action?:'open'|'seed-empty',remember=false):Promise<SyncResult>{
    if(!ticket?.folder||!ticket.scan)return fail('stale-revision');this.assertCurrent();
    const source=ticket.folder,cloud=source instanceof GitHubVaultProvider?source:undefined,scan=await source.scan();
    if(scan.empty!==ticket.scan.empty||scan.files.size!==ticket.scan.files.size||[...scan.files].some(([key,value])=>ticket.scan!.files.get(key)!==value || ticket.scan!.versions?.get(key)!==scan.versions?.get(key)))return fail('stale-revision');
    if(action && (action==='seed-empty')!==scan.empty)return fail('invalid-data');
    const vault=ticket.snapshot,owned=await this.owns(source,scan);let journal=this.journal;
    if(!owned){const base:Record<string,string>={};for(const [path,value]of scan.files)base[path]=(await digest(value))!;
      journal={owner:vault.vaultId,base,pending:scan.empty?[...vault.notes.map(note=>note.path),catalogPath]:scan.files.has(catalogPath)?[]:[catalogPath],
        ...(cloud?{github:{target:(await digest(cloud.target))!,shas:Object.fromEntries(scan.versions??[]),blocked:[]}}:{})};}
    const oldLink=this.journal.folderLink;journal={...journal};delete journal.folderLink;this.folderMemoryNotice.set('');
    if(remember && this.canRememberFolder && source instanceof BrowserFolder){try {journal.folderLink=await this.folders.save(vault.vaultId,source);}catch{this.folderMemoryNotice.set('Carpeta disponible solo en esta sesión: el navegador no pudo recordar el acceso.');}}
    try {this.assertCurrent();}catch(error){await this.forgetFolderLink(journal.folderLink);throw error;}const rev=this.state().revision+1;
    if(cloud){
      const previous=this.credentials.read(this.snapshot().vaultId,this.cloud?.target);
      try{this.credentials.save(cloud.config,vault.vaultId);this.persist(vault,rev,journal);}
      catch(error){
        if(previous){const rememberToken=previous.config.rememberToken&&cloud.config.rememberToken;
          this.credentials.save({...previous.config,rememberToken},previous.vaultId);this.cloud?.setRetention(rememberToken);}
        else this.credentials.clear();
        throw error;
      }
    }else try{this.persist(vault,rev,journal);}catch(error){await this.forgetFolderLink(journal.folderLink);throw error;}
    if(!cloud && this.journal.github)this.credentials.clear();
    this.journal=journal;this.data.set(vault);this.folder=source;
    this.retained.set(journal.folderLink&&source instanceof BrowserFolder?{key:journal.folderLink,folder:source}:null);await this.forgetFolderLink(oldLink);
    this.patch({revision:rev,backend:this.backend,permission:cloud?(this.io.pick?'unlinked':'unavailable'):'granted',conflicts:[],issue:null});
    await this.folder.roots();return this.reconcile();
  }
  disconnectGitHub():Promise<SyncResult>{return this.queue(async()=>this.detachGitHub());}
  private detachGitHub():SyncResult{
    if(!this.journal.github)return fail('not-ready');this.assertCurrent();const journal=blank(),rev=this.state().revision+1;this.persist(this.snapshot(),rev,journal);this.credentials.clear();this.folder=undefined;this.ticket=undefined;this.seen.clear();this.seenVersions.clear();
    this.journal=journal;this.patch({revision:rev,backend:this.backend,conflicts:[],issue:null,phase:'ready',lastGitHubSyncAt:null});return success(undefined);
  }
  disconnectFolder():Promise<SyncResult>{return this.queue(async()=>{if(this.cloud||this.journal.github)return fail('not-ready');this.assertCurrent();const key=this.journal.folderLink,journal={...this.journal},rev=this.state().revision+1;delete journal.folderLink;
    this.persist(this.snapshot(),rev,journal);this.journal=journal;this.folder=undefined;this.retained.set(null);this.seen.clear();this.seenVersions.clear();this.folderMemoryNotice.set('');this.patch({revision:rev,backend:'local',permission:this.io.pick?'unlinked':'unavailable',phase:journal.pending.length?'pending':'ready',conflicts:[],issue:null});await this.forgetFolderLink(key);return success(undefined);});}
  exportBackup():SyncResult<Blob>{const json=JSON.stringify({format:'crimson-vault',exportedAt:now(),snapshot:this.snapshot()},null,2);return this.cloud?.containsCredential(json)?fail('github-secret'):success(new Blob([json],{type:'application/json'}));}
  async previewImport(file:Blob):Promise<SyncResult<Preview>> {
    this.ticket=undefined;const rev=this.state().revision;
    try{const raw=JSON.parse(await file.text());if(raw?.snapshot?.schemaVersion!==undefined&&raw.snapshot.schemaVersion!==1)return fail('unsupported-version');
      return this.preview(backupSchema.parse(raw).snapshot,'backup',rev);
    }catch(error){return fail(codeOf(error));}
  }
  confirmImport(token:Id<'preview'>):Promise<SyncResult>{return this.queue(async()=>{
    const ticket=this.take(token,'backup');if(!ticket)return fail('stale-revision');if(!this.corrupt)this.assertCurrent();
    if(this.cloud?.containsCredential(JSON.stringify(ticket.snapshot)))return fail('github-secret');
    const key=this.journal.folderLink,rev=this.state().revision+1,journal=blank();this.persist(ticket.snapshot,rev,journal);this.credentials.clear();this.journal=journal;this.folder=undefined;this.corrupt=false;this.retained.set(null);this.folderMemoryNotice.set('');await this.forgetFolderLink(key);
    this.data.set(ticket.snapshot);this.patch({revision:rev,backend:'local',phase:'ready',permission:this.io.pick?'unlinked':'unavailable',issue:null,conflicts:[],lastFolderWriteAt:null,lastGitHubSyncAt:null});return success(undefined);
  });}
  refresh():Promise<SyncResult>{return this.queue(async()=>{
    const raw=this.io.get();if(raw && (JSON.parse(raw).revision!==this.stamp || JSON.parse(raw).snapshot.vaultId!==this.storedVault)){
      if(this.unsaved)return fail('stale-revision');
      const stored=JSON.parse(raw);if(stored.snapshot.vaultId!==this.snapshot().vaultId || stored.journal?.github?.target!==this.journal.github?.target || this.journal.folderLink!==stored.journal?.folderLink || this.journal.owner!==stored.journal?.owner){this.folder=undefined;this.retained.set(null);}this.load(raw);
    }
    if(!this.folder && this.journal.folderLink)return this.resumeFolder(this.journal.folderLink);
    if(!this.folder && this.journal.github && await this.restoreGitHub())this.patch({backend:'github'});
    if(this.cloud){const record=this.credentials.read(this.snapshot().vaultId,this.cloud.target);
      if(!record || record.vaultId!==this.snapshot().vaultId || destinationKey(record.config)!==this.cloud.target || this.journal.github?.target!==await digest(this.cloud.target)){
        this.folder=undefined;this.seen.clear();this.seenVersions.clear();this.patch({backend:this.backend,phase:this.journal.pending.length?'pending':'ready',conflicts:[],issue:null});
      }else if(record.config.token!==this.cloud.config.token||record.config.rememberToken!==this.cloud.config.rememberToken)this.folder=new GitHubVaultProvider(record.config,this.githubFetch);
    }
    return this.folder?this.reconcile():success(undefined);
  });}
  flush():Promise<SyncResult>{return this.queue(async()=>this.folder?this.reconcile():this.journal.pending.length?fail('unavailable'):success(undefined));}
  resolveConflict(id:Id<'conflict'>,choice:'use-folder'|'keep-local'):Promise<SyncResult>{return this.queue(async()=>{
    const conflict=this.state().conflicts.find(item=>item.id===id);
    if(!conflict||conflict.kind==='identity'||!this.folder)return fail('conflict');this.assertCurrent();
    await this.assertCloudTarget();const scan=this.cloud?await this.cloud.scan():undefined;
    const remote=scan?scan.files.get(conflict.path)??null:await this.folder.read(conflict.path);const version=scan?.versions?.get(conflict.path)??null;
    if(remote!==this.seen.get(conflict.path)||(scan&&version!==this.seenVersions.get(conflict.path)))return this.reconcile();
    if(choice==='use-folder'&&this.moveRequiresReview(conflict.path))return fail('conflict',conflict.path);
    if(this.cloud && conflict.path===catalogPath && choice==='use-folder' && remote===null)return this.detachGitHub();
    if(this.journal.github){const cloud=this.journal.github;if(version)cloud.shas[conflict.path]=version;else delete cloud.shas[conflict.path];cloud.blocked=cloud.blocked.filter(path=>path!==conflict.path);}
    const hash=await digest(remote);if(hash)this.journal.base[conflict.path]=hash;else delete this.journal.base[conflict.path];
    if(choice==='use-folder')this.journal.pending=this.journal.pending.filter(path=>path!==conflict.path);
    this.persist();return this.reconcile();
  });}
  conflictContents(path:string){const safe=(text:string|null)=>text&&this.cloud?.containsCredential(text)?'Contenido oculto: incluye la credencial activa.':text;return {local:safe(fileValue(this.snapshot(),path)),remote:safe(this.seen.get(path)??null)};}
  private scanForWrite(folder:VaultFolder):Promise<FolderScan>{
    if(!(folder instanceof GitHubVaultProvider)||!this.journal.github)return folder.scan();
    const receipts=new Map<string,string>();
    for(const path of this.journal.pending){const sha=this.journal.github.shas[path];if(sha&&/^readme\.md$/i.test(path))receipts.set(path,sha);}
    return folder.scan(receipts);
  }
  moveRequiresReview(path:string):boolean {
    if(!this.journal.movedFrom)return false;
    return Object.entries(this.journal.movedFrom).some(([source,id])=>source===path||this.snapshot().notes.some(note=>note.id===id&&note.path===path));
  }
  private async reconcile():Promise<SyncResult>{
    const folder=this.folder;if(!folder)return fail('unavailable');this.assertCurrent();await this.assertCloudTarget();
    const cloud=this.cloud,cloudJournal=this.journal.github;if(cloud)this.patch({phase:'saving',issue:null});
    const {files,versions}=await this.scanForWrite(folder),nextVersions=new Map(versions),current=this.snapshot(),pending=new Set(this.journal.pending),merged=new Map(files),conflicts:SyncConflict[]=[];
    const movingIds=new Set(Object.values(this.journal.movedFrom??{}));
    const destinations=new Set<string>(current.notes.filter(note=>movingIds.has(note.id)).map(note=>note.path));
    for(const path of destinations)pending.add(path);
    const diskCatalog=files.get(catalogPath);if(diskCatalog && JSON.parse(diskCatalog).vaultId!==current.vaultId)throw new IdentityConflict(catalogPath);
    this.seen.clear();this.seenVersions.clear();
    for(const path of pending){const remote=files.get(path)??null,local=fileValue(current,path);
      const version=versions?.get(path)??null;
      if(cloudJournal?.blocked.includes(path) || (remote!==local && (await digest(remote)!==(this.journal.base[path]??null) || (cloudJournal && version!==(cloudJournal.shas[path]??null))))){conflicts.push({id:uid<'conflict'>(),path,kind:remote===null?'removed':'changed'});this.seen.set(path,remote);this.seenVersions.set(path,version);}
      if(local===null)merged.delete(path);else merged.set(path,local);
    }
    if(conflicts.length){
      if(cloudJournal && conflicts.some(item=>!cloudJournal.blocked.includes(item.path))){
        cloudJournal.blocked=[...new Set([...cloudJournal.blocked,...conflicts.map(item=>item.path)])];this.assertCurrent();
        try{this.persist();}catch(error){if(!['quota','permission'].includes(codeOf(error)))throw error;}
      }
      const code=cloud?'github-409':'conflict';this.patch({phase:'conflict',issue:{code,path:conflicts[0].path},conflicts});return fail(code,conflicts[0].path);
    }
    if(!merged.has(catalogPath) && this.journal.base[catalogPath] && !pending.has(catalogPath))throw new IdentityConflict(catalogPath);
    const next=fromFiles(merged,current),indexed=diskOf(next),catalog=merged.get(catalogPath);
    if(cloud?.containsCredential(JSON.stringify(next)))throw new GitHubFault('github-secret');
    if(!catalog || !same(JSON.parse(catalog).noteIndex,indexed.noteIndex)){pending.add(catalogPath);merged.set(catalogPath,JSON.stringify(indexed,null,2)+'\n');}
    const rev=this.state().revision+(same(current,next)?0:1);this.assertCurrent();this.data.set(next);this.journal.pending=[...pending];
    this.patch({revision:rev,phase:'saving',conflicts:[],issue:null});
    let localIssue:SyncIssue|null=null;const checkpoint=()=>{try{this.assertCurrent();this.persist();}catch(error){if(this.journal.movedFrom||codeOf(error)==='stale-revision')throw error;localIssue=fail(codeOf(error)).error;}};
    checkpoint();
    await this.sendImages(folder,next);
    const priority=(path:string)=>path===catalogPath?3:!merged.has(path)?2:destinations.has(path)?0:1;
    for(const path of [...pending].sort((left,right)=>priority(left)-priority(right))){
      const desired=merged.get(path)??null,seen=files.get(path)??null;this.assertCurrent();
      await this.assertCloudTarget();if(!cloud && await folder.read(path)!==seen){return this.reconcile();}
      const movedId=this.journal.movedFrom?.[path];
      if(desired===null&&seen!==null&&movedId){const destination=current.notes.find(note=>note.id===movedId)?.path;
        if(destination){const copy=cloud?(await this.scanForWrite(cloud)).files.get(destination)??null:await folder.read(destination);
          if(copy!==merged.get(destination))return this.reconcile();}}
      if(desired!==seen)try{
        const sha=await folder.write(path,desired,versions?.get(path)??null);
        if(cloudJournal){if(desired===null){delete cloudJournal.shas[path];nextVersions.delete(path);}else if(typeof sha==='string'){cloudJournal.shas[path]=sha;nextVersions.set(path,sha);}else throw new GitHubFault('github-data');}
      }catch(error){
        if(cloud && cloudJournal && error instanceof GitHubFault && ['github-409','github-policy','github-404'].includes(error.code)){
          if(error.code==='github-409'&&!cloudJournal.blocked.includes(path)){cloudJournal.blocked.push(path);checkpoint();}
          const latest=await cloud.scan(),latestVersion=latest.versions?.get(path)??null;
          if(error.code==='github-409'||latestVersion!==(versions?.get(path)??null)){
            if(!cloudJournal.blocked.includes(path))cloudJournal.blocked.push(path);checkpoint();const content=latest.files.get(path)??null;
            this.seen.set(path,content);this.seenVersions.set(path,latestVersion);const result=fail('github-409',path);
            this.patch({phase:'conflict',issue:result.error,conflicts:[{id:uid<'conflict'>(),path,kind:content===null?'removed':'changed'}]});return result;
          }
        }return this.problem(error,path);
      }
      if(desired===null)delete this.journal.base[path];else this.journal.base[path]=(await digest(desired))!;
      if(!destinations.has(path))this.journal.pending=this.journal.pending.filter(item=>item!==path);checkpoint();
    }
    const base:Record<string,string>={};for(const [path,value]of merged)base[path]=(await digest(value))!;this.journal.base=base;if(cloudJournal)cloudJournal.shas=Object.fromEntries(nextVersions);
    this.journal.pending=this.journal.pending.filter(path=>!destinations.has(path));delete this.journal.movedFrom;checkpoint();
    this.unsaved=false;this.patch({backend:this.backend,phase:'ready',...(cloud?{lastGitHubSyncAt:now()}:{permission:'granted',lastFolderWriteAt:pending.size?now():this.state().lastFolderWriteAt}),issue:localIssue});return success(undefined);
  }
}