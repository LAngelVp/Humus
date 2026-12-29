import {
  Id,
  newPiece,
  now,
  pathKey,
  PipelineItem,
  Stage,
  stages,
  VaultSnapshot,
} from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { relocateNotes, removeNotes } from './folder-operations';

export type BatchAction =
  | { kind: 'delete' }
  | { kind: 'move'; folder: string }
  | { kind: 'pin'; value: boolean }
  | { kind: 'tags'; add: boolean; values: readonly string[] }
  | { kind: 'stage'; value: Stage | null };

export function applyBatch(
  vault: VaultSnapshot,
  selection: readonly Id<'note'>[],
  action: BatchAction,
  parser: MarkdownParserService,
): VaultSnapshot {
  const ids = new Set(selection),
    selected = vault.notes.filter((note) => ids.has(note.id));
  if (!ids.size || selected.length !== ids.size)
    throw Error('La selección cambió. Revisa las notas antes de continuar.');
  if (action.kind === 'delete') return removeNotes(vault, ids);
  if (action.kind === 'move') return relocateNotes(vault, ids, action.folder, parser);
  if (action.kind === 'pin') {
    const old = vault.pinnedNoteIds ?? [],
      pins = action.value ? [...new Set([...old, ...ids])] : old.filter((id) => !ids.has(id));
    return pins.length === old.length ? vault : { ...vault, pinnedNoteIds: pins };
  }
  const time = now();
  if (action.kind === 'tags') {
    const clean = (value: string) => value.trim().replace(/^#+/, '').normalize('NFC');
    const values = new Map<string, string>();
    for (const tag of action.values.map(clean)) {
      const key = pathKey(tag);
      if (tag && !values.has(key)) values.set(key, tag);
    }
    if (!values.size || [...values.values()].some((tag) => /[\r\n\x00-\x1f]/.test(tag)))
      throw Error('Indica al menos una etiqueta válida.');
    const notes = vault.notes.map((note) => {
      if (!ids.has(note.id)) return note;
      const current = new Set(note.tags.map((tag) => pathKey(clean(tag))));
      const tags = action.add
        ? [...note.tags, ...[...values].filter(([key]) => !current.has(key)).map(([, tag]) => tag)]
        : note.tags.filter((tag) => !values.has(pathKey(clean(tag))));
      return tags.length === note.tags.length ? note : { ...note, tags, updatedAt: time };
    });
    return { ...vault, notes };
  }
  const stage = action.value;
  const linked = (piece: PipelineItem) => piece.noteId !== null && ids.has(piece.noteId);
  if (stage === null)
    return {
      ...vault,
      pipeline: vault.pipeline.map((piece) =>
        linked(piece) ? { ...piece, noteId: null, updatedAt: time } : piece,
      ),
    };
  const columns = stages.map((key) =>
    vault.pipeline
      .filter((piece) => piece.stage === key)
      .sort((left, right) => left.position - right.position),
  );
  const linkedNotes = new Set(vault.pipeline.filter(linked).map((piece) => piece.noteId));
  const created = selected
    .filter((note) => !linkedNotes.has(note.id))
    .map((note) => newPiece(note.title, stage, 0, note.id, time));
  const entering = columns.flat().filter((piece) => linked(piece) && piece.stage !== stage);
  const locations = new Map<Id<'piece'>, { stage: Stage; position: number }>();
  for (const [index, key] of stages.entries()) {
    const column =
      key === stage
        ? [...columns[index], ...entering, ...created]
        : columns[index].filter((piece) => !linked(piece));
    column.forEach((piece, position) => locations.set(piece.id, { stage: key, position }));
  }
  return {
    ...vault,
    pipeline: [...vault.pipeline, ...created].map((piece) => {
      const location = locations.get(piece.id)!;
      return location.stage === piece.stage && location.position === piece.position
        ? piece
        : { ...piece, ...location, updatedAt: time, ...(piece.stage!=='published'&&location.stage==='published'?{publishedAt:time}:{}) };
    }),
  };
}
