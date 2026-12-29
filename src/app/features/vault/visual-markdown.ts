import { DOMParser as ModelParser, Node as ModelNode, Schema } from 'prosemirror-model';
import { defaultMarkdownSerializer, MarkdownSerializer, schema as commonSchema } from 'prosemirror-markdown';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';

const nodes = commonSchema.spec.nodes
  .update('doc', { content: '(block | source_block)+' })
  .update('heading', { ...commonSchema.spec.nodes.get('heading'), content: 'inline*' })
  .addToEnd('wiki_ref', {
    inline: true,
    group: 'inline',
    atom: true,
    attrs: { target: {}, label: { default: null } },
    parseDOM: [
      {
        tag: 'a.wikilink[href^="#wiki="]',
        priority: 80,
        getAttrs: (element) => {
          const target = decodeURIComponent(element.getAttribute('href')!.slice(6)),
            text = element.textContent;
          return { target, label: text === target ? null : text };
        },
      },
    ],
    toDOM: (node) => [
      'span',
      { class: 'wikilink', title: String(node.attrs['target']), contenteditable: 'false' },
      String(node.attrs['label'] ?? node.attrs['target']),
    ],
  })
  .addToEnd('source_block', {
    atom: true,
    isolating: true,
    attrs: { source: {}, preview: { default: null } },
    toDOM: (node) => ['pre', {}, String(node.attrs['source'])],
  });
export const visualSchema = new Schema({
  nodes,
  marks: commonSchema.spec.marks.addToEnd('strike', {
    parseDOM: [{ tag: 's' }, { tag: 'del' }],
    toDOM: () => ['s', 0],
  }),
});
const writer = new MarkdownSerializer(
  {
    ...defaultMarkdownSerializer.nodes,
    wiki_ref: (state, node) =>
      state.write(`[[${node.attrs['target']}${node.attrs['label'] ? '|' + node.attrs['label'] : ''}]]`),
    source_block: (state, node) => state.write(node.attrs['source']),
  },
  {
    ...defaultMarkdownSerializer.marks,
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  },
);

interface SourceBlock {
  node: ModelNode;
  raw: string;
  before: string;
  caretOnly?: boolean;
}
export class VisualMarkdown {
  readonly doc: ModelNode;
  private readonly originals = new WeakMap<ModelNode, string>();
  private readonly newline: string;
  private readonly leading: string;
  private readonly trailing: string;
  private blocks: SourceBlock[];
  constructor(source: string, parser: MarkdownParserService, document: Document) {
    const ranges = parser.blockRanges(source),
      reader = ModelParser.fromSchema(visualSchema);
    this.newline = source.match(/\r\n|\r|\n/)?.[0] ?? '\n';
    this.leading = source.slice(0, ranges[0]?.from ?? source.length);
    this.trailing = ranges.length ? source.slice(ranges.at(-1)!.to) : '';
    this.blocks = ranges.map((range, index) => {
      const raw = source.slice(range.from, range.to);
      let node: ModelNode | undefined;
      if (range.rich) {
        const host = document.createElement('div');
        host.innerHTML = range.html;
        for (const list of host.querySelectorAll('ul,ol'))
          if (!list.querySelector(':scope > li > p')) list.setAttribute('data-tight', 'true');
        const result = reader.parse(host);
        if (result.childCount === 1) node = result.child(0);
      }
      node ??= visualSchema.node('source_block', { source: raw, preview: range.html });
      this.originals.set(node, raw);
      return { node, raw, before: index ? source.slice(ranges[index - 1].to, range.from) : '' };
    });
    if (!this.blocks.length) this.blocks.push({ node: visualSchema.node('paragraph'), raw: '', before: '' });
    else if (this.blocks.every((block) => block.node.type.name === 'source_block'))
      this.blocks.push({ node: visualSchema.node('paragraph'), raw: '', before: '', caretOnly: true });
    this.doc = visualSchema.topNodeType.create(
      null,
      this.blocks.map((block) => block.node),
    );
  }
  write(doc: ModelNode): string {
    const previous = this.blocks,
      nextNodes = doc.content.content;
    let head = 0,
      tail = 0;
    while (head < previous.length && head < nextNodes.length && previous[head].node === nextNodes[head])
      head++;
    while (
      tail < previous.length - head &&
      tail < nextNodes.length - head &&
      previous[previous.length - 1 - tail].node === nextNodes[nextNodes.length - 1 - tail]
    )
      tail++;
    this.blocks = nextNodes.map((node, index) => {
      const oldIndex =
        index < head
          ? index
          : index >= nextNodes.length - tail
            ? previous.length - (nextNodes.length - index)
            : index < previous.length - tail
              ? index
              : -1;
      const old = previous[oldIndex];
      let raw = this.originals.get(node);
      if (raw === undefined) {
        raw =
          node.type.name === 'source_block'
            ? String(node.attrs['source'])
            : writer
                .serialize(visualSchema.topNodeType.create(null, node))
                .replace(/\n/g, old?.raw.match(/\r\n|\r|\n/)?.[0] ?? this.newline);
        this.originals.set(node, raw);
      }
      const caretOnly = old?.caretOnly,
        emptyCaret = caretOnly && node.type.name === 'paragraph' && !raw;
      return {
        node,
        raw,
        caretOnly,
        before:
          index === 0 || emptyCaret ? '' : oldIndex <= 0 || caretOnly ? this.newline.repeat(2) : old.before,
      };
    });
    return this.leading + this.blocks.map((block) => block.before + block.raw).join('') + this.trailing;
  }
}
