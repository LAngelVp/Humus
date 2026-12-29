import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { parentOf } from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import {
  ContextRequest,
  ExplorerStore,
  folderColors,
  folderIcon,
  folderIcons,
  OrganizeMode,
} from './explorer-store';
import { inBranch, leafName } from './folder-tree';

@Component({
  selector: 'cv-organize-dialog',
  imports: [IconComponent, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './organize-dialog.html',
  styleUrl: './organize-dialog.css',
})
export class OrganizeDialog {
  protected readonly store = inject(ExplorerStore);
  private readonly injector = inject(Injector);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  protected readonly request = signal<ContextRequest | null>(null);
  protected readonly mode = signal<OrganizeMode>('menu');
  protected readonly name = signal('');
  protected readonly destination = signal('');
  protected readonly icon = signal('folder');
  protected readonly color = signal('#79C8CE');
  protected readonly colors = folderColors;
  protected readonly icons = folderIcons;
  protected readonly folderIcon = folderIcon;
  protected readonly path = computed(() => {
    const req = this.request();
    return req ? (this.store.pathOf(req.item) ?? '') : '';
  });
  protected readonly parent = parentOf;
  protected readonly heading = computed(
    () =>
      ({
        menu: 'Organizar',
        newFolder: 'Crear subcarpeta',
        rename: 'Cambiar nombre',
        move: 'Mover a carpeta',
        style: 'Identidad de carpeta',
        delete: this.request()?.item.kind === 'note' ? 'Eliminar nota' : 'Eliminar carpeta',
      })[this.mode()],
  );
  protected readonly destinations = computed(() =>
    this.store
      .paths()
      .filter((path) => this.request()?.item.kind !== 'folder' || !inBranch(path, this.path())),
  );
  private revision = 0;
  open(request: ContextRequest) {
    this.request.set(request);
    this.revision = this.store.revision();
    this.store.notice.set('');
    this.choose(request.mode ?? 'menu');
    const dialog = this.modal().nativeElement;
    if (!dialog.open) dialog.showModal();
  }
  protected choose(mode: OrganizeMode) {
    const path = this.path(),
      meta = this.store.tree().folders.get(path)?.meta;
    this.mode.set(mode);
    this.name.set(mode === 'rename' ? leafName(path) : '');
    this.destination.set(parentOf(path));
    this.icon.set(folderIcon(meta?.icon));
    this.color.set(meta?.color ?? '#79C8CE');
    afterNextRender(
      () => {
        const dialog = this.modal().nativeElement;
        if (dialog.open && this.mode() === mode) dialog.querySelector<HTMLElement>('[data-initial]')?.focus();
      },
      { injector: this.injector },
    );
  }
  protected close(event?: Event) {
    event?.preventDefault();
    if (this.store.busy()) return;
    const dialog = this.modal().nativeElement,
      trigger = this.request()?.trigger;
    if (dialog.open) dialog.close();
    this.request.set(null);
    afterNextRender(
      () => {
        (trigger?.isConnected ? trigger : document.getElementById('vault-search'))?.focus({
          preventScroll: true,
        });
      },
      { injector: this.injector },
    );
  }
  protected async pin() {
    const req = this.request();
    if (req && (await this.store.pin(req.item, this.revision))) this.close();
  }
  protected createNote() {
    const path = this.path();
    this.close();
    void this.store.newNote(path);
  }
  protected async confirm() {
    const req = this.request();
    if (!req) return;
    const path = this.path();
    let ok = false;
    switch (this.mode()) {
      case 'newFolder':
        ok = await this.store.addFolder(path, this.name(), this.revision);
        break;
      case 'rename':
        ok = await this.store.move(req.item, parentOf(path), this.name(), this.revision);
        break;
      case 'move':
        ok = await this.store.move(req.item, this.destination(), undefined, this.revision);
        break;
      case 'style':
        ok = await this.store.customize(path, { icon: this.icon(), color: this.color() }, this.revision);
        break;
      case 'delete':
        ok = await this.store.remove(req.item, this.revision);
        break;
    }
    if (ok) this.close();
  }
}
