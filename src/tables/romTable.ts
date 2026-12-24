import type { RomData } from "../rom/RomData.js";
import { PAGE_LENGTH } from "../rom/layout.js";

/**
 * A table in the format that the system code of all games uses: 2 bytes with
 * the number of entries, 1 byte with their length, and the entries.
 */
export interface RomTable {
  /** The ROM position of the table, and the one after its last byte. */
  readonly start: number;
  readonly end: number;
  readonly count: number;
  /** The number of bytes in each entry. */
  readonly entryLength: number;
  /** The bytes of each entry. */
  readonly entries: readonly Uint8Array[];
}

/** Where a table is, without its bytes. */
export interface TableLayout extends Omit<RomTable, "entries"> {
  /** The position of entry 0. */
  readonly firstEntry: number;
}

const HEADER_LENGTH = 3;

/** What the header of a table says, without checking that it can be right. */
export function readTableLayout(rom: RomData, start: number): TableLayout {
  const count = rom.wordAt(start);
  const entryLength = rom.byteAt(start + 2);
  const firstEntry = start + HEADER_LENGTH;
  return { start, end: firstEntry + count * entryLength, count, entryLength, firstEntry };
}

/** Reads a table, or gives undefined if it is empty or goes on after its page. */
export function readRomTable(rom: RomData, position: number): RomTable | undefined {
  if (!Number.isInteger(position) || position < 0) {
    return undefined;
  }
  const { start, end, count, entryLength, firstEntry } = readTableLayout(rom, position);
  if (end === firstEntry || end > endOfArea(rom, position)) {
    return undefined;
  }
  const entries = Array.from({ length: count }, (_, i) => {
    const entry = firstEntry + i * entryLength;
    return rom.data.slice(entry, entry + entryLength);
  });
  return { start, end, count, entryLength, entries };
}

/** The end of what the game sees at the same time as the position: its page, or the fixed area. */
function endOfArea({ addresses, size }: RomData, position: number): number {
  return addresses.isFixed(position) ? size : (addresses.pageOf(position) + 1) * PAGE_LENGTH;
}
