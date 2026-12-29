import { DestroyRef, inject, Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ActionProgress {
  private readonly active = new Map<symbol, string>();
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly caption = signal('');
  readonly label = this.caption.asReadonly();
  private visibleUntil = 0;
  private hide?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.hide));
  }

  isPending(key: string) {
    return this.pending.has(key);
  }

  isFinishingDisplay() {
    return this.active.size === 0 && !!this.caption();
  }

  begin(label: string, lifetime?: DestroyRef): () => void {
    const ticket = Symbol();
    clearTimeout(this.hide);
    if (!this.active.size) this.visibleUntil = Date.now() + 200;
    this.active.set(ticket, label);
    this.caption.set(label);
    let unregister: (() => void) | undefined;
    const finish = () => {
      if (!this.active.delete(ticket)) return;
      unregister?.();
      if (this.active.size) {
        this.caption.set([...this.active.values()].at(-1)!);
        return;
      }
      const remaining = this.visibleUntil - Date.now();
      if (remaining > 0) this.hide = setTimeout(() => this.caption.set(''), remaining);
      else this.caption.set('');
    };
    unregister = lifetime?.onDestroy(finish);
    return finish;
  }

  run<Value>(label: string, work: () => Value | Promise<Value>, key?: string): Promise<Value> {
    const pending = key && this.pending.get(key);
    if (pending) return pending as Promise<Value>;
    const finish = this.begin(label);
    let accept!: (value: Value | PromiseLike<Value>) => void, reject!: (error: unknown) => void;
    const result = new Promise<Value>((resolve, fail) => {
      accept = resolve;
      reject = fail;
    });
    if (key) this.pending.set(key, result);
    const done = () => {
      if (key) this.pending.delete(key);
      finish();
    };
    void result.then(done, done);
    try {
      accept(work());
    } catch (error) {
      reject(error);
    }
    return result;
  }
}
