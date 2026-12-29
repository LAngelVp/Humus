import { InjectionToken } from '@angular/core';
import { z } from 'zod';
import {
  destinationKey,
  gitBranch,
  gitSha,
  GitHubAccess,
  githubConfig,
  GitHubFault,
  GitHubSyncConfig,
} from '../models/github-sync';
import { catalogPath, validPath } from '../models/vault';
import {checkImage,equalImage,imageKey,imageType,maxImageBytes} from '../models/vault-image';
import { FolderScan, VaultFolder } from './vault-io';

export type GitHubFetch = (url: string, options: RequestInit) => Promise<Response>;
export const GITHUB_FETCH = new InjectionToken<GitHubFetch>('GitHub REST transport', {
  providedIn: 'root',
  factory: () => (url, options) => fetch(url, options),
});

export function encodeUtf8Base64(source: string): string {return encodeBytes(new TextEncoder().encode(source));}
function encodeBytes(bytes:Uint8Array):string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  }
  return btoa(chunks.join(''));
}
export function decodeUtf8Base64(source: string): string {
  try {
    const binary = atob(source.replace(/[\t\n\r ]/g, ''));
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      Uint8Array.from(binary, (byte) => byte.charCodeAt(0)),
    );
  } catch {
    throw new GitHubFault('github-data');
  }
}

