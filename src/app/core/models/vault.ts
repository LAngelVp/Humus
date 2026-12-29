import { z } from 'zod';
import { SECTION_ORDER, sectionsFor } from './shell';

export type Id<Kind extends string> = string & { readonly __entity: Kind };
export type MarkdownPath = `${string}.md`;
export const uid = <Kind extends string>() => crypto.randomUUID() as Id<Kind>;
export const now = () => new Date().toISOString();
const id = <Kind extends string>() => z.uuid().transform(value => value as Id<Kind>);
const instant = z.iso.datetime();
const list = <Item extends z.ZodType>(item: Item) => z.array(item).readonly();
const text = z.string().min(1);
const entity = <Kind extends string>() => ({ id: id<Kind>(), createdAt: instant, updatedAt: instant });
export const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
export function validPath(path: string): path is MarkdownPath {
  return path.endsWith('.md') && !/^hub-config\.json\//i.test(path) && path.split('/').every(part => !!part && !part.startsWith('.') && !/[. ]$|[<>:"\\|?*\u0000-\u001f]/u.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
export function validFolderPath(path: string): boolean {
  return !!path && validPath(`${path}/note.md`) && !/^hub-config\.json(?:\/|$)/i.test(path) &&
    path.split('/').every(part => part.length <= 255 && !['__proto__','prototype','constructor'].includes(part));
}
const folderEntry = z.strictObject({ icon:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/).optional(),
  color:z.string().regex(/^#[\da-f]{6}$/i).optional(), pinned:z.boolean().optional() }).readonly();
export type FolderMeta = z.infer<typeof folderEntry>;
const folderMap = z.record(z.string().refine(validFolderPath),folderEntry).refine(map =>
  new Set(Object.keys(map).map(pathKey)).size === Object.keys(map).length).readonly();
const markdownPath = z.string().refine(validPath).transform(value => value as MarkdownPath);
export const noteSchema = z.strictObject({ ...entity<'note'>(), path: markdownPath, title: text, markdown: z.string(), frontmatterSource: z.string().nullable(), aliases: list(text), tags: list(text) });
const platformSchema = z.enum(['youtube','tiktok','x','facebook','instagram','web']);
export function isWebUrl(value: string): boolean {
  try { const url = new URL(value); return ['http:','https:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; }
}
const link = z.strictObject({ ...entity<'link'>(), url: text.refine(isWebUrl), platform: platformSchema, title: text, adaptationNotes: z.string(), collectionIds: list(id<'collection'>()), favorite: z.boolean() });
const resource = z.strictObject({ ...entity<'resource'>(), category: z.enum(['hook','cta','thumbnail','hashtag']), title: text, content: text });
export const stages = ['idea','script','recording','published'] as const;
const check = z.strictObject({ id: id<'check'>(), text, done: z.boolean() });
const piece = z.strictObject({ ...entity<'piece'>(), title: text, description: z.string(), stage: z.enum(stages), position: z.int().nonnegative(), scheduledFor: z.iso.date().nullable(), noteId: id<'note'>().nullable(), inspirationId: id<'link'>().nullable(), checklist: list(check), publishedAt:instant.optional(),derivedKind:z.enum(['short-1','short-2','short-3','thread']).optional() });
const collection = z.strictObject({ ...entity<'collection'>(), name: text });
const config = z.strictObject({ theme: z.enum(['crimson','violet']), motion: z.enum(['off','reduced','full']), glassOpacity: z.number().min(.02).max(.12), sections: list(z.strictObject({ id: z.enum(['hero','vault','inspiration','resources','pipeline']), enabled: z.boolean() })).refine(items => items.length === 5 && new Set(items.map(item => item.id)).size === 5), hero: z.strictObject({ title: text, subtitle: z.string(), weeklyFocus: z.string(), animatedBackground: z.boolean() }), editorView: z.enum(['editor','split','preview']), inspirationView: z.enum(['bento','carousel']), calendarView: z.enum(['month','week']) });
const explorerConfig = config.extend({explorerView:z.enum(['bento','list']).optional(),explorerSort:z.enum(['modified','title','spoken']).optional()});
const timer = z.strictObject({ intervalId: id<'interval'>(), period: z.enum(['focus','break']), clock: z.union([z.strictObject({ status: z.enum(['idle','paused']), remainingSeconds: z.int().nonnegative() }), z.strictObject({ status: z.literal('running'), endsAt: instant })]), completedFocusIds: list(id<'interval'>()).refine(values => new Set(values).size === values.length), completedFocusAt:z.record(z.uuid(),instant).optional() }).refine(timer=>Object.keys(timer.completedFocusAt??{}).every(key=>timer.completedFocusIds.some(id=>id===key)));
const catalog = { schemaVersion: z.literal(1), vaultId: id<'vault'>(), config:explorerConfig, collections: list(collection), links: list(link), hooks: list(resource), pipeline: list(piece), pomodoro: timer,
  folderMeta:folderMap.optional(),pinnedNoteIds:list(id<'note'>()).optional() };
export const diskSchema = z.strictObject({ ...catalog, noteIndex: list(z.strictObject({ id: id<'note'>(), path: markdownPath })) });
export const snapshotSchema = z.strictObject({ ...catalog, notes: list(noteSchema) }).superRefine((vault, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: 'custom', message });
  const unique = (values: readonly string[]) => new Set(values).size === values.length;
  const ids = [...vault.notes,...vault.links,...vault.hooks,...vault.pipeline,...vault.collections,...vault.pipeline.flatMap(item => item.checklist)].map(item => item.id);
  if (!unique(ids) || !unique(vault.notes.map(note => pathKey(note.path)))) reject('Identidad o ruta duplicada');
  const pinned=vault.pinnedNoteIds??[], noteIds=new Set(vault.notes.map(note=>note.id));
  if(!unique(pinned)||pinned.some(id=>!noteIds.has(id)))reject('Nota fijada inválida');
  const paths=new Set(vault.notes.map(note=>pathKey(note.path)));
  for(const entry of [...Object.keys(vault.folderMeta??{}),...vault.notes.map(note=>note.path.split('/').slice(0,-1).join('/'))]){
    const parts=pathKey(entry).split('/');if(parts.some((_,index)=>paths.has(parts.slice(0,index+1).join('/'))))reject('Colisión de carpeta y archivo');
  }
  for (const item of vault.links) if (!unique(item.collectionIds) || item.collectionIds.some(key => !vault.collections.some(group => group.id === key))) reject('Colección inválida');
  for (const item of vault.pipeline) if ((item.noteId && !vault.notes.some(note => note.id === item.noteId)) || (item.inspirationId && !vault.links.some(link => link.id === item.inspirationId))) reject('Vínculo editorial huérfano');
  for (const stage of stages) if (vault.pipeline.filter(item => item.stage === stage).map(item => item.position).sort((left,right) => left-right).some((value,index) => index !== value)) reject('Orden editorial inválido');
});
export const backupSchema = z.strictObject({ format: z.literal('crimson-vault'), exportedAt: instant, snapshot: snapshotSchema });
export type Note = Readonly<z.infer<typeof noteSchema>>;
export type InspirationLink = Readonly<z.infer<typeof link>>;
export type PipelineItem = Readonly<z.infer<typeof piece>>;
export type HookItem = Readonly<z.infer<typeof resource>>;
export type HubConfig = Readonly<z.infer<typeof explorerConfig>>;
export type VaultSnapshot = Readonly<z.infer<typeof snapshotSchema>>;
export type DiskCatalog = Readonly<z.infer<typeof diskSchema>>;
export type Platform = InspirationLink['platform'];
export type Stage = PipelineItem['stage'];
export const stageNames:Record<Stage,string>={idea:'Idea',script:'Guion',recording:'Grabación',published:'Publicado'};
export const catalogPath = 'hub-config.json';
export const appName = 'Humus Inspiration';
export const visibleHeroTitle = (title: string) => (title === 'Crimson Vault' ? appName : title);
export function diskOf({ notes, ...rest }: VaultSnapshot): DiskCatalog {
  return { ...rest, noteIndex: notes.map(({ id,path }) => ({ id,path })).sort((left,right) => left.path.localeCompare(right.path)) };
}
export function emptyVault(): VaultSnapshot {
  return { schemaVersion: 1, vaultId: uid<'vault'>(), config: { theme:'crimson', motion:'full', glassOpacity:.03, sections:sectionsFor(SECTION_ORDER), hero:{title:appName,subtitle:'Mi espacio de creación',weeklyFocus:'',animatedBackground:true},editorView:'split',inspirationView:'bento',calendarView:'month' }, collections:[],links:[],hooks:[],pipeline:[],notes:[],pomodoro:{ intervalId:uid<'interval'>(),period:'focus',clock:{status:'idle',remainingSeconds:1500},completedFocusIds:[] } };
}
export function newNote(path: MarkdownPath, title: string, markdown = ''): Note {
  const time = now(); return {id:uid<'note'>(),path,title,markdown,frontmatterSource:null,tags:[],aliases:[],createdAt:time,updatedAt:time};
}
export function newPiece(
  title: string,
  stage: Stage,
  position: number,
  noteId: Id<'note'> | null = null,
  time = now(),
): PipelineItem {
  return {
    id: uid<'piece'>(),
    title,
    description: '',
    stage,
    ...(stage==='published'?{publishedAt:time}:{}),
    position,
    scheduledFor: null,
    noteId,
    inspirationId: null,
    checklist: [],
    createdAt: time,
    updatedAt: time,
  };
}