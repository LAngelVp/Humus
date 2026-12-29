import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { emptyVault, newNote, VaultSnapshot } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { NotesService } from '../../core/services/notes.service';
import { ExplorerStore } from './explorer-store';

describe('selección e inspección de la vista activa', () => {
  const first = newNote('Ideas/A.md', 'A', '[[B]]'),
    second = newNote('Ideas/B.md', 'B', 'Dos'),
    last = newNote('Inbox/C.md', 'C', 'Tres');
  function setup() {
    const snapshot = signal<VaultSnapshot>({
        ...emptyVault(),
        notes: [first, second, last],
        config: { ...emptyVault().config, explorerSort: 'title' },
      }),
      state = signal({ revision: 3 });
    const save = vi.fn(async (next: VaultSnapshot, revision: number) => {
      expect(revision).toBe(state().revision);
      snapshot.set(next);
      state.update((value) => ({ revision: value.revision + 1 }));
      return { ok: true };
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ExplorerStore,
        { provide: VaultSyncService, useValue: { snapshot, state, label: signal('Solo local'), save } },
        { provide: NotesService, useValue: {} },
      ],
    });
    return { store: TestBed.inject(ExplorerStore), save, state, snapshot };
  }
  it('extiende en el orden visible, mantiene la selección entre vistas y descarta lo oculto', async () => {
    const { store, save } = setup();
    store.toggleNote(first.id);
    store.toggleNote(last.id, true);
    expect([...store.selection()]).toEqual([first.id, second.id, last.id]);
    await store.preference({ explorerView: 'list' });
    expect(store.selection().size).toBe(3);
    store.select('Ideas');
    expect([...store.selection()]).toEqual([first.id, second.id]);
    store.query.set('Dos');
    expect([...store.selection()]).toEqual([second.id]);
    store.clearFilters();
    expect([...store.selection()]).toEqual([second.id]);
    store.selectVisible();
    expect(store.selection().size).toBe(2);
    save.mockClear();
    expect(await store.batch({ kind: 'pin', value: true }, [first.id, second.id], store.revision())).toBe(
      true,
    );
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.selection().size).toBe(0);
  });
  it('rechaza una revisión o selección obsoleta sin guardar parcialmente', async () => {
    const { store, save, state } = setup();
    store.selectVisible();
    const ids = [...store.selection()];
    state.set({ revision: 4 });
    expect(await store.batch({ kind: 'pin', value: true }, ids, 3)).toBe(false);
    store.query.set('Dos');
    expect(await store.batch({ kind: 'pin', value: true }, ids, 4)).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
  it('no borra notas ocultas después de abrir la confirmación de un lote', async () => {
    const { store, save, snapshot } = setup();
    store.selectVisible();
    const approved = [...store.selection()];
    store.query.set('Dos');
    expect(await store.batch({ kind: 'delete' }, approved, store.revision())).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(await store.batch({ kind: 'delete' }, [second.id], store.revision())).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(snapshot().notes.map((note) => note.id)).toEqual([first.id, last.id]);
  });
  it('inspeccionar y saltar a un backlink conserva carpeta, filtros y selección, sin guardado', () => {
    const { store, save, snapshot } = setup();
    store.select('Ideas');
    store.query.set('Dos');
    store.selectVisible();
    store.inspect(second.id);
    expect(store.insights().get(second.id)?.incoming[0].id).toBe(first.id);
    store.inspect(first.id);
    expect(store.inspected()?.note.id).toBe(first.id);
    expect(store.current().path).toBe('Ideas');
    expect(store.query()).toBe('Dos');
    expect([...store.selection()]).toEqual([second.id]);
    snapshot.update((v) => ({ ...v, notes: v.notes.filter((note) => note.id !== first.id) }));
    expect(store.inspected()).toBeUndefined();
    expect(store.insights().get(second.id)?.orphan).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});
