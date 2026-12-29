import { DestroyRef, inject, Injectable, signal } from '@angular/core';

export interface Confirmation {
  title: string;
  detail?: string;
  danger?: boolean;
  valid?: () => boolean;
  cancel?: () => void;
}

@Injectable({ providedIn: 'root' })
export class ActionFeedback {
  private readonly request = signal<Confirmation | null>(null);
  readonly pending = this.request.asReadonly();
  private execute?: () => void;
  private readonly notice = signal<{ text: string } | null>(null);
  readonly toast = this.notice.asReadonly();
  private timeout?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timeout));
  }

  ask(request: Confirmation, execute: () => void) {
    if (this.request()) return;
    this.execute = execute;
    this.request.set(request);
  }

  decide(request: Confirmation | null, accepted: boolean) {
    if (!request || this.request() !== request) return;
    const execute = this.execute;
    this.execute = undefined;
    this.request.set(null);
    if (!accepted) return request.cancel?.();
    if (request.valid && !request.valid()) {
      request.cancel?.();
      this.notify('La acción cambió. Revisa los datos y vuelve a intentarlo.');
      return;
    }
    execute?.();
  }

  notify(text: string) {
    if (!text.trim()) return;
    this.notice.set({ text });
    this.resume();
  }
  pause() {
    clearTimeout(this.timeout);
  }
  resume() {
    this.pause();
    if (this.notice()) this.timeout = setTimeout(() => this.dismiss(), 6500);
  }
  dismiss() {
    this.pause();
    this.notice.set(null);
  }
}
