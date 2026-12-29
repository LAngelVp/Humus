import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ShellConfigStore } from '../state/shell-config.store';
import { CREATE_LENIS, SmoothScrollService } from './smooth-scroll.service';
import { LOCAL_KEY } from '../adapters/vault-io';

describe('SmoothScrollService', () => {
  const engine = { raf: vi.fn(), destroy: vi.fn(), scrollTo: vi.fn() };
  let service: SmoothScrollService;
  let media: EventTarget & { matches: boolean };
  let viewport: HTMLElement;
  const create = vi.fn(() => engine);
  const disconnect = vi.fn();
  beforeEach(() => {
    localStorage.removeItem(LOCAL_KEY);
    vi.clearAllMocks(); media = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('matchMedia', () => media);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect; });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 41)); vi.stubGlobal('cancelAnimationFrame', vi.fn());
    TestBed.configureTestingModule({ providers: [{ provide: CREATE_LENIS, useValue: create }] });
    service = TestBed.inject(SmoothScrollService); viewport = document.createElement('div');
    Object.defineProperties(viewport, { scrollHeight: { value: 300, configurable: true }, clientHeight: { value: 100 } });
    service.attach(viewport); TestBed.tick();
  });
  afterEach(() => { service.detach(); vi.unstubAllGlobals(); });

  it('no duplica el ciclo y mide inicio, mitad, final y ausencia de recorrido', () => {
    service.attach(viewport); expect(create).toHaveBeenCalledTimes(1); expect(service.progress()).toBe(0);
    for (const [top, expected] of [[100, 0.5], [200, 1]]) {
      viewport.scrollTop = top; viewport.dispatchEvent(new Event('scroll')); expect(service.progress()).toBe(expected);
    }
    Object.defineProperty(viewport, 'scrollHeight', { value: 100 }); viewport.dispatchEvent(new Event('scroll'));
    expect(service.progress()).toBe(0);
  });
  it('respeta el sistema en caliente y off prevalece', () => {
    media.matches = true; media.dispatchEvent(new Event('change')); TestBed.tick();
    expect(service.effectiveMotion()).toBe('reduced'); expect(engine.destroy).toHaveBeenCalledTimes(1);
    TestBed.inject(ShellConfigStore).setMotion('off'); media.matches = false; media.dispatchEvent(new Event('change')); TestBed.tick();
    expect(service.effectiveMotion()).toBe('off'); expect(create).toHaveBeenCalledTimes(1);
  });
  it('suspende por propietario y libera observador, frame y listeners al desmontar', () => {
    const first = service.suspend(), second = service.suspend();
    first(); first(); expect(create).toHaveBeenCalledTimes(1); second(); expect(create).toHaveBeenCalledTimes(2);
    service.detach(); expect(disconnect).toHaveBeenCalled(); expect(cancelAnimationFrame).toHaveBeenCalledWith(41);
    viewport.scrollTop = 100; viewport.dispatchEvent(new Event('scroll')); expect(service.progress()).toBe(0);
  });
});