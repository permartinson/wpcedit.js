import type { RomData } from "../rom/RomData.js";
import { findCodeStrings } from "./codeStrings.js";
import { findLanguageLists, readLookupLists } from "./listTables.js";
import { findLookupFunction } from "./lookupFunction.js";
import { findQuizTables } from "./quizTables.js";
import type { FoundString, FoundStringTable, RomString, StringTable } from "./StringTable.js";
import { escapeText } from "./text.js";

/** The strings of a ROM. */
export interface FoundStrings {
  readonly languages: number;
  /** The position of the game's string lookup function, or -1. */
  readonly lookupAddress: number;
  readonly tables: readonly StringTable[];
}

/** The most bytes that a string and the 0x00 after it are taken to have room for. */
const MAX_ROOM = 256;

/** Reads all string tables. Finds none if the ROM has no lookup function. */
export function findStrings(rom: RomData): FoundStrings {
  const lookup = findLookupFunction(rom);
  if (lookup === undefined) {
    return { languages: 0, lookupAddress: -1, tables: [] };
  }
  const { languages, address } = lookup;
  const lookupLists = readLookupLists(rom, lookup);
  const languageLists = findLanguageLists(rom, lookup, lookupLists);
  const groupCount = new Set(languageLists.map(({ group }) => group)).size;
  const tables = [...lookupLists, ...languageLists, ...findQuizTables(rom, languages, groupCount)];
  const codeStrings = findCodeStrings(rom, tables);
  if (codeStrings) {
    tables.push(codeStrings);
  }
  return { languages, lookupAddress: address, tables: completeTables(rom, tables) };
}

/** Adds what depends on where the other strings are: `maxLength` and `sameAs`. */
function completeTables(rom: RomData, tables: readonly FoundStringTable[]): StringTable[] {
  const next = nextStarts(tables);
  return tables.map((table) => {
    const firstIndices = new Map<number, number>();
    const entries = table.entries.map((entry): RomString => {
      const sameAs = firstIndices.get(entry.address);
      if (sameAs === undefined) {
        firstIndices.set(entry.address, entry.index);
      }
      return {
        ...entry,
        text: escapeText(entry.bytes),
        length: entry.bytes.length,
        maxLength: maxLength(rom, entry, next.get(entry.address)),
        ...(sameAs === undefined ? {} : { sameAs }),
      };
    });
    return { ...table, entries };
  });
}

/** For each place where a string or a table starts: where the next one starts. */
function nextStarts(tables: readonly FoundStringTable[]): ReadonlyMap<number, number> {
  const starts = new Set<number>();
  for (const { address, entries } of tables) {
    if (address >= 0) {
      starts.add(address);
    }
    entries.forEach((entry) => starts.add(entry.address));
  }
  const sorted = [...starts].sort((a, b) => a - b);
  return new Map(sorted.slice(1).map((next, i) => [sorted[i], next]));
}

/** The length of a string with the padding after it, if there is only padding up to `next`. */
function maxLength(
  rom: RomData,
  { address, bytes }: FoundString,
  next: number | undefined,
): number {
  const { addresses } = rom;
  const isNear =
    next !== undefined &&
    next - address <= MAX_ROOM &&
    addresses.pageOf(next) === addresses.pageOf(address);
  const between = rom.data.subarray(address + bytes.length + 1, next);
  const isPadding = isNear && between.every((byte) => byte === 0x00 || byte === 0xff);
  return isPadding ? next - address - 1 : bytes.length;
}