const repoSchema = z.object({
  default_branch: gitBranch,
  archived: z.boolean().optional(),
  private: z.boolean().optional(),
  permissions: z.object({ pull: z.boolean().optional(), push: z.boolean().optional() }).optional(),
});
const branchSchema = z.object({
  name: gitBranch,
  protected: z.boolean(),
  commit: z.object({ commit: z.object({ tree: z.object({ sha: gitSha }) }) }),
});
const treeEntry = z.object({
  path: z.string().min(1),
  type: z.enum(['blob', 'tree', 'commit']),
  mode: z.string(),
  sha: gitSha,
});
const treeSchema = z.object({ truncated: z.boolean(), tree: z.array(treeEntry) });
const blobSchema = z.object({ encoding: z.literal('base64'), content: z.string(), sha: gitSha });
const resultSchema = z.object({ content: z.object({ sha: gitSha }) });
type Entry = z.infer<typeof treeEntry>;
type GitHubScan = FolderScan & { versions: ReadonlyMap<string, string> };
const regular = (entry: Entry) => entry.type === 'blob' && ['100644', '100755'].includes(entry.mode);
const directory = (entry: Entry) => entry.type === 'tree' && entry.mode === '040000';
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export class GitHubVaultProvider implements VaultFolder {
  private settings: GitHubSyncConfig;
  private defaultBranch?: string;
  private publicRepository = false;
  private unborn = false;
  private cache?: { root: string; scan: GitHubScan };
  private blobs = new Map<string, string>();
  private excluded = new Set<string>();

  constructor(
    config: GitHubSyncConfig,
    private readonly transport: GitHubFetch,
  ) {
    const result = githubConfig.safeParse(config);
    if (!result.success) throw new GitHubFault('github-config');
    this.settings = result.data;
  }
  get config(): GitHubSyncConfig {
    return this.settings;
  }
  setRetention(rememberToken: boolean): void {
    this.settings = { ...this.settings, rememberToken };
  }
  get target(): string {
    return destinationKey(this.settings);
  }
  containsCredential(text: string): boolean {
    return text.includes(this.settings.token);
  }

  private async request(path: string, method = 'GET', body?: object): Promise<Response> {
    const { owner, repo, token } = this.settings;
    let response: Response;
    try {
      response = await this.transport(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`,
        {
          method,
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(30000),
        },
      );
    } catch {
      throw new GitHubFault('github-offline');
    }
    if (response.ok) return response;
    switch (response.status) {
      case 401:
        throw new GitHubFault('github-401');
      case 403:
        throw new GitHubFault('github-403');
      case 429:
        throw new GitHubFault('github-429');
      case 404:
        throw new GitHubFault('github-404');
      case 409:
        throw new GitHubFault('github-409');
      case 422:
        throw new GitHubFault('github-policy');
      default:
        throw new GitHubFault('github-io');
    }
  }
  private async json<Schema extends z.ZodType>(
    response: Response,
    schema: Schema,
  ): Promise<z.output<Schema>> {
    try {
      return schema.parse(await response.json());
    } catch {
      throw new GitHubFault('github-data');
    }
  }
  private async metadata() {
    const repo = await this.json(await this.request(''), repoSchema);
    if (repo.archived || repo.permissions?.pull === false || repo.permissions?.push === false)
      throw new GitHubFault('github-403');
    this.defaultBranch = repo.default_branch;
    this.publicRepository = repo.private === false;
    if (!this.settings.branch) this.settings = { ...this.settings, branch: repo.default_branch };
  }
  private async head() {
    if (!this.settings.branch) await this.metadata();
    try {
      const branch = await this.json(
        await this.request(`/branches/${encodeURIComponent(this.settings.branch)}`),
        branchSchema,
      );
      if (branch.name !== this.settings.branch) throw new GitHubFault('github-data');
      this.unborn = false;
      return branch;
    } catch (error) {
      if (!(error instanceof GitHubFault) || !['github-404', 'github-409'].includes(error.code)) throw error;
      if (!this.defaultBranch) await this.metadata();
      if (this.settings.branch !== this.defaultBranch) throw error;
      const branches = await this.json(
        await this.request('/branches?per_page=1'),
        z.array(z.object({ name: z.string() })),
      );
      if (branches.length) throw error;
      this.unborn = true;
      return null;
    }
  }
  async testConnection(): Promise<GitHubAccess> {
    await this.metadata();
    const head = await this.head(),
      branch = this.settings.branch;
    if (head) {
      const source = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(branch) ? `refs/heads/${branch}` : branch;
      const probe = await this.request('/merges', 'POST', { base: branch, head: source });
      if (probe.status !== 204) throw new GitHubFault('github-io');
    }
    return {
      branch,
      protectedBranch: head?.protected ?? false,
      unborn: !head,
      ...(this.publicRepository ? { publicRepository: true } : {}),
    };
  }
  private async tree(sha: string, recursive = false) {
    const result = await this.json(
      await this.request(`/git/trees/${sha}${recursive ? '?recursive=1' : ''}`),
      treeSchema,
    );
    if (!recursive && result.truncated) throw new GitHubFault('github-data');
    return result;
  }
  private async entries(sha: string): Promise<Entry[]> {
    const tree = await this.tree(sha, true);
    if (!tree.truncated) return tree.tree;
    const result: Entry[] = [];
    const visit = async (treeId: string, prefix: string) => {
      for (const entry of (await this.tree(treeId)).tree) {
        if (entry.path.startsWith('.')) continue;
        if (entry.path.includes('/')) throw new GitHubFault('github-data');
        const path = prefix + entry.path;
        if (directory(entry)) await visit(entry.sha, path + '/');
        else result.push({ ...entry, path });
      }
    };
    await visit(sha, '');
    return result;
  }
  private async text(sha: string, next: Map<string, string>): Promise<string> {
    const cached = this.blobs.get(sha) ?? next.get(sha);
    if (cached !== undefined) {
      next.set(sha, cached);
      return cached;
    }
    const blob = await this.json(await this.request(`/git/blobs/${sha}`), blobSchema);
    if (blob.sha !== sha) throw new GitHubFault('github-data');
    const value = decodeUtf8Base64(blob.content);
    next.set(sha, value);
    return value;
  }
  async scan(confirmed: ReadonlyMap<string,string> = new Map()): Promise<GitHubScan> {
    const head = await this.head(),
      files = new Map<string, string>(),
      versions = new Map<string, string>();
    const empty = { files, versions, empty: true };
    if (!head) {
      this.cache = undefined;
      this.excluded.clear();
      return empty;
    }
    let subtree = head.commit.commit.tree.sha;
    const root = subtree + ':' + JSON.stringify([...confirmed]);
    if (this.cache?.root === root) return this.cache.scan;
    for (const part of this.settings.basePath.split('/').filter(Boolean)) {
      const entry = (await this.tree(subtree)).tree.find((item) => item.path === part);
      if (!entry) {
        this.excluded.clear();
        this.cache = { root, scan: empty };
        return empty;
      }
      if (!directory(entry)) throw new GitHubFault('github-path');
      subtree = entry.sha;
    }
    const entries = await this.entries(subtree),
      excluded = new Set<string>(),
      blobs = new Map<string, string>();
    const catalog = entries.find((entry) => entry.path === catalogPath);
    if (catalog && !regular(catalog)) throw new GitHubFault('github-path');
    let indexed: readonly string[] = [];
    if (catalog) {
      const text = await this.text(catalog.sha, blobs);
      const data: unknown = JSON.parse(text);
      if (z.object({ schemaVersion: z.number() }).parse(data).schemaVersion !== 1)
        throw Error('unsupported-version');
      const index = z.object({ noteIndex: z.array(z.object({ path: z.string() })) }).parse(data);
      indexed = index.noteIndex.map((note) => note.path);
      files.set(catalogPath, text);
      versions.set(catalogPath, catalog.sha);
    }
    for (const entry of entries) {
      const path = entry.path;
      if (path === catalogPath || path.split('/').some((part) => part.startsWith('.'))) continue;
      if (!regular(entry)) {
        if (!directory(entry)) excluded.add(path);
        continue;
      }
      if (!/\.md$/i.test(path)) continue;
      if (!this.settings.basePath && /^readme\.md$/i.test(path) && !indexed.includes(path) && confirmed.get(path)!==entry.sha) {
        excluded.add(path);
        continue;
      }
      if (!validPath(path) || files.has(path)) throw new GitHubFault('github-path');
      files.set(path, await this.text(entry.sha, blobs));
      versions.set(path, entry.sha);
    }
    this.blobs = blobs;
    this.excluded = excluded;
    const scan = { files, versions, empty: files.size === 0 };
    this.cache = { root, scan };
    return scan;
  }
  async read(path: string): Promise<string | null> {
    return (await this.scan()).files.get(path) ?? null;
  }
  async write(path: string, value: string | null, expectedVersion?: string | null): Promise<string | void> {
    if (path !== catalogPath && !validPath(path)) throw new GitHubFault('github-path');
    if (
      expectedVersion === undefined ||
      (expectedVersion !== null && !gitSha.safeParse(expectedVersion).success) ||
      (value === null && !expectedVersion)
    )
      throw new GitHubFault('github-409');
    if ([...this.excluded].some((excluded) => excluded === path || path.startsWith(excluded + '/')))
      throw new GitHubFault('github-path');
    if (this.containsCredential(path) || (value !== null && this.containsCredential(value)))
      throw new GitHubFault('github-secret');
    const fullPath = [this.settings.basePath, path].filter(Boolean).join('/');
    if (!this.settings.branch) throw new GitHubFault('github-config');
    const body = {
      message: `Humus Inspiration: ${value === null ? 'delete' : 'save'} ${path}`,
      ...(this.unborn ? {} : { branch: this.settings.branch }),
      ...(expectedVersion ? { sha: expectedVersion } : {}),
      ...(value !== null ? { content: encodeUtf8Base64(value) } : {}),
    };
    const response = await this.request(
      `/contents/${encodePath(fullPath)}`,
      value === null ? 'DELETE' : 'PUT',
      body,
    );
    this.cache = undefined;
    this.unborn = false;
    if (value !== null) {
      const result = await this.json(response, resultSchema);
      this.blobs.set(result.content.sha, value);
      return result.content.sha;
    }
  }
  async roots(): Promise<void> {}
  private fullPath(path:string){const full=[this.settings.basePath,path].filter(Boolean).join('/');if(this.containsCredential(full))throw new GitHubFault('github-secret');return full;}
  private async contents(path:string,ref:string,limit:number){const full=this.fullPath(path),result=await this.json(await this.request(`/contents/${encodePath(full)}?${new URLSearchParams({ref})}`),z.object({type:z.literal('file'),path:z.literal(full),size:z.int().min(0).max(limit),sha:gitSha,encoding:z.enum(['base64','none']),content:z.string()}));
    if(result.encoding==='base64')return result.content;const blob=await this.json(await this.request(`/git/blobs/${result.sha}`),blobSchema);if(blob.sha!==result.sha)throw new GitHubFault('github-data');return blob.content;}
  async history(path:string,page=1){if(!validPath(path)||!Number.isSafeInteger(page)||page<1||!this.settings.branch)throw new GitHubFault('github-path');const query=new URLSearchParams({sha:this.settings.branch,path:this.fullPath(path),per_page:'20',page:String(page)});return this.json(await this.request('/commits?'+query),z.array(z.object({sha:gitSha,commit:z.object({message:z.string(),author:z.object({date:z.iso.datetime({offset:true})}).nullable()})})).max(20));}
  async historicalFile(path:string,commit:string){if(!validPath(path)||!gitSha.safeParse(commit).success)throw new GitHubFault('github-path');return decodeUtf8Base64(await this.contents(path,commit,2*1024*1024));}
  async readImage(path:string){if(imageKey(path)!==path||!this.settings.branch)throw new GitHubFault('github-path');try{const content=await this.contents(path,this.settings.branch,maxImageBytes);const bytes=Uint8Array.from(atob(content.replace(/\s/g,'')),char=>char.charCodeAt(0)),blob=new Blob([bytes],{type:imageType(path)});await checkImage(blob,blob.type);return blob;}catch(error){if(error instanceof GitHubFault&&error.code==='github-404')return null;throw error;}}
  async createImage(path:string,blob:Blob){if(imageKey(path)!==path||!this.settings.branch)throw new GitHubFault('github-path');await checkImage(blob,imageType(path));const full=this.fullPath(path);try{const response=await this.request('/contents/'+encodePath(full),'PUT',{message:'Humus Inspiration: image '+path,...(this.unborn?{}:{branch:this.settings.branch}),content:encodeBytes(new Uint8Array(await blob.arrayBuffer()))});await this.json(response,resultSchema);this.cache=undefined;this.unborn=false;}
    catch(error){if(!(error instanceof GitHubFault)||!['github-409','github-policy'].includes(error.code))throw error;const current=await this.readImage(path);if(!current||!await equalImage(current,blob))throw error;}}
}
