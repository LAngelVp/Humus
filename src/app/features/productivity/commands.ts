import { SECTION_INFO, SectionId } from '../../core/models/shell';
import { pathKey, VaultSnapshot } from '../../core/models/vault';
export const sectionRoutes: Record<SectionId, string> = {
  hero: '/',
  vault: '/boveda',
  inspiration: '/inspiracion',
  resources: '/recursos',
  pipeline: '/pipeline',
};
export type Command = {
  key: string;
  label: string;
  group: string;
  section?: SectionId;
  route?: string;
  query?: Record<string, string>;
  action?: 'capture' | 'voice' | 'theme' | 'timer' | 'new-note';
};
export function commands(vault: VaultSnapshot, query: string): Command[] {
  const all: Command[] = [
    { key: 'capture', label: 'Capturar en Inbox', group: 'Acción', action: 'capture' },
    { key: 'new-note', label: 'Nueva nota', group: 'Acción', action: 'new-note', section: 'vault' },
    { key: 'voice', label: 'Captura por voz', group: 'Acción', action: 'voice' },
    { key: 'theme', label: 'Cambiar tema', group: 'Acción', action: 'theme' },
    { key: 'timer', label: 'Pomodoro', group: 'Acción', action: 'timer' },
    ...vault.config.sections.map(({ id }) => ({
      key: id,
      label: SECTION_INFO[id].title,
      section: id,
      group: 'Sección',
      route: sectionRoutes[id],
    })),
    ...vault.notes.map((note) => ({
      key: note.id,
      label: note.title,
      section: 'vault' as const,
      group: 'Nota',
      route: '/notas/' + note.id,
    })),
    ...vault.links.map((link) => ({
      key: link.id,
      label: link.title,
      section: 'inspiration' as const,
      group: 'Enlace',
      route: '/inspiracion',
      query: { enlace: link.id },
    })),
  ];
  return all.filter((item) => pathKey(`${item.label} ${item.group}`).includes(pathKey(query.trim())));
}
