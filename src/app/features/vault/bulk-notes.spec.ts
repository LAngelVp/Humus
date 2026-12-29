import {
  appName,
  diskOf,
  emptyVault,
  newNote,
  newPiece,
  snapshotSchema,
  uid,
  visibleHeroTitle,
} from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { applyBatch } from './bulk-notes';

describe('operaciones de selección por UUID', () => {
  const parser = new MarkdownParserService(),
    first = newNote('Ideas/Luz.md', 'Luz'),
    second = newNote('Guiones/Plano.md', 'Plano', '[[Ideas/Luz|Foco]]'),
    ref = newNote(
      'Estrategia/Mapa.md',
      'Mapa',
      '[[Guiones/Plano]] y [[Ideas/Luz]]\n\n```md\n[[Ideas/Luz]]\n```',
    );
  const vault = { ...emptyVault(), notes: [first, second, ref] },
    ids = [first.id, second.id];
  it('proyecta ambas rutas juntas, conserva IDs, literales y el catálogo v1', () => {
    const next = applyBatch(vault, ids, { kind: 'move', folder: 'Inbox' }, parser);
    expect(next.notes.map((note) => note.id)).toEqual(vault.notes.map((note) => note.id));
    expect(next.notes.map((note) => note.path)).toEqual(['Inbox/Luz.md', 'Inbox/Plano.md', ref.path]);
    expect(next.notes[1].markdown).toBe('[[Inbox/Luz|Foco]]');
    expect(next.notes[2].markdown).toBe('[[Inbox/Plano]] y [[Inbox/Luz]]\n\n```md\n[[Ideas/Luz]]\n```');
    expect(diskOf(next).schemaVersion).toBe(1);
    expect(ref.markdown).toContain('[[Guiones/Plano]]');
  });
  it('rechaza todo el lote ante homónimos, carpeta no existente o ID desaparecido', () => {
    const shadow = newNote('Guiones/luz.md', 'Otra');
    const input = { ...vault, notes: [...vault.notes, shadow] };
    expect(() => applyBatch(input, [...ids, shadow.id], { kind: 'move', folder: 'Inbox' }, parser)).toThrow(
      /mismo nombre/i,
    );
    expect(() => applyBatch(vault, ids, { kind: 'move', folder: '../Ajena' }, parser)).toThrow();
    expect(() =>
      applyBatch(vault, [first.id, uid<'note'>()], { kind: 'pin', value: true }, parser),
    ).toThrow();
    expect(input.notes[0].path).toBe(first.path);
  });
  it('fija, desfija y edita etiquetas de cabecera sin reescribir texto ni notas ajenas', () => {
    const pinned = applyBatch(vault, ids, { kind: 'pin', value: true }, parser);
    expect(pinned.pinnedNoteIds).toEqual(ids);
    expect(applyBatch(pinned, ids, { kind: 'pin', value: false }, parser).pinnedNoteIds).toEqual([]);
    const tagged = applyBatch(
      pinned,
      ids,
      { kind: 'tags', add: true, values: ['#Luz cálida', 'luz cálida', 'Rodaje'] },
      parser,
    );
    expect(tagged.notes[0].tags).toEqual(['Luz cálida', 'Rodaje']);
    expect(tagged.notes[1].markdown).toBe(second.markdown);
    expect(tagged.notes[2]).toBe(ref);
    expect(
      applyBatch(tagged, ids, { kind: 'tags', add: false, values: ['LUZ CÁLIDA'] }, parser).notes[1].tags,
    ).toEqual(['Rodaje']);
  });
  it('asigna todas las piezas vinculadas, crea solo las faltantes y quita etapa sin borrar piezas', () => {
    const one = {
        ...newPiece('Pieza 1', 'idea', 0, first.id),
        scheduledFor: '2027-01-03',
        checklist: [{ id: uid<'check'>(), text: 'Audio', done: true }],
      },
      two = newPiece('Pieza 2', 'script', 0, first.id),
      rest = newPiece('Otra', 'idea', 1, ref.id),
      target = newPiece('Ya en rodaje', 'recording', 0);
    const next = applyBatch(
      { ...vault, pipeline: [one, two, rest, target] },
      ids,
      { kind: 'stage', value: 'recording' },
      parser,
    );
    expect(snapshotSchema.safeParse(next).success).toBe(true);
    expect(next.pipeline).toHaveLength(5);
    expect(next.pipeline[0]).toMatchObject({
      ...one,
      stage: 'recording',
      position: 1,
      updatedAt: next.pipeline[0].updatedAt,
    });
    expect(next.pipeline[1]).toMatchObject({ id: two.id, stage: 'recording', position: 2 });
    expect(next.pipeline[2].position).toBe(0);
    expect(next.pipeline[4].noteId).toBe(second.id);
    const detached = applyBatch(next, ids, { kind: 'stage', value: null }, parser);
    expect(detached.pipeline.map((piece) => piece.id)).toEqual(next.pipeline.map((piece) => piece.id));
    expect(detached.pipeline.filter((piece) => piece.noteId)).toEqual([next.pipeline[2]]);
    expect(detached.pipeline[0].checklist).toEqual(one.checklist);
  });
  it('muestra la marca nueva sin migrar un título guardado ni pisar un título personalizado', () => {
    expect(appName).toBe('Humus Inspiration');
    expect(emptyVault().config.hero.title).toBe(appName);
    expect(visibleHeroTitle('Crimson Vault')).toBe(appName);
    expect(visibleHeroTitle('Mi estudio')).toBe('Mi estudio');
  });
});
