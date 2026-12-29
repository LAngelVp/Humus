import { Directive, effect, ElementRef, inject } from '@angular/core';
import { SmoothScrollService } from '../../core/services/smooth-scroll.service';

@Directive({ selector: '[cvReveal]', host: { '(pointermove)': 'spotlight($event)' } })
export class RevealDirective {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly scroll = inject(SmoothScrollService);
  private revealed = false;
  constructor() {
    effect(onCleanup => {
      const element = this.element;
      if (this.scroll.effectiveMotion() !== 'full' || this.revealed || typeof IntersectionObserver === 'undefined') {
        delete element.dataset['reveal']; return;
      }
      if (element.getBoundingClientRect().top < window.innerHeight) { this.revealed = true; return; }
      element.dataset['reveal'] = 'waiting';
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        this.revealed = true; element.dataset['reveal'] = 'shown'; observer.disconnect();
      });
      observer.observe(element);
      onCleanup(() => { observer.disconnect(); delete element.dataset['reveal']; });
    });
  }
  protected spotlight(event: PointerEvent): void {
    if (this.scroll.effectiveMotion() !== 'full' || !window.matchMedia?.('(pointer: fine)').matches) return;
    const box = this.element.getBoundingClientRect();
    this.element.style.setProperty('--pointer-x', `${event.clientX - box.left}px`);
    this.element.style.setProperty('--pointer-y', `${event.clientY - box.top}px`);
  }
}