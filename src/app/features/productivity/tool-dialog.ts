import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { ThemeService } from '../../core/services/theme.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { NotesService } from '../../core/services/notes.service';
import { PomodoroService } from '../../core/services/pomodoro.service';
import { appendSpeech, SpeechCaptureService } from '../../core/services/speech-capture.service';
import { SmoothScrollService } from '../../core/services/smooth-scroll.service';
import { GlobalTools, ToolMode, ToolRequest } from '../../core/state/global-tools';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { IconComponent } from '../../shared/ui/icon';
import { Command, commands } from './commands';

@Component({
  selector: 'cv-tool-dialog',
  imports: [IconComponent, ConfirmAction],
  templateUrl: './tool-dialog.html',
  styleUrl: './tool-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolDialog {
  private readonly actions = inject(ActionProgress);
  private readonly bus = inject(GlobalTools);
  private readonly sync = inject(VaultSyncService);
  private readonly theme = inject(ThemeService);
  private readonly notes = inject(NotesService);
  private readonly scroll = inject(SmoothScrollService);
  private readonly router = inject(Router);
  protected readonly speech = inject(SpeechCaptureService);
  protected readonly timer = inject(PomodoroService);
  private readonly element = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly mode = signal<ToolMode>('palette');
  protected readonly query = signal('');
  protected readonly index = signal(0);
  protected readonly pending = signal<Command | null>(null);
  protected readonly title = signal('');
  protected readonly text = signal('');
  private readonly feedback = inject(ActionFeedback);
  protected readonly busy = signal(false);
  protected readonly results = computed(() => commands(this.sync.snapshot(), this.query()));
  protected readonly listenLabel = computed(
    () =>
      ({
        unsupported: 'Dictado no disponible. Puedes escribir.',
        idle: 'Micrófono inactivo.',
        requesting: 'Solicitando permiso…',
        listening: 'Escuchando…',
        denied: 'Permiso denegado. Puedes escribir.',
        error: 'Dictado interrumpido. Puedes escribir.',
      })[this.speech.status()],
  );
  private trigger: HTMLElement | null = null;
  private release?: () => void;
  private applied = '';
  private last?: ToolRequest;
  private epoch = 0;
  constructor() {
    afterRenderEffect(() => {
      const req = this.bus.request(),
        dialog = this.element()?.nativeElement;
      if (req && dialog && req !== this.last) {
        this.last = req;
        untracked(() => this.present(req, dialog));
      }
    });
    effect(() => {
      const final = this.speech.finalText();
      untracked(() => this.consume(final));
    });
    inject(DestroyRef).onDestroy(() => {
      this.speech.cancel();
      this.release?.();
    });
  }
  private present(req: ToolRequest, dialog: HTMLDialogElement) {
    this.epoch++;
    if (!dialog.open) {
      this.trigger = req.trigger;
      this.release = this.scroll.suspend();
      dialog.showModal();
    }
    this.speech.cancel();
    this.applied = '';
    this.mode.set(req.mode);
    this.query.set('');
    this.index.set(0);
    this.pending.set(null);
    this.title.set('');
    this.text.set('');
    this.busy.set(false);
    requestAnimationFrame(() => {
      if (dialog.open)
        dialog
          .querySelector<HTMLElement>(
            req.mode === 'palette'
              ? '[role=combobox]'
              : req.mode === 'capture'
                ? req.voice
                  ? '[data-mic]'
                  : 'textarea'
                : '[data-clock-action]',
          )
          ?.focus();
    });
  }
  protected close(event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.epoch++;
    this.speech.cancel();
    this.applied = '';
    this.element()?.nativeElement.close();
    this.release?.();
    this.release = undefined;
    this.bus.clear();
    this.last = undefined;
    const trigger = this.trigger;
    this.trigger = null;
    requestAnimationFrame(() => {
      if (!this.element()?.nativeElement.open && trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }
  protected search(text: string) {
    this.query.set(text);
    this.index.set(0);
    this.pending.set(null);
  }
  protected key(event: KeyboardEvent) {
    const count = this.results().length;
    if (!count || this.pending()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.index.set((this.index() + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
      this.element()
        ?.nativeElement.querySelector('#cmd-' + this.index())
        ?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) void this.execute(this.results()[this.index()]);
    }
  }
  protected hidden(item: Command) {
    return (
      !!item.section &&
      !this.sync.snapshot().config.sections.some((section) => section.id === item.section && section.enabled)
    );
  }
  protected execute(item: Command, enable = false) {
    if (this.busy()) return;
    if (this.hidden(item) && !enable) {
      this.pending.set(item);
      return;
    }
    if (!enable && (item.action === 'new-note' || item.action === 'theme')) {
      const epoch = this.epoch;
      this.feedback.ask(
        {
          title: item.action === 'new-note' ? 'Crear nota' : 'Cambiar tema',
          detail: item.label,
          valid: () => this.epoch === epoch && !this.hidden(item),
        },
        () => void this.perform(item, false),
      );
    } else void this.perform(item, enable);
  }
  private async perform(item: Command, enable: boolean) {
    this.busy.set(true);
    const finish = this.actions.begin(
      item.action === 'new-note' ? 'Creando nota…' : enable ? 'Habilitando sección…' : 'Ejecutando comando…',
    );
    try {
      if (enable && this.hidden(item)) {
        const result = await this.sync.edit((v) => ({
          ...v,
          config: {
            ...v.config,
            sections: v.config.sections.map((section) =>
              section.id === item.section ? { ...section, enabled: true } : section,
            ),
          },
        }));
        if (!result.ok) {
          this.feedback.notify('No se pudo habilitar la sección.');
          return;
        }
      }
      switch (item.action) {
        case 'capture':
        case 'voice':
          this.bus.open('capture', this.trigger, item.action === 'voice');
          break;
        case 'timer':
          this.bus.open('timer', this.trigger);
          break;
        case 'theme':
          this.theme.setTheme(this.theme.theme() === 'crimson' ? 'violet' : 'crimson');
          this.close();
          break;
        case 'new-note': {
          const id = await this.notes.create();
          this.close();
          if (id) await this.router.navigate(['/notas', id]);
          break;
        }
        default:
          this.close();
          if (item.route) await this.router.navigate([item.route], { queryParams: item.query });
      }
    } finally {
      this.busy.set(false);
      finish();
    }
  }
  private consume(final: string) {
    if (this.mode() !== 'capture' || !final || final === this.applied) return;
    const addition = final.startsWith(this.applied) ? final.slice(this.applied.length).trim() : final;
    this.applied = final;
    if (addition) this.text.update((manual) => appendSpeech(manual, addition));
  }
  protected async mic() {
    if (['requesting', 'listening'].includes(this.speech.status())) {
      await this.actions.run('Deteniendo dictado…', () => this.speech.finish(), 'capture:stop-mic');
      return;
    }
    this.applied = '';
    const epoch = this.epoch;
    this.feedback.ask(
      {
        title: 'Activar micrófono',
        detail: 'El navegador puede utilizar la red para transcribir el dictado. No se guarda audio.',
        valid: () => this.epoch === epoch && this.mode() === 'capture',
      },
      () => void this.actions.run('Activando micrófono…', () => this.speech.start('es'), 'capture:start-mic'),
    );
  }
  protected clock(action: 'start' | 'pause' | 'reset') {
    const labels = {
      start: 'Iniciando Pomodoro…',
      pause: 'Pausando Pomodoro…',
      reset: 'Restableciendo Pomodoro…',
    };
    return this.actions.run(labels[action], () => this.timer[action](), 'timer:' + action);
  }
  protected async capture() {
    if (this.busy()) return;
    this.busy.set(true);
    const finish = this.actions.begin('Guardando captura en Inbox…');
    const epoch = this.epoch;
    try {
      await this.speech.finish();
      if (epoch !== this.epoch) return;
      this.consume(this.speech.finalText());
      const body = this.text(),
        title = this.title().trim() || body.trim().split(/\r?\n/)[0]?.slice(0, 64);
      if (!title) return;
      const id = await this.notes.create(title, body, 'Inbox');
      if (id) {
        this.close();
        this.feedback.notify('Nota creada en Inbox.');
      } else this.feedback.notify('No se pudo guardar la captura.');
    } finally {
      this.busy.set(false);
      finish();
    }
  }
}
