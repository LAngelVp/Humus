import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { Id, Stage, stageNames, stages } from '../../core/models/vault';
import { MediaKind, mediaNames } from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { BatchAction } from './bulk-notes';
import { ExplorerStore } from './explorer-store';

const dialogNames = {
  delete: 'Eliminar notas',
  move: 'Mover notas',
  tags: 'Editar etiquetas',
  stage: 'Cambiar etapa editorial',
} as const;
type Mode = keyof typeof dialogNames;
@Component({
  selector: 'cv-explorer-actions',
  imports: [IconComponent, ConfirmAction],
  templateUrl: './explorer-actions.html',
  styleUrl: './organize-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExplorerActions {
  protected readonly store = inject(ExplorerStore);
  protected readonly dialogNames = dialogNames;
  protected readonly media = Object.entries(mediaNames) as [MediaKind, string][];
  protected readonly stages = stages;
  protected readonly stageNames = stageNames;
  protected readonly filters = signal(false);
  protected readonly request = signal<{
    mode: Mode;
    ids: Id<'note'>[];
    revision: number;
    trigger: HTMLElement;
  } | null>(null);
  protected readonly folder = signal('');
  protected readonly tags = signal('');
  protected readonly add = signal(true);
  protected readonly stage = signal<Stage | 'none'>('idea');
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private readonly all = viewChild.required<ElementRef<HTMLInputElement>>('all');
  private readonly injector = inject(Injector);
  protected setMedia(value: string) {
    if (value === '' || value === 'none' || Object.hasOwn(mediaNames, value))
      this.store.setFacet('media', value as MediaKind | 'none' | '');
  }
  protected setStage(value: string) {
    if (value === '' || value === 'none' || Object.hasOwn(stageNames, value))
      this.store.setFacet('stage', value as Stage | 'none' | '');
  }
  protected setHealth(value: string) {
    if (value === '' || value === 'orphan' || value === 'broken') this.store.setFacet('health', value);
  }
  protected selectStage(value: string) {
    if (value === 'none' || Object.hasOwn(stageNames, value)) this.stage.set(value as Stage | 'none');
  }
  protected open(mode: Mode, trigger: HTMLElement) {
    this.store.notice.set('');
    this.folder.set(this.store.current().path);
    this.tags.set('');
    this.add.set(true);
    this.stage.set('idea');
    this.request.set({ mode, ids: [...this.store.selection()], revision: this.store.revision(), trigger });
    const modal = this.modal().nativeElement;
    modal.showModal();
    afterNextRender(
      () => {
        if (modal.open) modal.querySelector<HTMLElement>('[data-initial]')?.focus();
      },
      { injector: this.injector },
    );
  }
  protected async pin(value: boolean) {
    if (await this.store.batch({ kind: 'pin', value }, [...this.store.selection()], this.store.revision()))
      this.all().nativeElement.focus({ preventScroll: true });
  }
  protected close(event?: Event) {
    event?.preventDefault();
    if (this.store.busy()) return;
    const trigger = this.request()?.trigger;
    this.modal().nativeElement.close();
    this.request.set(null);
    afterNextRender(
      () => {
        (trigger?.isConnected ? trigger : this.all().nativeElement).focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }
  protected async confirm() {
    const req = this.request();
    if (!req) return;
    const stage = this.stage();
    const action: BatchAction =
      req.mode === 'delete'
        ? { kind: 'delete' }
        : req.mode === 'move'
          ? { kind: 'move', folder: this.folder() }
          : req.mode === 'stage'
            ? { kind: 'stage', value: stage === 'none' ? null : stage }
            : { kind: 'tags', add: this.add(), values: this.tags().split(',') };
    if (await this.store.batch(action, req.ids, req.revision)) this.close();
  }
}
