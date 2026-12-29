import { Injectable, signal } from '@angular/core';
export type ToolMode = 'palette' | 'capture' | 'timer';
export interface ToolRequest {
  mode: ToolMode;
  trigger: HTMLElement | null;
  voice: boolean;
}
@Injectable({ providedIn: 'root' })
export class GlobalTools {
  private readonly pending = signal<ToolRequest | null>(null);
  readonly request = this.pending.asReadonly();
  open(mode: ToolMode, trigger: Event | HTMLElement | null, voice = false) {
    const element = trigger instanceof Event ? trigger.currentTarget : trigger;
    this.pending.set({ mode, trigger: element instanceof HTMLElement ? element : null, voice });
  }
  clear() {
    this.pending.set(null);
  }
}
