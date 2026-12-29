import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import {
  attachmentPath,
  attachmentSnippet,
  blockShortcut,
  codeSnippet,
  diagramTemplates,
  insertMarkdown,
  noteTarget,
  outlineSnippet,
  tableSnippet,
  textareaEdit,
  textareaText,
  textBlock,
  wikiSnippet,
} from './markdown-insertion';

describe('inserciones del editor Markdown', () => {
  const parser = new MarkdownParserService();
  it('solo reconoce los acordes explícitos; ignora escritura, paleta, AltGr, IME y repeticiones', () => {
    const key = (change: KeyboardEventInit = {}) =>
      new KeyboardEvent('keydown', { code: 'Digit2', key: '@', ctrlKey: true, shiftKey: true, ...change });
    expect(blockShortcut(key())).toBe('diagram');
    expect(blockShortcut(key({ ctrlKey: false, metaKey: true, code: 'Digit4' }))).toBe('outline');
    for (const entry of [
      { ctrlKey: false },
      { shiftKey: false },
      { repeat: true },
      { altKey: true },
      { isComposing: true },
      { code: 'KeyK', key: 'k' },
      { ctrlKey: true, metaKey: true },
    ])
      expect(blockShortcut(key(entry))).toBeNull();
    const altGr = key();
    vi.spyOn(altGr, 'getModifierState').mockReturnValue(true);
    expect(blockShortcut(altGr)).toBeNull();
  });
  it('las fichas conservan texto y rango, emiten GFM portable y no tocan cercas ajenas', () => {
    for (const kind of ['scene', 'interview'] as const) {
      const part = outlineSnippet(kind, 'Texto elegido'),
        edit = insertMarkdown('````\n[[Literal]]\n````\nObjetivo\nFinal', { start: 22, end: 30 }, part);
      expect(part.markdown.slice(part.focus.start, part.focus.end)).toBe('Texto elegido');
      expect(edit.source).toContain('````\n[[Literal]]\n````');
      expect(edit.source.endsWith('Final')).toBe(true);
      expect(parser.parse(part.markdown).html).toContain('md-task');
      expect(part.markdown).not.toContain('<');
    }
  });
  it('al escribir tras insertar conserva incluso finales de línea mixtos fuera del cambio', () => {
    expect(textareaEdit('Uno\r\nDos\nTres\rCuatro', 'Uno\nDos!\nTres\nCuatro')).toBe(
      'Uno\r\nDos!\nTres\rCuatro',
    );
    expect(attachmentPath('../Adjuntos/Plan.pdf', 'Ideas/Serie.md')).toBe('Adjuntos/Plan.pdf');
  });
  it('sustituye el rango UTF-16 y conserva CRLF, emoji y los bytes ajenos a la inserción', () => {
    const source = 'Antes 🎙️\r\nOBJETIVO\r\nFin\n',
      start = textareaText(source).indexOf('OBJETIVO');
    const table = tableSnippet(2, ['Plano | toma', 'Duración'], ['left', 'right']);
    const edit = insertMarkdown(source, { start, end: start + 8 }, table);
    expect(edit.source).toBe(
      'Antes 🎙️\r\n\r\n| Plano \\| toma | Duración |\r\n| :--- | ---: |\r\n|  |  |\r\n|  |  |\r\n\r\nFin\n',
    );
    expect(edit.start).toBe(edit.end);
    expect(textareaText(edit.source).slice(edit.start - 2, edit.start + 2)).toBe('|  |');
    const div = document.createElement('div');
    div.innerHTML = parser.parse(edit.source).html;
    expect([...div.querySelectorAll('th')].map((cell) => cell.textContent)).toEqual([
      'Plano | toma',
      'Duración',
    ]);
  });
  it('genera ambos extremos de tamaño y alineación centrada, y rechaza matrices inválidas', () => {
    for (const [rows, cols] of [
      [1, 1],
      [8, 6],
    ]) {
      const table = tableSnippet(rows, Array(cols).fill(''), Array(cols).fill('center'));
      const el = document.createElement('div');
      el.innerHTML = parser.parse(table.markdown).html;
      expect(el.querySelectorAll('th')).toHaveLength(cols);
      expect(el.querySelectorAll('tbody tr')).toHaveLength(rows);
      expect(table.markdown).toContain(':---:');
    }
    expect(() => tableSnippet(9, ['No'], ['left'])).toThrow();
    expect(() => tableSnippet(1, ['Uno'], [])).toThrow();
  });
  it('inserta sin consumir texto cuando no hay selección y no duplica separadores existentes', () => {
    const quote = textBlock('quote', 'una\ndos');
    const edit = insertMarkdown('A\n\nB', { start: 3, end: 3 }, quote);
    expect(edit.source).toBe('A\n\n> una\n> dos\n\nB');
    expect(textBlock('task', 'una\ndos').markdown).toBe('- [ ] una\n- [ ] dos');
    expect(textBlock('callout', 'Texto', 'TIP').markdown).toBe('> [!TIP]\n> Texto');
    const task = textBlock('task', '');
    expect(task.markdown.slice(task.focus.start, task.focus.end)).toBe('Tarea');
  });
  it('renderiza alineación, callout y tareas sin convertir un ejemplo de código en controles', () => {
    const view = document.createElement('div');
    const table = tableSnippet(1, ['Uno', 'Dos', 'Tres'], ['left', 'center', 'right']);
    view.innerHTML = parser.parse(
      [
        table.markdown,
        textBlock('callout', 'Revisar el guion', 'TIP').markdown,
        '- [ ] Pendiente\n- [x] Hecha',
        codeSnippet('md', '> [!TIP]\n- [ ] literal').markdown,
      ].join('\n\n'),
    ).html;
    expect(view.querySelectorAll('th.md-center,td.md-center')).toHaveLength(2);
    expect(view.querySelector('th.md-right')).toBeTruthy();
    expect(view.querySelector('blockquote.md-callout strong')?.textContent).toBe('Consejo');
    expect(view.querySelectorAll('.md-task-mark')).toHaveLength(2);
    expect(view.querySelector('code')?.textContent).toContain('- [ ] literal');
  });
  it('elige cercas que protegen ejemplos literales incluso cuando el ejemplo incluye otra cerca', () => {
    const literal = '```mermaid\nflowchart LR\n```\n[[Ideas/Luz|Literal]]';
    const fenced = codeSnippet('markdown', literal);
    expect(fenced.markdown).toBe('````markdown\n' + literal + '\n````');
    expect(() => codeSnippet('js\nfin', '')).toThrow();
    const source = '[[Ideas/Luz|Real]]\n\n' + fenced.markdown;
    expect(parser.rewriteTargets(source, () => 'Guiones/Luz')).toBe(
      '[[Guiones/Luz|Real]]\n\n' + fenced.markdown,
    );
    for (const entry of Object.values(diagramTemplates))
      expect(parser.parse(codeSnippet('mermaid', entry.source).markdown).wikilinks).toEqual([]);
  });
  it('inserta referencias inline con alias o sin él, sin introducir saltos ni crear notas', () => {
    expect(noteTarget('Ideas/Serie.md', 'Luz.md')).toBe('../Luz');
    expect(noteTarget('Ideas/Serie.md', 'Inbox/Luz.md')).toBe('Inbox/Luz');
    const link = wikiSnippet('../Luz', 'Luz guía', 'Ideas/Serie.md');
    expect(insertMarkdown('A B', { start: 2, end: 2 }, link).source).toBe('A [[../Luz|Luz guía]]B');
    expect(wikiSnippet('Ideas/Nueva', '', 'Inbox/Mapa.md').markdown).toBe('[[Ideas/Nueva]]');
    expect(() => wikiSnippet('../../Fuera', '', 'Inbox/Mapa.md')).toThrow();
    expect(() => wikiSnippet('Nota', 'A|B', 'Mapa.md')).toThrow();
  });
  it('un alias insertado en una celda real no la divide ni cambia las tablas de ejemplo en código', () => {
    const table = tableSnippet(1, ['Uno', 'Dos'], ['left', 'right']),
      at = table.focus.start,
      link = wikiSnippet('Ideas/Luz', 'Mi luz', 'Inbox/Mapa.md');
    expect(parser.isTableRow(table.markdown, 2)).toBe(true);
    expect(parser.isTableRow(codeSnippet('md', table.markdown).markdown, 3)).toBe(false);
    const edit = insertMarkdown(table.markdown, { start: at, end: at }, link, true),
      rendered = parser.parse(edit.source);
    expect(edit.source).toContain('[[Ideas/Luz\\|Mi luz]]');
    expect(edit.start).toBe(at + '[[Ideas/Luz\\|Mi luz]]'.length);
    expect(rendered.wikilinks).toEqual([{ target: 'Ideas/Luz', label: 'Mi luz' }]);
    const el = document.createElement('div');
    el.innerHTML = rendered.html;
    expect(el.querySelectorAll('td')).toHaveLength(2);
  });
  it('calcula rutas relativas a la nota, escapa el nombre visible y rechaza destinos externos a la bóveda', () => {
    const file = attachmentSnippet('Adjuntos/Cañón (1).pdf', 'Plan [1]', 'Guiones/2026/Nota.md');
    expect(file.markdown).toBe('[Plan \\[1\\]](../../Adjuntos/Ca%C3%B1%C3%B3n%20%281%29.pdf)');
    expect(attachmentSnippet('./foto.png', '', 'Inbox/Nota.md').markdown).toBe('[foto.png](./foto.png)');
    for (const path of [
      '../../fuera.pdf',
      '/ruta/a.pdf',
      'C:\\ruta.pdf',
      'https://example.org/a',
      '../.obsidian/x',
      'Adjuntos/',
    ])
      expect(() => attachmentSnippet(path, '', 'Inbox/Nota.md')).toThrow();
  });
});
