import { WPC } from "../resources/Constants.js";

/**
 * What an area of the ROM is: `used` by something the library knows
 * (strings, tables, images, fonts), `free` to write in, or `unknown`
 * (mostly the game's code), which is never written to.
 */
export type SpaceKind = "used" | "free" | "unknown";

/**
 * What a used area holds. `system` is the checksum and the 6809 vectors at
 * the end of the ROM; `changed` is bytes changed since the ROM was loaded
 * that the library doesn't know as a structure. `added` is the area that
 * `rom.strings.add()` writes in: its marker and the strings after it, also
 * in a ROM that was changed and saved earlier.
 */
export type SpaceUse =
  | "string"
  | "stringTable"
  | "pointerList"
  | "image"
  | "graphicsTable"
  | "font"
  | "fontTable"
  | "system"
  | "added"
  | "changed";

/** An area of the ROM, from `start` up to (not including) `end`. */
export interface SpaceArea {
  readonly start: number;
  readonly end: number;
  readonly kind: SpaceKind;
  /** For `used` areas: what is there. */
  readonly use?: SpaceUse;
}

/** How a 16 kB page of the ROM is used, in bytes. */
export interface PageSpace {
  /** The number of the page: its ROM position divided by 0x4000. */
  readonly page: number;
  /** The page number the game uses (the WPC page register). The fixed area has 0xFF. */
  readonly wpcPage: number;
  readonly used: number;
  readonly free: number;
  readonly unknown: number;
}

/** How the whole ROM is used, in bytes, and per page. */
export interface SpaceSummary {
  readonly size: number;
  readonly used: number;
  readonly free: number;
  readonly unknown: number;
  readonly pages: readonly PageSpace[];
}

/** A known structure, as `Rom` reports it to `RomSpace`. */
export interface KnownArea {
  readonly start: number;
  readonly end: number;
  readonly use: SpaceUse;
}

/** What `RomSpace` needs from the ROM. */
export interface SpaceSource {
  /** The data as it was loaded. */
  original(): Uint8Array;
  /** The data as it is now. */
  current(): Uint8Array;
  /** Everything the library knows in the ROM now. */
  known(): readonly KnownArea[];
  /** The first page number (the WPC page register of ROM position 0). */
  basePageIndex(): number;
}

/** Free space starts this many bytes after the last byte in use in a page. */
export const FREE_MARGIN = 16;
/** A free area is at least this many bytes. */
export const MIN_FREE = 16;

/**
 * The marker that `rom.strings.add()` writes the first time it writes in a
 * page: `WPCE`, the version of the marker, the page number the game uses
 * (the WPC page register) and the marker's own WPC address (2 bytes, high
 * byte first). Everything after it up to the end of the page is strings
 * written by WPCEdit and 0xFF.
 */
export const MARKER_TAG = [0x57, 0x50, 0x43, 0x45];
/** The version of the marker. */
export const MARKER_VERSION = 1;
/** The length of the marker in bytes. */
export const MARKER_LENGTH = 8;

/**
 * The bytes of a marker at a ROM position in a banked page, where
 * `wpcPage` is the page number the game uses.
 */
export function markerBytes(position: number, wpcPage: number): Uint8Array {
  const wpc = WPC.BaseCodeAddrPagedRom + (position % WPC.PageLength);
  return new Uint8Array([...MARKER_TAG, MARKER_VERSION, wpcPage, wpc >> 8, wpc & 0xff]);
}

/**
 * True if `bytes`, from `offset`, are a marker for the ROM position
 * `position` in the page that the game numbers `wpcPage`: the right tag,
 * version, page and address. Whether only strings and 0xFF follow is
 * checked by `findMarker()`.
 */
export function isMarker(
  bytes: Uint8Array,
  offset: number,
  position: number,
  wpcPage: number,
): boolean {
  if (offset < 0 || offset + MARKER_LENGTH > bytes.length) {
    return false;
  }
  const expected = markerBytes(position, wpcPage);
  return expected.every((b, i) => bytes[offset + i] == b);
}

/**
 * Finds the marker in a banked page of ROM data: the first one that is at
 * its own address, has the page's number, and is followed only by
 * zero-terminated strings and then 0xFF up to the end of the page. Returns
 * the area from the marker to the end of the last string, or null.
 */
