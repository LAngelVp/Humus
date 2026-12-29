export type SectionId = 'hero' | 'vault' | 'inspiration' | 'resources' | 'pipeline';
export type ThemeId = 'crimson' | 'violet';
export type MotionLevel = 'off' | 'reduced' | 'full';
export type PresetId = 'complete' | 'writing' | 'inspiration' | 'production';
export interface SectionSetting { readonly id: SectionId; readonly enabled: boolean; }
export interface ShellPreferences {
  readonly sections: readonly SectionSetting[];
  readonly theme: ThemeId;
  readonly motion: MotionLevel;
  readonly glassOpacity: number;
}
export const SECTION_ORDER: readonly SectionId[] = ['hero', 'vault', 'inspiration', 'resources', 'pipeline'];
export const SECTION_INFO = {
  hero: { title: 'Centro de mando', nav: 'Inicio', code: '00' },
  vault: { title: 'Bóveda de ideas', nav: 'Bóveda', code: '01' },
  inspiration: { title: 'Hub de inspiración', nav: 'Inspiración', code: '02' },
  resources: { title: 'Banco de hooks', nav: 'Recursos', code: '03' },
  pipeline: { title: 'Pipeline editorial', nav: 'Pipeline', code: '04' },
} as const satisfies Record<SectionId, { title: string; nav: string; code: string }>;
export const PRESETS: readonly { readonly id: PresetId; readonly label: string; readonly visible: readonly SectionId[] }[] = [
  { id: 'complete', label: 'Modo Completo', visible: SECTION_ORDER },
  { id: 'writing', label: 'Solo Escritura', visible: ['vault'] },
  { id: 'inspiration', label: 'Solo Inspiración', visible: ['inspiration'] },
  { id: 'production', label: 'Producción', visible: ['pipeline', 'vault', 'resources'] },
];
export function sectionsFor(visible: readonly SectionId[]): SectionSetting[] {
  return [...visible, ...SECTION_ORDER.filter(id => !visible.includes(id))].map(id => ({ id, enabled: visible.includes(id) }));
}