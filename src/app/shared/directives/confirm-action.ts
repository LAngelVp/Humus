import { booleanAttribute, DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';
import { ActionFeedback, Confirmation } from '../../core/state/action-feedback';
import { VaultSyncService } from '../../core/services/vault-sync.service';

@Directive({
  selector: '[cvConfirm]',
  host: { '(click)': 'click($event)', '(submit)': 'submit($event)', '(change)': 'change($event)' },
})
export class ConfirmAction {
  readonly title = input.required<string>({ alias: 'cvConfirm' });
  readonly detail = input<string | HTMLInputElement>('', { alias: 'cvDetail' });
  readonly danger = input(false, { alias: 'cvDanger', transform: booleanAttribute });
  readonly previous = input<string | boolean | number>('', { alias: 'cvPrevious' });
  readonly cvExecute = output<void>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly feedback = inject(ActionFeedback);
  private readonly sync = inject(VaultSyncService);
  private current?: Confirmation;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.feedback.decide(this.current ?? null, false));
  }
  protected click(event: MouseEvent) {
    if (!(this.host instanceof HTMLButtonElement)) return;
    event.preventDefault();
    this.offer();
  }
  protected submit(event: Event) {
    if (event.target !== this.host || !(this.host instanceof HTMLFormElement)) return;
    event.preventDefault();
    if (this.host.checkValidity()) this.offer();
  }
  protected change(event: Event) {
    const field = this.host;
    if (event.target !== field || !(field instanceof HTMLInputElement || field instanceof HTMLSelectElement))
      return;
    const previous = this.previous();
    const check = field instanceof HTMLInputElement && field.type === 'checkbox';
    const value = check ? field.checked : field.value;
    const assign = (next: string | number | boolean) => {
      if (check) field.checked = Boolean(next);
      else field.value = String(next);
    };
    assign(previous);
    this.offer(() => assign(value));
  }
  private offer(prepare?: () => void) {
    if (this.feedback.pending() || this.host.matches(':disabled')) return;
    const readDetail = () => {
      const detail = this.detail();
      return typeof detail === 'string' ? detail : detail.value;
    };
    const title = this.title(),
      detail = readDetail(),
      previous = this.previous(),
      vault = this.sync.snapshot().vaultId,
      revision = this.sync.state().revision;
    const request: Confirmation = {
      title,
      detail,
      danger: this.danger(),
      valid: () =>
        this.host.isConnected &&
        !this.host.matches(':disabled') &&
        this.title() === title &&
        readDetail() === detail &&
        this.previous() === previous &&
        this.sync.snapshot().vaultId === vault &&
        (!request.danger || this.sync.state().revision === revision),
    };
    this.current = request;
    this.feedback.ask(request, () => {
      prepare?.();
      this.cvExecute.emit();
    });
  }
}
