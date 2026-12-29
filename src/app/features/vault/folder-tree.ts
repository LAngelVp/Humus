import { FolderMeta, Note, pathKey, Stage, VaultSnapshot } from '../../core/models/vault';

export const initialFolders = ['Guiones', 'Ideas', 'Estrategia', 'Inbox'] as const;
export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
export const leafName = (path: string) => path.split('/').at(-1) ?? '';
export const noteCount = (count: number) => `${count} ${count === 1 ? 'nota' : 'notas'}`;
export const inBranch = (path: string, branch: string) =>
  !branch || path === branch || path.startsWith(branch + '/');
export const folderMetadata = (vault: VaultSnapshot): Readonly<Record<string, FolderMeta>> =>
  vault.folderMeta ?? Object.fromEntries(initialFolders.map((name) => [name, {}]));
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const compareName = (left: string, right: string) =>
  collator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0);

export interface NoteRow {
  note: Note;
  excerpt: string;
  tags: readonly string[];
  seconds: number;
  stages: readonly Stage[];
}
export interface FolderNode {
  path: string;
  name: string;
  meta: FolderMeta;
  total: number;
  children: FolderNode[];
  notes: NoteRow[];
}
export interface VaultTree {
  root: FolderNode;
  folders: Map<string, FolderNode>;
}

export function buildTree(vault: VaultSnapshot, rows: readonly NoteRow[]): VaultTree {
  const metadata = folderMetadata(vault);
  const root: FolderNode = { path: '', name: 'Bóveda', meta: {}, total: 0, children: [], notes: [] };
  const folders = new Map<string, FolderNode>([['', root]]);
  function ensure(path: string): FolderNode {
    let node = root;
    for (const part of path.split('/').filter(Boolean)) {
      const current = joinPath(node.path, part);
      let child = folders.get(current);
      if (!child) {
        child = {
          path: current,
          name: part,
          meta: Object.hasOwn(metadata, current) ? metadata[current] : {},
          total: 0,
          children: [],
          notes: [],
        };
        folders.set(current, child);
        node.children.push(child);
      }
      node = child;
    }
    return node;
  }
  for (const path of Object.keys(metadata)) ensure(path);
  for (const row of rows) ensure(row.note.path.split('/').slice(0, -1).join('/')).notes.push(row);
  function count(node: FolderNode): number {
    node.children.sort((left, right) => compareName(left.name, right.name));
    node.notes.sort(
      (left, right) =>
        compareName(left.note.title, right.note.title) || compareName(left.note.path, right.note.path),
    );
    return (node.total = node.notes.length + node.children.reduce((sum, child) => sum + count(child), 0));
  }
  count(root);
  return { root, folders };
}

export function searchTree(
  root: FolderNode,
  term: string,
  tag: string,
  options: { within?: string; accept?: (row: NoteRow) => boolean } = {},
): FolderNode {
  const query = pathKey(term.trim());
  if (!query && !tag && !options.accept && !options.within) return root;
  function visit(node: FolderNode, parentMatch: boolean): FolderNode | null {
    const matches = parentMatch || (!!query && !!node.path && pathKey(node.path).includes(query));
    const notes = node.notes.filter(
      (row) =>
        (!options.within || inBranch(row.note.path, options.within)) &&
        (!options.accept || options.accept(row)) &&
        (!tag || row.tags.includes(tag)) &&
        (!query ||
          matches ||
          pathKey(
            [
              row.note.path,
              row.note.title,
              row.note.markdown,
              ...row.note.aliases,
              ...row.tags.map((value) => '#' + value),
            ].join('\n'),
          ).includes(query)),
    );
    const children = node.children
      .map((child) => visit(child, matches))
      .filter((child): child is FolderNode => !!child);
    return !node.path ||
      notes.length ||
      children.length ||
      (matches && !tag && !options.accept && (!options.within || inBranch(node.path, options.within)))
      ? { ...node, children, notes }
      : null;
  }
  return visit(root, false)!;
}

export function rowsIn(node: FolderNode): NoteRow[] {
  return [...node.notes, ...node.children.flatMap(rowsIn)];
}
export function sortNotes(rows: readonly NoteRow[], sort: 'modified' | 'title' | 'spoken'): NoteRow[] {
  return [...rows].sort((left, right) => {
    const order =
      sort === 'modified'
        ? Date.parse(right.note.updatedAt) - Date.parse(left.note.updatedAt)
        : sort === 'spoken'
          ? left.seconds - right.seconds
          : 0;
    return (
      order || compareName(left.note.title, right.note.title) || compareName(left.note.path, right.note.path)
    );
  });
}
