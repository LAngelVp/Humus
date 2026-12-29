import { MarkdownPath, validFolderPath } from '../../core/models/vault';
import {
  calloutLabels,
  CalloutType,
  parentOf,
  wikiFilePath,
} from '../../core/services/markdown-parser.service';

export type BlockTool =
  'table' | 'diagram' | 'callout' | 'task' | 'quote' | 'code' | 'wiki' | 'attachment' | 'outline';
const quickTools = ['table', 'diagram', 'task', 'outline', 'wiki'] as const;
export function shortcutFor(tool: BlockTool) {
  const index = quickTools.findIndex((value) => value === tool);
  return index < 0 ? null : index + 1;
}
export function blockShortcut(event: KeyboardEvent): BlockTool | null {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.altKey ||
    event.getModifierState('AltGraph') ||
    !event.shiftKey ||
    event.ctrlKey === event.metaKey
  )
    return null;
  const digit = /^Digit([1-5])$/.exec(event.code)?.[1] ?? (/^[1-5]$/.test(event.key) ? event.key : null);
  return digit ? quickTools[Number(digit) - 1] : null;
}
export type Alignment = 'left' | 'center' | 'right';
export interface SelectionRange {
  readonly start: number;
  readonly end: number;
}
export interface MarkdownSnippet {
  readonly markdown: string;
  readonly block: boolean;
  readonly focus: SelectionRange;
}
const snippet = (
  markdown: string,
  block: boolean,
  start = markdown.length,
  end = start,
): MarkdownSnippet => ({ markdown, block, focus: { start, end } });
export const textareaText = (source: string) => source.replace(/\r\n?/g, '\n');

function rawOffset(source: string, offset: number): number {
  let position = 0;
  for (let count = 0; count < offset && position < source.length; count++) {
    if (source[position++] === '\r' && source[position] === '\n') position++;
  }
  return position;
}

export function insertMarkdown(
  source: string,
  range: SelectionRange,
  part: MarkdownSnippet,
  tableRow = false,
) {
  const before = source.slice(0, rawOffset(source, range.start));
  const after = source.slice(rawOffset(source, range.end));
  const left = textareaText(before),
    right = textareaText(after);
  const leading = !part.block || !left || /\n[\t ]*\n$/.test(left) ? '' : left.endsWith('\n') ? '\n' : '\n\n';
  const trailing =
    !part.block || !right || /^\n[\t ]*\n/.test(right) ? '' : right.startsWith('\n') ? '\n' : '\n\n';
  const newline = source.match(/\r\n|\r|\n/)?.[0] ?? '\n';
  const offset = left.length + leading.length;
  const escapePipes = tableRow && !part.block;
  const content = escapePipes ? part.markdown.replace(/\|/g, '\\|') : part.markdown;
  const caret = (index: number) =>
    offset + index + (escapePipes ? (part.markdown.slice(0, index).match(/\|/g)?.length ?? 0) : 0);
  return {
    source: before + (leading + content + trailing).replace(/\n/g, newline) + after,
    start: caret(part.focus.start),
    end: caret(part.focus.end),
  };
}

export function textareaEdit(source: string, value: string): string {
  if (!source.includes('\r')) return value;
  const previous = textareaText(source);
  if (previous === value) return source;
  let start = 0,
    tail = 0;
  while (start < previous.length && start < value.length && previous[start] === value[start]) start++;
  while (
    tail < previous.length - start &&
    tail < value.length - start &&
    previous[previous.length - 1 - tail] === value[value.length - 1 - tail]
  )
    tail++;
  return insertMarkdown(
    source,
    { start, end: previous.length - tail },
    snippet(value.slice(start, value.length - tail), false),
  ).source;
}

export function tableSnippet(
  rows: number,
  headers: readonly string[],
  alignments: readonly Alignment[],
): MarkdownSnippet {
  if (
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > 8 ||
    !headers.length ||
    headers.length > 6 ||
    headers.length !== alignments.length
  ) {
    throw Error('Elige entre 1 y 8 filas y entre 1 y 6 columnas.');
  }
  const delimiters = { left: ':---', center: ':---:', right: '---:' } as const;
  const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const title = row(
    headers.map((header, index) =>
      (header.replace(/[\r\n]+/g, ' ').trim() || `Columna ${index + 1}`)
        .replace(/&/g, '&amp;')
        .replace(/\\/g, '&#92;')
        .replace(/\|/g, '\\|'),
    ),
  );
  const separator = row(alignments.map((align) => delimiters[align]));
  const start = `${title}\n${separator}\n`;
  return snippet(
    start + Array.from({ length: rows }, () => row(headers.map(() => ''))).join('\n'),
    true,
    start.length + 2,
  );
}

export const diagramTemplates = {
  flow: { label: 'Flujo', source: 'flowchart LR\n  Idea[Idea] --> Guion[Guion]\n  Guion --> Rodaje[Rodaje]' },
  sequence: {
    label: 'Secuencia',
    source:
      'sequenceDiagram\n  participant Autor\n  participant Editor\n  Autor->>Editor: Enviar borrador\n  Editor-->>Autor: Revisar',
  },
  mindmap: {
    label: 'Mapa mental',
    source: 'mindmap\n  root((Episodio))\n    Guion\n      Apertura\n      Cierre\n    Referencias',
  },
  architecture: {
    label: 'Arquitectura',
    source:
      'architecture-beta\n  group estudio(cloud)[Estudio]\n  service editor(server)[Editor] in estudio\n  service archivo(database)[Archivo] in estudio\n  editor:R --> L:archivo',
  },
  timeline: {
    label: 'Calendario de publicación',
    source:
      'timeline\n  title Calendario editorial\n  Semana 1 : Investigar\n  Semana 2 : Grabar\n  Semana 3 : Publicar',
  },
  states: {
    label: 'Ciclo de revisión',
    source:
      'stateDiagram-v2\n  [*] --> Borrador\n  Borrador --> Revision : Entregar\n  Revision --> Borrador : Corregir\n  Revision --> Publicado : Aprobar\n  Publicado --> [*]',
  },
} as const;
export type DiagramType = keyof typeof diagramTemplates;

