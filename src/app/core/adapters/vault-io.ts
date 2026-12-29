import { InjectionToken } from '@angular/core';
import { catalogPath, validPath } from '../models/vault';
import {checkImage,equalImage,imageKey,imageType} from '../models/vault-image';

export interface FolderScan { files: Map<string,string>; empty: boolean; versions?: ReadonlyMap<string,string>; }
export interface VaultFolder {
  scan(): Promise<FolderScan>;
  read(path: string): Promise<string | null>;
  write(path: string, value: string | null, expectedVersion?: string | null): Promise<void | string>;
  roots(): Promise<void>;
  readImage?(path:string):Promise<Blob|null>;
  createImage?(path:string,blob:Blob):Promise<void>;
}
type Directory = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
type PickerWindow = Window & { showDirectoryPicker?(options: { mode: 'readwrite' }): Promise<Directory> };
export class BrowserFolder implements VaultFolder {
  constructor(readonly root: FileSystemDirectoryHandle) {}
  async access(request = false):Promise<PermissionState> {
    const handle = this.root as FileSystemDirectoryHandle & {
      queryPermission?(options:{mode:'readwrite'}):Promise<PermissionState>;
      requestPermission?(options:{mode:'readwrite'}):Promise<PermissionState>;
    };
    const method=request?handle.requestPermission:handle.queryPermission;
    return method ? method.call(handle,{mode:'readwrite'}) : 'prompt';
  }
  async scan(): Promise<FolderScan> {
    const files = new Map<string,string>(); let empty = true;
    const visit = async (directory: FileSystemDirectoryHandle, prefix: string) => {
      for await (const entry of (directory as Directory).values()) {
        empty = false; if (entry.name.startsWith('.')) continue;
        const path = prefix + entry.name;
        if (entry.kind === 'directory') await visit(await directory.getDirectoryHandle(entry.name), path + '/');
        else if (path === catalogPath || /\.md$/i.test(path)) {
          if (path !== catalogPath && !validPath(path)) throw Error('invalid-data');
          files.set(path,await (await (await directory.getFileHandle(entry.name)).getFile()).text());
        }
      }
    };
    await visit(this.root,''); return {files,empty};
  }
  private async location(path: string, create: boolean) {
    if (path !== catalogPath && !validPath(path)) throw Error('invalid-data');
    const parts = path.split('/'), name = parts.pop()!; let dir = this.root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part,{create});
    return {dir,name};
  }
  async read(path: string): Promise<string | null> {
    try { const {dir,name} = await this.location(path,false); return await (await (await dir.getFileHandle(name)).getFile()).text(); }
    catch (error) { if (error instanceof DOMException && error.name === 'NotFoundError') return null; throw error; }
  }
  async write(path: string,value: string | null): Promise<void> {
    const {dir,name} = await this.location(path,value !== null);
    if (value === null) { await dir.removeEntry(name); return; }
    const writer = await (await dir.getFileHandle(name,{create:true})).createWritable();
    try { await writer.write(value); await writer.close(); } catch (error) { await writer.abort().catch(() => undefined); throw error; }
  }
  async roots(): Promise<void> { for (const name of ['Guiones','Ideas','Estrategia','Inbox']) await this.root.getDirectoryHandle(name,{create:true}); }
  async readImage(path:string){if(imageKey(path)!==path)throw Error('invalid-data');try{const assets=await this.root.getDirectoryHandle('assets');return await (await assets.getFileHandle(path.slice(7))).getFile();}catch(error){if(error instanceof DOMException&&error.name==='NotFoundError')return null;throw error;}}
  async createImage(path:string,blob:Blob){if(imageKey(path)!==path)throw Error('invalid-data');await checkImage(blob,imageType(path));const existing=await this.readImage(path);if(existing){if(await equalImage(existing,blob))return;throw Error('conflict');}const assets=await this.root.getDirectoryHandle('assets',{create:true}),handle=await assets.getFileHandle(path.slice(7),{create:true});const writer=await handle.createWritable();try{await writer.write(blob);await writer.close();}catch(error){await writer.abort().catch(()=>undefined);throw error;}}
}
export const LOCAL_KEY = 'crimson-vault:v1';
export interface VaultIO { get(): string | null; put(value: string): void; pick?: () => Promise<VaultFolder>; }
export const VAULT_IO = new InjectionToken<VaultIO>('vault IO', {providedIn:'root',factory:() => {
  const win: PickerWindow = window;
  return {get:() => win.localStorage.getItem(LOCAL_KEY),put:value => win.localStorage.setItem(LOCAL_KEY,value),
    pick: win.isSecureContext && win.showDirectoryPicker ? async () => new BrowserFolder(await win.showDirectoryPicker!({mode:'readwrite'})) : undefined};
}});