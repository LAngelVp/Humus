import { TestBed } from '@angular/core/testing';
import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';
import { GitHubRepository, sandboxConfig } from '../../../../testing/github-repository';
import { GitHubConnectionStore, GITHUB_KEY } from '../adapters/github-connection-store';
import { GITHUB_FETCH, GitHubVaultProvider } from '../adapters/github-vault-provider';
import { LOCAL_KEY, VAULT_IO, VaultFolder } from '../adapters/vault-io';
import { catalogPath, newNote } from '../models/vault';
import { SyncResult, VaultSyncService } from './vault-sync.service';

const unwrap = <Value>(result: SyncResult<Value>): Value => {
  if (!result.ok) throw Error(result.error.code);
  return result.value;
};
describe('conciliación de GitHub Cloud', () => {
  let repo: GitHubRepository, sync: VaultSyncService;
  const boot = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: GITHUB_FETCH, useValue: repo.fetch }] });
    sync = TestBed.inject(VaultSyncService);
  };
  const connect = async (config = sandboxConfig) => {
    const ticket = unwrap(await sync.previewGitHub(config));
    unwrap(await sync.connectGitHub(ticket.token));
  };
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    localStorage.removeItem(LOCAL_KEY);
    new GitHubConnectionStore().clear();
    repo = new GitHubRepository();
    boot();
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(LOCAL_KEY);
    new GitHubConnectionStore().clear();
    vi.unstubAllGlobals();
  });

  it('siembra sin tocar README y crea, actualiza y elimina con el SHA esperado y UTF-8 exacto', async () => {
    const welcome = repo.files.get('README.md');
    const preview = unwrap(await sync.previewGitHub(sandboxConfig));
    expect(preview.kind).toBe('empty-folder');
    expect(repo.writes).toHaveLength(0);
    expect(localStorage.getItem(GITHUB_KEY)).toBeNull();
    unwrap(await sync.connectGitHub(preview.token));
    expect(repo.writes.map((write) => write.path)).toEqual([catalogPath]);
    const note = newNote('Ideas/Guión ñ.md', 'Guión ñ', 'Rodaje: ¡acción! 🎥');
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    expect(repo.writes.slice(-2).map((write) => write.path)).toEqual([note.path, catalogPath]);
    const first = repo.files.get(note.path)!;
    expect(first.text).toContain(note.markdown);
    unwrap(await sync.edit((v) => ({ ...v, notes: [{ ...v.notes[0], markdown: 'Otra toma 🎬' }] })));
    expect(repo.writes.at(-1)).toMatchObject({
      method: 'PUT',
      path: note.path,
      sha: first.sha,
      branch: 'master',
    });
    const latest = repo.files.get(note.path)!;
    expect(JSON.parse(localStorage.getItem(LOCAL_KEY)!).journal.github.shas[note.path]).toBe(latest.sha);
    const backup = await unwrap(sync.exportBackup()).text();
    for (const text of [
      backup,
      first.text,
      repo.files.get(catalogPath)!.text,
      localStorage.getItem(LOCAL_KEY)!,
    ])
      expect(text).not.toContain(sandboxConfig.token);
    expect(JSON.parse(backup).snapshot).not.toHaveProperty('github');
    const blocked = await sync.edit((v) => ({
      ...v,
      notes: [{ ...v.notes[0], markdown: sandboxConfig.token }],
    }));
    expect(blocked).toMatchObject({ ok: false, error: { code: 'github-secret' } });
    unwrap(await sync.edit((v) => ({ ...v, notes: [] })));
    expect(repo.writes.slice(-2)[0]).toMatchObject({ method: 'DELETE', path: note.path, sha: latest.sha });
    expect(repo.files.get('README.md')).toEqual(welcome);
  });
  it('traslada una nota con PUT nuevo antes de DELETE versionado, recupera el lote y conserva la referencia',async()=>{
    await connect();const note=newNote('Ideas/Luz.md','Luz','Toma 🎬'),ref=newNote('Inbox/Guía.md','Guía','[[Ideas/Luz|Abrir]]');
    unwrap(await sync.edit(v=>({...v,notes:[note,ref]})));const sha=repo.files.get(note.path)!.sha;
    const dest='Guiones/YouTube/2026/Luz.md' as const;repo.writes.length=0;repo.race={path:ref.path,status:403};
    unwrap(await sync.edit(v=>({...v,folderMeta:{'Guiones/YouTube/2026':{icon:'video',pinned:true}},notes:v.notes.map(item=>item.id===note.id?{...item,path:dest}:{...item,markdown:'[[Guiones/YouTube/2026/Luz|Abrir]]'})})));
    expect(repo.files.has(note.path)).toBe(true);expect(repo.writes.map(write=>write.path)).toEqual([dest]);boot();unwrap(await sync.flush());
    expect(repo.writes.map(write=>[write.method,write.path])).toEqual([['PUT',dest],['PUT',ref.path],['DELETE',note.path],['PUT',catalogPath]]);expect(repo.writes[0].sha).toBeUndefined();expect(repo.writes[2].sha).toBe(sha);
    expect(sync.snapshot().notes.find(item=>item.id===note.id)?.path).toBe(dest);expect(JSON.parse(repo.files.get(catalogPath)!.text).noteIndex).toContainEqual({id:note.id,path:dest});
  });
  it('al reabrir elige la credencial del destino confirmado, no una copia antigua de otra pestaña',async()=>{
    await connect({...sandboxConfig,rememberToken:false});const valid=JSON.parse(sessionStorage.getItem(GITHUB_KEY)!);localStorage.setItem(GITHUB_KEY,JSON.stringify({...valid,config:{...valid.config,repo:'otro-destino',rememberToken:true}}));const writes=repo.writes.length;
    boot();const ready=sync.initialize();expect(sync.initialize()).toBe(ready);unwrap(await ready);expect(sync.githubSettings()?.repo).toBe(sandboxConfig.repo);expect(sync.state().backend).toBe('github');expect(repo.writes).toHaveLength(writes);
  });
  it('elegir otro destino tras una colisión nunca envía DELETE al archivo que no llegó a crearse',async()=>{
    await connect();const note=newNote('Ideas/Luz.md','Luz','Original');unwrap(await sync.edit(v=>({...v,notes:[note]})));
    const occupied='Guiones/Luz.md',alternate='Inbox/Luz.md',foreign=repo.put(occupied,'Archivo ajeno');repo.writes.length=0;
    unwrap(await sync.edit(v=>({...v,notes:v.notes.map(item=>({...item,path:occupied}))})));expect(sync.state().conflicts[0].path).toBe(occupied);expect(repo.writes).toEqual([]);
    unwrap(await sync.edit(v=>({...v,notes:v.notes.map(item=>({...item,path:alternate}))})));expect(sync.state().phase).toBe('ready');
    expect(repo.files.get(occupied)).toMatchObject({sha:foreign,text:'Archivo ajeno'});expect(repo.writes.some(write=>write.path===occupied)).toBe(false);expect(repo.files.has(note.path)).toBe(false);expect(repo.files.get(alternate)?.text).toContain('Original');
  });
  it('distingue un README creado por el traslado del README ajeno al reanudar antes del catálogo',async()=>{
    repo=new GitHubRepository(false);boot();await connect();const note=newNote('Inbox/README.md','Lectura','Texto de la nota');unwrap(await sync.edit(v=>({...v,notes:[note]})));
    repo.writes.length=0;repo.race={path:note.path,status:403};unwrap(await sync.edit(v=>({...v,notes:[{...v.notes[0],path:'README.md'}]})));
    expect(repo.files.has(note.path)).toBe(true);expect(repo.files.get('README.md')?.text).toContain('Texto de la nota');boot();unwrap(await sync.flush());
    expect(repo.writes.map(write=>[write.method,write.path])).toEqual([['PUT','README.md'],['DELETE',note.path],['PUT',catalogPath]]);expect(sync.snapshot().notes[0]).toMatchObject({id:note.id,path:'README.md'});
  });
  it('convierte un 409 durante PUT en un conflicto durable, no reintenta a ciegas y revalida la elección', async () => {
    await connect();
    const note = newNote('Inbox/Idea.md', 'Idea', 'base');
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    const base = repo.files.get(note.path)!.text,
      count = repo.writes.length;
    repo.race = { path: note.path, text: base.replace(/base$/, 'remoto uno'), status: 409 };
    unwrap(await sync.edit((v) => ({ ...v, notes: [{ ...v.notes[0], markdown: 'local' }] })));
    expect(sync.label()).toContain('409');
    expect(repo.writes).toHaveLength(count);
    boot();
    expect((await sync.flush()).ok).toBe(false);
    expect(sync.snapshot().notes[0].markdown).toBe('local');
    const conflict = sync.state().conflicts[0],
      newest = repo.put(note.path, base.replace(/base$/, 'remoto dos'));
    expect(await sync.resolveConflict(conflict.id, 'keep-local')).toMatchObject({
      ok: false,
      error: { code: 'github-409' },
    });
    expect(repo.writes).toHaveLength(count);
    unwrap(await sync.resolveConflict(sync.state().conflicts[0].id, 'keep-local'));
    expect(repo.writes.at(-1)?.sha).toBe(newest);
    expect(repo.files.get(note.path)!.text).toContain('local');
    expect(sync.state().conflicts).toEqual([]);
  });
  it('guarda sin red, adopta el remoto solo al elegirlo y muestra errores de acceso sin vaciar la copia', async () => {
    await connect();
    const note = newNote('Inbox/Rayo.md', 'Rayo', 'base');
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    repo.offline = true;
    unwrap(await sync.edit((v) => ({ ...v, notes: [{ ...v.notes[0], markdown: 'offline' }] })));
    expect(sync.label()).toContain('sin conexión');
    boot();
    await sync.flush();
    expect(sync.snapshot().notes[0].markdown).toBe('offline');
    repo.offline = false;
    repo.put(note.path, repo.files.get(note.path)!.text.replace(/base$/, 'otro'));
    expect((await sync.refresh()).ok).toBe(false);
    const count = repo.writes.length;
    unwrap(await sync.resolveConflict(sync.state().conflicts[0].id, 'use-folder'));
    expect(repo.writes).toHaveLength(count);
    expect(sync.snapshot().notes[0].markdown).toBe('otro');
    for (const code of [401, 403, 404]) {
      repo.deny = code;
      expect((await sync.refresh()).ok).toBe(false);
      expect(sync.label()).toContain(String(code));
      expect(sync.snapshot().notes[0].markdown).toBe('otro');
    }
  });
  it('no adopta un destino hasta confirmar ni reproduce pendientes en otra base; restaurar desconecta', async () => {
    const note = newNote('Inbox/Uno.md', 'Uno', 'primero');
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    await connect({ ...sandboxConfig, basePath: 'a', rememberToken: false });
    expect(sessionStorage.getItem(GITHUB_KEY)).toBeTruthy();
    expect(localStorage.getItem(GITHUB_KEY)).toBeNull();
    const journal = JSON.parse(localStorage.getItem(LOCAL_KEY)!).journal.github;
    expect(journal.target).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(journal)).not.toContain(sandboxConfig.owner);
    expect(JSON.stringify(journal)).not.toContain(sandboxConfig.branch);
    const stale = unwrap(await sync.previewGitHub({ ...sandboxConfig, basePath: 'b' }));
    const protectedText = repo.files.get('a/' + note.path)!.text;
    unwrap(await sync.edit((v) => ({ ...v, config: { ...v.config, theme: 'violet' } })));
    expect(await sync.connectGitHub(stale.token)).toMatchObject({
      ok: false,
      error: { code: 'stale-revision' },
    });
    expect(repo.files.has('b/' + catalogPath)).toBe(false);
    await connect({ ...sandboxConfig, basePath: 'b' });
    unwrap(await sync.edit((v) => ({ ...v, notes: [{ ...v.notes[0], markdown: 'segundo' }] })));
    expect(repo.files.get('a/' + note.path)!.text).toBe(protectedText);
    expect(repo.files.get('b/' + note.path)!.text).toContain('segundo');
    const backup = unwrap(sync.exportBackup()),
      count = repo.writes.length;
    const ticket = unwrap(await sync.previewImport(backup));
    unwrap(await sync.confirmImport(ticket.token));
    expect(new GitHubConnectionStore().read()).toBeNull();
    boot();
    await sync.refresh();
    expect(sync.state().backend).toBe('local');
    expect(repo.writes).toHaveLength(count);
  });
  it('una base acotada recorre árboles truncados sin leer enlaces simbólicos, ocultos ni otras carpetas', async () => {
    repo.put('exterior.md', 'no');
    repo.put('creación/Ideas/Interior.md', 'sí');
    repo.put('creación/.obsidian/Privado.md', 'no');
    repo.put('creación/referencia.md', 'destino', '120000');
    repo.put('creación/clip.mp4', 'no');
    repo.truncateRecursive = true;
    const provider = new GitHubVaultProvider({ ...sandboxConfig, basePath: 'creación' }, repo.fetch);
    const scan = await provider.scan();
    expect([...scan.files]).toEqual([['Ideas/Interior.md', 'sí']]);
    expect(scan.versions?.get('Ideas/Interior.md')).toBe(repo.files.get('creación/Ideas/Interior.md')?.sha);
    await expect(provider.write('referencia.md', 'no tocar', null)).rejects.toThrow('github-path');
    repo.truncateFlat = true;
    repo.put('otro.md', 'nuevo');
    await expect(provider.scan()).rejects.toThrow('github-data');
    expect(repo.writes).toHaveLength(0);
  });
  it('bootstrap sin commits: solo confirma escritura cuando el primer Contents PUT finaliza', async () => {
    repo = new GitHubRepository(false);
    boot();
    const preview = unwrap(await sync.previewGitHub({ ...sandboxConfig, branch: '' }));
    expect(preview.access.unborn).toBe(true);
    expect(repo.writes).toHaveLength(0);
    unwrap(await sync.connectGitHub(preview.token));
    expect(repo.writes[0]).toMatchObject({
      method: 'PUT',
      path: catalogPath,
      sha: undefined,
      branch: undefined,
    });
    expect(sync.label()).toContain('conectado');
  });
  it('un fallo de cuota durante un cambio de base no desconecta el destino previo ni sube al nuevo', async () => {
    await connect();
    const vault = sync.snapshot(),
      preview = unwrap(
        await sync.previewGitHub({ ...sandboxConfig, basePath: 'otro', rememberToken: false }),
      );
    const original = Storage.prototype.setItem;
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === LOCAL_KEY) throw new DOMException('lleno', 'QuotaExceededError');
      original.call(this, key, value);
    });
    try {
      expect(await sync.connectGitHub(preview.token)).toMatchObject({ ok: false, error: { code: 'quota' } });
    } finally {
      failing.mockRestore();
    }
    expect(sync.snapshot()).toEqual(vault);
    expect(sync.githubSettings()?.basePath).toBe('');
    expect(new GitHubConnectionStore().read()?.config.basePath).toBe('');
    expect(localStorage.getItem(GITHUB_KEY)).toBeNull();
    unwrap(await sync.edit((v) => ({ ...v, config: { ...v.config, theme: 'violet' } })));
    expect(JSON.parse(repo.files.get(catalogPath)!.text).config.theme).toBe('violet');
    expect(repo.files.has('otro/' + catalogPath)).toBe(false);
  });
  it('si se acepta la eliminación externa del catálogo, conserva la copia y no lo vuelve a crear', async () => {
    await connect();
    const file = repo.files.get(catalogPath)!;
    const external = new GitHubVaultProvider(sandboxConfig, repo.fetch);
    await external.write(catalogPath, null, file.sha);
    const count = repo.writes.length;
    unwrap(await sync.edit((v) => ({ ...v, config: { ...v.config, theme: 'violet' } })));
    expect(sync.state().conflicts[0]).toMatchObject({ path: catalogPath, kind: 'removed' });
    unwrap(await sync.resolveConflict(sync.state().conflicts[0].id, 'use-folder'));
    expect(repo.files.has(catalogPath)).toBe(false);
    expect(repo.writes).toHaveLength(count);
    expect(sync.state().backend).toBe('local');
    expect(sync.snapshot().config.theme).toBe('violet');
  });
  it('recupera un catálogo pendiente tras un commit parcial sin repetir el PUT de la nota', async () => {
    await connect();
    const note = newNote('Inbox/Parcial.md', 'Parcial');
    repo.race = { path: catalogPath, status: 403 };
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    expect(sync.state().pendingPaths).toEqual([catalogPath]);
    const sha = repo.files.get(note.path)!.sha;
    boot();
    unwrap(await sync.flush());
    expect(repo.writes.filter((write) => write.path === note.path)).toHaveLength(1);
    expect(repo.files.get(note.path)!.sha).toBe(sha);
    expect(sync.state().pendingPaths).toEqual([]);
  });
  it('volver a carpeta exige su propia confirmación y no envía cambios al repositorio previo', async () => {
    const files = new Map<string, string>();
    const local: VaultFolder = {
      async scan() {
        return { files: new Map(files), empty: files.size === 0 };
      },
      async read(path) {
        return files.get(path) ?? null;
      },
      async write(path, value) {
        if (value === null) files.delete(path);
        else files.set(path, value);
      },
      async roots() {},
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: GITHUB_FETCH, useValue: repo.fetch },
        {
          provide: VAULT_IO,
          useValue: {
            get: () => localStorage.getItem(LOCAL_KEY),
            put: (value: string) => localStorage.setItem(LOCAL_KEY, value),
            pick: async () => local,
          },
        },
      ],
    });
    sync = TestBed.inject(VaultSyncService);
    await connect();
    const count = repo.writes.length;
    const ticket = unwrap(await sync.previewFolder());
    expect(sync.state().backend).toBe('github');
    unwrap(await sync.connectFolder(ticket.token, 'seed-empty'));
    const note = newNote('Ideas/Carpeta.md', 'Carpeta');
    unwrap(await sync.edit((v) => ({ ...v, notes: [note] })));
    expect(files.has(note.path)).toBe(true);
    expect(repo.writes).toHaveLength(count);
    expect(new GitHubConnectionStore().read()).toBeNull();
    expect(sync.state().backend).toBe('folder');
  });
});
