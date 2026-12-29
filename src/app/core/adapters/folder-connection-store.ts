import { Injectable } from '@angular/core';
import { DBSchema, openDB } from 'idb';
import { BrowserFolder } from './vault-io';

interface FolderLinks extends DBSchema {
  links: { key: string; value: { vaultId: string; handle: FileSystemDirectoryHandle } };
}

@Injectable({ providedIn: 'root' })
export class FolderConnectionStore {
  readonly available = typeof indexedDB !== 'undefined';
  private database?: ReturnType<typeof openDB<FolderLinks>>;
  private db() {
    return (this.database ??= openDB<FolderLinks>('humus-folder-links', 1, {
      upgrade(db) {
        db.createObjectStore('links');
      },
    }).catch((error) => {
      this.database = undefined;
      throw error;
    }));
  }
  async save(vaultId: string, folder: BrowserFolder) {
    const key = crypto.randomUUID();
    await (await this.db()).put('links', { vaultId, handle: folder.root }, key);
    return key;
  }
  async load(key: string, vaultId: string) {
    const entry = await (await this.db()).get('links', key);
    return entry?.vaultId === vaultId && entry.handle?.kind === 'directory'
      ? new BrowserFolder(entry.handle)
      : null;
  }
  async forget(key: string) {
    await (await this.db()).delete('links', key);
  }
}
