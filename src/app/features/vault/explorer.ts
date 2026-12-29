import { CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { BreakpointObserver } from '@angular/cdk/layout';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Id, stageNames } from '../../core/models/vault';
import { duration, parentOf } from '../../core/services/markdown-parser.service';
import { templates } from '../../core/services/notes.service';
import { PageHead } from '../../shared/ui/feature-page';
import { IconComponent } from '../../shared/ui/icon';
import { ExplorerItem } from './folder-operations';
import { ExplorerStore, folderIcon, OrganizeMode } from './explorer-store';
import { ExplorerTree } from './explorer-tree';
import { OrganizeDialog } from './organize-dialog';
import { noteCount } from './folder-tree';
import { ExplorerActions } from './explorer-actions';
import { NoteInspector } from './note-inspector';
import { ConfirmAction } from '../../shared/directives/confirm-action';

@Component({
  imports: [
    PageHead,
    ConfirmAction,
    RouterLink,
    IconComponent,
    ExplorerTree,
    ExplorerActions,
    NoteInspector,
    OrganizeDialog,
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
  ],
  providers: [ExplorerStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './explorer.html',
  styleUrl: './explorer.css',
})
export class Explorer {
  protected readonly store = inject(ExplorerStore);
  protected readonly dialog = viewChild.required(OrganizeDialog);
  protected readonly noteCount = noteCount;
  protected readonly narrow = toSignal(inject(BreakpointObserver).observe('(max-width:720px)'), {
    requireSync: true,
  });
  protected readonly mobileTree = signal(false);
  protected readonly treeVisible = computed(
    () => !this.narrow().matches || this.mobileTree() || this.store.filtering(),
  );
  protected readonly icon = folderIcon;
  protected readonly time = duration;
  protected readonly parent = parentOf;
  protected readonly stages = stageNames;
  protected readonly templates = templates;
  private readonly date = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });
  protected readonly noDrop = () => false;
  private readonly inspector = viewChild(NoteInspector);
  private readonly injector = inject(Injector);
  private returnTo?: HTMLElement;
  protected peek(id: Id<'note'>, trigger: HTMLElement) {
    this.returnTo = trigger;
    this.store.inspect(id);
    afterNextRender(() => this.inspector()?.focus(), { injector: this.injector });
  }
  protected dismiss() {
    this.store.inspectedId.set(null);
    const trigger = this.returnTo;
    afterNextRender(
      () => {
        (trigger?.isConnected ? trigger : document.getElementById('vault-search'))?.focus({
          preventScroll: true,
        });
      },
      { injector: this.injector },
    );
  }
  protected check(event: MouseEvent, id: Id<'note'>) {
    this.store.toggleNote(id, event.shiftKey);
    (event.currentTarget as HTMLInputElement).checked = this.store.selection().has(id);
  }
  protected cardClick(event: MouseEvent, id: Id<'note'>, trigger: HTMLElement) {
    if ((event.target as Element).closest('button,a,input,label,.grip')) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      event.preventDefault();
      this.store.toggleNote(id, event.shiftKey);
    } else this.peek(id, trigger);
  }
  protected modified(instant: string) {
    return this.date.format(Date.parse(instant));
  }
  protected organize(event: Event, item: ExplorerItem, mode: OrganizeMode = 'menu') {
    event.preventDefault();
    const node = event.currentTarget;
    if (!(node instanceof HTMLElement)) return;
    const trigger = node.matches('button,[tabindex]')
      ? node
      : (node.querySelector<HTMLElement>('h3 a') ?? node);
    this.dialog().open({ item, mode, trigger });
  }
  protected order(value: string) {
    if (value === 'modified' || value === 'title' || value === 'spoken')
      void this.store.preference({ explorerSort: value });
  }
}
