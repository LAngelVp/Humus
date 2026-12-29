import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { readNote, writeNote } from '../../core/adapters/markdown-file';
import { Note, now } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { versionDiff } from './version-diff';

@Component({
  selector: 'cv-note-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<dialog
    #modal
    class="history-dialog"
    data-native-scroll
    aria-labelledby="versions-title"
    (cancel)="$event.preventDefault(); close()"
  >
    <header>
      <h2 id="versions-title">Historial</h2>
      <button class="secondary" (click)="close()" [disabled]="saving()">Cerrar</button>
    </header>
    <p class="muted">{{ base().path }}</p>
    <div class="workbar">
      <label
        >Versión<select #version (change)="choose(version.value)" [disabled]="busy() || saving()">
          <option value="">Seleccionar commit</option>
          @for (row of entries(); track row.sha) {
            <option [value]="row.sha" [selected]="row.sha === chosen()">
              {{ row.commit.author?.date?.slice(0, 10) }} · {{ row.commit.message.split('\\n')[0] }} ·
              {{ row.sha.slice(0, 7) }}
            </option>
          }
        </select></label
      >
      @if (more()) {
        <button class="secondary" [disabled]="busy() || saving()" (click)="load()">Más versiones</button>
      }
    </div>
    @if (busy()) {
      <p role="status">Consultando GitHub…</p>
    }
    @if (message()) {
      <p role="status">{{ message() }}</p>
    }
    @if (previous()) {
      <h3>Cambios para restaurar</h3>
      @if (diff(); as lines) {
        <div class="diff" data-native-scroll>
          @for (line of lines.slice(0, limit()); track $index) {
            <pre
              [class]="line.kind"
            ><span>{{line.kind==='add'?'+':line.kind==='remove'?'−':' '}}</span> {{line.text}}</pre>
          }
        </div>
        @if (limit() < lines.length) {
          <button class="secondary" (click)="limit.set(limit() + 200)">Ver más líneas</button>
        }
      } @else {
        <p>La comparación excede el límite de esta vista.</p>
      }
      <button class="primary" [disabled]="saving() || busy() || !diff() || stale()" (click)="restore()">
        Restaurar versión
      </button>
    }
    @if (stale()) {
      <p role="alert">La bóveda cambió. Vuelve a abrir el historial.</p>
    }
  </dialog>`,
  styles: `
    dialog {
      position: fixed;
      inset: 0;
      margin: auto;
      width: min(760px, calc(100% - 24px));
      max-height: 85dvh;
      overflow: auto;
      padding: 20px;
      background: var(--bg-surface);
      color: var(--text-primary);
      border: 1px solid var(--line);
      border-radius: 8px;
    }
    dialog::backdrop {
      background: #0009;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    header h2 {
      margin: 0;
    }
    .workbar label,
    select {
      width: 100%;
      min-width: 0;
    }
    .diff {
      max-height: 45dvh;
      overflow: auto;
      margin: 12px 0;
    }
    .diff pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font: 12px/1.5 var(--font-mono);
    }
    .add {
      color: #97dec1;
      background: #183029;
    }
    .remove {
      color: #ffabb2;
      background: #351d25;
    }
  `,
})
export class NoteHistory {
  private readonly actions = inject(ActionProgress);
  private readonly lifetime = inject(DestroyRef);
  readonly base = input.required<Note>();
  readonly revision = input.required<number>();
  readonly closed = output();
  private readonly sync = inject(VaultSyncService);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  protected readonly entries = signal<Awaited<ReturnType<VaultSyncService['versions']>>>([]);
  protected readonly busy = signal(false);
  protected readonly saving = signal(false);
  protected readonly message = signal('');
  protected readonly chosen = signal('');
  protected readonly previous = signal<Note | null>(null);
  private readonly raw = signal('');
  protected readonly limit = signal(200);
  protected readonly more = signal(true);
  private page = 1;
  private serial = 0;
  protected readonly stale = computed(
    () => this.sync.state().revision !== this.revision() || this.sync.state().backend !== 'github',
  );
  protected readonly diff = computed(() => versionDiff(writeNote(this.base()), this.raw()));
  constructor() {
    afterNextRender(() => {
      this.modal().nativeElement.showModal();
      void this.load();
    });
  }
  protected async load() {
    if (this.busy() || this.saving()) return;
    this.busy.set(true);
    const finish = this.actions.begin('Consultando historial…', this.lifetime);
    try {
      const rows = await this.sync.versions(this.base().path, this.page);
      this.entries.update((old) => [...new Map([...old, ...rows].map((row) => [row.sha, row])).values()]);
      this.page++;
      this.more.set(rows.length === 20);
      this.message.set(this.entries().length ? '' : 'No hay versiones para esta ruta.');
    } catch {
      this.message.set('No se pudo consultar el historial de esta ruta.');
    } finally {
      this.busy.set(false);
      finish();
    }
  }
  protected async choose(sha: string) {
    if (this.busy() || this.saving()) return;
    const serial = ++this.serial;
    this.chosen.set(sha);
    this.previous.set(null);
    this.message.set('');
    if (!sha) return;
    this.busy.set(true);
    const finish = this.actions.begin('Comparando versión…', this.lifetime);
    try {
      const note = this.base(),
        text = await this.sync.versionFile(note.path, sha),
        previous = readNote(note.path, text, note, note.id);
      if (serial !== this.serial) return;
      if (previous.id !== note.id) throw Error();
      this.raw.set(text);
      this.previous.set(previous);
      this.limit.set(200);
    } catch {
      this.message.set('Versión no disponible o de otra nota.');
    } finally {
      if (serial === this.serial) this.busy.set(false);
      finish();
    }
  }
  protected async restore() {
    const previous = this.previous(),
      base = this.base();
    if (!previous || this.saving() || this.stale()) return;
    this.saving.set(true);
    const finish = this.actions.begin('Restaurando versión…');
    try {
      const vault = this.sync.snapshot(),
        result = await this.sync.save(
          {
            ...vault,
            notes: vault.notes.map((note) =>
              note.id === base.id
                ? { ...previous, id: base.id, path: base.path, createdAt: base.createdAt, updatedAt: now() }
                : note,
            ),
          },
          this.revision(),
        );
      if (result.ok) {
        this.closed.emit();
      } else this.message.set('No se pudo restaurar: ' + this.sync.label());
    } finally {
      this.saving.set(false);
      finish();
    }
  }
  protected close() {
    if (!this.saving()) {
      this.serial++;
      this.modal().nativeElement.close();
      this.closed.emit();
    }
  }
}
