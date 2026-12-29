import { computed, DestroyRef, DOCUMENT, effect, inject, Injectable, InjectionToken, NgZone, signal } from '@angular/core';
import Lenis from 'lenis';
import { ShellConfigStore } from '../state/shell-config.store';

type Viewport = Window | HTMLElement;
type Engine = Pick<Lenis, 'raf' | 'destroy' | 'scrollTo'>;
export const CREATE_LENIS = new InjectionToken<(viewport: Viewport) => Engine>('create Lenis', {
  providedIn: 'root', factory: () => viewport => new Lenis({ wrapper: viewport, autoRaf: false,
    prevent: element => element.matches('dialog, textarea, [data-native-scroll]') }),
});

@Injectable({ providedIn: 'root' })
export class SmoothScrollService {
  private readonly doc = inject(DOCUMENT);
  private readonly win = this.doc.defaultView;
  private readonly zone = inject(NgZone);
  private readonly create = inject(CREATE_LENIS);
  private readonly config = inject(ShellConfigStore);
  private readonly reduced = signal(false);
  private readonly fraction = signal(0);
  readonly progress = this.fraction.asReadonly();
  readonly effectiveMotion = computed(() => {
    const level = this.config.config().motion;
    return level === 'full' && this.reduced() ? 'reduced' : level;
  });
  private viewport: Viewport | null = null;
  private media?: MediaQueryList;
  private observer?: ResizeObserver;
  private engine?: Engine;
  private frame?: number;
  private readonly holds = new Set<symbol>();
  private readonly onMedia = () => this.reduced.set(this.media?.matches ?? false);
  private readonly measure = () => {
    const viewport = this.viewport;
    if (!viewport || !this.win) return;
    const element = viewport instanceof HTMLElement ? viewport : this.doc.documentElement;
    const offset = viewport instanceof HTMLElement ? viewport.scrollTop : this.win.scrollY;
    const range = element.scrollHeight - (viewport instanceof HTMLElement ? viewport.clientHeight : this.win.innerHeight);
    this.fraction.set(range > 0 ? Math.max(0, Math.min(1, offset / range)) : 0);
  };

  constructor() {
    effect(() => {
      const motion = this.effectiveMotion();
      this.doc.documentElement.dataset['motion'] = motion;
      this.zone.runOutsideAngular(() => this.reconcile());
    });
    inject(DestroyRef).onDestroy(() => this.detach());
  }

  attach(viewport: Viewport): void {
    if (viewport === this.viewport || !this.win) return;
    this.detach(); this.viewport = viewport;
    this.zone.runOutsideAngular(() => {
      this.media = this.win?.matchMedia?.('(prefers-reduced-motion: reduce)');
      this.onMedia(); this.media?.addEventListener('change', this.onMedia);
      viewport.addEventListener('scroll', this.measure, { passive: true });
      this.win?.addEventListener('resize', this.measure);
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(this.measure);
        this.observer.observe(viewport instanceof HTMLElement ? viewport : this.doc.body);
      }
      this.measure(); this.reconcile();
    });
  }

  scrollTo(target: HTMLElement | number): void {
    if (!this.viewport || this.holds.size) return;
    const margin = typeof target === 'number' ? 0 : parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    if (this.engine) this.engine.scrollTo(target, { offset: -margin });
    else if (typeof target === 'number') this.viewport.scrollTo({ top: target, behavior: 'instant' });
    else target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  suspend(): () => void {
    const token = Symbol(); this.holds.add(token); this.stopEngine();
    return () => { if (this.holds.delete(token)) this.zone.runOutsideAngular(() => this.reconcile()); };
  }

  detach(): void {
    this.stopEngine(); this.viewport?.removeEventListener('scroll', this.measure);
    this.win?.removeEventListener('resize', this.measure); this.media?.removeEventListener('change', this.onMedia);
    this.observer?.disconnect(); this.observer = undefined; this.media = undefined;
    this.viewport = null; this.holds.clear(); this.fraction.set(0);
  }

  private reconcile(): void {
    if (!this.viewport || !this.win?.requestAnimationFrame || typeof ResizeObserver === 'undefined' || this.holds.size || this.effectiveMotion() !== 'full') {
      this.stopEngine(); return;
    }
    if (this.engine) return;
    this.engine = this.create(this.viewport);
    const tick = (time: number) => {
      if (!this.engine) return;
      this.engine.raf(time); this.frame = this.win!.requestAnimationFrame(tick);
    };
    this.frame = this.win.requestAnimationFrame(tick);
  }

  private stopEngine(): void {
    if (this.frame !== undefined) this.win?.cancelAnimationFrame(this.frame);
    this.frame = undefined; this.engine?.destroy(); this.engine = undefined;
  }
}