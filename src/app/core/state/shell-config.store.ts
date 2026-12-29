import { computed, Injectable, signal } from '@angular/core';
import { MotionLevel, PRESETS, PresetId, SECTION_ORDER, SectionId, sectionsFor, ShellPreferences } from '../models/shell';

@Injectable({ providedIn: 'root' })
export class ShellConfigStore {
  private readonly state = signal<ShellPreferences>({ theme: 'crimson', glassOpacity: 0.03, motion: 'full', sections: sectionsFor(SECTION_ORDER) });
  readonly config = this.state.asReadonly();
  readonly sections = computed(() => this.config().sections);
  readonly visible = computed(() => this.sections().filter(section => section.enabled).map(section => section.id));
  readonly preset = computed(() => PRESETS.find(preset => sectionsFor(preset.visible).every((item, index) => {
    const actual = this.sections()[index];
    return actual.id === item.id && actual.enabled === item.enabled;
  })) ?? null);
  applyPreset(id: PresetId): void {
    const preset = PRESETS.find(candidate => candidate.id === id);
    if (preset) this.state.update(previous => ({ ...previous, sections: sectionsFor(preset.visible) }));
  }
  toggle(id: SectionId): void {
    this.state.update(previous => ({ ...previous, sections: previous.sections.map(item => item.id === id ? { ...item, enabled: !item.enabled } : item) }));
  }
  move(from: number, to: number): void {
    const sections = [...this.sections()];
    if (![from, to].every(index => Number.isInteger(index) && index >= 0 && index < sections.length) || from === to) return;
    const [item] = sections.splice(from, 1);
    sections.splice(to, 0, item);
    this.state.update(previous => ({ ...previous, sections }));
  }
  setAppearance(change: Partial<Pick<ShellPreferences, 'theme' | 'glassOpacity'>>): void {
    this.state.update(previous => ({ ...previous, ...change }));
  }
  setMotion(motion: MotionLevel): void { this.state.update(previous => ({ ...previous, motion })); }
}