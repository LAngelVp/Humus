import { emptyVault, newNote } from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { buildTree, NoteRow, rowsIn, searchTree } from './folder-tree';
import { indexInsights, matchesFacets, noFacets } from './note-insights';
import { relocateNotes } from './folder-operations';

describe('diagnósticos y filtros del explorador', () => {
  const parser = new MarkdownParserService();
  const source = newNote(
    'Ideas/Serie/Plan.md',
    'Plan',
    '[[Luz|La luz]] [[Luz]] [[Falta]] [[Falta|B]]\n\n[Guía](../../Inbox/Gu%C3%ADa.md) ![Portada](./portada.jpg) ![[Audio/voz.mp3]] [[Adjuntos/Hoja.pdf]] #serie\n\n```md\n[[Inventada]] ![x](x.webm)\n```',
  );
  const dest = { ...newNote('Ideas/Serie/Real.md', 'Real'), aliases: ['Luz'] },
    guide = newNote('Inbox/Guía.md', 'Guía'),
    lonely = newNote('Inbox/Sola.md', 'Sola', '[[Sola]] `[[Literal]]` \\[[Escapado]]');
  const notes = [source, dest, guide, lonely],
    parsed = (note: typeof source) => parser.parse(note.markdown, { inspect: true });
  it('resuelve por identidad, deduplica backlinks y separa rotos de recursos y código', () => {
    const index = indexInsights(notes, parsed, parser);
    expect(index.get(source.id)).toMatchObject({
      broken: 1,
      orphan: false,
      media: ['image', 'audio', 'document'],
    });
    expect(index.get(source.id)?.outgoing).toHaveLength(3);
    expect(index.get(dest.id)?.incoming).toEqual([source]);
    expect(index.get(guide.id)?.incoming).toEqual([source]);
    expect(index.get(lonely.id)).toMatchObject({ orphan: true, broken: 0 });
    expect(parsed(source).html).not.toContain('<img');
  });
  it('un candidato ambiguo o inválido no cuenta como ausente; crear o renombrar cambia el índice', () => {
    const ambiguous = newNote('Inbox/A.md', 'A', '[[Luz]] [[../../Fuera]]'),
      same = { ...newNote('Guiones/Otra.md', 'Otra'), aliases: ['Luz'] };
    const withMore = [...notes, ambiguous, same, newNote('Ideas/Serie/Falta.md', 'Falta')];
    const index = indexInsights(withMore, parsed, parser);
    expect(index.get(ambiguous.id)?.outgoing.map((edge) => edge.resolution.kind)).toEqual([
      'ambiguous',
      'invalid',
    ]);
    expect(index.get(ambiguous.id)).toMatchObject({ broken: 0, orphan: true });
    expect(index.get(source.id)?.broken).toBe(0);
  });
  it('un nombre v1 con extensión de medio gana a la heurística, incluso al mover junto a adjuntos y cercas', () => {
    const cover = newNote('Ideas/Portada.png.md', 'Nota de portada'),
      doc = newNote(
        'Inbox/Visual.md',
        'Visual',
        '[[Ideas/Portada.png|Versión]] ![[Adjuntos/tema.mp3]] [[Adjuntos/Hoja.pdf]]\n\n```md\n[[Ideas/Portada.png|Literal]]\n```',
      );
    const vault = { ...emptyVault(), notes: [cover, doc] };
    const index = indexInsights(vault.notes, parsed, parser);
    expect(index.get(cover.id)?.incoming).toEqual([doc]);
    expect(index.get(doc.id)?.media).toEqual(['audio', 'document']);
    const moved = relocateNotes(vault, new Set([cover.id]), 'Estrategia', parser);
    expect(moved.notes[1].markdown).toBe(
      doc.markdown.replace('[[Ideas/Portada.png|Versión]]', '[[Estrategia/Portada.png|Versión]]'),
    );
    expect(indexInsights(moved.notes, parsed, parser).get(cover.id)?.incoming[0].id).toBe(doc.id);
  });
  it('intersecta carpeta, texto, etiqueta, fijado, medio, etapa y estado sin eliminar sus ancestros', () => {
    const index = indexInsights(notes, parsed, parser),
      pins = new Set([source.id]);
    const rows: NoteRow[] = notes.map((note) => ({
      note,
      excerpt: '',
      tags: parsed(note).tags,
      seconds: 0,
      stages: note.id === source.id ? ['script'] : [],
    }));
    const tree = buildTree({ ...emptyVault(), notes }, rows);
    const filters = { pinned: true, media: 'audio', stage: 'script', health: 'broken' } as const;
    const accept = (row: NoteRow) => matchesFacets(row, index.get(row.note.id)!, pins, filters);
    const result = searchTree(tree.root, 'plan', 'serie', { within: 'Ideas', accept });
    expect(result.children.map((node) => node.name)).toEqual(['Ideas']);
    expect(rowsIn(result).map((row) => row.note.id)).toEqual([source.id]);
    expect(rowsIn(searchTree(tree.root, 'plan', 'serie', { within: 'Inbox', accept }))).toEqual([]);
    expect(
      matchesFacets(rows[3], index.get(lonely.id)!, pins, {
        ...noFacets,
        health: 'orphan',
        media: 'none',
        stage: 'none',
      }),
    ).toBe(true);
  });
});
