/** A part of the ROM, from `start` up to (not including) `end`. */
export interface Range {
  readonly start: number;
  readonly end: number;
}

/** What is left of the ranges when the other ranges are cut out of them. */
export function subtractRanges(ranges: readonly Range[], cuts: readonly Range[]): Range[] {
  let left = [...ranges];
  for (const cut of cuts) {
    left = left.flatMap((range) => subtractRange(range, cut));
  }
  return left;
}

function subtractRange(range: Range, cut: Range): Range[] {
  if (cut.end <= range.start || cut.start >= range.end) {
    return [range];
  }
  const before = { start: range.start, end: cut.start };
  const after = { start: cut.end, end: range.end };
  return [before, after].filter(({ start, end }) => start < end);
}

/** The parts of a range where the bytes differ. */
export function changedRanges(before: Uint8Array, after: Uint8Array, range: Range): Range[] {
  const changed: Range[] = [];
  let start = range.start;
  while (start < range.end) {
    let end = start;
    while (end < range.end && before[end] !== after[end]) {
      end++;
    }
    if (end > start) {
      changed.push({ start, end });
    }
    start = end + 1;
  }
  return changed;
}
