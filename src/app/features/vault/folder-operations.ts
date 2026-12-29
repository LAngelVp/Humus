import {
  FolderMeta,
  Id,
  MarkdownPath,
  now,
  pathKey,
  validFolderPath,
  validPath,
  VaultSnapshot,
} from '../../core/models/vault';
import {
  asPath,
  MarkdownParserService,
  parentOf,
  WikiRef,
} from '../../core/services/markdown-parser.service';
import { folderMetadata, inBranch, joinPath, leafName } from './folder-tree';

export type ExplorerItem = { kind: 'folder'; path: string } | { kind: 'note'; id: Id<'note'> };

function folderPaths(vault: VaultSnapshot): Set<string> {
  const paths = new Set(['']);
  for (const path of [
    ...Object.keys(folderMetadata(vault)),
    ...vault.notes.map((note) => parentOf(note.path)),
  ]) {
    let current = '';
    for (const part of path.split('/').filter(Boolean)) {
      current = joinPath(current, part);
      paths.add(current);
    }
  }
  return paths;
}
export function cleanName(input: string): string {
  const name = input.normalize('NFC');
  if (!name || name !== name.trim() || /[\/\[\]#^]/u.test(name) || !validFolderPath(name))
    throw Error('Nombre no válido. Usa un solo segmento de ruta sin caracteres reservados.');
  return name;
}
function requireParent(folders: Set<string>, path: string) {
  if (!folders.has(path)) throw Error('La carpeta de destino ya no existe.');
}
function requireFree(vault: VaultSnapshot, folders: Set<string>, path: string) {
  const key = pathKey(path);
  if (
    [...folders].some((folder) => pathKey(folder) === key) ||
    vault.notes.some((note) => pathKey(note.path) === key)
  )
    throw Error('Ya existe una carpeta o nota en esa ruta.');
}
export function createFolder(vault: VaultSnapshot, parent: string, name: string): VaultSnapshot {
  const folders = folderPaths(vault);
  requireParent(folders, parent);
  const path = joinPath(parent, cleanName(name));
  if (!validFolderPath(path)) throw Error('Ruta de carpeta no válida.');
  requireFree(vault, folders, path);
  return { ...vault, folderMeta: { ...folderMetadata(vault), [path]: {} } };
}
export function styleFolder(vault: VaultSnapshot, path: string, change: Partial<FolderMeta>): VaultSnapshot {
  if (!path) throw Error('La raíz no es una carpeta editable.');
  requireParent(folderPaths(vault), path);
  const meta = folderMetadata(vault);
  return {
    ...vault,
    folderMeta: { ...meta, [path]: { ...(Object.hasOwn(meta, path) ? meta[path] : {}), ...change } },
  };
}
export function pinNote(vault: VaultSnapshot, id: Id<'note'>): VaultSnapshot {
  if (!vault.notes.some((note) => note.id === id)) throw Error('La nota ya no existe.');
  const pins = vault.pinnedNoteIds ?? [];
  return { ...vault, pinnedNoteIds: pins.includes(id) ? pins.filter((key) => key !== id) : [...pins, id] };
}
export function removeFolder(vault: VaultSnapshot, path: string): VaultSnapshot {
  if (!path) throw Error('No se puede eliminar la raíz.');
  requireParent(folderPaths(vault), path);
  const removed = new Set(vault.notes.filter((note) => inBranch(note.path, path)).map((note) => note.id));
  const meta = { ...folderMetadata(vault) };
  const parent = parentOf(path);
  if (parent) meta[parent] ??= {};
  for (const key of Object.keys(meta)) if (inBranch(key, path)) delete meta[key];
  return { ...withoutNotes(vault, removed), folderMeta: meta };
}
export function removeNotes(vault: VaultSnapshot, ids: ReadonlySet<Id<'note'>>): VaultSnapshot {
  const targets = vault.notes.filter((note) => ids.has(note.id));
  if (!ids.size || targets.length !== ids.size) throw Error('La selección de notas ya no existe.');
  const meta = { ...folderMetadata(vault) };
  for (const note of targets) {
    const parent = parentOf(note.path);
    if (parent) meta[parent] ??= {};
  }
  return { ...withoutNotes(vault, ids), folderMeta: meta };
}
function withoutNotes(vault: VaultSnapshot, removed: ReadonlySet<Id<'note'>>): VaultSnapshot {
  return {
    ...vault,
    notes: vault.notes.filter((note) => !removed.has(note.id)),
    pinnedNoteIds: (vault.pinnedNoteIds ?? []).filter((id) => !removed.has(id)),
    pipeline: vault.pipeline.map((piece) =>
      piece.noteId && removed.has(piece.noteId) ? { ...piece, noteId: null, updatedAt: now() } : piece,
    ),
  };
}

export function relocate(
  vault: VaultSnapshot,
  item: ExplorerItem,
  parent: string,
  inputName: string | undefined,
  parser: MarkdownParserService,
): VaultSnapshot {
  const folders = folderPaths(vault);
  requireParent(folders, parent);
  const from = item.kind === 'note' ? vault.notes.find((note) => note.id === item.id)?.path : item.path;
  if (!from || (item.kind === 'folder' && !folders.has(from)))
    throw Error('El origen no existe o es la raíz.');
  if (item.kind === 'folder' && inBranch(pathKey(parent), pathKey(from)))
    throw Error('Una carpeta no puede moverse dentro de sí misma.');
  const name = cleanName(inputName ?? leafName(from)),
    to = joinPath(parent, item.kind === 'note' ? asPath(name) : name);
  if (from === to) return vault;
  if (pathKey(from) === pathKey(to))
    throw Error('Para cambiar solo mayúsculas o normalización utiliza un nombre intermedio.');
  requireFree(vault, folders, to);
  const translate = (path: string) => (inBranch(path, from) ? to + path.slice(from.length) : path);
  const paths = new Map(
    vault.notes.map((note) => [
      note.id,
      item.kind === 'note' ? (note.id === item.id ? to : note.path) : translate(note.path),
    ]),
  );
  const meta = Object.fromEntries(
    Object.entries(folderMetadata(vault)).map(([key, value]) => [
      item.kind === 'folder' ? translate(key) : key,
      value,
    ]),
  );
  if (item.kind === 'folder') meta[to] ??= {};
  const oldParent = parentOf(from);
  if (oldParent) meta[oldParent] ??= {};
  return applyPaths(vault, paths, meta, parser);
}

export function relocateNotes(
  vault: VaultSnapshot,
  ids: ReadonlySet<Id<'note'>>,
  parent: string,
  parser: MarkdownParserService,
): VaultSnapshot {
  const folders = folderPaths(vault);
  requireParent(folders, parent);
  const paths = new Map<Id<'note'>, string>(),
    claimed = new Set<string>(),
    meta = { ...folderMetadata(vault) };
  const selected = vault.notes.filter((note) => ids.has(note.id));
  if (!selected.length || selected.length !== ids.size) throw Error('La selección ya no está disponible.');
  for (const note of selected) {
    const target = joinPath(parent, cleanName(leafName(note.path))),
      key = pathKey(target);
    if (claimed.has(key)) throw Error('Dos notas seleccionadas tienen el mismo nombre de archivo.');
    claimed.add(key);
    if (target === note.path) continue;
    requireFree(vault, folders, target);
    paths.set(note.id, target);
    const oldParent = parentOf(note.path);
    if (oldParent) meta[oldParent] ??= {};
  }
  return paths.size ? applyPaths(vault, paths, meta, parser) : vault;
}

function applyPaths(
  vault: VaultSnapshot,
  paths: ReadonlyMap<Id<'note'>, string>,
  meta: Readonly<Record<string, FolderMeta>>,
  parser: MarkdownParserService,
): VaultSnapshot {
  const time = now(),
    before = new Map(vault.notes.map((note) => [note.id, note]));
  const projected = vault.notes.map((note) => {
    const path = paths.get(note.id) ?? note.path;
    if (!validPath(path) || path.split('/').some((part) => part.length > 255))
      throw Error('La ruta resultante no es válida.');
    return path === note.path ? note : { ...note, path, updatedAt: time };
  });
  const after = new Map(projected.map((note) => [note.id, note]));
  const rewrite = (source: string, oldOwner: MarkdownPath | null, newOwner: MarkdownPath | null) =>
    parser.rewriteTargets(source, (ref: WikiRef) => {
      const result = parser.resolve(ref, oldOwner, vault.notes);
      if (result.kind !== 'found') return null;
      const previous = before.get(result.id)!,
        dest = after.get(result.id)!,
        next = parser.resolve(ref, newOwner, projected);
      const renamedStem =
        leafName(previous.path) !== leafName(dest.path) &&
        pathKey(asPath(ref.target)) === pathKey(leafName(previous.path));
      if (next.kind === 'found' && next.id === result.id && !renamedStem) return null;
      const short = dest.path.slice(0, -3);
      const target = /\.md$/i.test(ref.target) ? dest.path : short;
      const qualified = parser.resolve({ target, label: ref.label }, newOwner, projected);
      if (qualified.kind === 'found' && qualified.id === result.id) return target;
      const depth = parentOf(newOwner ?? '')
        .split('/')
        .filter(Boolean).length;
      const explicit = (depth ? '../'.repeat(depth) : './') + target;
      const resolved = parser.resolve({ target: explicit, label: ref.label }, newOwner, projected);
      if (resolved.kind !== 'found' || resolved.id !== result.id)
        throw Error('La nueva ruta no identifica el destino de forma inequívoca.');
      return explicit;
    });
  const notes = projected.map((note) => {
    const oldPath=before.get(note.id)!.path,markdown = parser.moveImages(rewrite(note.markdown, oldPath, note.path),oldPath,note.path);
    return markdown === note.markdown ? note : { ...note, markdown, updatedAt: time };
  });
  const pipeline = vault.pipeline.map((piece) => {
    const title = rewrite(piece.title, null, null),
      description = rewrite(piece.description, null, null);
    return title === piece.title && description === piece.description
      ? piece
      : { ...piece, title, description, updatedAt: time };
  });
  return { ...vault, folderMeta: meta, notes, pipeline };
}
