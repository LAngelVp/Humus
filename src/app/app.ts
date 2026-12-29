import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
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

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToolDialog, ActionOverlay],
  template: '<router-outlet /> @defer (on immediate) { <cv-tool-dialog/> } <cv-action-overlay/>',
  host: { '(document:keydown)': 'shortcut($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly tools = inject(GlobalTools);
  constructor() {
    const router = inject(Router),
      progress = inject(ActionProgress),
      pending = new Map<number, () => void>();
    router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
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
      if (!event.repeat) this.tools.open('palette', document.activeElement as HTMLElement | null);
    }
  }
}
