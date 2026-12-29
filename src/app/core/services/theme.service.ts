import { computed, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { ThemeId } from '../models/shell';
import { ShellConfigStore } from '../state/shell-config.store';
import { ActionFeedback } from '../state/action-feedback';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly feedback = inject(ActionFeedback);
  private readonly store = inject(ShellConfigStore);
  private readonly root = inject(DOCUMENT).documentElement;
  readonly theme = computed(() => this.store.config().theme);
  private readonly draft = signal<number | null>(null);
  private pending: number | null = null;
  private serial = 0;
  readonly opacityError = signal('');
  readonly glassOpacity = computed(() => this.draft() ?? this.store.config().glassOpacity);
  constructor() {
    effect(() => {
      this.root.dataset['theme'] = this.theme();
      this.root.style.setProperty('--glass-opacity', String(this.glassOpacity()));
    });
  }
  setTheme(theme: ThemeId): void {
    this.store.setAppearance({ theme });
  }
  previewGlassOpacity(opacity: number): void {
    if (!Number.isFinite(opacity)) return;
    this.serial++;
    this.pending = Math.round(Math.min(0.12, Math.max(0.02, opacity)) * 100) / 100;
    this.opacityError.set('');
    this.draft.set(this.pending);
  }
  setGlassOpacity(opacity: number): void {
    if (!Number.isFinite(opacity)) return;
    this.previewGlassOpacity(opacity);
    this.commitGlassOpacity();
  }
  commitGlassOpacity(): void {
    const value = this.pending,
      ticket = this.serial;
    if (value === null) return;
    this.pending = null;
    void this.store.setAppearance({ glassOpacity: value }).then((result) => {
      if (ticket !== this.serial) return;
      this.draft.set(null);
      if (!result.ok) this.opacityError.set('No se pudo guardar la opacidad.');
    });
  }
  confirmGlassOpacity(): void {
    const value = this.pending,
      ticket = this.serial;
    if (value === null || this.feedback.pending()) return;
    this.feedback.ask(
      {
        title: 'Guardar opacidad',
        detail: `Opacidad del cristal: ${Math.round(value * 100)} %.`,
        valid: () => ticket === this.serial && this.pending === value,
        cancel: () => {
          if (ticket === this.serial) {
            this.pending = null;
            this.draft.set(null);
          }
        },
      },
      () => this.commitGlassOpacity(),
    );
  }
}
