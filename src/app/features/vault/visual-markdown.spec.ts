import { EditorState, Selection } from 'prosemirror-state';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { VisualMarkdown, visualSchema } from './visual-markdown';

describe('escritura visual de Markdown portable', () => {
  const parser = new MarkdownParserService();
  it('teclear con solo una tabla no reemplaza el bloque ni guarda un párrafo ficticio antes de escribir', () => {
    const source = '| A |\r\n|---|\r\n| Uno |\r\n',
      model = new VisualMarkdown(source, parser, document);
    const state = EditorState.create({
      doc: model.doc,
      selection: Selection.findFrom(model.doc.resolve(0), 1, true)!,
    });
    expect(model.write(state.doc)).toBe(source);
    expect(state.selection.$from.parent.type.name).toBe('paragraph');
    const next = state.apply(state.tr.insertText('Después'));
    expect(model.write(next.doc)).toBe(source.trimEnd() + '\r\n\r\nDespués\r\n');
    expect(model.write(next.tr.delete(next.selection.from - 'Después'.length, next.selection.from).doc)).toBe(
      source,
    );
  });
  it('conserva los bloques sin tocar, los wikilinks y los separadores originales al editar un párrafo', () => {
    const fenced = '````markdown\r\n```mermaid\r\n[[Ideas/Luz|Literal]]\r\n```\r\n````';
    const source =
      '\r\nTítulo\r\n======\r\n\r\nTexto **fuerte** y [[Ideas/Luz|Faro]].\n\n' +
      fenced +
      '\r\n\r\n| A | B |\n|---|---|\n| 1 | 2 |\r\n';
    const model = new VisualMarkdown(source, parser, document),
      state = EditorState.create({ doc: model.doc });
    expect(model.write(model.doc)).toBe(source);
    expect(model.doc.child(1).content.content.some((node) => node.type.name === 'wiki_ref')).toBe(true);
    expect(model.doc.child(2).attrs['source']).toBe(fenced);
    const at = model.doc.child(0).nodeSize + 1 + 'Texto'.length;
    expect(model.write(state.tr.insertText(' nuevo', at).doc)).toBe(
      source.replace('Texto **', 'Texto nuevo **'),
    );
  });
  it('emite marcas y listas Markdown reales, no HTML, y mantiene juntas las entradas numeradas', () => {
    const source = 'Plano\n\n1. Uno\n2. Dos\n\n- [ ] Tarea\n';
    const model = new VisualMarkdown(source, parser, document),
      state = EditorState.create({ doc: model.doc });
    expect(model.doc.child(1).type.name).toBe('ordered_list');
    expect(model.doc.child(1).childCount).toBe(2);
    expect(model.doc.child(2).type.name).toBe('source_block');
    const bold = state.tr.addMark(1, 6, visualSchema.mark('strong'));
    expect(model.write(bold.doc)).toBe('**Plano**' + source.slice(5));
  });
  it('retiene definiciones no visibles, espacios y cercas al añadir texto en una nota vacía o compleja', () => {
    for (const source of [
      '',
      '\r\n  ',
      '[f]: https://example.org\r\n\r\nTexto\n\n[Foto][f]\n',
      '> [!TIP]\n> Atención\n\n```mermaid\nflowchart LR\nA-->B\n```\n',
    ]) {
      const model = new VisualMarkdown(source, parser, document);
      expect(model.write(model.doc)).toBe(source);
    }
    const model = new VisualMarkdown('', parser, document),
      state = EditorState.create({ doc: model.doc });
    expect(model.write(state.tr.insertText('Primer párrafo').doc)).toBe('Primer párrafo');
  });
});
