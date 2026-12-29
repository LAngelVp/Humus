import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PomodoroService } from '../../core/services/pomodoro.service';
import { GlobalTools } from '../../core/state/global-tools';
import { IconComponent } from './icon';

@Component({
  selector: 'cv-tool-buttons',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'global-buttons' },
  template: `<button
      type="button"
      class="icon-btn"
      aria-label="Paleta de comandos"
      title="Paleta de comandos (Ctrl/Cmd + K)"
      (click)="tools.open('palette', $event)"
    >
      <cv-icon name="search" /></button
    ><button
      type="button"
      class="clock-btn"
      [attr.aria-label]="'Pomodoro: ' + timer.display()"
      [title]="'Pomodoro: ' + timer.display()"
      (click)="tools.open('timer', $event)"
    >
      <cv-icon name="timer" [size]="15" /><span>{{ timer.display() }}</span></button
    ><button
      type="button"
      class="capture"
      title="Capturar en Inbox"
      aria-label="Capturar en Inbox"
      (click)="tools.open('capture', $event)"
    >
      <cv-icon name="plus" [size]="15" /><span>Capturar</span>
    </button>`,
})
export class ToolButtons {
  protected readonly tools = inject(GlobalTools);
  protected readonly timer = inject(PomodoroService);
}
