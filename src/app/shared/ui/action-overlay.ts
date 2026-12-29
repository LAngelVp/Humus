import {
  afterEveryRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';

@Component({
  selector: 'cv-action-overlay',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #layer popover="manual" class="action-overlay" role="progressbar" aria-live="polite" aria-atomic="true" [attr.aria-label]="progress.label()"><span class="action-spinner" aria-hidden="true"></span><span class="action-caption">{{progress.label()}}</span></div>`,
  styles: `
    .action-overlay { display:none;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;box-sizing:border-box;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;background:rgb(5 5 7 / .38);color:#fff; }
    .action-overlay[data-visible] { display:grid;place-items:center; }
    .action-overlay::backdrop { background:transparent;pointer-events:none; }
    .action-overlay .action-spinner { width:42px;height:42px;border-width:4px;color:#fff;filter:drop-shadow(0 1px 3px #000); }
    .action-caption { position:absolute;top:calc(50% + 32px);left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 32px);padding:4px 10px;border-radius:4px;background:rgb(12 13 16 / .94);color:#fff;text-align:center;overflow-wrap:anywhere;font:600 14px/1.45 var(--font-ui); }
    @media(forced-colors:active){.action-overlay .action-spinner{color:Highlight}.action-caption{border:1px solid CanvasText}}
  `,
})
export class ActionOverlay {
  private readonly feedback = inject(ActionFeedback);
  protected readonly progress = inject(ActionProgress);
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly layer = viewChild.required<ElementRef<HTMLElement>>('layer');

  constructor() {
    const render = afterEveryRender(() => {
      const layer = this.layer().nativeElement;
      if (!this.progress.label() || this.feedback.pending()) {
        if (!layer.hasAttribute('data-visible')) return;
        layer.hidePopover?.();
        layer.removeAttribute('data-visible');
        this.host.nativeElement.append(layer);
        return;
      }
      const modal =
        this.doc.activeElement?.closest('dialog[open]') ??
        [...this.doc.querySelectorAll('dialog[open]')].at(-1);
      const parent = modal ?? this.host.nativeElement;
      if (layer.parentElement !== parent) parent.append(layer);
      layer.setAttribute('data-visible', '');
      if (typeof layer.showPopover === 'function' && !layer.matches(':popover-open')) layer.showPopover();
    });
    inject(DestroyRef).onDestroy(() => {
      render.destroy();
      this.layer()?.nativeElement.remove();
    });
  }
}
