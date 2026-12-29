import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { VaultSnapshot } from '../../core/models/vault';
import { activityDay, activityDays } from './activity';
@Component({
  selector: 'cv-activity-heatmap',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section class="activity" aria-label="Mapa de constancia">
    <div>
      <h2>Mapa de constancia</h2>
      <small>Últimas 12 semanas</small>
    </div>
    <div
      class="days"
      role="slider"
      tabindex="0"
      aria-label="Día de actividad"
      aria-valuemin="1"
      aria-valuemax="84"
      [attr.aria-valuenow]="selected() + 1"
      [attr.aria-valuetext]="summary()"
      aria-describedby="activity-tip"
      (keydown)="key($event)"
    >
      @for (cell of days(); track cell.day; let index = $index) {
        <span
          aria-hidden="true"
          [attr.data-date]="cell.day"
          [attr.data-count]="cell.total"
          [attr.data-level]="cell.total > 3 ? 3 : cell.total > 1 ? 2 : cell.total"
          [class.active]="selected() === index"
          [title]="label(cell)"
          (pointerenter)="selected.set(index)"
          (click)="selected.set(index)"
        ></span>
      }
    </div>
    <p role="tooltip" id="activity-tip">{{ summary() }}</p>
  </section>`,
  styles: `
    .activity {
      display: flex;
      align-items: center;
      gap: 12px 24px;
      flex-wrap: wrap;
      padding: 16px 0;
      border-bottom: 1px solid var(--line);
      min-width: 0;
    }
    .activity h2 {
      margin: 0;
      font: 550 17px var(--font-display);
    }
    small,
    p {
      font: 12px var(--font-ui);
      color: var(--text-secondary);
    }
    .days {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      grid-template-rows: repeat(7, 8px);
      grid-auto-flow: column;
      gap: 3px;
      width: min(174px, 100%);
      cursor: crosshair;
    }
    .days span {
      background: var(--line);
      border-radius: 1px;
    }
    .days [data-level='1'] {
      background: #487e73;
    }
    .days [data-level='2'] {
      background: #70b7a4;
    }
    .days [data-level='3'] {
      background: #b4edcf;
    }
    .days .active {
      outline: 1px solid var(--text-primary);
    }
    p {
      flex: 1 1 175px;
      margin: 0;
      max-width: 320px;
      overflow-wrap: anywhere;
    }
  `,
})
export class ActivityHeatmap {
  readonly vault = input.required<VaultSnapshot>();
  private readonly today = signal(new Date(), {
    equal: (left, right) => activityDay(left) === activityDay(right),
  });
  protected readonly days = computed(() => activityDays(this.vault(), this.today()));
  protected readonly selected = signal(83);
  private readonly format = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
  protected label(cell: ReturnType<typeof activityDays>[number]) {
    return `${this.format.format(cell.date)} · Notas: ${cell.notes} · Pomodoros: ${cell.focus} · Publicaciones: ${cell.pieces}`;
  }
  protected readonly summary = computed(() => this.label(this.days()[this.selected()]));
  constructor() {
    const timer = setInterval(() => this.today.set(new Date()), 60000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
  protected key(event: KeyboardEvent) {
    const current = this.selected(),
      target = (
        {
          ArrowLeft: current - 7,
          ArrowRight: current + 7,
          ArrowUp: current - 1,
          ArrowDown: current + 1,
          Home: 0,
          End: 83,
        } as Record<string, number>
      )[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.selected.set(Math.max(0, Math.min(83, target)));
  }
}
