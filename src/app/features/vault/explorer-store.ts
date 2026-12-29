import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FolderMeta, HubConfig, Id, pathKey, stages, VaultSnapshot } from '../../core/models/vault';
import { MarkdownParserService, parentOf, ParsedMarkdown } from '../../core/services/markdown-parser.service';
import { NotesService, templates } from '../../core/services/notes.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { applyBatch, BatchAction } from './bulk-notes';
import { indexInsights, matchesFacets, noFacets, NoteFacets } from './note-insights';
import {
  createFolder,
  ExplorerItem,
  pinNote,
  relocate,
  removeFolder,
  removeNotes,
  styleFolder,
} from './folder-operations';
import {
  buildTree,
  compareName,
  inBranch,
  joinPath,
  leafName,
  NoteRow,
  rowsIn,
  searchTree,
  sortNotes,
} from './folder-tree';

export const folderIcons = [
  ['folder', 'Carpeta'],
  ['video', 'Vídeo'],
  ['camera', 'Cámara'],
  ['lightbulb', 'Idea'],
  ['clapperboard', 'Rodaje'],
  ['archive', 'Archivo'],
  ['book-open', 'Libro'],
] as const;
export const folderColors = [
  ['#FF7483', 'Carmesí'],
  ['#79C8CE', 'Cian'],
  ['#E4B66E', 'Ámbar'],
  ['#BDA8F1', 'Violeta'],
  ['#8ED3AA', 'Menta'],
] as const;
export const folderIcon = (name?: string) => folderIcons.find(([key]) => key === name)?.[0] ?? 'folder';
export type OrganizeMode = 'menu' | 'newFolder' | 'rename' | 'move' | 'style' | 'delete';
export interface ContextRequest {
  item: ExplorerItem;
  trigger: HTMLElement;
  mode?: OrganizeMode;
}
export interface TreeLine {
  key: string;
  path: string;
  name: string;
  level: number;
  item: ExplorerItem;
  meta: FolderMeta;
  total: number;
  open: boolean;
}
interface BodySummary {
  body: string;
  excerpt: string;
  parsed: ParsedMarkdown;
}

