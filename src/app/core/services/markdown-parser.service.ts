import { Injectable } from '@angular/core';
import MarkdownIt, { type Env } from 'markdown-it';
import DOMPurify from 'dompurify';
import {imageHref,imageKey,imagePattern} from '../models/vault-image';
import { Id, MarkdownPath, Note, pathKey, validPath, VaultSnapshot } from '../models/vault';

export interface WikiRef {
  readonly target: string;
  readonly label: string | null;
}
export const calloutLabels = {
  NOTE: 'Nota',
  TIP: 'Consejo',
  IMPORTANT: 'Importante',
  WARNING: 'Advertencia',
  CAUTION: 'Precaución',
} as const;
export type CalloutType = keyof typeof calloutLabels;
export type WikiResolution =
  | { kind: 'found'; id: Id<'note'> }
  | { kind: 'ambiguous'; candidates: Id<'note'>[] }
  | { kind: 'missing' | 'invalid' };
export type Backlink = { origin: 'note'; id: Id<'note'> } | { origin: 'pipeline'; id: Id<'piece'> };
export const mediaNames = {
  image: 'Imagen',
  audio: 'Audio',
  video: 'Vídeo',
  document: 'Documento',
  other: 'Otro adjunto',
} as const;
export type MediaKind = keyof typeof mediaNames;
export interface MarkdownResource {
  readonly href: string;
  readonly label: string;
  readonly media: MediaKind | null;
  readonly embedded: boolean;
  readonly wikiTarget?: string;
}
export interface ParsedMarkdown {
  html: string;
  plainText: string;
  wikilinks: readonly WikiRef[];
  resources: readonly MarkdownResource[];
  tags: readonly string[];
  wordCount: number;
  spokenSeconds: number;
}
export interface MarkdownBlockRange {
  from: number;
  to: number;
  rich: boolean;
  html: string;
}
const richBlockTokens = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'bullet_list',
  'ordered_list',
  'list_item',
  'inline',
]);
const richInlineTokens = new Set([
  'text',
  'strong',
  'em',
  's',
  'code_inline',
  'link',
  'hardbreak',
  'softbreak',
  'cv_wiki',
]);
const mediaExtensions: Record<MediaKind, readonly string[]> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'tif', 'tiff', 'heic'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'],
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'ogv'],
  document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'epub'],
  other: ['zip', 'rar', '7z', 'psd', 'ai', 'fig', 'json'],
};
function medium(href: string, usage: 'link' | 'image' | 'wiki' | 'embed'): MediaKind | null {
  try {
    const url = new URL(href, 'https://vault.invalid/');
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const extension = decodeURIComponent(url.pathname)
      .split('/')
      .at(-1)
      ?.match(/\.([^./]+)$/)?.[1]
      ?.toLowerCase();
    if (extension === 'md') return null;
    if (extension) {
      const known = (Object.keys(mediaNames) as MediaKind[]).find((kind) =>
        mediaExtensions[kind].includes(extension),
      );
      if (known) return known;
    }
    if (usage === 'image') return 'image';
    if (
      [
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'youtu.be',
        'vimeo.com',
        'player.vimeo.com',
        'www.tiktok.com',
      ].includes(url.hostname)
    )
      return 'video';
    return extension && (usage === 'embed' || (usage === 'link' && url.hostname === 'vault.invalid'))
      ? 'other'
      : null;
  } catch {
    return null;
  }
}
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const asPath = (name: string) => name.replace(/\.md$/i, '') + '.md';
export function wikiFilePath(target: string, from: MarkdownPath | null): MarkdownPath | null {
  if (!/^(?:\.\.?\/)/.test(target)) {
    const path = asPath(target);
    return validPath(path) ? path : null;
  }
  const parts = parentOf(from ?? '')
      .split('/')
      .filter(Boolean),
    segments = target.split('/');
  if (!segments.at(-1) || ['.', '..'].includes(segments.at(-1)!)) return null;
  for (const segment of segments) {
    if (segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (segment) parts.push(segment);
    else return null;
  }
  const path = asPath(parts.join('/'));
  return validPath(path) ? path : null;
}
export const duration = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

@Injectable({ providedIn: 'root' })
export class MarkdownParserService {
  private readonly md = new MarkdownIt({ html: false, linkify: false });
  private readonly words = new Intl.Segmenter('es', { granularity: 'word' });
  private readonly lookups = new WeakMap<
    readonly Note[],
    { paths: Map<string, Note[]>; names: Map<string, Note[]> }
  >();
  constructor() {
    this.md.inline.ruler.before('link', 'cv_wiki', (state, silent) => {
      const embed = state.src.startsWith('![[', state.pos);
      if (!embed && !state.src.startsWith('[[', state.pos)) return false;
      const start = state.pos + (embed ? 3 : 2),
        end = state.src.indexOf(']]', start);
      if (end < 0 || end + 2 > state.posMax) return false;
      const inside = state.src.slice(start, end);
      if (/[\r\n\[\]]/.test(inside)) return false;
      const separator = inside.indexOf('|'),
        target = (separator < 0 ? inside : inside.slice(0, separator)).trim();
      if (!target) return false;
      if (!silent) {
        const media = medium(target, embed ? 'embed' : 'wiki');
        const token = state.push('cv_wiki', '', 0);
        token.attrSet('target', target);
        if (media) token.attrSet('media', media);
        if (embed) token.attrSet('embed', 'true');
        token.content = separator < 0 ? '' : inside.slice(separator + 1).trim();
      }
      state.pos = end + 2;
      return true;
    });
    this.md.renderer.rules['cv_wiki'] = (tokens, index) => {
      const token = tokens[index],
        target = String(token.attrGet('target'));
      return `<a class="wikilink" href="#wiki=${encodeURIComponent(target)}">${this.md.utils.escapeHtml(token.content || target)}</a>`;
    };
    const image = this.md.renderer.rules['image']!;
    this.md.renderer.rules['image'] = (tokens, index, options, env, renderer) =>
      imageKey(String(tokens[index].attrGet('src')??'')) ? `<span class="vault-image" title="${imageKey(String(tokens[index].attrGet('src')))}">${this.md.utils.escapeHtml(tokens[index].content||'Imagen')}</span>` : env?.['inspect']
        ? `<span class="md-asset">${this.md.utils.escapeHtml(tokens[index].content || String(tokens[index].attrGet('src')))}</span>`
        : image(tokens, index, options, env, renderer);
    this.md.renderer.rules['table_open'] = () => '<div class="md-table-scroll"><table>\n';
    this.md.renderer.rules['table_close'] = () => '</table></div>\n';
    this.md.core.ruler.after('inline', 'cv_blocks', (state) => {
      for (const [index, token] of state.tokens.entries()) {
        if (token.type === 'th_open' || token.type === 'td_open') {
          const align = /^text-align:(left|center|right)$/.exec(String(token.attrGet('style')))?.[1];
          if (align) {
            token.attrs = token.attrs?.filter(([name]) => name !== 'style') ?? null;
            token.attrJoin('class', 'md-' + align);
          }
          continue;
        }
        if (
          !['list_item_open', 'blockquote_open'].includes(token.type) ||
          state.tokens[index + 1]?.type !== 'paragraph_open'
        )
          continue;
        const inline = state.tokens[index + 2],
          first = inline?.children?.[0];
        if (inline?.type !== 'inline' || first?.type !== 'text') continue;
        if (token.type === 'blockquote_open') {
          const callout = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+(.*))?$/i.exec(first.content);
          if (callout) {
            token.attrJoin('class', 'md-callout');
            first.type = 'cv_callout_title';
            first.content = callout[2] || calloutLabels[callout[1].toUpperCase() as CalloutType];
          }
        } else {
          const task = /^\[([ xX])\][ \t]+/.exec(first.content);
          if (!task) continue;
          const marker = new state.Token('cv_task_mark', 'span', 0);
          marker.content = task[1] === ' ' ? 'Pendiente' : 'Completada';
          first.content = first.content.slice(task[0].length);
          inline.children!.unshift(marker);
          token.attrJoin('class', 'md-task');
        }
      }
    });
    this.md.renderer.rules['cv_callout_title'] = (tokens, index) =>
      `<strong>${this.md.utils.escapeHtml(tokens[index].content)}</strong>`;
    this.md.renderer.rules['cv_task_mark'] = (tokens, index) => {
      const label = tokens[index].content;
      return `<span class="md-task-mark" role="img" aria-label="${label}">${label === 'Pendiente' ? '☐' : '☑'}</span> `;
    };
  }
  parse(source: string, options: { inspect?: boolean } = {}): ParsedMarkdown {
    const tokens = this.md.parse(source, {}),
      wikilinks: WikiRef[] = [],
      resources: MarkdownResource[] = [],
      tags = new Set<string>(),
      segments: string[] = [];
    for (const block of tokens) {
      if (block.type !== 'inline') continue;
      const children = block.children ?? [];
      for (const [index, token] of children.entries()) {
        if (token.type === 'cv_wiki') {
          const target = String(token.attrGet('target')),
            label = token.content || target,
            media = token.attrGet('media') as MediaKind | null;
          wikilinks.push({ target, label: token.content || null });
          segments.push(label);
          if (media)
            resources.push({
              href: target,
              label,
              media,
              embedded: token.attrGet('embed') !== null,
              wikiTarget: target,
            });
        } else if (token.type === 'text') {
          segments.push(token.content);
          for (const match of token.content.matchAll(/(?:^|[^\p{L}\p{N}_/])#([\p{L}\p{N}_-]+)/gu))
            tags.add(pathKey(match[1]));
        } else if (token.type === 'link_open') {
          const href = String(token.attrGet('href') ?? '');
          let label = '';
          for (let next = index + 1; next < children.length && children[next].type !== 'link_close'; next++)
            label += children[next].content;
          resources.push({ href, label: label || href, media: medium(href, 'link'), embedded: false });
        } else if (token.type === 'image') {
          const href = String(token.attrGet('src') ?? ''),
            label = token.content || href;
          resources.push({ href, label, media: medium(href, 'image'), embedded: true });
          segments.push(label);
        } else if (token.type === 'code_inline' || token.type === 'cv_callout_title')
          segments.push(token.content);
      }
    }
    const plainText = segments.join(' ').replace(/\s+/gu, ' ').trim();
    const wordCount = [...this.words.segment(plainText)].filter((word) => word.isWordLike).length;
    return {
      html: DOMPurify.sanitize(this.md.renderer.render(tokens, this.md.options, options), {
        USE_PROFILES: { html: true },
      }),
      plainText,
      wikilinks,
      resources,
      tags: [...tags],
      wordCount,
      spokenSeconds: Math.ceil((wordCount * 60) / 140),
    };
  }
  resolve(ref: WikiRef, from: MarkdownPath | null, notes: readonly Note[]): WikiResolution {
    const target = ref.target.trim(),
      path = wikiFilePath(target, from);
    if (!path) return { kind: 'invalid' };
    const key = pathKey(target.replace(/\.md$/i, ''));
    let lookup = this.lookups.get(notes);
    if (!lookup) {
      lookup = { paths: new Map(), names: new Map() };
      const add = (map: Map<string, Note[]>, key: string, note: Note) => {
        const values = map.get(key);
        if (values) values.push(note);
        else map.set(key, [note]);
      };
      for (const note of notes) {
        add(lookup.paths, pathKey(note.path), note);
        for (const name of new Set(
          [note.path.split('/').at(-1)!.slice(0, -3), note.title, ...note.aliases].map(pathKey),
        ))
          add(lookup.names, name, note);
      }
      this.lookups.set(notes, lookup);
    }
    const named = lookup.names.get(key) ?? [];
    const nearby = from
      ? named.filter((note) => pathKey(parentOf(note.path)) === pathKey(parentOf(from)))
      : [];
    const choices = target.includes('/')
      ? (lookup.paths.get(pathKey(path)) ?? [])
      : nearby.length
        ? nearby
        : named;
    return choices.length === 1
      ? { kind: 'found', id: choices[0].id }
      : choices.length
        ? { kind: 'ambiguous', candidates: choices.map((note) => note.id) }
        : { kind: 'missing' };
  }
  isTableRow(source: string, line: number): boolean {
    return this.md.parse(source, {}).some((token) => token.type === 'tr_open' && token.map?.[0] === line);
  }
  moveImages(source:string,oldPath:string,newPath:string){if(!source.includes('assets/')||oldPath.split('/').length===newPath.split('/').length)return source;
    let marker='cvimgpos';while(source.includes(marker))marker+='_';const slots:{at:number;raw:string}[]=[];
    const marked=source.replace(new RegExp(imagePattern,'g'),(raw,at:number)=>{const index=slots.push({at,raw})-1;return raw.replace('assets/',`assets/${marker}${index}-`);});
    const markedPrefix=new RegExp(`^((?:\\.\\.?/)*assets/)${marker}(\\d+)-`);const used=new Set<number>();for(const block of this.md.parse(marked,{}))for(const token of block.children??[]){if(token.type!=='image')continue;const src=String(token.attrGet('src')??''),hit=markedPrefix.exec(src);if(hit&&src.replace(markedPrefix,'$1')===slots[+hit[2]]?.raw)used.add(+hit[2]);}
    let result=source;for(const index of [...used].sort((a,b)=>b-a)){const {at,raw}=slots[index];result=result.slice(0,at)+imageHref(imageKey(raw)!,newPath)+result.slice(at+raw.length);}return result;}
  blockRanges(source: string): MarkdownBlockRange[] {
    const env: Env = { inspect: true },
      tokens = this.md.parse(source, env);
    const lines = [0];
    for (const match of source.matchAll(/\r\n|\r|\n/g)) lines.push(match.index! + match[0].length);
    const roots = tokens.flatMap((token, index) =>
      token.level === 0 && token.map && token.nesting >= 0 ? [{ index, range: token.map }] : [],
    );
    const ranges: MarkdownBlockRange[] = [];
    let cursor = 0;
    const contentEnd = (from: number, to: number) => {
      let end = to;
      for (let index = to - 1; index >= from; index--) {
        const char = source[index];
        if (char === '\r' || char === '\n') end = index;
        else if (char !== ' ' && char !== '\t') break;
      }
      return end;
    };
    const gap = (end: number) => {
      const text = source.slice(cursor, end);
      if (!text.trim()) return;
      const leading = text.match(/^(?:[\t ]*(?:\r\n|\r|\n))*/u)![0].length;
      ranges.push({ from: cursor + leading, to: contentEnd(cursor, end), rich: false, html: '' });
    };
    for (const [index, root] of roots.entries()) {
      const from = lines[root.range[0]],
        to = contentEnd(from, lines[root.range[1]] ?? source.length),
        raw = source.slice(from, to);
      gap(from);
      const group = tokens.slice(root.index, roots[index + 1]?.index ?? tokens.length);
      const rich =
        group.every(
          (token) =>
            richBlockTokens.has(token.type.replace(/_(open|close)$/, '')) &&
            (token.children ?? []).every(
              (child) =>
                richInlineTokens.has(child.type.replace(/_(open|close)$/, '')) &&
                child.attrGet('embed') === null &&
                !(env.references && child.type === 'link_open'),
            ),
        ) && !(env.references && raw.includes(']:'));
      ranges.push({
        from,
        to,
        rich,
        html: DOMPurify.sanitize(this.md.renderer.render(group, this.md.options, env), {
          USE_PROFILES: { html: true },
        }),
      });
      cursor = to;
    }
    gap(source.length);
    return ranges;
  }
  backlinks(noteId: Id<'note'>, vault: VaultSnapshot): Backlink[] {
    const mentions = (text: string, path: MarkdownPath | null) =>
      this.parse(text).wikilinks.some((ref) => {
        const dest = this.resolve(ref, path, vault.notes);
        return dest.kind === 'found' && dest.id === noteId;
      });
    return [
      ...vault.notes
        .filter((note) => note.id !== noteId && mentions(note.markdown, note.path))
        .map((note) => ({ origin: 'note' as const, id: note.id })),
      ...vault.pipeline
        .filter((item) => item.noteId === noteId || mentions(item.title + '\n' + item.description, null))
        .map((item) => ({ origin: 'pipeline' as const, id: item.id })),
    ];
  }
  private wikiRefs(source: string): WikiRef[] {
    return this.md
      .parse(source, {})
      .flatMap((block) =>
        block.type === 'inline'
          ? (block.children ?? [])
              .filter((token) => token.type === 'cv_wiki')
              .map((token) => ({ target: String(token.attrGet('target')), label: token.content || null }))
          : [],
      );
  }
  rewriteTargets(source: string, replace: (ref: WikiRef) => string | null): string {
    if (!source.includes('[[')) return source;
    const original = this.wikiRefs(source),
      replacements = original.map(replace);
    if (!replacements.some(Boolean)) return source;
    let marker = 'cvWikiOffset';
    while (source.includes(marker)) marker += '_';
    const offsets: number[] = [];
    const marked = source.replace(
      /\[\[([^\[\]\r\n|]+)(?:\|[^\[\]\r\n]*)?\]\]/gu,
      (match: string, raw: string, offset: number) => {
        if (!raw.trim()) return match;
        const start = 2 + raw.length - raw.trimStart().length,
          index = offsets.push(offset + start) - 1;
        return match.slice(0, start) + marker + index + ':' + match.slice(start);
      },
    );
    const tracked = this.wikiRefs(marked),
      unsafe = () => new Error('No se pudo localizar un wikilink sin alterar el Markdown.');
    if (tracked.length !== original.length) throw unsafe();
    const chunks: string[] = [];
    let cursor = 0;
    for (let index = 0; index < tracked.length; index++) {
      const ref = tracked[index],
        split = ref.target.indexOf(':'),
        suffix = ref.target.slice(split + 1);
      if (
        !ref.target.startsWith(marker) ||
        split < marker.length ||
        suffix !== original[index].target ||
        ref.label !== original[index].label
      )
        throw unsafe();
      const start = offsets[Number(ref.target.slice(marker.length, split))],
        replacement = replacements[index];
      if (!Number.isInteger(start) || start < cursor || source.slice(start, start + suffix.length) !== suffix)
        throw unsafe();
      if (replacement) {
        chunks.push(source.slice(cursor, start), replacement);
        cursor = start + suffix.length;
      }
    }
    chunks.push(source.slice(cursor));
    const rewritten = chunks.join(''),
      verified = this.wikiRefs(rewritten);
    if (
      verified.length !== original.length ||
      verified.some(
        (ref, index) =>
          ref.target !== (replacements[index] ?? original[index].target) ||
          ref.label !== original[index].label,
      )
    )
      throw unsafe();
    return rewritten;
  }
}
