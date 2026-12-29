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
import { ActionFeedback } from '../../core/state/action-feedback';
import { ActionProgress } from '../../core/state/action-progress';
import { LucideDynamicIcon, LucideX } from '@lucide/angular';

@Component({
  selector: 'cv-action-feedback',
  imports: [LucideDynamicIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #modal role="alertdialog" aria-labelledby="action-question" [attr.aria-describedby]="feedback.pending()?.detail ? 'action-detail' : null"
      data-native-scroll (cancel)="$event.preventDefault(); decide(false)" (keydown.escape)="$event.stopPropagation()">
      @if (feedback.pending(); as action) {
        <h2 id="action-question">{{ action.title }}</h2>
        @if (action.detail) { <p id="action-detail">{{ action.detail }}</p> }
        <div class="choices">
          <button type="button" class="secondary" autofocus (click)="decide(false)">Cancelar</button>
          <button type="button" class="primary" [class.destructive]="action.danger" (click)="decide(true)">Confirmar</button>
        </div>
      }
    </dialog>
    <aside #notice popover="manual" class="app-toast" aria-label="Notificación" (pointerenter)="feedback.pause()"
      (pointerleave)="resume()" (focusin)="feedback.pause()" (focusout)="resume()">
      <span role="status" aria-live="polite" aria-atomic="true">{{ feedback.toast()?.text }}</span>
      <button type="button" class="icon-btn" aria-label="Cerrar notificación" title="Cerrar notificación" (click)="feedback.dismiss()"><svg aria-hidden="true" [lucideIcon]="closeIcon" [size]="16"></svg></button>
    </aside>`,
  styles: `
    dialog { position:fixed;inset:0;margin:auto;inline-size:min(27rem,calc(100% - 24px));max-block-size:calc(100dvh - 24px);overflow:auto;padding:20px;border:var(--glass-border-hover);border-radius:8px;background:var(--bg-surface);color:var(--text-primary);box-shadow:var(--shadow-glass);overflow-wrap:anywhere; }
    dialog::backdrop {background:rgb(0 0 0 / .65)} h2 {margin:0;font:600 22px/1.2 var(--font-display)} p {margin:12px 0;color:var(--text-secondary)}
    .choices {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-block-start:18px}.destructive{background:#ff7680;border-color:#ff7680;color:#19080a}
    .app-toast {position:fixed;inset:auto 0 max(12px,env(safe-area-inset-bottom)) 0;margin-inline:auto;display:none;align-items:center;gap:12px;width:fit-content;max-width:min(36rem,calc(100% - 24px));padding:2px 4px 2px 14px;border:var(--glass-border-hover);border-radius:6px;box-shadow:var(--shadow-glass);background:var(--glass-surface);color:var(--text-primary);overflow-wrap:anywhere;font:14px/1.45 var(--font-ui);z-index:15}
    .app-toast[data-visible]{display:flex}.app-toast .icon-btn{flex:none}.app-toast::backdrop{background:transparent;pointer-events:none}
  `,
})
export class ActionFeedbackHost {
  private readonly progress = inject(ActionProgress);
  protected readonly closeIcon = LucideX;
  protected readonly feedback = inject(ActionFeedback);
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  private readonly notice = viewChild.required<ElementRef<HTMLElement>>('notice');
  constructor() {
    const renderer = afterEveryRender(() => {
      const modal = this.modal().nativeElement,
        notice = this.notice().nativeElement;
      if (this.feedback.pending()) {
        if (!modal.open) modal.showModal();
      } else if (modal.open) modal.close();
      if (!this.feedback.toast() || modal.open || this.progress.isFinishingDisplay()) {
        if (notice.hasAttribute('data-visible')) {
          notice.hidePopover?.();
          notice.removeAttribute('data-visible');
          this.host.append(notice);
        }
        return;
      }
      const parent =
        this.doc.activeElement?.closest('dialog[open]') ??
        [...this.doc.querySelectorAll('dialog[open]')].at(-1) ??
        this.host;
      if (notice.parentElement !== parent) parent.append(notice);
      if (!notice.hasAttribute('data-visible')) notice.setAttribute('data-visible', '');
      if (notice.showPopover && !notice.matches(':popover-open')) notice.showPopover();
    });
    inject(DestroyRef).onDestroy(() => {
      renderer.destroy();
      this.notice()?.nativeElement.remove();
    });
  }
  protected resume() {
    const notice = this.notice().nativeElement;
    queueMicrotask(() => {
      if (notice.isConnected && !notice.matches(':hover, :focus-within')) this.feedback.resume();
    });
  }
  protected decide(accepted: boolean) {
    const request = this.feedback.pending();
    this.modal().nativeElement.close();
    this.feedback.decide(request, accepted);
  }
}