export function findMarker(data: Uint8Array, pageStart: number, wpcPage: number): Range | null {
  const pageEnd = pageStart + WPC.PageLength;
  let tail = pageEnd;
  while (tail > pageStart && data[tail - 1] == 0xff) {
    tail--;
  }
  // The strings end with 0x00, so the last byte before the 0xFF must be one
  // (or the marker itself, when nothing has been written after it yet).
  // (The marker's own last byte can be 0xFF, so it can end after `tail`.)
  for (let pos = pageStart; pos < tail && pos + MARKER_LENGTH <= pageEnd; pos++) {
    if (data[pos] != MARKER_TAG[0] || !isMarker(data, pos, pos, wpcPage)) {
      continue;
    }
    const end = pos + MARKER_LENGTH;
    if (tail <= end) {
      return [pos, end];
    }
    if (data[tail - 1] == 0x00) {
      return [pos, tail];
    }
  }
  return null;
}

export type Range = [number, number];

/**
 * Subtracts ranges from sorted, non-overlapping ranges.
 */
function subtract(ranges: Range[], cut: Range[]): Range[] {
  let result = ranges;
  for (const [a, b] of cut) {
    const next: Range[] = [];
    for (const [s, e] of result) {
      if (b <= s || a >= e) {
        next.push([s, e]);
        continue;
      }
      if (s < a) {
        next.push([s, a]);
      }
      if (b < e) {
        next.push([b, e]);
      }
    }
    result = next;
  }
  return result;
}

/**
 * A map of the ROM: what is used, what is free and what is unknown.
 *
 * Free space follows one rule, worked out from 41 ROMs (see the README):
 * the 0xFF bytes at the end of a 16 kB page that the tools left when the
 * game's program didn't fill the page. Only banked pages count (not the
 * fixed area with the game's main code), only the 0xFF run that reaches
 * the end of the page, and only from 16 bytes after the last byte that
 * isn't 0xFF or that a known structure uses. The rule is applied to the
 * ROM as it was loaded; every byte changed since then, and everything the
 * library knows about now, is not free.
 *
 * A page where `rom.strings.add()` has written has a marker (see
 * `MARKER_TAG`). The marker and the strings after it are `added`, and in a
 * ROM loaded with a marker, free space starts right after the last added
 * string, without a new margin.
 */
export class RomSpace {
  private originalFree: Range[] | null = null;
  private cache: SpaceArea[] | null = null;
  private readonly reserved: Range[] = [];

  constructor(private readonly source: SpaceSource) {}

  /**
   * Forgets the map after the ROM data has changed.
   * @internal
   */
  public invalidate() {
    this.cache = null;
  }

  /**
   * Forgets everything, also the free space of the loaded ROM.
   * @internal
   */
  public reset() {
    this.originalFree = null;
    this.reserved.length = 0;
    this.cache = null;
  }

  /**
   * Marks an area as used by a change that the library makes but doesn't
   * know as a structure yet (a string from `add()` that nothing points to).
   * @internal
   */
  public reserve(start: number, end: number) {
    this.reserved.push([start, end]);
    this.cache = null;
  }

  /** The whole ROM as areas, in order, without gaps. */
  public areas(): readonly SpaceArea[] {
    if (this.cache === null) {
      this.cache = this.build();
    }
    return this.cache;
  }

  /** The free areas, in the whole ROM or in one page (ROM position / 0x4000). */
  public free(page?: number): SpaceArea[] {
    return this.areas().filter(
      (area) =>
        area.kind == "free" &&
        (page === undefined || Math.floor(area.start / WPC.PageLength) == page),
    );
  }

  /** How many bytes are used, free and unknown, in all and per page. */
  public summary(): SpaceSummary {
    const size = this.source.current().length;
    const fixedStart = size - WPC.NonpagedLength;
    const pages = Array.from({ length: size / WPC.PageLength }, (_, page) => ({
      page,
      wpcPage:
        page * WPC.PageLength >= fixedStart
          ? WPC.NonpagedBankIndicator
          : this.source.basePageIndex() + page,
      used: 0,
      free: 0,
      unknown: 0,
    }));
    for (const area of this.areas()) {
      // Areas can cross page borders: count each byte in its own page.
      for (let pos = area.start; pos < area.end;) {
        const page = Math.floor(pos / WPC.PageLength);
        const end = Math.min(area.end, (page + 1) * WPC.PageLength);
        pages[page][area.kind] += end - pos;
        pos = end;
      }
    }
    const total = (kind: SpaceKind) => pages.reduce((sum, p) => sum + p[kind], 0);
    return { size, used: total("used"), free: total("free"), unknown: total("unknown"), pages };
  }

  /**
   * The ROM position of the marker that `rom.strings.add()` wrote in a page
   * (ROM position / 0x4000), or -1 if the page has none. See `MARKER_TAG`.
   */
  public marker(page: number): number {
    const data = this.source.current();
    const fixedStart = data.length - WPC.NonpagedLength;
    if (!Number.isInteger(page) || page < 0 || page * WPC.PageLength >= fixedStart) {
      return -1;
    }
    return findMarker(data, page * WPC.PageLength, this.wpcPage(page))?.[0] ?? -1;
  }

