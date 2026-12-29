import { computed, DOCUMENT, effect, inject, Injectable } from '@angular/core';
import { ThemeId } from '../models/shell';
import { ShellConfigStore } from '../state/shell-config.store';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly store = inject(ShellConfigStore);
  private readonly root = inject(DOCUMENT).documentElement;
  readonly theme = computed(() => this.store.config().theme);
  readonly glassOpacity = computed(() => this.store.config().glassOpacity);
  constructor() {
    effect(() => {
      this.root.dataset['theme'] = this.theme();
      this.root.style.setProperty('--glass-opacity', String(this.glassOpacity()));
    });
  }
  setTheme(theme: ThemeId): void { this.store.setAppearance({ theme }); }
  setGlassOpacity(opacity: number): void {
    if (Number.isFinite(opacity)) this.store.setAppearance({ glassOpacity: Math.round(Math.min(0.12, Math.max(0.02, opacity)) * 100) / 100 });
  }
}