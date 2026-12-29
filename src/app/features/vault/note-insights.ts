import { Id, Note, pathKey, Stage } from '../../core/models/vault';
import {
  MarkdownParserService,
  MarkdownResource,
  MediaKind,
  ParsedMarkdown,
  WikiRef,
  WikiResolution,
} from '../../core/services/markdown-parser.service';
import { NoteRow } from './folder-tree';

export interface NoteEdge {
  ref: WikiRef;
  resolution: WikiResolution;
}
export interface NoteInsight {
  outgoing: NoteEdge[];
  incoming: Note[];
  resources: MarkdownResource[];
  media: MediaKind[];
  broken: number;
  orphan: boolean;
}
export function markdownNoteTarget(href: string): string | null {
  if (/^(?:[a-z][\w+.-]*:|\/|#)/i.test(href)) return null;
  try {
    const path = decodeURIComponent(href.split(/[?#]/, 1)[0]);
    return /\.md$/i.test(path) ? (/^\.\.?\//.test(path) ? path : './' + path) : null;
  } catch {
    return null;
  }
}
export function indexInsights(
  notes: readonly Note[],
  parsed: (note: Note) => ParsedMarkdown,
  parser: MarkdownParserService,
) {
  const index = new Map<Id<'note'>, NoteInsight>();
  for (const note of notes)
    index.set(note.id, { outgoing: [], incoming: [], resources: [], media: [], broken: 0, orphan: true });
  for (const note of notes) {
    const content = parsed(note),
      insight = index.get(note.id)!,
      refs = [...content.wikilinks];
    const resources = new Map<string, MarkdownResource>(),
      candidates = new Map<string, MarkdownResource>();
    const add = (entry: MarkdownResource) => {
      if (!resources.get(entry.href)?.media) resources.set(entry.href, entry);
    };
    for (const entry of content.resources) {
      if (entry.wikiTarget) {
        candidates.set(entry.wikiTarget, entry);
        continue;
      }
      const file = markdownNoteTarget(entry.href);
      if (file && !entry.embedded) refs.push({ target: file, label: entry.label });
      else add(entry);
    }
    const seen = new Set<string>();
    for (const ref of refs) {
      const resolution = parser.resolve(ref, note.path, notes);
      const attachment = candidates.get(ref.target);
      if (attachment && resolution.kind === 'missing') {
        add(attachment);
        continue;
      }
      const key =
        resolution.kind === 'found' ? 'id:' + resolution.id : resolution.kind + ':' + pathKey(ref.target);
      if (seen.has(key)) continue;
      seen.add(key);
      insight.outgoing.push({ ref, resolution });
      if (resolution.kind === 'missing') insight.broken++;
      if (resolution.kind === 'found' && resolution.id !== note.id) {
        const target = index.get(resolution.id)!;
        target.incoming.push(note);
        target.orphan = false;
        insight.orphan = false;
      }
    }
    insight.resources = [...resources.values()];
    insight.media = [...new Set(insight.resources.flatMap((entry) => (entry.media ? [entry.media] : [])))];
  }
  return index;
}
export interface NoteFacets {
  pinned: boolean;
  media: MediaKind | 'none' | '';
  stage: Stage | 'none' | '';
  health: 'orphan' | 'broken' | '';
}
export const noFacets: NoteFacets = { pinned: false, media: '', stage: '', health: '' };
export function matchesFacets(
  row: NoteRow,
  insight: NoteInsight,
  pins: ReadonlySet<Id<'note'>>,
  filters: NoteFacets,
) {
  return (
    (!filters.pinned || pins.has(row.note.id)) &&
    (!filters.media ||
      (filters.media === 'none' ? !insight.media.length : insight.media.includes(filters.media))) &&
    (!filters.stage ||
      (filters.stage === 'none' ? !row.stages.length : row.stages.includes(filters.stage))) &&
    (!filters.health || (filters.health === 'broken' ? insight.broken > 0 : insight.orphan))
  );
}
