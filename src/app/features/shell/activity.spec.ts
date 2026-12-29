import { emptyVault, newNote, newPiece, snapshotSchema, uid } from '../../core/models/vault';
import { derivePieces } from '../../core/services/notes.service';
import { settleTimer } from '../../core/services/pomodoro.service';
import { activityDay, activityDays } from './activity';
describe('producción del creador', () => {
  it('cuenta 84 días civiles y usa el fin del sprint aun cuando se reconcilia al día siguiente', () => {
    const today = new Date(2027, 0, 2, 12),
      prior = new Date(2027, 0, 1, 23, 55).toISOString(),
      base = emptyVault(),
      legacy = uid<'interval'>();
    const settled = settleTimer(
      { ...base.pomodoro, completedFocusIds: [legacy], clock: { status: 'running', endsAt: prior } },
      today.getTime(),
    );
    const note = { ...newNote('Ideas/A.md', 'A'), updatedAt: prior },
      piece = {
        ...newPiece('Publicado', 'published', 0),
        updatedAt: today.toISOString(),
        publishedAt: prior,
      };
    const cells = activityDays({ ...base, notes: [note], pipeline: [piece], pomodoro: settled }, today);
    expect(cells).toHaveLength(84);
    expect(cells.at(-1)).toMatchObject({ day: activityDay(today), total: 0 });
    expect(cells.at(-2)).toMatchObject({ notes: 1, pieces: 1, focus: 1, total: 3 });
    expect(
      activityDays({ ...base, pipeline: [{ ...piece, publishedAt: undefined }] }, today).at(-1)?.pieces,
    ).toBe(1);
    expect(settled.completedFocusAt?.[legacy]).toBeUndefined();
  });
  it('deriva cuatro formatos una sola vez, preserva UUID y planificación al volver a derivar', () => {
    const note = newNote('Ideas/Matriz.md', 'Matriz'),
      other = newPiece('Existente', 'idea', 0),
      base = { ...emptyVault(), notes: [note], pipeline: [other] };
    const next = derivePieces(base, note.id);
    expect(snapshotSchema.safeParse(next).success).toBe(true);
    expect(next.pipeline[0]).toBe(other);
    expect(next.pipeline.slice(1).map((item) => [item.noteId, item.position, item.scheduledFor])).toEqual(
      [1, 2, 3, 4].map((position) => [note.id, position, null]),
    );
    const changed = {
      ...next,
      notes: [{ ...note, title: 'Renombrada' }],
      pipeline: next.pipeline.map((piece, index) =>
        index === 1 ? { ...piece, title: 'Ajustada', scheduledFor: '2027-01-05' } : piece,
      ),
    };
    expect(derivePieces(changed, note.id)).toBe(changed);
  });
});
