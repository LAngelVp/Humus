import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
  RouterOutlet,
} from '@angular/router';
import { GlobalTools } from './core/state/global-tools';
import { ToolDialog } from './features/productivity/tool-dialog';
import { ActionOverlay } from './shared/ui/action-overlay';
import { ActionProgress } from './core/state/action-progress';
import { ActionFeedback } from './core/state/action-feedback';
import { ActionFeedbackHost } from './shared/ui/action-feedback-host';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToolDialog, ActionOverlay, ActionFeedbackHost],
  template:
    '<router-outlet /> @defer (on immediate) { <cv-tool-dialog/><cv-action-feedback/> } <cv-action-overlay/>',
  host: { '(document:keydown)': 'shortcut($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly feedback = inject(ActionFeedback);
  private readonly tools = inject(GlobalTools);
  constructor() {
    const root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let firstInvalid: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | undefined;
    const invalid = (event: Event) => {
      const field = event.target;
      if (
        !(
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement ||
          field instanceof HTMLSelectElement
        ) ||
        !field.form
      )
        return;
      event.preventDefault();
      if (firstInvalid) return;
      firstInvalid = field;
      queueMicrotask(() => {
        firstInvalid = undefined;
        if (!field.isConnected || field.validity.valid) return;
        field.focus();
        this.feedback.notify(
          field.validity.valueMissing
            ? 'Completa el campo indicado antes de continuar.'
            : field.validity.typeMismatch && field instanceof HTMLInputElement && field.type === 'url'
              ? 'Escribe una URL válida antes de continuar.'
              : 'Revisa el valor del campo indicado antes de continuar.',
        );
      });
    };
    root.addEventListener('invalid', invalid, true);
    inject(DestroyRef).onDestroy(() => root.removeEventListener('invalid', invalid, true));
    const router = inject(Router),
      progress = inject(ActionProgress),
      pending = new Map<number, () => void>();
    router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.feedback.decide(this.feedback.pending(), false);
        const path = event.url.split(/[?#]/, 1)[0];
        if (router.navigated && path !== router.url.split(/[?#]/, 1)[0])
          pending.set(
            event.id,
            progress.begin(path.startsWith('/notas/') ? 'Abriendo editor…' : 'Abriendo vista…'),
          );
      } else if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError ||
        event instanceof NavigationSkipped
      ) {
        pending.get(event.id)?.();
        pending.delete(event.id);
      }
    });
    inject(DestroyRef).onDestroy(() => {
      for (const finish of pending.values()) finish();
    });
  }
  protected shortcut(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!event.repeat && !this.feedback.pending())
        this.tools.open('palette', document.activeElement as HTMLElement | null);
    }
  }
}
