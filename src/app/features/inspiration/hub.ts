import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Id, InspirationLink, Platform } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { PageHead } from '../../shared/ui/feature-page';
import { classify, CurationService, platforms } from './curation';
import { LinkCard } from './link-card';

@Component({
  imports: [PageHead, LinkCard, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hub.html',
  styles: `
    .link-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(245px, 100%), 1fr));
      gap: 14px;
    }
    .link-carousel {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: min(340px, 88%);
      gap: 14px;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      padding-bottom: 8px;
    }
    .link-carousel cv-link-card {
      scroll-snap-align: start;
    }
    .selection {
      margin: 22px 0;
      padding: 16px 0;
      border-block: 1px solid var(--line);
    }
    .collections {
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
    }
    .collections label {
      min-height: 44px;
      display: inline-flex;
      gap: 6px;
      align-items: center;
    }
  `,
})
export class Hub {
  private readonly actions = inject(ActionProgress);
  protected readonly sync = inject(VaultSyncService);
  protected readonly service = inject(CurationService);
  private readonly route = inject(ActivatedRoute);
  protected readonly raw = signal('');
  protected readonly detected = computed(() => classify(this.raw()));
  protected readonly platform = signal('');
  protected readonly collection = signal('');
  protected readonly favorites = signal(false);
  private readonly feedback = inject(ActionFeedback);
  protected readonly names = platforms;
  protected readonly platforms = Object.keys(platforms) as Platform[];
  protected readonly selectedId = signal<string | null>(this.route.snapshot.queryParamMap.get('enlace'));
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });
  constructor() {
    effect(() => {
      const id = this.params().get('enlace');
      if (id) this.selectedId.set(id);
    });
  }
  protected readonly selected = computed(() =>
    this.sync.snapshot().links.filter((item) => item.id === this.selectedId()),
  );
  protected readonly view = computed(() => this.sync.snapshot().config.inspirationView);
  protected readonly activeCollection = computed(() =>
    this.sync.snapshot().collections.find((group) => group.id === this.collection()),
  );
  protected readonly filtered = computed(() =>
    this.sync
      .snapshot()
      .links.filter(
        (item) =>
          (!this.platform() || item.platform === this.platform()) &&
          (!this.collection() || item.collectionIds.some((id) => id === this.collection())) &&
          (!this.favorites() || item.favorite),
      ),
  );
  protected async add() {
    const url = this.raw();
    if (!this.detected()) return;
    const result = await this.actions.run(
      'Guardando enlace…',
      () => this.service.add(url),
      'link:add:' + url,
    );
    if (!result) {
      this.feedback.notify('No se pudo guardar la URL.');
      return;
    }
    this.selectedId.set(result.id);
    this.raw.set('');
    this.feedback.notify(result.duplicate ? 'Ya existe. Ficha abierta.' : 'Enlace guardado.');
  }
  protected setView(inspirationView: 'bento' | 'carousel') {
    void this.actions.run(
      'Cambiando vista…',
      () => this.sync.edit((v) => ({ ...v, config: { ...v.config, inspirationView } })),
      'links:view:' + inspirationView,
    );
  }
  protected edit(item: InspirationLink) {
    void this.actions.run('Editando enlace…', () => this.selectedId.set(item.id));
  }
  protected favorite(item: InspirationLink) {
    void this.actions.run(
      'Actualizando favorito…',
      () => this.service.update(item.id, { favorite: !item.favorite }),
      'link:favorite:' + item.id + ':' + item.favorite,
    );
  }
  protected async createGroup(input: HTMLInputElement) {
    const name = input.value;
    if (!name.trim()) return;
    const result = await this.actions.run(
      'Creando colección…',
      () => this.service.collection(name),
      'collection:new:' + name.trim(),
    );
    if (result.ok && input.value === name) input.value = '';
  }
  protected membership(item: InspirationLink, id: Id<'collection'>) {
    void this.actions.run(
      'Actualizando colección…',
      () =>
        this.service.update(item.id, {
          collectionIds: item.collectionIds.includes(id)
            ? item.collectionIds.filter((key) => key !== id)
            : [...item.collectionIds, id],
        }),
      'link:membership:' + item.id + ':' + id + ':' + item.collectionIds.includes(id),
    );
  }
  protected async save(item: InspirationLink, title: string, adaptationNotes: string) {
    if (!title.trim()) return;
    const result = await this.actions.run(
      'Guardando ficha…',
      () => this.service.update(item.id, { title: title.trim(), adaptationNotes }),
      'link:save:' + item.id,
    );
    this.feedback.notify(result.ok ? 'Ficha guardada.' : 'No guardado.');
  }
  protected remove(item: InspirationLink) {
    this.feedback.ask(
      {
        title: 'Eliminar enlace',
        detail: `Se eliminará «${item.title}» y se desvinculará de sus piezas.`,
        danger: true,
        valid: () =>
          this.sync.snapshot().links.find((link) => link.id === item.id)?.updatedAt === item.updatedAt,
      },
      () => void this.removeLink(item),
    );
  }
  private async removeLink(item: InspirationLink) {
    const key = 'link:delete:' + item.id;
    if (this.actions.isPending(key)) return;
    const result = await this.actions.run('Eliminando enlace…', () => this.service.remove(item.id), key);
    if (result.ok && this.selectedId() === item.id) this.selectedId.set(null);
    this.feedback.notify(result.ok ? 'Enlace eliminado.' : 'No se pudo eliminar el enlace.');
  }
  protected async renameGroup(id: Id<'collection'>, name: string) {
    this.feedback.notify(
      (await this.actions.run(
        'Renombrando colección…',
        () => this.service.renameCollection(id, name),
        'collection:rename:' + id,
      ))
        ? 'Colección actualizada.'
        : 'No se pudo cambiar el nombre: revisa la colección y evita duplicados.',
    );
  }
  protected async removeGroup(id: Id<'collection'>) {
    const key = 'collection:delete:' + id;
    if (this.actions.isPending(key)) return;
    const result = await this.actions.run(
      'Eliminando colección…',
      () => this.service.removeCollection(id),
      key,
    );
    if (result.ok && this.collection() === id) this.collection.set('');
    this.feedback.notify(result.ok ? 'Colección eliminada.' : 'No se pudo eliminar la colección.');
  }
  protected step(container: HTMLElement, delta: number) {
    container.scrollBy({ left: delta * container.clientWidth * 0.8, behavior: 'instant' });
  }
}
