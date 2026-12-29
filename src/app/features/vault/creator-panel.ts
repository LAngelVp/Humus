import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { readShots, Shot, withShots } from '../../core/adapters/markdown-file';
import { Note, uid, VaultSnapshot } from '../../core/models/vault';
import { derivePieces } from '../../core/services/notes.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { IconComponent } from '../../shared/ui/icon';

@Component({
  selector: 'cv-creator-panel',
  imports: [IconComponent, RouterLink, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section class="creator" aria-label="Producción de la nota">
      <details>
        <summary>
          <cv-icon name="clapperboard" [size]="17" /> B-Roll <small>{{ shots()?.length ?? 0 }}</small>
        </summary>
        @if (shots(); as rows) {
          <ul>
            @for (shot of rows; track shot.id) {
              <li>
                <input
                  type="checkbox"
                  [attr.aria-label]="'Toma completada: ' + shot.text"
                  [checked]="shot.done"
                  [disabled]="busy()"
                  cvConfirm="Actualizar toma" [cvDetail]="shot.text" [cvPrevious]="shot.done" (cvExecute)="toggle(shot)"
                /><input
                  #shotText
                  maxlength="400"
                  [value]="shot.text"
                  [attr.aria-label]="'Texto de toma: ' + shot.text"
                  cvConfirm="Renombrar toma" [cvPrevious]="shot.text" (cvExecute)="rename(shot, shotText)"
                /><button
                  type="button"
                  class="icon-btn"
                  [disabled]="busy()"
                  [attr.aria-label]="'Quitar toma: ' + shot.text"
                  title="Quitar toma"
                  cvConfirm="Quitar toma" cvDanger [cvDetail]="'Se eliminará «'+shot.text+'» de la lista B-Roll.'" (cvExecute)="drop(shot)"
                >
                  <cv-icon name="remove" [size]="15" />
                </button>
              </li>
            }
          </ul>
          <form class="workbar" cvConfirm="Añadir toma" [cvDetail]="newShot" (cvExecute)="add(newShot)">
            <label
              >Nueva toma<input
                #newShot
                required
                maxlength="400"
                placeholder="Plano o recurso visual" /></label
            ><button class="secondary" [disabled]="busy()">
              <cv-icon name="plus" [size]="15" />Añadir toma
            </button>
          </form>
        } @else {
          <p>Esta nota utiliza un formato B-Roll externo. Se conserva sin modificar.</p>
        }
      </details>
      <div class="derive">
        <button type="button" class="secondary" [disabled]="busy()" cvConfirm="Derivar piezas" [cvDetail]="'Crear las piezas que falten para «'+note().title+'»: tres Shorts/Reels y un hilo de X.'" (cvExecute)="derive()">
          <cv-icon name="pipeline" [size]="16" />Derivar piezas
        </button>
        @if (children().length) {
          <a [routerLink]="['/pipeline']" [queryParams]="{ pieza: children()[0].id }"
            >{{ children().length }} derivadas</a
          >
        }
      </div>
    </section>
    @if (message()) {
      <p role="status" class="muted">{{ message() }}</p>
    }`,
  styles: `
    .creator {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 6px 16px;
      flex-wrap: wrap;
      border-block: 1px solid var(--line);
      padding-block: 5px;
    }
    .creator details {
      flex: 1 1 270px;
      min-width: 0;
    }
    .creator summary,
    .derive,
    li {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .creator summary {
      cursor: pointer;
      min-height: 44px;
      font-weight: 600;
    }
    .creator small,
    .derive a {
      color: var(--text-secondary);
      font: 12px var(--font-mono);
    }
    .derive {
      flex-wrap: wrap;
    }
    .creator li input:not([type='checkbox']) {
      min-width: 0;
      flex: 1;
      background: var(--bg-surface);
      border: 1px solid var(--line);
      border-radius: 4px;
      padding: 8px;
    }
    .creator li input[type='checkbox'] {
      width: 18px;
      height: 18px;
      accent-color: var(--accent-secondary);
    }
    .creator .workbar {
      margin: 8px 0;
    }
  `,
})
export class CreatorPanel {
  private readonly feedback = inject(ActionFeedback);
  private readonly actions = inject(ActionProgress);
  readonly note = input.required<Note>();
  readonly prepare = input.required<() => Promise<boolean>>();
  private readonly sync = inject(VaultSyncService);
  protected readonly shots = computed(() => readShots(this.note()));
  protected readonly children = computed(() =>
    this.sync.snapshot().pipeline.filter((piece) => piece.noteId === this.note().id && piece.derivedKind),
  );
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  private async update(label: string, transform: (vault: VaultSnapshot, note: Note) => VaultSnapshot) {
    if (this.busy()) return false;
    const id = this.note().id;
    this.busy.set(true);
    const finish = this.actions.begin(label);
    this.message.set('');
    try {
      if (!(await this.prepare()())) return false;
      const vault = this.sync.snapshot(),
        revision = this.sync.state().revision,
        note = vault.notes.find((item) => item.id === id);
      if (!note || this.note().id !== id) throw Error('La nota cambió.');
      const next = transform(vault, note);
      if (next === vault) return true;
      const result = await this.sync.save(next, revision);
      if (!result.ok) throw Error('No se pudo guardar. Revisa la versión de la bóveda.');
      return true;
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'No se pudo guardar.');
      return false;
    } finally {
      this.busy.set(false);
      finish();
    }
  }
  private change(label: string, transform: (rows: Shot[]) => Shot[]) {
    return this.update(label, (vault, note) => {
      const rows = readShots(note);
      if (!rows) throw Error('Formato externo de B-Roll.');
      const changed = withShots(note, transform(rows));
      return { ...vault, notes: vault.notes.map((item) => (item.id === note.id ? changed : item)) };
    });
  }
  protected async add(field: HTMLInputElement) {
    const text = field.value.trim();
    if (
      text &&
      (await this.change('Añadiendo toma…', (rows) => [...rows, { id: uid<'shot'>(), text, done: false }])) &&
      field.value.trim() === text
    )
      field.value = '';
  }
  protected toggle(shot: Shot) {
    void this.change('Actualizando toma…', (rows) =>
      rows.map((item) => (item.id === shot.id ? { ...item, done: !item.done } : item)),
    );
  }
  protected async rename(shot: Shot, field: HTMLInputElement) {
    const text = field.value.trim();
    if (
      !text ||
      !(await this.change('Editando toma…', (rows) =>
        rows.map((item) => (item.id === shot.id ? { ...item, text } : item)),
      ))
    )
      field.value = shot.text;
  }
  protected drop(shot: Shot) {
    void this.change('Eliminando toma…', (rows) => rows.filter((item) => item.id !== shot.id));
  }
  protected async derive() {
    let count = 0;
    if (
      await this.update('Derivando piezas…', (vault, note) => {
        const next = derivePieces(vault, note.id);
        count = next.pipeline.length - vault.pipeline.length;
        return next;
      })
    )
      this.feedback.notify(count ? `Piezas creadas: ${count}.` : 'Las cuatro piezas ya están vinculadas.');
  }
}
