import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HookItem, now, uid } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { PageHead } from '../../shared/ui/feature-page';
import { IconComponent } from '../../shared/ui/icon';
import { ClipboardService } from './clipboard.service';

@Component({
  imports: [PageHead, IconComponent, ReactiveFormsModule, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './resources.html',
  styles: `
    pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font: 14px/1.5 var(--font-mono);
    }
    .segmented {
      width: fit-content;
      flex-wrap: wrap;
    }
    .record-list li {
      flex-wrap: wrap;
    }
    .resource-text {
      min-width: 0;
      flex: 1 1 16rem;
      overflow-wrap: anywhere;
    }
    .resource-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }
  `,
})
export class Resources {
  private readonly actions = inject(ActionProgress);
  private readonly sync = inject(VaultSyncService);
  private readonly clipboard = inject(ClipboardService);
  protected readonly categories = [
    { key: 'hook', name: 'Hooks' },
    { key: 'cta', name: 'CTAs' },
    { key: 'thumbnail', name: 'Miniaturas' },
    { key: 'hashtag', name: 'Hashtags' },
  ] as const;
  protected readonly category = signal<HookItem['category']>('hook');
  protected readonly items = computed(() =>
    this.sync.snapshot().hooks.filter((item) => item.category === this.category()),
  );
  private readonly feedback = inject(ActionFeedback);
  protected readonly editing = signal<{ item: HookItem; revision: number } | null>(null);
  protected readonly name = new FormControl('', { nonNullable: true });
  protected readonly text = new FormControl('', { nonNullable: true });
  protected readonly targetCategory = signal<HookItem['category']>('hook');
  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('title');
  protected reset() {
    this.editing.set(null);
    this.name.reset();
    this.text.reset();
  }
  protected filter(category: HookItem['category']) {
    if (this.editing()) this.reset();
    this.category.set(category);
  }
  protected begin(item: HookItem) {
    void this.actions.run('Editando recurso…', () => this.openEditor(item));
  }
  private openEditor(item: HookItem) {
    this.editing.set({ item, revision: this.sync.state().revision });
    this.name.setValue(item.title);
    this.text.setValue(item.content);
    this.targetCategory.set(item.category);
    this.nameInput().nativeElement.focus();
  }
  protected choose(value: string) {
    const option = this.categories.find((entry) => entry.key === value);
    if (option) this.targetCategory.set(option.key);
  }
  protected async save() {
    const title = this.name.value.trim(),
      content = this.text.value,
      edit = this.editing();
    if (!title || !content.trim()) return;
    return this.actions.run(
      edit ? 'Guardando recurso…' : 'Creando recurso…',
      async () => {
        const time = now(),
          changes = {
            title,
            content,
            updatedAt: time,
            category: edit ? this.targetCategory() : this.category(),
          };
        const vault = this.sync.snapshot();
        const result = edit
          ? await this.sync.save(
              {
                ...vault,
                hooks: vault.hooks.map((item) => (item.id === edit.item.id ? { ...item, ...changes } : item)),
              },
              edit.revision,
            )
          : await this.sync.edit((current) => ({
              ...current,
              hooks: [...current.hooks, { ...changes, id: uid<'resource'>(), createdAt: time }],
            }));
        if (result.ok) {
          this.category.set(changes.category);
          this.reset();
        }
        this.feedback.notify(
          result.ok
            ? edit
              ? 'Recurso actualizado.'
              : 'Recurso creado.'
            : 'No guardado. Revisa la versión del recurso.',
        );
      },
      'resource:save:' + (edit?.item.id ?? 'new'),
    );
  }
  protected async remove(item: HookItem) {
    const key = 'resource:delete:' + item.id;
    if (this.actions.isPending(key)) return;
    const result = await this.actions.run(
      'Eliminando recurso…',
      () =>
        this.sync.edit((vault) => ({
          ...vault,
          hooks: vault.hooks.filter((record) => record.id !== item.id),
        })),
      key,
    );
    if (result.ok && this.editing()?.item.id === item.id) this.reset();
    this.feedback.notify(result.ok ? 'Recurso eliminado.' : 'No se pudo eliminar el recurso.');
  }
  protected async copy(item: HookItem, element: HTMLElement) {
    if (
      await this.actions.run(
        'Copiando recurso…',
        () => this.clipboard.copy(item.content),
        'resource:copy:' + item.id,
      )
    ) {
      this.feedback.notify('Copiado al portapapeles.');
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    this.feedback.notify('Portapapeles no disponible. Texto seleccionado para copia manual.');
  }
}
