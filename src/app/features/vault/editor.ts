import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Id, Note, now } from '../../core/models/vault';
import { writeNote } from '../../core/adapters/markdown-file';
import { imageHref } from '../../core/models/vault-image';
import { NoteHistory } from './note-history';
import { CreatorPanel } from './creator-panel';
import {
  Backlink,
  duration,
  MarkdownParserService,
  parentOf,
  wikiFilePath,
} from '../../core/services/markdown-parser.service';
import { NotesService, templates } from '../../core/services/notes.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { PendingAction } from '../../shared/directives/pending-action';
import { PageHead } from '../../shared/ui/feature-page';
import { IconComponent } from '../../shared/ui/icon';
import { removeNotes } from './folder-operations';
import { Reader } from './reader';
import { DiagramRenderer } from './diagram-renderer';
import {
  attachmentPath,
  blockShortcut,
  BlockTool,
  insertMarkdown,
  MarkdownSnippet,
  SelectionRange,
  textareaEdit,
  textareaText,
  textBlock,
} from './markdown-insertion';
import { MarkdownPreview } from './markdown-preview';
import { MarkdownTools } from './markdown-tools';
import { VisualEditor, type VisualEdit } from './visual-editor';

@Component({
  imports: [
    PageHead,
    RouterLink,
    Reader,
    MarkdownTools,
    MarkdownPreview,
    IconComponent,
    VisualEditor,
    NoteHistory,
    CreatorPanel,
    PendingAction,
    ConfirmAction,
  ],
  providers: [DiagramRenderer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './editor.html',
})
export class Editor {
  private readonly feedback = inject(ActionFeedback);
  private readonly progress = inject(ActionProgress);
  protected readonly sync = inject(VaultSyncService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notes = inject(NotesService);
  private readonly parser = inject(MarkdownParserService);
  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  protected readonly note = computed(() =>
    this.sync.snapshot().notes.find((item) => item.id === this.params().get('id')),
  );
  protected readonly body = signal('');
  protected readonly title = signal('');
  protected readonly tags = signal('');
  protected readonly dirty = signal(false);
  protected readonly closingAfterSave = signal(false);
  protected readonly writing = signal(false);
  protected readonly saveNotice = signal('');
  private readonly lifetime = inject(DestroyRef);
  private editNumber = 0;
  protected readonly message = signal('');
  protected readonly choices = signal<readonly Id<'note'>[]>([]);
  protected readonly mode = computed(() => this.sync.snapshot().config.editorView);
  protected readonly visual = signal(false);
  protected readonly prepareTools = () => this.flush();
  protected readonly history = signal<{ note: Note; revision: number } | null>(null);
  protected async openHistory() {
    return this.progress.run(
      'Abriendo historial…',
      async () => {
        if (!(await this.flush())) return;
        const note = this.note();
        if (note) this.history.set({ note, revision: this.sync.state().revision });
      },
      'editor:history:' + this.note()?.id,
    );
  }
  protected transfer(event: ClipboardEvent | DragEvent) {
    const files = 'clipboardData' in event ? event.clipboardData?.files : event.dataTransfer?.files;
    if (files?.length) {
      event.preventDefault();
      void this.insertImage(files[0]);
    }
  }
  protected async insertImage(file: File | undefined) {
    const area = this.content()?.nativeElement,
      note = this.note();
    if (!area || !note || !file) return;
    const saved = {
      id: note.id,
      path: note.path,
      source: this.body(),
      range: { start: area.selectionStart, end: area.selectionEnd },
    };
    this.feedback.ask(
      {
        title: 'Insertar imagen',
        detail: `${file.name} → ${saved.path}`,
        valid: () => area.isConnected && this.note()?.id === saved.id && this.body() === saved.source,
      },
      () =>
        void this.progress.run(
          'Insertando imagen…',
          async () => {
            try {
              const img = await this.sync.stageImage(file);
              if (!area.isConnected) return;
              const markdown = `![${img.label}](${imageHref(img.path, note.path)})`;
              this.insertion = saved;
              this.insertPreparedBlock({
                markdown,
                block: false,
                focus: { start: markdown.length, end: markdown.length },
              });
            } catch (error) {
              this.blockNotice.set(error instanceof Error ? error.message : 'No se pudo guardar la imagen.');
            }
          },
          `editor:image:${note.id}:${saved.range.start}:${file.name}:${file.size}`,
        ),
    );
  }
  protected readonly views = [
    ['editor', 'Editor'],
    ['split', 'Dividido'],
    ['preview', 'Vista Previa'],
  ] as const;
  protected readonly templates = templates;
  protected readonly parsed = computed(() => this.parser.parse(this.body()));
  protected readonly time = duration;
  protected readonly backlinks = computed(() => {
    const note = this.note();
    return note ? this.parser.backlinks(note.id, this.sync.snapshot()) : [];
  });
  protected readonly folderOf = parentOf;
  private readonly content = viewChild<ElementRef<HTMLTextAreaElement>>('content');
  private readonly tools = viewChild(MarkdownTools);
  protected readonly blockNotice = signal('');
  protected insertion?: { id: Id<'note'>; path: Note['path']; source: string; range: SelectionRange };
  protected readonly reader = viewChild.required(Reader);
  private original?: Note;
  private revision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private saving?: Promise<boolean>;
  constructor() {
    effect(() => {
      const note = this.note(),
        rev = this.sync.state().revision;
      untracked(() => {
        if (note && (!this.dirty() || this.original?.id !== note.id)) this.load(note, rev);
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }
  private load(note: Note, rev: number) {
    if (this.original?.id !== note.id) {
      this.blockNotice.set('');
      this.saveNotice.set('');
    }
    this.original = note;
    this.revision = rev;
    this.body.set(note.markdown);
    this.title.set(note.title);
    this.tags.set(note.tags.join(', '));
    this.dirty.set(false);
  }
  protected change(field: 'body' | 'title' | 'tags', value: string) {
    this.editNumber++;
    this.saveNotice.set('');
    this[field].set(value);
    this.dirty.set(true);
    this.message.set('');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 500);
  }
  protected inputBody(value: string) {
    this.change('body', textareaEdit(this.body(), value));
  }
  protected async toggleVisual() {
    return this.progress.run(
      this.visual() ? 'Abriendo vista previa…' : 'Abriendo editor visual…',
      async () => {
        if (this.mode() === 'editor') {
          await this.setView('preview');
          if (this.mode() === 'preview') this.visual.set(true);
        } else this.visual.update((active) => !active);
      },
      'editor:visual:' + this.note()?.id,
    );
  }
  protected visualEdit(edit: VisualEdit) {
    if (this.note()?.id !== edit.owner || edit.before !== this.body()) {
      this.visual.set(false);
      this.blockNotice.set('La nota cambió. Vuelve a abrir la escritura visual.');
      return;
    }
    this.change('body', edit.markdown);
  }
  protected shortcut(event: KeyboardEvent) {
    const tool = blockShortcut(event),
      area = this.content()?.nativeElement;
    if (
      !tool ||
      !area ||
      event.target !== area ||
      area.ownerDocument.activeElement !== area ||
      area.ownerDocument.querySelector('dialog[open]')
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    this.beginBlock(tool);
  }
  protected beginBlock(tool: BlockTool) {
    const area = this.content()?.nativeElement,
      note = this.note();
    if (!area || !note) return;
    const range = { start: area.selectionStart, end: area.selectionEnd },
      selected = area.value.slice(range.start, range.end);
    this.insertion = { id: note.id, path: note.path, source: this.body(), range };
    this.blockNotice.set('');
    if (tool === 'task' || tool === 'quote') {
      const saved = this.insertion;
      this.feedback.ask(
        {
          title: tool === 'task' ? 'Insertar tarea' : 'Insertar cita',
          detail: note.path,
          valid: () => this.insertion === saved && this.body() === saved.source,
          cancel: () => {
            this.insertion = undefined;
          },
        },
        () => this.applyBlock(textBlock(tool, selected)),
      );
    } else this.tools()?.open(tool, selected);
  }
  protected applyBlock(part: MarkdownSnippet) {
    void this.progress.run('Insertando bloque…', () => this.insertPreparedBlock(part));
  }
  private insertPreparedBlock(part: MarkdownSnippet) {
    const saved = this.insertion,
      area = this.content()?.nativeElement;
    this.insertion = undefined;
    if (
      !saved ||
      !area ||
      saved.id !== this.note()?.id ||
      saved.path !== this.note()?.path ||
      saved.source !== this.body() ||
      area.value !== textareaText(saved.source)
    ) {
      this.blockNotice.set('La nota cambió. Vuelve a seleccionar el punto de inserción.');
      return;
    }
    const tableRow =
      !part.block &&
      part.markdown.includes('|') &&
      this.parser.isTableRow(saved.source, area.value.slice(0, saved.range.start).split('\n').length - 1);
    const edit = insertMarkdown(saved.source, saved.range, part, tableRow),
      text = textareaText(edit.source);
    const replacement = text.slice(saved.range.start, text.length - (area.value.length - saved.range.end));
    area.setRangeText(replacement, saved.range.start, saved.range.end, 'end');
    this.change('body', edit.source);
    area.focus({ preventScroll: true });
    area.setSelectionRange(edit.start, edit.end);
  }
  protected async saveAndClose() {
    const note = this.note();
    if (!note || this.closingAfterSave()) return;
    const editNumber = this.editNumber,
      vaultId = this.sync.snapshot().vaultId;
    const hadEdits = this.dirty() || !!this.saving;
    this.closingAfterSave.set(true);
    const finish = this.progress.begin('Guardando nota…');
    this.saveNotice.set('');
    try {
      if (!(await this.flush())) return;
      const retry = !hadEdits ? await this.sync.confirmDestination() : null;
      if ((retry && !retry.ok) || !this.sync.destinationConfirmed()) {
        this.saveNotice.set(
          `No se confirmó el guardado en el destino. ${this.sync.label()}. Puedes reintentar sin salir.`,
        );
        return;
      }
      if (this.lifetime.destroyed || this.note()?.id !== note.id || this.sync.snapshot().vaultId !== vaultId)
        return;
      if (this.dirty() || this.editNumber !== editNumber) {
        this.saveNotice.set('Hay cambios posteriores al guardado. Vuelve a guardar para salir.');
        return;
      }
      await this.router.navigate(['/boveda'], {
        queryParams: { carpeta: parentOf(this.note()!.path) },
        info: { savedNoteId: note.id },
      });
    } catch {
      this.saveNotice.set(
        'No se pudo completar la acción. Revisa el estado de sincronización antes de salir.',
      );
    } finally {
      this.closingAfterSave.set(false);
      finish();
    }
  }
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.saving) {
      if (!(await this.saving)) return false;
      return this.flush();
    }
    const original = this.original;
    if (!this.dirty() || !original) return true;
    const body = this.body(),
      titleInput = this.title(),
      tags = this.tags();
    if (!titleInput.trim()) {
      this.message.set('El título no puede estar vacío.');
      return false;
    }
    const title = titleInput === original.title ? original.title : titleInput.trim();
    const savedTags =
      tags === original.tags.join(', ')
        ? original.tags
        : [
            ...new Set(
              tags
                .split(/[,\s]+/)
                .map((tag) => tag.replace(/^#/, ''))
                .filter(Boolean),
            ),
          ];
    const current = this.sync.snapshot(),
      revision = this.revision;
    const persisted = {
      ...original,
      title,
      markdown: body,
      tags: savedTags,
      aliases:
        title !== original.title ? [...new Set([...original.aliases, original.title])] : original.aliases,
      updatedAt: now(),
    };
    this.writing.set(true);
    this.saving = (async () => {
      const result = await this.sync.save(
        { ...current, notes: current.notes.map((item) => (item.id === original.id ? persisted : item)) },
        revision,
      );
      if (!result.ok) {
        const applied = this.sync.snapshot().notes.find((item) => item.id === original.id);
        if (
          result.error.code !== 'stale-revision' &&
          this.sync.snapshot().vaultId === current.vaultId &&
          this.sync.state().revision === revision + 1 &&
          applied &&
          JSON.stringify(applied) === JSON.stringify(persisted)
        ) {
          this.original = applied;
          this.revision = revision + 1;
        }
        this.message.set(
          result.error.code === 'stale-revision'
            ? 'La nota cambió. Revisa antes de reemplazar.'
            : 'No se pudo guardar; se conserva el borrador.',
        );
        return false;
      }
      this.original = this.sync.snapshot().notes.find((item) => item.id === original.id);
      this.revision = this.sync.state().revision;
      if (this.body() === body && this.title() === titleInput && this.tags() === tags) this.dirty.set(false);
      return true;
    })();
    try {
      return await this.saving;
    } finally {
      this.saving = undefined;
      this.writing.set(false);
    }
  }
  protected async rebase() {
    const before = this.note(),
      vault = this.sync.snapshot().vaultId,
      edits = this.editNumber;
    if (!before) return;
    return this.progress.run(
      'Revisando guardado…',
      async () => {
        const result = await this.sync.refresh(),
          current = this.note();
        if (this.lifetime.destroyed) return;
        if (
          !result.ok ||
          !current ||
          current.id !== before.id ||
          current.path !== before.path ||
          this.sync.snapshot().vaultId !== vault ||
          this.editNumber !== edits ||
          writeNote(current) !== writeNote(before)
        ) {
          this.message.set('No se pudo confirmar la misma versión. Se conserva el borrador.');
          return;
        }
        this.original = current;
        this.revision = this.sync.state().revision;
        await this.flush();
      },
      'note:rebase:' + before.id,
    );
  }
  protected async remove() {
    const note = this.note();
    if (!note || this.progress.isPending('note:delete:' + note.id)) return;
    return this.progress.run(
      'Eliminando nota…',
      async () => {
        clearTimeout(this.timer);
        if (this.saving && !(await this.saving)) return;
        const vault = this.sync.snapshot();
        if (!vault.notes.some((item) => item.id === note.id)) return;
        const result = await this.sync.save(removeNotes(vault, new Set([note.id])), this.revision);
        if (!result.ok) {
          this.message.set('No se pudo eliminar la nota. Revisa la versión guardada.');
          return;
        }
        this.dirty.set(false);
        await this.router.navigate(['/boveda'], { queryParams: { carpeta: parentOf(note.path) } });
        this.feedback.notify(`Nota eliminada: ${note.title}.`);
      },
      'note:delete:' + note.id,
    );
  }
  protected async setView(editorView: 'editor' | 'split' | 'preview') {
    return this.progress.run(
      'Cambiando vista del editor…',
      async () => {
        if (!(await this.flush())) return;
        const current = this.sync.snapshot(),
          revision = this.revision,
          id = this.original?.id;
        if (current.config.editorView === editorView) return;
        const result = await this.sync.save(
          { ...current, config: { ...current.config, editorView } },
          revision,
        );
        if (result.ok && this.original?.id === id && this.sync.state().revision === revision + 1)
          this.revision = revision + 1;
        else if (!result.ok)
          this.blockNotice.set('No se pudo cambiar la vista. Revisa el estado de la bóveda.');
      },
      'editor:view:' + this.note()?.id + ':' + editorView,
    );
  }
  protected applyTemplate(body: string) {
    void this.progress.run('Aplicando plantilla…', () => this.change('body', body));
  }
  protected async wiki(event: MouseEvent) {
    const anchor = (event.target as Element).closest('a');
    const href = anchor?.getAttribute('href');
    if (href && /^\.\.?\//.test(href)) {
      event.preventDefault();
      const note = this.note();
      if (note) {
        try {
          this.feedback.notify(
            'Adjunto de la bóveda: ' + attachmentPath(decodeURIComponent(href), note.path),
          );
        } catch {
          this.blockNotice.set('Ruta de adjunto no válida.');
        }
      }
      return;
    }
    if (!href?.startsWith('#wiki=')) return;
    event.preventDefault();
    return this.progress.run(
      'Abriendo enlace de la bóveda…',
      async () => {
        if (!(await this.flush())) return;
        const target = decodeURIComponent(href.slice(6)),
          result = this.parser.resolve(
            { target, label: null },
            this.note()?.path ?? null,
            this.sync.snapshot().notes,
          );
        this.choices.set([]);
        if (
          result.kind === 'missing' &&
          this.parsed().resources.some((entry) => entry.wikiTarget === target)
        ) {
          this.feedback.notify('Adjunto de la bóveda: ' + target);
          return;
        }
        if (result.kind === 'found') await this.open(result.id);
        else if (result.kind === 'ambiguous') this.choices.set(result.candidates);
        else if (result.kind === 'missing') {
          const path = wikiFilePath(
            target.includes('/') ? target : `Inbox/${target}`,
            this.note()?.path ?? null,
          );
          if (path) {
            const revision = this.sync.state().revision;
            this.feedback.ask(
              {
                title: 'Crear nota enlazada',
                detail: path,
                valid: () => !this.lifetime.destroyed && this.sync.state().revision === revision,
              },
              () =>
                void this.progress.run(
                  'Creando nota…',
                  async () => {
                    const id = await this.notes.create(
                      target.split('/').at(-1)!.replace(/\.md$/i, ''),
                      '',
                      'Inbox',
                      path,
                    );
                    if (id) await this.open(id);
                  },
                  'wiki:create:' + path,
                ),
            );
          }
        } else this.message.set('Destino de nota no válido.');
      },
      'note:wiki:' + this.note()?.id + ':' + href,
    );
  }
  protected async open(id: Id<'note'>) {
    if (await this.flush()) {
      this.choices.set([]);
      await this.router.navigate(['/notas', id]);
    }
  }
  protected name(id: string) {
    return (
      this.sync.snapshot().notes.find((note) => note.id === id)?.title ??
      this.sync.snapshot().pipeline.find((piece) => piece.id === id)?.title ??
      'Sin título'
    );
  }
  protected pathFor(id: Id<'note'>) {
    return this.sync.snapshot().notes.find((note) => note.id === id)?.path;
  }
  protected async follow(link: Backlink) {
    if (link.origin === 'note') await this.open(link.id);
    else if (await this.flush())
      await this.router.navigate(['/pipeline'], { queryParams: { pieza: link.id } });
  }
}
