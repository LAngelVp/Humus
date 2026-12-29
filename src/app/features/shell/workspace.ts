import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, DOCUMENT, inject, signal, viewChild } from '@angular/core';
import { SECTION_INFO, SectionId } from '../../core/models/shell';
import { visibleHeroTitle } from '../../core/models/vault';
import { SmoothScrollService } from '../../core/services/smooth-scroll.service';
import { ThemeService } from '../../core/services/theme.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { NotesService } from '../../core/services/notes.service';
import { Router,RouterLink } from '@angular/router';
import { ToolButtons } from '../../shared/ui/tool-buttons';
import { GlobalTools } from '../../core/state/global-tools';
import { ShellConfigStore } from '../../core/state/shell-config.store';
import { ActionProgress } from '../../core/state/action-progress';
import { RevealDirective } from '../../shared/directives/reveal';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { IconComponent } from '../../shared/ui/icon';
import { SettingsPanel } from './settings-panel';
import {ActivityHeatmap} from './activity-heatmap';

@Component({
  selector: 'cv-workspace',
  imports: [IconComponent, SettingsPanel, RevealDirective, RouterLink, ToolButtons,ActivityHeatmap, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './workspace.html',
  styleUrl: './workspace.css',
})
export class Workspace {
  private readonly actions = inject(ActionProgress);
  protected readonly store = inject(ShellConfigStore);
  protected readonly theme = inject(ThemeService);
  protected readonly sync = inject(VaultSyncService);
  protected readonly notes = inject(NotesService);
  private readonly router = inject(Router);
  protected readonly tools = inject(GlobalTools);
  protected readonly destinations = {
    vault: '/boveda',
    inspiration: '/inspiracion',
    resources: '/recursos',
    pipeline: '/pipeline',
  } as const;
  protected readonly editingHero = signal(false);
  protected readonly hero = computed(() => {
    const hero = this.sync.snapshot().config.hero;
    return { ...hero, title: visibleHeroTitle(hero.title) };
  });
  protected async newNote() {
    return this.actions.run('Creando nota…', async () => {
    const id = await this.notes.create();
    if (id) await this.router.navigate(['/notas', id]);
    }, 'workspace:new-note');
  }
  protected toggleHero(){if(this.editingHero())this.editingHero.set(false);else void this.actions.run('Editando cabecera…',()=>this.editingHero.set(true));}
  protected async setHero(title: string, subtitle: string, weeklyFocus: string, animatedBackground: boolean) {
    if (!title.trim()) return;
    const res = await this.actions.run('Guardando cabecera…', () => this.sync.edit((v) => ({
      ...v,
      config: { ...v.config, hero: { title: title.trim(), subtitle, weeklyFocus, animatedBackground } },
    })), 'workspace:save-hero');
    if (res.ok) this.editingHero.set(false);
  }
  protected readonly scroll = inject(SmoothScrollService);
  private readonly doc = inject(DOCUMENT);
  private readonly panel = viewChild.required(SettingsPanel);
  private readonly selected = signal<SectionId | null>(null);
  private manualTarget = false;
  protected readonly info = SECTION_INFO;
  protected readonly modules = computed(() => this.store.visible().filter((id) => id !== 'hero'));
  protected readonly active = computed(() => {
    const id = this.selected();
    return id && this.store.visible().includes(id) ? id : this.store.visible()[0];
  });
  protected readonly motionLabel = computed(
    () => ({ full: 'Completo', reduced: 'Reducido', off: 'Desactivado' })[this.scroll.effectiveMotion()],
  );
  protected readonly date = new Intl.DateTimeFormat('es', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  constructor() {
    const cleanup = new AbortController();
    afterNextRender(() => {
      const win = this.doc.defaultView;
      if (!win) return;
      this.scroll.attach(win);
      const options = { passive: true, signal: cleanup.signal };
      const release = () => {
        this.manualTarget = false;
      };
      for (const event of ['wheel', 'touchstart', 'pointerdown'])
        win.addEventListener(event, release, options);
      win.addEventListener(
        'keydown',
        (event) => {
          if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(event.key))
            release();
        },
        options,
      );
      win.addEventListener(
        'scroll',
        () => {
          if (this.manualTarget) return;
          const sections = this.store
            .visible()
            .map((id) => ({ id, top: this.doc.getElementById(id)?.getBoundingClientRect().top ?? Infinity }));
          const reached = sections.filter((item) => item.top < Math.max(130, win.innerHeight * 0.4));
          const lastTop = reached.at(-1)?.top;
          this.selected.set(reached.find((item) => item.top === lastTop)?.id ?? sections[0]?.id ?? null);
        },
        options,
      );
      const hash = win.location.hash.slice(1);
      const target = this.store.visible().find((id) => id === hash);
      if (target) this.go(target);
    });
    inject(DestroyRef).onDestroy(() => {
      cleanup.abort();
      this.scroll.detach();
    });
  }

  protected settings(event: Event, section?: SectionId): void {
    if (event.currentTarget instanceof HTMLElement) this.panel().open(event.currentTarget, section);
  }
  protected go(id: SectionId, event?: Event, menu?: HTMLDetailsElement): void {
    event?.preventDefault();
    if (menu) menu.open = false;
    const target = this.doc.getElementById(id);
    if (!target) return;
    this.selected.set(id);
    this.manualTarget = true;
    const win = this.doc.defaultView;
    win?.history.replaceState(win.history.state, '', `#${id}`);
    target.focus({ preventScroll: true });
    this.scroll.scrollTo(target);
  }
  protected closeMenu(menu: HTMLDetailsElement): void {
    if (!menu.open) return;
    menu.open = false;
    menu.querySelector('summary')?.focus();
  }
}