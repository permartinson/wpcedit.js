import type { AddressMap } from "../rom/AddressMap.js";
import { PAGE_LENGTH } from "../rom/layout.js";
import { endOfContent, findMarker } from "./marker.js";
import { changedRanges, subtractRanges } from "./ranges.js";
import type { Range } from "./ranges.js";
import type { KnownArea, SpaceArea } from "./SpaceArea.js";

/** Free space starts this many bytes after the last byte in use in a page. */
const FREE_MARGIN = 16;
/** A free area is at least this many bytes. */
const MIN_FREE = 16;

/** What `mapAreas()` puts together. */
export interface MapSources {
  readonly original: Uint8Array;
  readonly current: Uint8Array;
  readonly originalFree: readonly Range[];
  readonly known: readonly KnownArea[];
  /** The marked areas in the ROM as it is now. */
  readonly added: readonly Range[];
  /** The areas of new data that nothing points to yet. */
  readonly reserved: readonly Range[];
  /** The areas that `RomSpace.release()` has made free. */
  readonly released: readonly Range[];
}

/** The marker and what WPCEdit has added after it, in each page that has one. */
export function markedAreas(data: Uint8Array, addresses: AddressMap): Range[] {
  return bankedPages(addresses)
    .map((page) => findMarker(data, addresses, page))
    .filter((area) => area !== undefined);
}

/** The free space at the end of each banked page, by the rule in `RomSpace`. */
export function freeSpaceAtEnds(
  data: Uint8Array,
  addresses: AddressMap,
  known: readonly KnownArea[],
): Range[] {
  return bankedPages(addresses)
    .map((page) => {
      const pageStart = page * PAGE_LENGTH;
      const end = pageStart + PAGE_LENGTH;
      const knownEnds = known
        .filter((area) => area.start < end && area.end > pageStart)
        .map((area) => Math.min(area.end, end));
      const usedEnd = knownEnds.reduce((a, b) => Math.max(a, b), endOfContent(data, page));
      // There is already a margin before the marker, so none is needed after the added data.
      const marked = findMarker(data, addresses, page);
      return { start: marked ? Math.max(usedEnd, marked.end) : usedEnd + FREE_MARGIN, end };
    })
    .filter(isLargeEnough);
}

function bankedPages({ bankedPageCount }: AddressMap): number[] {
  return Array.from({ length: bankedPageCount }, (_, page) => page);
}

function isLargeEnough({ start, end }: Range): boolean {
  return end - start >= MIN_FREE;
}

/** Lays out the used, free and unknown areas in order, without gaps or overlaps. */
export function mapAreas(sources: MapSources): SpaceArea[] {
  const { original, current, originalFree, added, reserved } = sources;
  const size = current.length;
  const known = sources.known
    .map(({ start, end, use }) => ({ start: Math.max(0, start), end: Math.min(size, end), use }))
    .filter(({ start, end }) => end > start)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const changed = [
    ...originalFree.flatMap((range) => changedRanges(original, current, range)),
    ...reserved,
  ];
  const free = subtractRanges(
    [...originalFree, ...sources.released],
    [...added, ...changed, ...known],
  ).filter(isLargeEnough);
  // Where areas start at the same place, the first in this list wins.
  const found: SpaceArea[] = [
    ...added.map((range) => ({ ...range, kind: "used" as const, use: "added" as const })),
    ...known.map((area) => ({ ...area, kind: "used" as const })),
    ...changed.map((range) => ({ ...range, kind: "used" as const, use: "changed" as const })),
    ...free.map((range) => ({ ...range, kind: "free" as const })),
  ];
  return fillGaps(
    found.sort((a, b) => a.start - b.start),
    size,
  );
}

/** Cuts off overlaps, puts `unknown` areas in the gaps and joins equal neighbours. */
function fillGaps(sorted: readonly SpaceArea[], size: number): SpaceArea[] {
  const areas: SpaceArea[] = [];
  let position = 0;
  const add = (area: SpaceArea) => {
    const last = areas[areas.length - 1];
    if (last?.kind === area.kind && last.use === area.use) {
      areas[areas.length - 1] = { ...last, end: area.end };
    } else {
      areas.push(area);
    }
    position = area.end;
  };
  for (const area of sorted) {
    if (area.start > position) {
      add({ start: position, end: area.start, kind: "unknown" });
    }
    if (area.end > position) {
      add({ ...area, start: position });
    }
  }
  if (position < size) {
    add({ start: position, end: size, kind: "unknown" });
  }
  return areas;
}
