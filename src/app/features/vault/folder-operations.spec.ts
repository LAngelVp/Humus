import { emptyVault, newNote, newPiece, now, snapshotSchema, uid } from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import {
  cleanName,
  createFolder,
  pinNote,
  relocate,
  removeFolder,
  removeNotes,
  styleFolder,
} from './folder-operations';

describe('refactorización por identidad', () => {
  const parser = new MarkdownParserService();
  const film = newNote('Guiones/YouTube/2026/Luz.md', 'Luz'),
    other = newNote('Ideas/Luz.md', 'Luz');
  const tag = '[[Guiones/YouTube/2026/Luz|Ver luz]]';
  it('mover imágenes solo reescribe los destinos de imagen reales y no sus ejemplos literales',()=>{const key=`assets/plano-${crypto.randomUUID()}.png`,src=`![Foto](../${key})\n\n\`![Literal](../${key})\`\n\n\`\`\`md\n![Foto](../${key})\n\`\`\``;expect(parser.moveImages(src,'Inbox/A.md','Guiones/Serie/A.md')).toBe(src.replace(`![Foto](../${key})`,`![Foto](../../${key})`));});
  it('elimina por UUID sin perder la carpeta, la pieza ni el texto de las notas supervivientes', () => {
    const ref = newNote('Inbox/Ref.md', 'Referencia', `${tag}\n\n\`${tag}\``);
    const piece = newPiece('Rodaje', 'script', 0, film.id);
    const vault = {
      ...emptyVault(),
      notes: [film, other, ref],
      pinnedNoteIds: [film.id, other.id],
      pipeline: [piece],
    };
    const next = removeNotes(vault, new Set([film.id]));
    expect(snapshotSchema.safeParse(next).success).toBe(true);
    expect(next.notes).toEqual([other, ref]);
    expect(next.notes[1]).toBe(ref);
    expect(next.pinnedNoteIds).toEqual([other.id]);
    expect(next.folderMeta?.['Guiones/YouTube/2026']).toBeDefined();
    expect(next.pipeline[0]).toMatchObject({ id: piece.id, stage: 'script', noteId: null });
    expect(() => removeNotes(vault, new Set([film.id, uid<'note'>()]))).toThrow();
    expect(vault.notes).toHaveLength(3);
  });
  it('cambia solo destinos identificados en el Markdown fuente y en las menciones editoriales', () => {
    const text = `> - **${tag}** y [[  Guiones/YouTube/2026/Luz.md  ]]\r\n\r\n\`${tag}\` \\${tag}\r\n\r\n~~~md\r\n${tag}\r\n~~~\r\n\r\n    ${tag}\r\n\r\n[[Ideas/Luz]] [[No existe]] [[Luz]]\r\n`;
    const ref = newNote('Inbox/Referencia.md', 'Referencia', text),
      piece = {
        id: uid<'piece'>(),
        stage: 'script' as const,
        position: 0,
        title: 'Pieza ' + tag,
        description: tag,
        noteId: film.id,
        inspirationId: null,
        createdAt: now(),
        updatedAt: now(),
        scheduledFor: null,
        checklist: [],
      };
    const start = {
      ...emptyVault(),
      notes: [film, other, ref],
      pipeline: [piece],
      folderMeta: { 'Guiones/YouTube': { icon: 'video', pinned: true }, 'Guiones/YouTube/2027': {} },
      pinnedNoteIds: [film.id],
    };
    const next = relocate(start, { kind: 'folder', path: 'Guiones/YouTube' }, 'Guiones', 'Canal', parser);
    expect(next.notes[0]).toMatchObject({ id: film.id, path: 'Guiones/Canal/2026/Luz.md' });
    expect(next.notes[2].markdown).toBe(
      text.replace('Guiones/YouTube', 'Guiones/Canal').replace('  Guiones/YouTube', '  Guiones/Canal'),
    );
    expect(next.folderMeta).toMatchObject({
      'Guiones/Canal': { icon: 'video', pinned: true },
      'Guiones/Canal/2027': {},
    });
    expect(next.folderMeta).not.toHaveProperty('Guiones/YouTube');
    expect(next.pinnedNoteIds).toEqual([film.id]);
    expect(next.pipeline[0]).toMatchObject({
      noteId: film.id,
      title: 'Pieza ' + tag.replace('YouTube', 'Canal'),
      description: tag.replace('YouTube', 'Canal'),
    });
    expect(parser.backlinks(film.id, next)).toHaveLength(2);
    expect(ref.markdown).toBe(text);
  });
  it('conserva el significado de enlaces salientes y de homónimos al cambiar el contexto de la nota', () => {
    const ref = newNote('Guiones/YouTube/2026/Ref.md', 'Ref', '[[Luz|La misma]]');
    const start = { ...emptyVault(), notes: [ref, film, other] };
    const moved = relocate(start, { kind: 'note', id: ref.id }, 'Ideas', undefined, parser);
    expect(moved.notes[0].markdown).toBe('[[Guiones/YouTube/2026/Luz|La misma]]');
    const rootRef = newNote('Ideas/RootRef.md', 'RootRef', '[[Guiones/YouTube/2026/Luz]]');
    const rootMove = relocate(
      { ...start, notes: [...start.notes, rootRef] },
      { kind: 'note', id: film.id },
      '',
      undefined,
      parser,
    );
    expect(rootMove.notes[3].markdown).toBe('[[../Luz]]');
    expect(parser.resolve({ target: '../Luz', label: null }, rootRef.path, rootMove.notes)).toEqual({
      kind: 'found',
      id: film.id,
    });
    expect(parser.resolve({ target: 'Luz.md', label: null }, rootRef.path, rootMove.notes)).toEqual({
      kind: 'found',
      id: other.id,
    });
    expect(parser.resolve({ target: '../../Fuera', label: null }, rootRef.path, rootMove.notes).kind).toBe(
      'invalid',
    );
  });
  it('conserva el separador escapado dentro de tablas y el texto literal idéntico dentro de código', () => {
    const source = '| Origen |\r\n| --- |\r\n| `[[Ideas/Luz]]` [[Ideas/Luz\\|Alias]] |\r\n';
    expect(parser.rewriteTargets(source, () => 'Destino/Luz')).toBe(
      source.replace('[[Ideas/Luz\\|', '[[Destino/Luz\\|'),
    );
  });
  it('renombrar un archivo conserva título, UUID, alias e identidad aunque siga existiendo un enlace por título', () => {
    const note = { ...newNote('Ideas/Borrador.md', 'Episodio de invierno'), aliases: ['Piloto'] };
    const reference = newNote(
      'Inbox/Mapa.md',
      'Mapa',
      '[[Ideas/Borrador|Inicio]] · [[Borrador.md]] · [[Piloto]] · [[Episodio de invierno]]',
    );
    const next = relocate(
      { ...emptyVault(), notes: [note, reference] },
      { kind: 'note', id: note.id },
      'Ideas',
      'Toma final',
      parser,
    );
    expect(next.notes[0]).toMatchObject({
      id: note.id,
      title: note.title,
      createdAt: note.createdAt,
      aliases: note.aliases,
      path: 'Ideas/Toma final.md',
    });
    expect(next.notes[1].markdown).toBe(
      '[[Ideas/Toma final|Inicio]] · [[Ideas/Toma final.md]] · [[Piloto]] · [[Episodio de invierno]]',
    );
  });
  it('impide ciclos, nombres inválidos y colisiones en lugar de fusionar ramas', () => {
    const start = { ...emptyVault(), notes: [film, other] };
    for (const name of ['../otro', ' /x', 'Luz.', 'AUX', 'x/y', 'tema|alias', '[ref]', 'Fin '])
      expect(() => cleanName(name), name).toThrow();
    expect(() => createFolder(start, 'Ideas', 'LUZ.md')).toThrow();
    expect(() =>
      relocate(start, { kind: 'folder', path: 'Guiones' }, 'Guiones/YouTube', undefined, parser),
    ).toThrow();
    expect(() => relocate(start, { kind: 'note', id: film.id }, 'Ideas', undefined, parser)).toThrow();
    expect(() => relocate(start, { kind: 'folder', path: 'Ideas' }, '', 'ideas', parser)).toThrow();
    expect(start.notes[0].path).toBe(film.path);
    const accent = createFolder(start, 'Ideas', 'Caña');
    expect(() => createFolder(accent, 'Ideas', 'Can\u0303a')).toThrow();
    expect(() => createFolder(start, '', 'hub-config.json')).toThrow();
  });
  it('crear, fijar y borrar una rama solo afecta a sus entidades administradas', () => {
    const piece = {
      id: uid<'piece'>(),
      stage: 'idea' as const,
      position: 0,
      title: 'Rodaje',
      description: '[[Luz]]',
      noteId: film.id,
      inspirationId: null,
      checklist: [],
      createdAt: now(),
      updatedAt: now(),
      scheduledFor: null,
    };
    const start = { ...emptyVault(), notes: [film, other], pipeline: [piece] };
    const created = createFolder(start, 'Guiones/YouTube', 'Rodaje');
    const styled = styleFolder(created, 'Guiones/YouTube/Rodaje', {
      icon: 'video',
      color: '#AB12CD',
      pinned: true,
    });
    const removed = removeFolder(pinNote(styled, film.id), 'Guiones/YouTube');
    expect(removed.notes).toEqual([other]);
    expect(removed.pinnedNoteIds).toEqual([]);
    expect(removed.folderMeta?.['Guiones/YouTube/Rodaje']).toBeUndefined();
    expect(removed.folderMeta?.['Guiones']).toBeDefined();
    expect(removed.pipeline[0]).toMatchObject({ id: piece.id, noteId: null, description: '[[Luz]]' });
  });
});
