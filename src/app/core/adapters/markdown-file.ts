import { isMap, parseDocument } from 'yaml';
import { z } from 'zod';
import { catalogPath, diskOf, diskSchema, Id, MarkdownPath, newNote, Note, noteSchema, pathKey, snapshotSchema, validPath, VaultSnapshot } from '../models/vault';

export class IdentityConflict extends Error { constructor(readonly path: string) { super('identity'); } }
function yaml(source: string) {
  const doc = parseDocument(source);
  if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error('invalid-data');
  return doc.contents ? doc : parseDocument('{}');
}
function strings(value: unknown): string[] {
  if (value == null) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value) && value.every(item => typeof item === 'string')) return value;
  throw new Error('invalid-data');
}
export function readNote(path: MarkdownPath, source: string, fallback?: Note, indexed?: Id<'note'>): Note {
  const match = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(source);
  const hasHeader = match?.index === 0;
  if (/^(?:\uFEFF)?---[ \t]*\r?\n/.test(source) && !hasHeader) throw new Error('invalid-data');
  const frontmatterSource = hasHeader ? match[1] : null;
  const fields: Record<string,unknown> = frontmatterSource === null ? {} : yaml(frontmatterSource).toJS({ maxAliasCount: 100 });
  const stem = path.split('/').at(-1)!.slice(0,-3), seed = fallback ?? newNote(path,stem);
  return noteSchema.parse({ ...seed, path, title:fields['title'] ?? stem, id:fields['cv-id'] ?? indexed ?? seed.id,
    createdAt:fields['cv-created'] ?? seed.createdAt,updatedAt:fields['cv-updated'] ?? seed.updatedAt,
    markdown:hasHeader ? source.slice(match[0].length) : source,frontmatterSource,aliases:strings(fields['aliases']),tags:strings(fields['tags']) });
}
export function writeNote(note: Note): string {
  const doc = yaml(note.frontmatterSource ?? '');
  for (const [key,value] of Object.entries({'cv-id':note.id,title:note.title,tags:note.tags,aliases:note.aliases,'cv-created':note.createdAt,'cv-updated':note.updatedAt})) doc.set(key,value);
  return `---\n${doc.toString()}---\n${note.markdown}`;
}
export function fromFiles(files: ReadonlyMap<string,string>, fallback: VaultSnapshot): VaultSnapshot {
  const raw = files.get(catalogPath);
  const catalog = raw === undefined ? diskOf(fallback) : diskSchema.parse(JSON.parse(raw));
  const {noteIndex,...rest} = catalog;
  if (new Set(noteIndex.map(item => item.id)).size !== noteIndex.length || new Set(noteIndex.map(item => pathKey(item.path))).size !== noteIndex.length) throw new IdentityConflict(catalogPath);
  const ids = new Set<string>(), paths = new Set<string>(), notes: Note[] = [];
  for (const [path,source] of files) {
    if (path === catalogPath) continue;
    if (!validPath(path)) throw new Error('invalid-data');
    const indexed = noteIndex.find(item => pathKey(item.path) === pathKey(path))?.id;
    const note = readNote(path,source,fallback.notes.find(item => item.id === indexed || item.path === path),indexed);
    if (ids.has(note.id) || paths.has(pathKey(path))) throw new IdentityConflict(path);
    ids.add(note.id); paths.add(pathKey(path)); notes.push(note);
  }
  return snapshotSchema.parse({ ...rest, ...(rest.pinnedNoteIds?{pinnedNoteIds:rest.pinnedNoteIds.filter(id=>ids.has(id))}:{}), notes:notes.sort((left,right) => left.path.localeCompare(right.path)) });
}
const shotsSchema=z.array(z.strictObject({id:z.uuid(),text:z.string().trim().min(1).max(400),done:z.boolean()})).max(500).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length);
export type Shot=z.infer<typeof shotsSchema>[number];
export function readShots(note:Note):Shot[]|null{try{if(!note.frontmatterSource?.includes('cv-b-roll'))return [];const doc=yaml(note.frontmatterSource);if(!doc.has('cv-b-roll'))return [];const result=shotsSchema.safeParse(doc.toJS({maxAliasCount:100})['cv-b-roll']);return result.success?result.data:null;}catch{return null;}}
export function withShots(note:Note,rows:readonly Shot[]):Note{if(readShots(note)===null)throw Error('El B-Roll usa un formato externo.');const shots=shotsSchema.parse(rows),doc=yaml(note.frontmatterSource??'');if(shots.length)doc.set('cv-b-roll',shots);else doc.delete('cv-b-roll');return {...note,frontmatterSource:doc.toString(),updatedAt:new Date().toISOString()};}