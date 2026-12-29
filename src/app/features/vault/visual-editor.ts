import {
  afterRenderEffect,
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  computed,
  createComponent,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { baseKeymap, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Node as ModelNode, Slice } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { Command, EditorState, Selection, TextSelection } from 'prosemirror-state';
import { EditorView, NodeView } from 'prosemirror-view';
import { Id } from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { textareaEdit, textareaText } from './markdown-insertion';
import { MarkdownPreview } from './markdown-preview';
import { VisualMarkdown, visualSchema } from './visual-markdown';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { imageHref } from '../../core/models/vault-image';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';

@Component({
  selector: 'cv-visual-block',
  imports: [IconComponent, MarkdownPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<button
      type="button"
      class="visual-block-edit"
      title="Editar fuente del bloque"
      (click)="edit.emit()"
    >
      <cv-icon name="code" [size]="15" />Editar bloque
    </button>
    @if (html()) {
      <article [cvMarkdownPreview]="html()" (click)="$event.preventDefault()"></article>
    } @else {
      <pre>{{ source() }}</pre>
    }`,
})
class VisualBlock {
  readonly source = input.required<string>();
  readonly html = input.required<string>();
  readonly edit = output<void>();
}
const formats = [
  ['strong', 'bold', 'Negrita'],
  ['em', 'italic', 'Cursiva'],
  ['code', 'code', 'Código en línea'],
  ['bullet_list', 'list', 'Lista con viñetas'],
  ['ordered_list', 'ordered', 'Lista numerada'],
  ['blockquote', 'quote', 'Cita'],
  ['undo', 'undo', 'Deshacer'],
  ['redo', 'redo', 'Rehacer'],
] as const;
type Format = (typeof formats)[number][0];
function ancestor(state: EditorState, type: string) {
  const pos = state.selection.$from;
  for (let depth = pos.depth; depth > 0; depth--) if (pos.node(depth).type.name === type) return depth;
  return 0;
}
function formatCommand(format: Format, state: EditorState): Command {
  if (format === 'undo') return undo;
  if (format === 'redo') return redo;
  if (format === 'strong' || format === 'em' || format === 'code')
    return toggleMark(visualSchema.marks[format]);
  if (format === 'blockquote')
    return ancestor(state, 'blockquote') ? lift : wrapIn(visualSchema.nodes['blockquote']);
  const other = format === 'bullet_list' ? 'ordered_list' : 'bullet_list',
    depth = ancestor(state, other);
  if (ancestor(state, format)) return liftListItem(visualSchema.nodes['list_item']);
  if (depth)
    return (current, dispatch) => {
      const pos = current.selection.$from;
      dispatch?.(
        current.tr.setNodeMarkup(pos.before(depth), visualSchema.nodes[format], {
          tight: pos.node(depth).attrs['tight'],
        }),
      );
      return true;
    };
  return wrapInList(visualSchema.nodes[format], { tight: true });
}
export interface VisualEdit {
  owner: Id<'note'>;
  before: string;
  markdown: string;
}

@Component({
  selector: 'cv-visual-editor',
  imports: [IconComponent, ConfirmAction],
  templateUrl: './visual-editor.html',
  styleUrl: './visual-editor.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VisualEditor {
  private readonly feedback = inject(ActionFeedback);
  private readonly actions = inject(ActionProgress);
  readonly path = input.required<string>();
  private readonly sync = inject(VaultSyncService);
  protected readonly imageError = signal('');
  protected async insertImage(file?: File, at?: number) {
    const view = this.view;
    if (!view || !file) return;
    const state = view.state,
      path = this.path(),
      owner = this.owner();
    this.imageError.set('');
    this.feedback.ask(
      {
        title: 'Insertar imagen',
        detail: `${file.name} → ${path}`,
        valid: () =>
          !view.isDestroyed && view.state.doc === state.doc && this.owner() === owner && this.path() === path,
      },
      () =>
        void this.actions.run(
          'Insertando imagen…',
          async () => {
            try {
              const img = await this.sync.stageImage(file);
              if (
                view.isDestroyed ||
                view.state.doc !== state.doc ||
                this.path() !== path ||
                this.owner() !== owner
              )
                throw Error('La nota cambió. Repite la inserción.');
              const node = visualSchema.node('source_block', {
                source: `![${img.label}](${imageHref(img.path, path)})`,
              });
              const tr = view.state.tr;
              if (at === undefined) tr.setSelection(state.selection);
              else tr.setSelection(Selection.near(tr.doc.resolve(at)));
              view.dispatch(tr.replaceSelectionWith(node).scrollIntoView());
              view.focus();
            } catch (error) {
              this.imageError.set(error instanceof Error ? error.message : 'No se pudo guardar la imagen.');
            }
          },
          `visual:image:${owner}:${at ?? state.selection.from}:${file.name}:${file.size}`,
        ),
    );
  }
  readonly source = input.required<string>();
  readonly owner = input.required<Id<'note'>>();
  readonly changed = output<VisualEdit>();
  private readonly parser = inject(MarkdownParserService);
  private readonly app = inject(ApplicationRef);
  private readonly environment = inject(EnvironmentInjector);
  private readonly injector = inject(Injector);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('blockDialog');
  private view?: EditorView;
  private value = '';
  private identity?: Id<'note'>;
  private readonly state = signal<EditorState | null>(null);
  protected readonly formats = formats;
  protected readonly levels = [0, 1, 2, 3, 4, 5, 6];
  protected readonly level = computed(() => {
    const node = this.state()?.selection.$from.parent;
    return node?.type.name === 'heading' ? Number(node.attrs['level']) : 0;
  });
  protected readonly draft = signal('');
  protected readonly blockError = signal('');
  private prepared?: {
    view: EditorView;
    position: () => number | undefined;
    node: ModelNode;
    trigger: HTMLElement | null;
  };
  constructor() {
    afterRenderEffect(() => {
      const source = this.source(),
        owner = this.owner(),
        host = this.host().nativeElement;
      untracked(() => {
        if (!this.view || owner !== this.identity || source !== this.value) this.mount(host, source, owner);
      });
    });
    inject(DestroyRef).onDestroy(() => this.view?.destroy());
  }
  private mount(host: HTMLElement, source: string, owner: Id<'note'>) {
    const first = !this.view;
    this.view?.destroy();
    if (this.prepared) this.blockError.set('La nota cambió. Cierra y vuelve a abrir el bloque.');
    this.value = source;
    this.identity = owner;
    const model = new VisualMarkdown(source, this.parser, host.ownerDocument),
      items = visualSchema.nodes['list_item'];
    const state = EditorState.create({
      doc: model.doc,
      selection: Selection.findFrom(model.doc.resolve(0), 1, true) ?? undefined,
      plugins: [
        history(),
        keymap({
          'Mod-b': toggleMark(visualSchema.marks['strong']),
          'Mod-i': toggleMark(visualSchema.marks['em']),
          'Mod-z': undo,
          'Mod-Shift-z': redo,
          'Mod-y': redo,
          Enter: splitListItem(items),
          'Mod-]': sinkListItem(items),
          'Mod-[': liftListItem(items),
          'Shift-Enter': (state, dispatch) => {
            if (!state.selection.$from.parent.inlineContent) return false;
            dispatch?.(state.tr.replaceSelectionWith(visualSchema.node('hard_break')).scrollIntoView());
            return true;
          },
        }),
        keymap(baseKeymap),
      ],
    });
    const view = new EditorView(host, {
      state,
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Escritura visual de la nota',
        class: 'prose visual-page',
        spellcheck: 'true',
      },
      nodeViews: { source_block: (node, editor, position) => this.blockView(node, editor, position) },
      handleDOMEvents: {
        click: (_view, event) => {
          if ((event.target as Element).closest('a')) event.preventDefault();
          return false;
        },
        drop: (editor, event) => {
          const file = event.dataTransfer?.files[0];
          if (file) {
            event.preventDefault();
            void this.insertImage(file, editor.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
            return true;
          }
          if (editor.dragging) return false;
          event.preventDefault();
          return true;
        },
      },
      handlePaste: (editor, event) => {
        const file = event.clipboardData?.files[0];
        if (file) {
          void this.insertImage(file);
          return true;
        }
        const value = event.clipboardData?.getData('text/plain');
        if (!value) return true;
        const lines = textareaText(value).split('\n');
        const transaction =
          lines.length === 1
            ? editor.state.tr.insertText(value)
            : editor.state.tr.replaceSelection(
                Slice.maxOpen(
                  Fragment.fromArray(
                    lines.map((line) =>
                      visualSchema.node('paragraph', null, line ? visualSchema.text(line) : undefined),
                    ),
                  ),
                ),
              );
        editor.dispatch(transaction.scrollIntoView());
        return true;
      },
      dispatchTransaction: (transaction) => {
        const next = view.state.apply(transaction);
        view.updateState(next);
        this.state.set(next);
        if (!transaction.docChanged) return;
        const before = this.value,
          markdown = model.write(next.doc);
        this.value = markdown;
        if (markdown !== before) this.changed.emit({ owner, before, markdown });
      },
    });
    this.view = view;
    this.state.set(state);
    if (first) view.focus();
  }
  private blockView(initial: ModelNode, view: EditorView, position: () => number | undefined): NodeView {
    const dom = view.dom.ownerDocument.createElement('div');
    dom.className = 'visual-source-block';
    dom.contentEditable = 'false';
    const component = createComponent(VisualBlock, {
      hostElement: dom,
      environmentInjector: this.environment,
      elementInjector: this.injector,
    });
    let current = initial;
    const bind = (node: ModelNode) => {
      current = node;
      component.setInput('source', node.attrs['source']);
      component.setInput(
        'html',
        node.attrs['preview'] ?? this.parser.parse(node.attrs['source'], { inspect: true }).html,
      );
    };
    bind(initial);
    this.app.attachView(component.hostView);
    component.changeDetectorRef.detectChanges();
    const listener = component.instance.edit.subscribe(() => {
      void this.actions.run('Editando bloque…', () => {
        this.prepared = { view, position, node: current, trigger: dom.querySelector('button') };
        this.blockError.set('');
        this.draft.set(current.attrs['source']);
        this.modal().nativeElement.showModal();
      });
    });
    return {
      dom,
      stopEvent: (event) => (event.target as Element)?.closest?.('button,a') != null,
      ignoreMutation: () => true,
      update: (node) => {
        if (node.type !== initial.type) return false;
        bind(node);
        return true;
      },
      destroy: () => {
        listener.unsubscribe();
        this.app.detachView(component.hostView);
        component.destroy();
      },
    };
  }
  protected active(format: Format) {
    const state = this.state();
    if (!state || format === 'undo' || format === 'redo') return false;
    const mark = visualSchema.marks[format];
    if (!mark) return !!ancestor(state, format);
    const { from, to, $from, empty } = state.selection;
    return empty
      ? !!mark.isInSet(state.storedMarks ?? $from.marks())
      : state.doc.rangeHasMark(from, to, mark);
  }
  protected enabled(format: Format) {
    const state = this.state();
    return !!state && formatCommand(format, state)(state);
  }
  protected run(format: Format) {
    const view = this.view;
    if (view) {
      formatCommand(format, view.state)(view.state, view.dispatch, view);
      view.focus();
    }
  }
  protected heading(value: string) {
    const view = this.view,
      level = Number(value);
    if (!view || !this.levels.includes(level)) return;
    setBlockType(visualSchema.nodes[level ? 'heading' : 'paragraph'], level ? { level } : undefined)(
      view.state,
      view.dispatch,
      view,
    );
    view.focus();
  }
  protected append() {
    const view = this.view;
    if (!view) return;
    const tr = view.state.tr,
      last = tr.doc.lastChild;
    if (last?.type.name !== 'paragraph' || last.content.size)
      tr.insert(tr.doc.content.size, visualSchema.node('paragraph'));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size - 1)).scrollIntoView());
    view.focus();
  }
  protected close(event?: Event) {
    event?.preventDefault();
    const trigger = this.prepared?.trigger;
    this.prepared = undefined;
    this.modal().nativeElement.close();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else this.view?.focus();
  }
  protected apply() {
    const saved = this.prepared,
      view = this.view;
    if (!saved || !view) return;
    const pos = saved.view === view ? saved.position() : undefined;
    if (pos === undefined || view.state.doc.nodeAt(pos) !== saved.node) {
      this.blockError.set('La nota cambió. Cierra y vuelve a abrir el bloque.');
      return;
    }
    const raw = textareaEdit(saved.node.attrs['source'], textareaText(this.draft()));
    this.close();
    if (raw === saved.node.attrs['source']) return;
    void this.actions.run(raw ? 'Guardando bloque…' : 'Eliminando bloque…', () => {
      const tr = view.state.tr;
      if (raw) tr.setNodeMarkup(pos, undefined, { source: raw });
      else tr.delete(pos, pos + saved.node.nodeSize);
      view.dispatch(tr);
      view.focus();
    });
  }
}
