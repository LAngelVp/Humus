import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  output,
  signal,
} from '@angular/core';
import { parentOf } from '../../core/services/markdown-parser.service';
import { IconComponent } from '../../shared/ui/icon';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ExplorerItem } from './folder-operations';
import { inBranch, noteCount } from './folder-tree';
import { ContextRequest, ExplorerStore, folderIcon, TreeLine } from './explorer-store';

@Component({
  selector: 'cv-explorer-tree',
  imports: [CdkDrag, CdkDragHandle, CdkDropList, CdkScrollable, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './explorer-tree.html',
  styleUrl: './explorer-tree.css',
})
export class ExplorerTree {
  private readonly feedback = inject(ActionFeedback);
  readonly context = output<ContextRequest>();
  protected readonly store = inject(ExplorerStore);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly icon = folderIcon;
  private readonly focus = signal('d:');
  protected readonly focusKey = computed(() =>
    this.store.lines().some((line) => line.key === this.focus()) ? this.focus() : this.store.lines()[0]?.key,
  );
  protected readonly noteCount = noteCount;
  protected readonly allow = (drag: CdkDrag<ExplorerItem>, list: CdkDropList<TreeLine>) => {
    const target = list.data;
    return (
      target.item.kind === 'folder' && (drag.data.kind === 'note' || !inBranch(target.path, drag.data.path))
    );
  };
  protected drop(event: CdkDragDrop<TreeLine, unknown, ExplorerItem>) {
    const data = event.item.data;
    if (event.container === event.previousContainer || event.container.data.item.kind !== 'folder') return;
    const destination = event.container.data.path,
      revision = this.store.revision();
    this.feedback.ask(
      {
        title: 'Mover a carpeta',
        detail: `${this.store.pathOf(data)} → ${destination || 'Bóveda'}`,
        valid: () => this.store.revision() === revision,
      },
      () => void this.store.move(data, destination, undefined, revision),
    );
  }
  protected select(line: TreeLine) {
    this.focus.set(line.key);
    if (line.item.kind === 'folder') this.store.select(line.path);
    else this.store.openNote(line.item.id);
  }
  protected menu(event: Event, line: TreeLine) {
    event.preventDefault();
    event.stopPropagation();
    this.context.emit({ item: line.item, trigger: event.currentTarget as HTMLElement });
  }
  protected remember(key: string) {
    this.focus.set(key);
  }
  protected key(event: KeyboardEvent, line: TreeLine) {
    if (event.target !== event.currentTarget) return;
    const lines = this.store.lines(),
      index = lines.indexOf(line);
    let key: string | undefined;
    switch (event.key) {
      case 'ArrowDown':
        key = lines[Math.min(index + 1, lines.length - 1)].key;
        break;
      case 'ArrowUp':
        key = lines[Math.max(index - 1, 0)].key;
        break;
      case 'Home':
        key = lines[0].key;
        break;
      case 'End':
        key = lines.at(-1)?.key;
        break;
      case 'ArrowRight':
        if (line.item.kind === 'folder') {
          if (!line.open) this.store.toggle(line.path);
          else if (lines[index + 1]?.level === line.level + 1) key = lines[index + 1].key;
        }
        break;
      case 'ArrowLeft':
        if (line.item.kind === 'folder' && line.open && !this.store.filtering()) this.store.toggle(line.path);
        else key = 'd:' + parentOf(line.path);
        break;
      case 'Enter':
      case ' ':
        this.select(line);
        break;
      case 'ContextMenu':
        this.menu(event, line);
        break;
      case 'F10':
        if (event.shiftKey) this.menu(event, line);
        else return;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (key !== undefined) {
      this.focus.set(key);
      const target = Array.from(this.element.nativeElement.querySelectorAll<HTMLElement>('[data-key]')).find(
        (el) => el.dataset['key'] === key,
      );
      target?.focus();
    }
  }
}
