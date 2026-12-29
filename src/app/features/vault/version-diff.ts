import { diffLines } from 'diff';
export function versionDiff(current: string, historical: string) {
  const changes = diffLines(current, historical, {
    stripTrailingCr: true,
    timeout: 250,
    maxEditLength: 5000,
  });
  if (!changes) return null;
  return changes.flatMap((part) => {
    const lines = part.value.split('\n');
    if (lines.at(-1) === '') lines.pop();
    return lines.map((text) => ({
      kind: part.added ? ('add' as const) : part.removed ? ('remove' as const) : ('same' as const),
      text,
    }));
  });
}
