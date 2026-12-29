import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MarkdownPath, Note } from '../../core/models/vault';
import {
  calloutLabels,
  CalloutType,
  MarkdownParserService,
} from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { MarkdownPreview } from './markdown-preview';
import {
  Alignment,
  attachmentSnippet,
  BlockTool,
  codeSnippet,
  diagramTemplates,
  DiagramType,
  MarkdownSnippet,
  noteTarget,
  OutlineKind,
  outlineSnippet,
  outlineTemplates,
  shortcutFor,
  tableSnippet,
  textBlock,
  wikiSnippet,
} from './markdown-insertion';

type Builder = Exclude<BlockTool, 'quote' | 'task'>;
const labels: Record<BlockTool, string> = {
  table: 'Tabla',
  diagram: 'Diagrama',
  callout: 'Llamada',
  task: 'Tarea',
  quote: 'Cita',
  code: 'Código',
  wiki: 'Wikilink',
  attachment: 'Adjunto',
  outline: 'Estructura',
};
const numbers = (length: number) => Array.from({ length }, (_, index) => index + 1);
const columns = () => numbers(6).map((index) => ({ header: `Columna ${index}`, align: 'left' as Alignment }));

@Component({
  selector: 'cv-markdown-tools',
  imports: [IconComponent, MarkdownPreview],
  templateUrl: './markdown-tools.html',
  styleUrl: './markdown-tools.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarkdownTools {
  readonly notes = input.required<readonly Note[]>();
  readonly path = input.required<MarkdownPath>();
  readonly requested = output<BlockTool>();
  readonly inserted = output<MarkdownSnippet>();
  readonly cancelled = output<void>();
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('builder');
  private readonly parser = inject(MarkdownParserService);
  private readonly injector = inject(Injector);
  protected readonly labels = labels;
  protected readonly tools = Object.keys(labels) as BlockTool[];
  protected readonly shortcutFor = shortcutFor;
  protected readonly outlines = Object.entries(outlineTemplates);
  protected readonly outline = signal<OutlineKind>('scene');
  protected readonly active = signal<Builder | null>(null);
  protected readonly rows = signal(2);
  protected readonly cols = signal(3);
  protected readonly rowSizes = numbers(8);
  protected readonly colSizes = numbers(6);
  protected readonly columns = signal(columns());
  protected readonly visibleColumns = computed(() => this.columns().slice(0, this.cols()));
  protected readonly examples = diagramTemplates;
  protected readonly kinds = Object.keys(diagramTemplates) as DiagramType[];
  protected readonly diagram = signal<DiagramType>('flow');
  protected readonly diagramDrafts = signal<Partial<Record<DiagramType, string>>>({});
  protected readonly diagramSource = computed(
    () => this.diagramDrafts()[this.diagram()] ?? diagramTemplates[this.diagram()].source,
  );
  protected readonly callouts = Object.keys(calloutLabels) as CalloutType[];
  protected readonly calloutLabels = calloutLabels;
  protected readonly callout = signal<CalloutType>('NOTE');
  protected readonly language = signal('text');
  protected readonly content = signal('');
  protected readonly target = signal('');
  protected readonly caption = signal('');
  protected readonly options = computed(() =>
    this.notes()
      .map((note) => ({ id: note.id, label: note.title, target: noteTarget(this.path(), note.path) }))
      .sort((left, right) => left.target.localeCompare(right.target, 'es')),
  );
  protected readonly draft = computed<{ value: MarkdownSnippet | null; error: string }>(() => {
    let value: MarkdownSnippet | null = null;
    try {
      switch (this.active()) {
        case 'table': {
          const fields = this.visibleColumns();
          value = tableSnippet(
            this.rows(),
            fields.map((field) => field.header),
            fields.map((field) => field.align),
          );
          break;
        }
        case 'diagram':
          if (this.diagramSource().trim()) value = codeSnippet('mermaid', this.diagramSource());
          break;
        case 'callout':
          value = textBlock('callout', this.content(), this.callout());
          break;
        case 'outline':
          value = outlineSnippet(this.outline(), this.content());
          break;
        case 'code':
          value = codeSnippet(this.language(), this.content());
          break;
        case 'wiki':
          if (this.target().trim()) value = wikiSnippet(this.target(), this.caption(), this.path());
          break;
        case 'attachment':
          if (this.target().trim()) value = attachmentSnippet(this.target(), this.caption(), this.path());
          break;
      }
      return { value, error: '' };
    } catch (error) {
      return { value: null, error: error instanceof Error ? error.message : 'El bloque no es válido.' };
    }
  });
  protected readonly preview = computed(() => {
    const draft = this.draft().value;
    return draft ? this.parser.parse(draft.markdown).html : '';
  });

  open(tool: Builder, selection: string): void {
    this.rows.set(2);
    this.cols.set(3);
    this.columns.set(columns());
    this.callout.set('NOTE');
    this.outline.set('scene');
    this.content.set(selection);
    this.language.set('text');
    this.target.set('');
    this.caption.set(/[\r\n]/.test(selection) ? '' : selection);
    this.diagram.set('flow');
    this.diagramDrafts.set({});
    this.active.set(tool);
    const dialog = this.modal().nativeElement;
    dialog.showModal();
    afterNextRender(
      () => {
        if (dialog.open)
          dialog.querySelector<HTMLElement>('[data-initial], [role="radio"][aria-checked="true"]')?.focus();
      },
      { injector: this.injector },
    );
  }
  protected size(rows: number, cols: number) {
    this.rows.set(rows);
    this.cols.set(cols);
  }
  protected gridKey(event: KeyboardEvent) {
    let rows = this.rows(),
      cols = this.cols();
    switch (event.key) {
      case 'ArrowLeft':
        cols--;
        break;
      case 'ArrowRight':
        cols++;
        break;
      case 'ArrowUp':
        rows--;
        break;
      case 'ArrowDown':
        rows++;
        break;
      case 'Home':
        rows = cols = 1;
        break;
      case 'End':
        rows = 8;
        cols = 6;
        break;
      default:
        return;
    }
    event.preventDefault();
    rows = Math.max(1, Math.min(8, rows));
    cols = Math.max(1, Math.min(6, cols));
    this.size(rows, cols);
    this.modal().nativeElement.querySelector<HTMLElement>(`[data-size="${rows}x${cols}"]`)?.focus();
  }
  protected header(index: number, value: string) {
    this.columns.update((fields) =>
      fields.map((field, position) => (index === position ? { ...field, header: value } : field)),
    );
  }
  protected align(index: number, value: string) {
    if (value === 'left' || value === 'center' || value === 'right')
      this.columns.update((fields) =>
        fields.map((field, position) => (index === position ? { ...field, align: value } : field)),
      );
  }
  protected template(value: string) {
    const kind = this.kinds.find((kind) => kind === value);
    if (kind) this.diagram.set(kind);
  }
  protected setOutline(value: string) {
    if (Object.hasOwn(outlineTemplates, value)) this.outline.set(value as OutlineKind);
  }
  protected setDiagram(value: string) {
    this.diagramDrafts.update((drafts) => ({ ...drafts, [this.diagram()]: value }));
  }
  protected setCallout(value: string) {
    const kind = this.callouts.find((kind) => kind === value);
    if (kind) this.callout.set(kind);
  }
  protected cancel(event?: Event) {
    event?.preventDefault();
    this.modal().nativeElement.close();
    this.active.set(null);
    this.cancelled.emit();
  }
  protected confirm() {
    const draft = this.draft().value;
    if (!draft) return;
    this.modal().nativeElement.close();
    this.active.set(null);
    this.inserted.emit(draft);
  }
}
