import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  output,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Id, stageNames } from '../../core/models/vault';
import {
  duration,
  MarkdownParserService,
  mediaNames,
  WikiResolution,
} from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { DiagramRenderer } from './diagram-renderer';
import { ExplorerStore } from './explorer-store';
import { ActionFeedback } from '../../core/state/action-feedback';
import { markdownNoteTarget } from './note-insights';
import { MarkdownPreview } from './markdown-preview';

@Component({
  selector: 'cv-note-inspector',
  imports: [DatePipe, RouterLink, IconComponent, MarkdownPreview],
  providers: [DiagramRenderer],
  templateUrl: './note-inspector.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NoteInspector {
  protected readonly store = inject(ExplorerStore);
  private readonly parser = inject(MarkdownParserService);
  private readonly injector = inject(Injector);
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  readonly dismissed = output();
  protected readonly stageNames = stageNames;
  protected readonly mediaNames = mediaNames;
  protected readonly time = duration;
  protected readonly details = computed(() => this.store.insights().get(this.store.inspected()!.note.id)!);
  private readonly feedback = inject(ActionFeedback);
  protected readonly statuses = {
    missing: 'Destino ausente',
    invalid: 'Ruta no válida',
    ambiguous: 'Destino ambiguo',
  } as const;
  focus() {
    const panel = this.panel().nativeElement;
    panel.scrollTop = 0;
    this.heading().nativeElement.focus({ preventScroll: true });
  }
  protected follow(id: Id<'note'>) {
    this.store.inspect(id);
    afterNextRender(() => this.focus(), { injector: this.injector });
  }
  private resolve(target: string) {
    const note = this.store.inspected()!.note,
      result = this.parser.resolve({ target, label: null }, note.path, this.store.snapshot().notes);
    if (result.kind === 'missing' && this.details().resources.some((entry) => entry.wikiTarget === target)) {
      this.feedback.notify('Adjunto de la bóveda: ' + target);
      return;
    }
    this.followResolved(result, target);
  }
  private followResolved(result: WikiResolution, target: string) {
    if (result.kind === 'found') this.follow(result.id);
    else this.feedback.notify(this.statuses[result.kind] + ': ' + target);
  }
  protected link(event: MouseEvent) {
    const anchor = (event.target as Element).closest('a');
    if (!anchor) return;
    event.preventDefault();
    const href = anchor.getAttribute('href') ?? '';
    if (href.startsWith('#wiki=')) {
      this.resolve(decodeURIComponent(href.slice(6)));
      return;
    }
    const target = markdownNoteTarget(href);
    if (target) {
      this.resolve(target);
      return;
    }
    this.feedback.notify('Referencia: ' + href);
  }
  protected close(event: Event) {
    event.stopPropagation();
    event.preventDefault();
    this.dismissed.emit();
  }
}
