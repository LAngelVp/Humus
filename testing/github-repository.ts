export const sandboxConfig = {
  owner: 'estudio',
  repo: 'ideas',
  branch: 'master',
  basePath: '',
  token: 'cv-synthetic-fixture-only-not-a-pat',
  rememberToken: true,
};

interface NodeEntry {
  path: string;
  type: 'tree' | 'blob';
  mode: string;
  sha: string;
}
interface Reply {
  status: number;
  body?: unknown;
}
interface Mutation {
  path: string;
  method: string;
  sha?: string;
  branch?: string;
  value: string | null;
}

export class GitHubRepository {
  readonly files = new Map<string, { text: string; sha: string; mode: string }>();
  readonly writes: Mutation[] = [];
  readonly attempts: Mutation[] = [];
  readonly calls: string[] = [];
  branch = sandboxConfig.branch;
  protectedBranch = false;
  offline = false;
  deny = 0;
  rejectProbe = false;
  truncateRecursive = false;
  truncateFlat = false;
  race?: { path: string; text?: string; status: number };
  private root: string | null = null;
  private counter = 0;
  private blobs = new Map<string, string>();
  private trees = new Map<string, NodeEntry[]>();
  constructor(welcome = true, readonly repository = sandboxConfig.repo) {
    if (welcome) this.put('README.md', '# Repo de pruebas\n');
  }
  private id() {
    return (++this.counter).toString(16).padStart(40, '0');
  }
  put(path: string, text: string, mode = '100644') {
    const sha = this.id();
    this.blobs.set(sha, text);
    this.files.set(path, { text, sha, mode });
    this.rebuild();
    return sha;
  }
  private rebuild() {
    const build = (prefix: string): string => {
      const entries: NodeEntry[] = [],
        dirs = new Set<string>();
      for (const [name, file] of this.files) {
        if (!name.startsWith(prefix)) continue;
        const rest = name.slice(prefix.length),
          split = rest.indexOf('/');
        if (split >= 0) dirs.add(rest.slice(0, split));
        else entries.push({ path: rest, sha: file.sha, mode: file.mode, type: 'blob' });
      }
      for (const path of dirs)
        entries.push({ path, type: 'tree', mode: '040000', sha: build(prefix + path + '/') });
      const sha = this.id();
      this.trees.set(sha, entries);
      return sha;
    };
    this.root = build('');
  }
  respond(urlString: string, method: string, headers: Headers, data?: string): Reply {
    const url = new URL(urlString),
      prefix = `/repos/${sandboxConfig.owner}/${this.repository}`;
    const bad = (status: number): Reply => ({ status, body: { message: 'simulated GitHub response' } });
    if (
      url.origin !== 'https://api.github.com' ||
      !(url.pathname === prefix || url.pathname.startsWith(prefix + '/'))
    )
      return bad(404);
    if (headers.get('Authorization') !== `Bearer ${sandboxConfig.token}`) return bad(401);
    if (
      headers.get('Accept') !== 'application/vnd.github+json' ||
      headers.get('X-GitHub-Api-Version') !== '2022-11-28'
    )
      return bad(400);
    if (this.offline) throw new TypeError('simulated network offline');
    const path = url.pathname.slice(prefix.length);
    this.calls.push(`${method} ${path}`);
    if (this.deny) return bad(this.deny);
    if (!path && method === 'GET')
      return { status: 200, body: { default_branch: this.branch, permissions: { push: true, pull: true } } };
    if (path === '/branches' && method === 'GET')
      return { status: 200, body: this.root ? [{ name: this.branch }] : [] };
    if (path === '/branches/' + encodeURIComponent(this.branch) && method === 'GET')
      return this.root
        ? {
            status: 200,
            body: {
              name: this.branch,
              protected: this.protectedBranch,
              commit: { commit: { tree: { sha: this.root } } },
            },
          }
        : bad(404);
    if (path === '/merges' && method === 'POST') {
      const body = JSON.parse(data!);
      return !this.rejectProbe && body.base === this.branch && body.head === this.branch
        ? { status: 204 }
        : bad(403);
    }
    if (path.startsWith('/git/trees/') && method === 'GET') {
      const sha = path.slice('/git/trees/'.length),
        entries = this.trees.get(sha);
      if (!entries) return bad(404);
      const recursive = url.searchParams.has('recursive');
      const all = (id: string, prefix: string): NodeEntry[] =>
        (this.trees.get(id) ?? []).flatMap((entry) => [
          { ...entry, path: prefix + entry.path },
          ...(entry.type === 'tree' ? all(entry.sha, prefix + entry.path + '/') : []),
        ]);
      const truncated = recursive ? this.truncateRecursive : this.truncateFlat;
      return {
        status: 200,
        body: { sha, truncated, tree: truncated ? entries.slice(0, 1) : recursive ? all(sha, '') : entries },
      };
    }
    if (path.startsWith('/git/blobs/') && method === 'GET') {
      const sha = path.slice('/git/blobs/'.length),
        text = this.blobs.get(sha);
      return text === undefined
        ? bad(404)
        : {
            status: 200,
            body: { sha, encoding: 'base64', content: Buffer.from(text, 'utf8').toString('base64') },
          };
    }
    if (!path.startsWith('/contents/') || !['PUT', 'DELETE'].includes(method)) return bad(404);
    const name = decodeURIComponent(path.slice('/contents/'.length)),
      body = JSON.parse(data!);
    if ((!this.root && body.branch !== undefined) || (this.root && body.branch !== this.branch))
      return bad(404);
    const change: Mutation = {
      path: name,
      method,
      sha: body.sha,
      branch: body.branch,
      value: method === 'PUT' ? Buffer.from(body.content, 'base64').toString('utf8') : null,
    };
    this.attempts.push(change);
    if (this.race?.path === name) {
      const race = this.race;
      this.race = undefined;
      if (race.text !== undefined) this.put(name, race.text);
      return bad(race.status);
    }
    const existing = this.files.get(name);
    if (existing ? body.sha !== existing.sha : body.sha !== undefined)
      return bad(existing && !body.sha ? 422 : 409);
    if (method === 'DELETE' && !existing) return bad(404);
    this.writes.push(change);
    if (change.value === null) {
      this.files.delete(name);
      this.rebuild();
      return { status: 200, body: { content: null } };
    }
    const sha = this.put(name, change.value);
    return { status: existing ? 200 : 201, body: { content: { sha } } };
  }
  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const reply = this.respond(
      url,
      init.method ?? 'GET',
      new Headers(init.headers),
      init.body as string | undefined,
    );
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  };
}
