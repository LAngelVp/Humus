import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubSyncConfig } from '../models/github-sync';
import {
  decodeUtf8Base64,
  encodeUtf8Base64,
  GitHubFetch,
  GitHubVaultProvider,
} from './github-vault-provider';
import { GitHubConnectionStore, GITHUB_KEY, GITHUB_PROFILE_KEY } from './github-connection-store';
import {imageHref,imageKey,imageName} from '../models/vault-image';
import {versionDiff} from '../../features/vault/version-diff';

const config: GitHubSyncConfig = {
  owner: 'studio',
  repo: 'vault',
  branch: '',
  basePath: '',
  token: 'synthetic-only-sentinel',
  rememberToken: false,
};
const root = 'a'.repeat(40),
  ref = { name: 'master', protected: false, commit: { commit: { tree: { sha: root } } } };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
describe('GitHub REST y almacenamiento aislado', () => {
  afterEach(() => {
    new GitHubConnectionStore().clear();
  });
  it('sanea nombres, mantiene rutas relativas y rechaza tipos activos',()=>{const id=crypto.randomUUID(),file=imageName('../../Cámara (1).PNG','image/png',id);expect(file.path).toBe(`assets/camara-1-${id}.png`);expect(imageKey(imageHref(file.path,'Guiones/2027/A.md'))).toBe(file.path);expect(imageKey('/'+file.path)).toBeNull();expect(()=>imageName('x','image/svg+xml',id)).toThrow();});
  it('muestra el cambio de líneas actual a histórica, sin interpretar etiquetas',()=>{expect(versionDiff('A\r\nB\r\n','A\n<script>\n')).toEqual([{kind:'same',text:'A'},{kind:'remove',text:'B'},{kind:'add',text:'<script>'}]);});
  it('consulta commits por rama/ruta y usa un ref histórico solo para lectura',async()=>{const path='Ideas/Luz azul.md',full='vault/'+path,fetcher=vi.fn<GitHubFetch>().mockResolvedValueOnce(json([{sha:root,commit:{message:'Anterior',author:{date:'2026-01-01T00:00:00Z'}}}])).mockResolvedValueOnce(json({type:'file',path:full,size:3,sha:'b'.repeat(40),encoding:'base64',content:'VW5v'}));const provider=new GitHubVaultProvider({...config,basePath:'vault',branch:'master'},fetcher);expect((await provider.history(path))[0].sha).toBe(root);expect(await provider.historicalFile(path,root)).toBe('Uno');expect(Object.fromEntries(new URL(fetcher.mock.calls[0][0]).searchParams)).toEqual({sha:'master',path:full,page:'1',per_page:'20'});expect(new URL(fetcher.mock.calls[1][0]).searchParams.get('ref')).toBe(root);});
  it('conserva UTF-8, BOM, símbolos astrales, texto largo y Base64 con saltos', () => {
    const text = '\ufeffGuion: cañón, pingüino, ¿sí? 🎙️\n'.repeat(4096);
    expect(decodeUtf8Base64(encodeUtf8Base64(text).replace(/.{76}/g, '$&\n'))).toBe(text);
    expect(encodeUtf8Base64('ñ')).toBe('w7E=');
    expect(() => decodeUtf8Base64('/w==')).toThrow('github-data');
  });
  it('un PNG ocupado con bytes diferentes nunca autoriza PUT con SHA ni DELETE',async()=>{const path=imageName('Plano','image/png',crypto.randomUUID()).path;const bytes=Uint8Array.of(137,80,78,71,13,10,26,10,0,255);const content=btoa(String.fromCharCode(...bytes,1));const fetcher=vi.fn<GitHubFetch>().mockResolvedValueOnce(json({},422)).mockResolvedValueOnce(json({type:'file',path,size:11,encoding:'base64',sha:root,content}));const provider=new GitHubVaultProvider({...config,branch:'master'},fetcher);await expect(provider.createImage(path,new Blob([bytes],{type:'image/png'}))).rejects.toThrow('github-policy');expect(fetcher.mock.calls.map(([,init])=>init.method)).toEqual(['PUT','GET']);expect(JSON.parse(String(fetcher.mock.calls[0][1].body))).not.toHaveProperty('sha');});
  it('verifica la rama predeterminada con una operación sin cambios y no envía el PAT en URL/cuerpo', async () => {
    const fetcher = vi
      .fn<GitHubFetch>()
      .mockResolvedValueOnce(json({ default_branch: 'master', permissions: { push: true } }))
      .mockResolvedValueOnce(json(ref))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const provider = new GitHubVaultProvider(config, fetcher);
    expect(await provider.testConnection()).toEqual({
      branch: 'master',
      protectedBranch: false,
      unborn: false,
    });
    expect(fetcher.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      '/repos/studio/vault',
      '/repos/studio/vault/branches/master',
      '/repos/studio/vault/merges',
    ]);
    for (const [url, init] of fetcher.mock.calls) {
      expect(init).toMatchObject({
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Authorization: 'Bearer ' + config.token,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      expect(url + String(init.body)).not.toContain(config.token);
    }
    expect(JSON.parse(String(fetcher.mock.calls[2][1].body))).toEqual({ base: 'master', head: 'master' });
  });
  it.each([401, 403, 404, 409])('clasifica HTTP %i sin propagar el cuerpo de error', async (status) => {
    const fetcher = vi.fn<GitHubFetch>().mockResolvedValue(json({ message: config.token }, status));
    const provider = new GitHubVaultProvider(config, fetcher);
    await expect(provider.testConnection()).rejects.toMatchObject({ message: `github-${status}` });
  });
  it('no confunde permiso push de la cuenta con Contents:write del PAT', async () => {
    const fetcher = vi
      .fn<GitHubFetch>()
      .mockResolvedValueOnce(json({ default_branch: 'master', permissions: { push: true } }))
      .mockResolvedValueOnce(json(ref))
      .mockResolvedValueOnce(json({}, 403));
    await expect(new GitHubVaultProvider(config, fetcher).testConnection()).rejects.toThrow('github-403');
  });
  it('distingue repo sin commits de rama ausente; primera escritura sin SHA en la predeterminada', async () => {
    const fetcher = vi
      .fn<GitHubFetch>()
      .mockResolvedValueOnce(json({ default_branch: 'master' }))
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json({ content: { sha: root } }, 201));
    const provider = new GitHubVaultProvider(config, fetcher);
    expect((await provider.testConnection()).unborn).toBe(true);
    await provider.write('hub-config.json', '{}', null);
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1].body))).toEqual({
      message: 'Humus Inspiration: save hub-config.json',
      content: 'e30=',
    });
    const missing = vi
      .fn<GitHubFetch>()
      .mockResolvedValueOnce(json({ default_branch: 'master' }))
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json([{ name: 'another' }]));
    await expect(new GitHubVaultProvider(config, missing).testConnection()).rejects.toThrow('github-404');
  });
  it('solo escribe la configuración en el storage elegido y la elimina al desconectar', () => {
    const store = new GitHubConnectionStore(),
      id = crypto.randomUUID();
    store.save({ ...config, branch: 'master', rememberToken: true }, id);
    expect(sessionStorage.getItem(GITHUB_KEY)).toBeNull();
    store.save({ ...config, branch: 'master' }, id);
    expect(localStorage.getItem(GITHUB_KEY)).toBeNull();
    expect(store.read()?.config.token).toBe(config.token);
    store.clear();
    expect(store.read()).toBeNull();
  });
  it('recuerda campos de destino sin PAT, respeta sesión y no mezcla dos bóvedas',()=>{
    const store=new GitHubConnectionStore(),id=crypto.randomUUID(),other=crypto.randomUUID();const target={...config,branch:'master',rememberToken:true};store.saveProfile(target,id);
    expect(store.form(id)).toEqual({...target,token:''});expect(store.form(other)).toBeNull();expect(localStorage.getItem(GITHUB_KEY)).toBeNull();expect(localStorage.getItem(GITHUB_PROFILE_KEY)).not.toContain(target.token);
    store.save({...target,rememberToken:false},id);expect(localStorage.getItem(GITHUB_PROFILE_KEY)).toBeNull();expect(localStorage.getItem(GITHUB_KEY)).toBeNull();
    localStorage.setItem(GITHUB_KEY,JSON.stringify({config:{...target,repo:'otro'},vaultId:other}));expect(store.read(id)?.config.repo).toBe(target.repo);expect(store.read(other)?.config.repo).toBe('otro');
    store.clear();expect(store.form(id)).toBeNull();expect(store.read()).toBeNull();
  });
});