  /** The page number the game uses for a page (ROM position / 0x4000). @internal */
  public wpcPage(page: number): number {
    return this.source.basePageIndex() + page;
  }

  /** The marked areas in ROM data: marker and added strings, per page. */
  private added(data: Uint8Array): Range[] {
    const fixedStart = data.length - WPC.NonpagedLength;
    const added: Range[] = [];
    for (let start = 0; start < fixedStart; start += WPC.PageLength) {
      const area = findMarker(data, start, this.wpcPage(start / WPC.PageLength));
      if (area !== null) {
        added.push(area);
      }
    }
    return added;
  }

  /**
   * Finds room for `length` bytes in free space in a page, the first that
   * fits. Returns the ROM position, or -1.
   * @internal
   */
  public find(length: number, page: number): number {
    const area = this.free(page).find((a) => a.end - a.start >= length);
    return area === undefined ? -1 : area.start;
  }

  private freeInOriginal(known: readonly KnownArea[]): Range[] {
    const data = this.source.original();
    const fixedStart = data.length - WPC.NonpagedLength;
    const free: Range[] = [];
    for (let start = 0; start < fixedStart; start += WPC.PageLength) {
      const end = start + WPC.PageLength;
      let from = end;
      while (from > start && data[from - 1] == 0xff) {
        from--;
      }
      for (const area of known) {
        if (area.start < end && area.end > start) {
          from = Math.max(from, Math.min(area.end, end));
        }
      }
      // After strings that WPCEdit added (a page with a marker), the margin
      // was already left before the marker.
      const marked = findMarker(data, start, this.wpcPage(start / WPC.PageLength));
      from = marked === null ? from + FREE_MARGIN : Math.max(from, marked[1]);
      if (end - from >= MIN_FREE) {
        free.push([from, end]);
      }
    }
    return free;
  }

  private build(): SpaceArea[] {
    const size = this.source.current().length;
    const known = [...this.source.known()]
      .map((a) => ({ ...a, start: Math.max(0, a.start), end: Math.min(size, a.end) }))
      .filter((a) => a.end > a.start)
      .sort((a, b) => a.start - b.start || b.end - a.end);
    if (this.originalFree === null) {
      this.originalFree = this.freeInOriginal(known);
    }
    // Every changed byte is no longer free.
    const original = this.source.original();
    const current = this.source.current();
    const changed: Range[] = [];
    for (const [s, e] of this.originalFree) {
      for (let i = s; i < e; i++) {
        if (current[i] != original[i]) {
          let j = i;
          while (j < e && current[j] != original[j]) {
            j++;
          }
          changed.push([i, j]);
          i = j;
        }
      }
    }
    const added = this.added(current);
    let free = subtract(this.originalFree, [
      ...added,
      ...changed,
      ...this.reserved,
      ...known.map((a): Range => [a.start, a.end]),
    ]);
    free = free.filter(([s, e]) => e - s >= MIN_FREE);
    // Lay out used, free and unknown areas without gaps or overlaps.
    // The added areas come first, so that they win over the strings in them
    // and the changed bytes that wrote them.
    const marks: { start: number; end: number; kind: SpaceKind; use?: SpaceUse }[] = [
      ...added.map(([start, end]) => ({
        start,
        end,
        kind: "used" as const,
        use: "added" as const,
      })),
      ...known.map((a) => ({ start: a.start, end: a.end, kind: "used" as const, use: a.use })),
      ...[...changed, ...this.reserved].map(([start, end]) => ({
        start,
        end,
        kind: "used" as const,
        use: "changed" as const,
      })),
      ...free.map(([start, end]) => ({ start, end, kind: "free" as const })),
    ].sort((a, b) => a.start - b.start);
    const areas: SpaceArea[] = [];
    let pos = 0;
    const push = (area: SpaceArea) => {
      const last = areas[areas.length - 1];
      if (last && last.kind == area.kind && last.use == area.use && last.end == area.start) {
        areas[areas.length - 1] = { ...last, end: area.end };
      } else {
        areas.push(area);
      }
    };
    for (const mark of marks) {
      const start = Math.max(mark.start, pos);
      if (mark.end <= start) {
        continue;
      }
      if (start > pos) {
        push({ start: pos, end: start, kind: "unknown" });
      }
      push(
        mark.use
          ? { start, end: mark.end, kind: mark.kind, use: mark.use }
          : { start, end: mark.end, kind: mark.kind },
      );
      pos = mark.end;
    }
    if (pos < current.length) {
      push({ start: pos, end: current.length, kind: "unknown" });
    }
    return areas;
  }
}
