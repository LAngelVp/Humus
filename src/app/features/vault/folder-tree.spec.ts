import { diskOf, emptyVault, newNote, snapshotSchema, validFolderPath } from '../../core/models/vault';
import { fromFiles, writeNote } from '../../core/adapters/markdown-file';
import { buildTree, NoteRow, rowsIn, searchTree, sortNotes } from './folder-tree';

describe('catálogo y árbol del explorador', () => {
  const first = newNote('Guiones/YouTube/2026/Luz.md', 'Luz', 'Toma de prueba'),
    second = newNote('Guiones/Otra.md', 'Otra'),
    third = newNote('Ideas/Luz.md', 'Luz');
  const vault = { ...emptyVault(), notes: [first, second, third] };
  const rows: NoteRow[] = vault.notes.map((note, index) => ({
    note,
    seconds: 10 - index,
    excerpt: '',
    tags: index === 0 ? ['serie'] : [],
    stages: [],
  }));
  it('abre v1 sin extensiones, cuenta cada rama y conserva solo los ancestros al buscar', () => {
    expect(diskOf(vault)).not.toHaveProperty('folderMeta');
    const tree = buildTree(vault, rows);
    expect(tree.root.total).toBe(3);
    expect(tree.folders.get('Guiones')?.total).toBe(2);
    expect(tree.folders.get('Inbox')?.total).toBe(0);
    const filtered = searchTree(tree.root, 'prueba', 'serie');
    expect(filtered.children.map((node) => node.name)).toEqual(['Guiones']);
    expect(filtered.children[0].children[0].children[0].path).toBe('Guiones/YouTube/2026');
    expect(rowsIn(filtered).map((row) => row.note.id)).toEqual([first.id]);
    expect(rowsIn(searchTree(tree.root, 'Guiones', ''))).toHaveLength(2);
    expect(searchTree(tree.root, '', '')).toBe(tree.root);
  });
  it('la carpeta vacía, su identidad, preferencias y fijados sobreviven al catálogo sin contaminar Markdown', () => {
    const complete = {
      ...vault,
      folderMeta: { 'Guiones/YouTube/2027': { icon: 'video', color: '#79C8CE', pinned: true } },
      pinnedNoteIds: [first.id],
      config: { ...vault.config, explorerView: 'list' as const, explorerSort: 'spoken' as const },
    };
    const catalog = diskOf(complete),
      files = new Map<string, string>(complete.notes.map((note) => [note.path, writeNote(note)]));
    files.set('hub-config.json', JSON.stringify(catalog));
    const loaded = fromFiles(files, emptyVault());
    expect(loaded.folderMeta).toEqual(complete.folderMeta);
    expect(loaded.pinnedNoteIds).toEqual([first.id]);
    expect(loaded.config.explorerSort).toBe('spoken');
    expect(buildTree(loaded, rows).folders.get('Guiones/YouTube/2027')?.total).toBe(0);
    expect(files.get(first.path)).not.toContain('folderMeta');
  });
  it('rechaza rutas no portables y metadatos de estilo arbitrarios', () => {
    for (const path of [
      '/fuera',
      '../Ideas',
      'Ideas//hueco',
      'C:/Externa',
      'Guiones/aux.txt',
      'Ideas/Fin.',
      'huB-config.json/otra',
      'Ideas\\otro',
      '',
    ])
      expect(validFolderPath(path), path).toBe(false);
    expect(validFolderPath('Guiones/Edición 2026')).toBe(true);
    expect(
      snapshotSchema.safeParse({ ...vault, folderMeta: { Ideas: { color: 'url(externa)' } } }).success,
    ).toBe(false);
    expect(snapshotSchema.safeParse({ ...vault, folderMeta: { 'Ideas/Luz.md/Hija': {} } }).success).toBe(
      false,
    );
    expect(sortNotes(rows, 'spoken')[0].note.id).toBe(third.id);
    expect(
      snapshotSchema.safeParse({ ...vault, notes: [third, newNote('ideas/luz.md/Guía.md', 'Guía')] }).success,
    ).toBe(false);
  });
});
