import { Injectable } from '@angular/core';
import { DBSchema, openDB } from 'idb';
interface Entry {
  vault: string;
  path: string;
  blob: Blob;
}
interface Images extends DBSchema {
  images: { key: [string, string]; value: Entry; indexes: { vault: string } };
}
@Injectable({ providedIn: 'root' })
export class ImageCache {
  private database?: ReturnType<typeof openDB<Images>>;
  private db() {
    return (this.database ??= openDB<Images>('humus-vault-images', 1, {
      upgrade(db) {
        const store = db.createObjectStore('images', { keyPath: ['vault', 'path'] });
        store.createIndex('vault', 'vault');
      },
    }).catch((error) => {
      this.database = undefined;
      throw error;
    }));
  }
  async put(entry: Entry) {
    await (await this.db()).put('images', entry);
  }
  async get(vault: string, path: string) {
    return (await this.db()).get('images', [vault, path]);
  }
  async keys(vault: string) {
    return (await this.db()).getAllKeysFromIndex('images', 'vault', vault);
  }
}
