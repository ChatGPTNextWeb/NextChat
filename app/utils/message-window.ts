// Read the visible range across context, history, and preview messages.
export function sliceMessageWindow<T>(
  groups: readonly (readonly T[])[],
  start: number,
  count: number,
): T[] {
  const result: T[] = [];
  for (const group of groups) {
    if (start >= group.length) {
      start -= group.length;
      continue;
    }

    const end = Math.min(group.length, start + count - result.length);
    for (let i = start; i < end; i++) {
      result.push(group[i]);
    }
    if (result.length === count) break;
    start = 0;
  }
  return result;
}