@Injectable()
export class ExplorerStore {
  private readonly feedback = inject(ActionFeedback);
  private readonly actions = inject(ActionProgress);
  private readonly sync = inject(VaultSyncService);
  private readonly parser = inject(MarkdownParserService);
  private readonly notes = inject(NotesService);
  private readonly router = inject(Router);
  readonly snapshot = this.sync.snapshot;
  readonly revision = computed(() => this.sync.state().revision);
  readonly syncLabel = this.sync.label;
  readonly query = signal('');
  readonly tag = signal('');
  readonly facets = signal<NoteFacets>(noFacets);
  readonly notice = signal('');
  readonly busy = signal(false);
  private readonly selected = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('carpeta') ?? '');
  private readonly expanded = signal<ReadonlySet<string>>(new Set(['']));
  private cache = new Map<Id<'note'>, BodySummary>();
  private readonly noteList = computed(() => this.snapshot().notes);
  readonly bodies = computed(() => {
    const next = new Map<Id<'note'>, BodySummary>();
    for (const note of this.noteList()) {
      let cached = this.cache.get(note.id);
      if (!cached || cached.body !== note.markdown) {
        const parsed = this.parser.parse(note.markdown, { inspect: true }),
          excerpt = [...parsed.plainText].slice(0, 160).join('');
        cached = {
          body: note.markdown,
          parsed,
          excerpt: excerpt.length < parsed.plainText.length ? excerpt + '…' : excerpt,
        };
      }
      next.set(note.id, cached);
    }
    return (this.cache = next);
  });
  readonly insights = computed(() => {
    const bodies = this.bodies();
    return indexInsights(this.noteList(), (note) => bodies.get(note.id)!.parsed, this.parser);
  });
  readonly pins = computed(() => new Set(this.snapshot().pinnedNoteIds));
  readonly rows = computed<NoteRow[]>(() => {
    const vault = this.snapshot(),
      bodies = this.bodies();
    const linked = new Map<string, Set<(typeof stages)[number]>>();
    for (const piece of vault.pipeline)
      if (piece.noteId) {
        const set = linked.get(piece.noteId) ?? new Set();
        set.add(piece.stage);
        linked.set(piece.noteId, set);
      }
    return vault.notes.map((note) => {
      const cached = bodies.get(note.id)!;
      return {
        note,
        excerpt: cached.excerpt,
        seconds: cached.parsed.spokenSeconds,
        tags: [...new Set([...note.tags, ...cached.parsed.tags].map(pathKey))],
        stages: stages.filter((stage) => linked.get(note.id)?.has(stage)),
      };
    });
  });
  readonly rowById = computed(() => new Map(this.rows().map((row) => [row.note.id, row])));
  readonly inspectedId = signal<Id<'note'> | null>(null);
  readonly inspected = computed(() => {
    const id = this.inspectedId();
    return id ? this.rowById().get(id) : undefined;
  });
  readonly tree = computed(() => buildTree(this.snapshot(), this.rows()));
  readonly current = computed(() => this.tree().folders.get(this.selected()) ?? this.tree().root);
  readonly paths = computed(() => [...this.tree().folders.keys()].sort(compareName));
  readonly allTags = computed(() => [...new Set(this.rows().flatMap((row) => row.tags))].sort(compareName));
  readonly hasFacets = computed(() => Object.values(this.facets()).some(Boolean));
  readonly filtering = computed(() => !!(this.query().trim() || this.tag() || this.hasFacets()));
  readonly filteredTree = computed(() => {
    const filters = this.facets(),
      insights = this.insights(),
      pins = this.pins();
    return searchTree(this.tree().root, this.query(), this.tag(), {
      within: this.filtering() ? this.current().path : '',
      accept: this.hasFacets()
        ? (row) => matchesFacets(row, insights.get(row.note.id)!, pins, filters)
        : undefined,
    });
  });
  readonly view = computed(() => this.snapshot().config.explorerView ?? 'bento');
  readonly sort = computed(() => this.snapshot().config.explorerSort ?? 'modified');
  readonly contents = computed(() =>
    sortNotes(
      rowsIn(this.filteredTree()).filter((row) => inBranch(row.note.path, this.current().path)),
      this.sort(),
    ),
  );
  private readonly visible = computed(() => this.contents().map((row) => row.note.id));
  readonly selection = linkedSignal<readonly Id<'note'>[], ReadonlySet<Id<'note'>>>({
    source: this.visible,
    computation: (visible, previous) => new Set(visible.filter((id) => previous?.value.has(id))),
  });
  private anchor: Id<'note'> | null = null;
  toggleNote(id: Id<'note'>, range = false) {
    const ordered = this.visible(),
      index = ordered.indexOf(id);
    if (index < 0) return;
    const selected = new Set(this.selection()),
      start = this.anchor ? ordered.indexOf(this.anchor) : -1;
    if (range && start >= 0) {
      for (const key of ordered.slice(Math.min(start, index), Math.max(start, index) + 1)) selected.add(key);
    } else {
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      this.anchor = id;
    }
    this.selection.set(selected);
  }
  selectVisible() {
    this.selection.set(new Set(this.visible()));
    this.anchor = this.visible()[0] ?? null;
  }
  clearSelection() {
    this.selection.set(new Set());
    this.anchor = null;
  }
  async batch(action: BatchAction, ids: readonly Id<'note'>[], revision: number) {
    const label = {delete:'Eliminando notas…',move:'Moviendo notas…',pin:'Actualizando fijados…',tags:'Editando etiquetas…',stage:'Cambiando etapa editorial…'}[action.kind];
    const ok = await this.save(label, (v) => {
      const selected = this.selection();
      if (ids.length !== selected.size || ids.some((id) => !selected.has(id)))
        throw Error('La selección cambió. Revisa las notas visibles.');
      return applyBatch(v, ids, action, this.parser);
    }, revision);
    if (ok) this.clearSelection();
    return ok;
  }
  readonly pinnedFolders = computed(() =>
    [...this.tree().folders.values()]
      .filter((node) => node.meta.pinned)
      .sort((a, b) => compareName(a.path, b.path)),
  );
  readonly pinnedNotes = computed(() => {
    const ids = new Set(this.snapshot().pinnedNoteIds);
    return this.rows().filter((row) => ids.has(row.note.id));
  });
  readonly pinCount = computed(() => this.pinnedFolders().length + this.pinnedNotes().length);
  readonly crumbs = computed(() => {
    let path = '';
    return this.current()
      .path.split('/')
      .filter(Boolean)
      .map((name) => ({ name, path: (path = joinPath(path, name)) }));
  });
  readonly lines = computed(() => {
    const lines: TreeLine[] = [],
      expanded = this.expanded(),
      all = this.filtering();
    const visit = (node: ReturnType<typeof searchTree>, level: number) => {
      const open = all || expanded.has(node.path);
      lines.push({
        key: 'd:' + node.path,
        path: node.path,
        name: node.name,
        level,
        item: { kind: 'folder', path: node.path },
        meta: node.meta,
        total: node.total,
        open,
      });
      if (!open) return;
      for (const child of node.children) visit(child, level + 1);
      for (const row of node.notes)
        lines.push({
          key: row.note.id,
          path: row.note.path,
          name: row.note.title,
          level: level + 1,
          item: { kind: 'note', id: row.note.id },
          meta: {},
          total: 0,
          open: false,
        });
    };
    visit(this.filteredTree(), 1);
    return lines;
  });

  constructor() {
    this.reveal(this.current().path);
    const info = this.router.currentNavigation()?.extras.info;
    if (info && typeof info === 'object' && 'savedNoteId' in info) {
      const saved = this.snapshot().notes.find(note => note.id === info.savedNoteId);
      if (saved) this.feedback.notify(`Nota guardada: ${saved.title}. ${this.syncLabel()}.`);
    }
  }
  private reveal(path: string) {
    this.expanded.update((previous) => {
      const open = new Set(previous);
      open.add('');
      let dir = '';
      for (const name of path.split('/').filter(Boolean)) {
        dir = joinPath(dir, name);
        open.add(dir);
      }
      return open;
    });
  }
  select(path: string) {
    if (!this.tree().folders.has(path)) return;
    this.selected.set(path);
    if (!this.filtering()) this.reveal(path);
  }
  toggle(path: string) {
    if (!this.filtering())
      this.expanded.update((previous) => {
        const next = new Set(previous);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
  }
  clearFilters() {
    this.query.set('');
    this.tag.set('');
    this.facets.set(noFacets);
  }
  setFacet<Key extends keyof NoteFacets>(key: Key, value: NoteFacets[Key]) {
    this.facets.update((current) => ({ ...current, [key]: value }));
  }
  inspect(id: Id<'note'>) {
    if (this.rowById().has(id)) this.inspectedId.set(id);
  }
  hue(path: string): string {
    let dir = path;
    const folders = this.tree().folders;
    while (dir) {
      const color = folders.get(dir)?.meta.color;
      if (color) return color;
      dir = parentOf(dir);
    }
    switch (path.split('/')[0]) {
      case 'Guiones':
        return 'var(--accent-secondary)';
      case 'Ideas':
        return '#79C8CE';
      case 'Estrategia':
        return '#E4B66E';
      default:
        return 'var(--text-secondary)';
    }
  }
  pathOf(item: ExplorerItem) {
    return item.kind === 'folder'
      ? item.path
      : this.snapshot().notes.find((note) => note.id === item.id)?.path;
  }
  openNote(id: Id<'note'>) {
    void this.router.navigate(['/notas', id]);
  }
  async newNote(folder = this.current().path, template: (typeof templates)[number] = templates[0]) {
    if (this.busy()) return;
    this.busy.set(true);
    const finish = this.actions.begin('Creando nota…');
    try {
      const id = await this.notes.create(
        template.body ? template.label : 'Sin título',
        template.body,
        folder,
      );
      if (id) await this.router.navigate(['/notas', id]);
      else this.notice.set('No se pudo crear la nota.');
    } finally {
      this.busy.set(false);
      finish();
    }
  }
  private async save(
    label: string,
    transform: (vault: VaultSnapshot) => VaultSnapshot,
    revision = this.revision(),
  ): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      if (revision !== this.revision())
        throw Error('La bóveda cambió. Vuelve a abrir la acción antes de confirmar.');
      const next = transform(this.snapshot()),
        result = await this.actions.run(label, () => this.sync.save(next, revision));
      if (!result.ok)
        throw Error(
          result.error.code === 'stale-revision'
            ? 'La revisión cambió. Revisa la bóveda y reintenta.'
            : 'No se pudo guardar: ' + this.sync.label(),
        );
      this.notice.set('');
      this.feedback.notify(this.sync.label());
      return true;
    } catch (error) {
      this.notice.set(error instanceof Error ? error.message : 'Operación no disponible.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }
  preference(change: Pick<HubConfig, 'explorerView' | 'explorerSort'>) {
    return this.save('Actualizando vista…', (v) => ({ ...v, config: { ...v.config, ...change } }));
  }
  async addFolder(parent: string, name: string, revision: number) {
    const ok = await this.save('Creando carpeta…', (v) => createFolder(v, parent, name), revision);
    if (ok) this.select(joinPath(parent, name.normalize('NFC')));
    return ok;
  }
  customize(path: string, meta: FolderMeta, revision: number) {
    return this.save('Editando carpeta…', (v) => styleFolder(v, path, meta), revision);
  }
  isPinned(item: ExplorerItem) {
    return item.kind === 'note'
      ? (this.snapshot().pinnedNoteIds?.includes(item.id) ?? false)
      : !!this.tree().folders.get(item.path)?.meta.pinned;
  }
  pin(item: ExplorerItem, revision = this.revision()) {
    return this.save(
      this.isPinned(item) ? 'Desfijando…' : 'Fijando…',
      (v) =>
        item.kind === 'note'
          ? pinNote(v, item.id)
          : styleFolder(v, item.path, { pinned: !this.isPinned(item) }),
      revision,
    );
  }
  async move(item: ExplorerItem, parent: string, name?: string, revision = this.revision()) {
    const old = this.pathOf(item);
    const ok = await this.save(name === undefined ? 'Moviendo…' : 'Renombrando…', (v) => relocate(v, item, parent, name, this.parser), revision);
    if (ok && old !== undefined) {
      const dest =
        item.kind === 'folder' ? joinPath(parent, (name ?? leafName(old)).normalize('NFC')) : parent;
      this.select(dest);
    }
    return ok;
  }
  async remove(item: ExplorerItem, revision: number) {
    if (item.kind === 'note') return this.save('Eliminando nota…', (vault) => removeNotes(vault, new Set([item.id])), revision);
    const path = item.path;
    const ok = await this.save('Eliminando carpeta…', (v) => removeFolder(v, path), revision);
    if (ok) this.select(parentOf(path));
    return ok;
  }
}
