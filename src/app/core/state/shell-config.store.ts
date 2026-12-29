import { computed, inject, Injectable } from '@angular/core';
import { MotionLevel, PRESETS, PresetId, SectionId, sectionsFor, ShellPreferences } from '../models/shell';
import { VaultSyncService } from '../services/vault-sync.service';
import { ActionProgress } from './action-progress';

@Injectable({ providedIn: 'root' })
export class ShellConfigStore {
  private readonly actions = inject(ActionProgress);
  private readonly sync = inject(VaultSyncService);
  readonly config = computed(() => this.sync.snapshot().config);
  private change(transform: (previous: ShellPreferences) => ShellPreferences) {
    return this.actions.run('Guardando configuración…', () => this.sync.edit(vault => ({...vault, config: {...vault.config, ...transform(vault.config)}})));
  }
  readonly sections = computed(() => this.config().sections);
  readonly visible = computed(() => this.sections().filter(section => section.enabled).map(section => section.id));
  readonly preset = computed(() => PRESETS.find(preset => sectionsFor(preset.visible).every((item, index) => {
    const actual = this.sections()[index];
    return actual.id === item.id && actual.enabled === item.enabled;
  })) ?? null);
  applyPreset(id: PresetId): void {
    const preset = PRESETS.find(candidate => candidate.id === id);
    if (preset) this.change(previous => ({ ...previous, sections: sectionsFor(preset.visible) }));
  }
  toggle(id: SectionId): void {
    this.change(previous => ({ ...previous, sections: previous.sections.map(item => item.id === id ? { ...item, enabled: !item.enabled } : item) }));
  }
  move(from: number, to: number): void {
    const sections = [...this.sections()];
    if (![from, to].every(index => Number.isInteger(index) && index >= 0 && index < sections.length) || from === to) return;
    const [item] = sections.splice(from, 1);
    sections.splice(to, 0, item);
    this.change(previous => ({ ...previous, sections }));
  }
  setAppearance(change: Partial<Pick<ShellPreferences, 'theme' | 'glassOpacity'>>) {
    return this.change(previous => ({ ...previous, ...change }));
  }
  setMotion(motion: MotionLevel): void { this.change(previous => ({ ...previous, motion })); }
}