export const outlineTemplates = {
  scene: {
    label: 'Ficha de escena',
    section: 'Intención',
    placeholder: 'Objetivo de la escena',
    rest: '### Lista de planos\n\n| Plano | Acción | Duración |\n| :--- | :--- | ---: |\n| General | Apertura | 5 s |\n\n### Rodaje\n\n- [ ] Comprobar luz\n- [ ] Registrar sonido',
  },
  interview: {
    label: 'Guía de entrevista',
    section: 'Enfoque',
    placeholder: 'Tema de la conversación',
    rest: '### Preguntas\n\n1. ¿Qué cambió?\n2. ¿Puedes dar un ejemplo?\n\n### Seguimiento\n\n- [ ] Contrastar referencias\n- [ ] Seleccionar citas',
  },
} as const;
export type OutlineKind = keyof typeof outlineTemplates;
export function outlineSnippet(kind: OutlineKind, content: string): MarkdownSnippet {
  const preset = outlineTemplates[kind],
    opening = `## ${preset.label}\n\n### ${preset.section}\n\n`,
    text = textareaText(content) || preset.placeholder;
  return snippet(opening + text + '\n\n' + preset.rest, true, opening.length, opening.length + text.length);
}

export function codeSnippet(language: string, content: string): MarkdownSnippet {
  const name = language.trim();
  if (name && !/^[a-z\d][a-z\d_+.#-]{0,39}$/i.test(name))
    throw Error('El lenguaje debe ser un identificador de una sola palabra.');
  const body = textareaText(content);
  let longest = 2;
  for (const run of body.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
  const fence = '`'.repeat(longest + 1),
    opening = fence + name + '\n';
  return snippet(
    opening + body + (body.endsWith('\n') ? '' : '\n') + fence,
    true,
    opening.length,
    opening.length + body.length,
  );
}

export function textBlock(
  tool: 'quote' | 'callout' | 'task',
  content: string,
  type: CalloutType = 'NOTE',
): MarkdownSnippet {
  const text =
    textareaText(content) || (tool === 'task' ? 'Tarea' : tool === 'quote' ? 'Cita' : calloutLabels[type]);
  const prefix = tool === 'task' ? '- [ ] ' : '> ';
  const heading = tool === 'callout' ? `> [!${type}]\n` : '';
  const markdown =
    heading +
    text
      .split('\n')
      .map((line) => prefix + line)
      .join('\n');
  return snippet(markdown, true, content ? markdown.length : heading.length + prefix.length, markdown.length);
}

export function noteTarget(from: MarkdownPath, path: MarkdownPath): string {
  const stem = path.slice(0, -3);
  return stem.includes('/')
    ? stem
    : ('../'.repeat(parentOf(from).split('/').filter(Boolean).length) || './') + stem;
}
export function wikiSnippet(target: string, alias: string, from: MarkdownPath): MarkdownSnippet {
  const name = target.trim(),
    label = alias.trim();
  if (!name || /[\[\]|\r\n]/.test(name + label) || !wikiFilePath(name, from))
    throw Error('Indica un destino de bóveda válido, sin corchetes, barras verticales ni saltos de línea.');
  return snippet(`[[${name}${label ? '|' + label : ''}]]`, false);
}

export function attachmentPath(input: string, from: MarkdownPath): string {
  const path = input.trim(),
    origin = parentOf(from).split('/').filter(Boolean);
  const parts = /^\.\.?\//.test(path) ? [...origin] : [];
  if (
    !path ||
    /[\\:\x00-\x1f]/.test(path) ||
    path.startsWith('/') ||
    path.endsWith('/') ||
    ['.', '..'].includes(path.split('/').at(-1)!)
  )
    throw Error('Indica la ruta de un archivo dentro de la bóveda.');
  for (const segment of path.split('/')) {
    if (segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) throw Error('La ruta sale de la bóveda.');
      parts.pop();
    } else {
      if (!segment || !validFolderPath(segment)) throw Error('La ruta contiene un segmento no válido.');
      parts.push(segment);
    }
  }
  if (!validFolderPath(parts.join('/'))) throw Error('El destino no es un adjunto válido.');
  return parts.join('/');
}

export function attachmentSnippet(input: string, label: string, from: MarkdownPath): MarkdownSnippet {
  const parts = attachmentPath(input, from).split('/'),
    origin = parentOf(from).split('/').filter(Boolean);
  let common = 0;
  while (common < origin.length && common < parts.length - 1 && origin[common] === parts[common]) common++;
  const encoded = parts
    .slice(common)
    .map((segment) =>
      encodeURIComponent(segment).replace(
        /[!'()*]/g,
        (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
      ),
    );
  const relative = ('../'.repeat(origin.length - common) || './') + encoded.join('/');
  const caption = (label.trim() || parts.at(-1)!).replace(/[\r\n]+/g, ' ').replace(/[\\\[\]]/g, '\\$&');
  return snippet(`[${caption}](${relative})`, false);
}
