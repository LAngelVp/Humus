import { TestBed } from '@angular/core/testing';
import { PRESETS, SECTION_ORDER } from '../models/shell';
import { ThemeService } from '../services/theme.service';
import { ShellConfigStore } from './shell-config.store';
import { LOCAL_KEY } from '../adapters/vault-io';

beforeEach(() => localStorage.removeItem(LOCAL_KEY));

describe('ShellConfigStore', () => {
  for (const preset of PRESETS) {
    it(`aplica ${preset.label} sin tocar la apariencia`, () => {
      const store = TestBed.inject(ShellConfigStore);
      store.setAppearance({ theme: 'violet', glassOpacity: 0.11 }); store.setMotion('off'); store.applyPreset(preset.id);
      expect(store.visible()).toEqual(preset.visible);
      expect(store.sections().map(item => item.id)).toEqual([...preset.visible, ...SECTION_ORDER.filter(id => !preset.visible.includes(id))]);
      expect(store.preset()?.id).toBe(preset.id);
      expect(store.config()).toMatchObject({ theme: 'violet', glassOpacity: 0.11, motion: 'off' });
    });
  }
  it('conserva las secciones ocultas, admite un espacio vacío y rechaza posiciones inválidas', () => {
    const store = TestBed.inject(ShellConfigStore);
    for (const index of [-1, 5, NaN, 1.5]) store.move(0, index);
    expect(store.visible()).toEqual(SECTION_ORDER);
    store.toggle('vault'); store.move(1, 0); store.toggle('vault');
    expect(store.visible()[0]).toBe('vault'); expect(store.preset()).toBeNull();
    for (const id of SECTION_ORDER) store.toggle(id);
    expect(store.visible()).toEqual([]); expect(store.sections()).toHaveLength(5);
    store.toggle('resources'); expect(store.visible()).toEqual(['resources']);
  });
});

describe('ThemeService', () => {
  it('previsualiza el gesto sin escrituras y confirma únicamente el valor final',async()=>{
    const service=TestBed.inject(ThemeService),store=TestBed.inject(ShellConfigStore),save=vi.spyOn(store,'setAppearance');
    for(const value of [.04,.08,.12])service.previewGlassOpacity(value);
    TestBed.tick();expect(service.glassOpacity()).toBe(.12);expect(store.config().glassOpacity).toBe(.03);expect(save).not.toHaveBeenCalled();
    service.commitGlassOpacity();service.commitGlassOpacity();await Promise.resolve();expect(save).toHaveBeenCalledExactlyOnceWith({glassOpacity:.12});expect(store.config().glassOpacity).toBe(.12);
  });
  it('proyecta el tema y el alfa, limita extremos y descarta valores no finitos', () => {
    const service = TestBed.inject(ThemeService); TestBed.tick();
    expect(document.documentElement.dataset['theme']).toBe('crimson'); expect(service.glassOpacity()).toBe(0.03);
    service.setTheme('violet'); service.setGlassOpacity(4); TestBed.tick();
    expect(document.documentElement.dataset['theme']).toBe('violet');
    expect(document.documentElement.style.getPropertyValue('--glass-opacity')).toBe('0.12');
    for (const invalid of [NaN, Infinity, -Infinity]) service.setGlassOpacity(invalid);
    expect(service.glassOpacity()).toBe(0.12);
    service.setGlassOpacity(-1); expect(service.glassOpacity()).toBe(0.02);
  });
});