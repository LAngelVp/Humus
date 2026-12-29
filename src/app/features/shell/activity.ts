import { VaultSnapshot } from '../../core/models/vault';
export const activityDay = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
export function activityDays(vault: VaultSnapshot, today = new Date()) {
  const days = Array.from({ length: 84 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 83 + index, 12);
      return { day: activityDay(date), date, notes: 0, focus: 0, pieces: 0, total: 0 };
    }),
    byDate = new Map(days.map((day) => [day.day, day]));
  const add = (stamp: string | undefined, kind: 'notes' | 'focus' | 'pieces') => {
    if (!stamp) return;
    const cell = byDate.get(activityDay(new Date(stamp)));
    if (cell) {
      cell[kind]++;
      cell.total++;
    }
  };
  for (const note of vault.notes) add(note.updatedAt, 'notes');
  for (const id of new Set(vault.pomodoro.completedFocusIds))
    add(vault.pomodoro.completedFocusAt?.[id], 'focus');
  for (const piece of vault.pipeline)
    if (piece.stage === 'published') add(piece.publishedAt ?? piece.updatedAt, 'pieces');
  return days;
}
