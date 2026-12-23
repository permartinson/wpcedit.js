import { BANKED_ADDRESS, FIXED_ADDRESS, FIXED_PAGE } from "../rom/layout.js";
import type { RomData } from "../rom/RomData.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { findLdx, INSTRUCTION_LENGTH, ldxTarget, Opcode, readString } from "./instructions.js";
import type { LookupFunction } from "./lookupFunction.js";
import type { FoundString, FoundStringTable, StringSource } from "./StringTable.js";

/** The number of strings (2 bytes) and the length of each entry (1 byte). */
const HEADER_LENGTH = 3;
/** An entry is a 2-byte address. */
const ENTRY_LENGTH = 2;
const MAX_STRINGS = 4096;
const MAX_STRING_LENGTH = 256;
const MAX_GAME_GROUPS = 256;
const LINE_FEED = 0x0a;

/** Where the tables of a group are, one per language, and how they were found. */
interface GroupPlace {
  readonly source: StringSource;
  readonly group: number;
  /** The position of the pointer to the table of the first language. */
  readonly pointerAddress: number;
  readonly codeAddress: number;
}

/**
 * Reads the pointer lists of the lookup function: one 3-byte pointer per
 * language and group. The game list holds several groups after each other
 * (game, solenoid test, switches, adjustments, audits ...).
 */
export function readLookupLists(rom: RomData, lookup: LookupFunction): FoundStringTable[] {
  const loads = firstLoads(rom);
  return (["game", "menu", "diag"] as const).flatMap((source) =>
    readLookupList(rom, lookup, source, loads),
  );
}

/** The first LDX #address in the ROM for each address. */
function firstLoads(rom: RomData): ReadonlyMap<number, number> {
  const loads = new Map<number, number>();
  for (const position of findLdx(rom)) {
    const address = rom.wordAt(position + 1);
    if (!loads.has(address)) {
      loads.set(address, position);
    }
  }
  return loads;
}

/**
 * A group is only taken if all its tables are valid, and the code loads its
 * place in the list or that of a later group. The list ends at the first
 * group that isn't valid. League Champ has groups that no code loads.
 */
function readLookupList(
  rom: RomData,
  { lists, languages }: LookupFunction,
  source: "game" | "menu" | "diag",
  loads: ReadonlyMap<number, number>,
): FoundStringTable[] {
  const { wpcAddress, codeAddress: listCodeAddress } = lists[source];
  const listAddress = rom.addresses.toPosition(wpcAddress, FIXED_PAGE);
  if (listAddress === undefined) {
    return [];
  }
  const found: FoundStringTable[] = [];
  let notLoaded: FoundStringTable[] = [];
  const maxGroups = source === "game" ? MAX_GAME_GROUPS : 1;
  for (let group = 0; group < maxGroups; group++) {
    const offset = POINTER_LENGTH * languages * group;
    const codeAddress = group === 0 ? listCodeAddress : loads.get(wpcAddress + offset);
    const tables = readGroup(rom, languages, {
      source,
      group,
      pointerAddress: listAddress + offset,
      codeAddress: codeAddress ?? -1,
    });
    if (tables === undefined) {
      break;
    }
    notLoaded.push(...tables);
    if (codeAddress !== undefined) {
      found.push(...notLoaded);
      notLoaded = [];
    }
  }
  return found;
}

/**
 * Finds pointer lists of their own: the code loads the list (`LDX #list`)
 * and calls the language function, like the lookup function does. Medieval
 * Madness, Attack from Mars and Monster Bash keep their instruction texts
 * like this.
 */
export function findLanguageLists(
  rom: RomData,
  { languages, languageFunction }: LookupFunction,
  known: readonly FoundStringTable[],
): FoundStringTable[] {
  const knownPointers = new Set(known.map((table) => table.pointerAddress));
  const functionAddress = rom.addresses.toPointer(languageFunction).address;
  const found: FoundStringTable[] = [];
  let group = 0;
  for (const codeAddress of findLdx(rom)) {
    const call = codeAddress + INSTRUCTION_LENGTH;
    if (rom.byteAt(call) !== Opcode.jsr || rom.wordAt(call + 1) !== functionAddress) {
      continue;
    }
    const pointerAddress = ldxTarget(rom, codeAddress);
    if (pointerAddress === undefined || knownPointers.has(pointerAddress)) {
      continue;
    }
    const place = { source: "list", group, pointerAddress, codeAddress } as const;
    const tables = readGroup(rom, languages, place);
    if (tables) {
      tables.forEach((table) => knownPointers.add(table.pointerAddress));
      found.push(...tables);
      group++;
    }
  }
  return found;
}

/** Reads the tables of a group, or gives undefined if one of them isn't a string table. */
function readGroup(
  rom: RomData,
  languages: number,
  { source, group, pointerAddress, codeAddress }: GroupPlace,
): FoundStringTable[] | undefined {
  const tables: FoundStringTable[] = [];
  for (let language = 0; language < languages; language++) {
    const pointer = pointerAddress + POINTER_LENGTH * language;
    const table = readTable(rom, rom.wordAt(pointer), rom.byteAt(pointer + 2));
    if (table === undefined) {
      return undefined;
    }
    tables.push({ source, group, language, ...table, pointerAddress: pointer, codeAddress });
  }
  return tables;
}

/**
 * Reads a string table in a banked page: the number of strings, the length
 * of an entry, and an address in the same page for each string. Gives
 * undefined if it isn't a valid table.
 */
function readTable(
  rom: RomData,
  wpcAddress: number,
  wpcPage: number,
): Pick<FoundStringTable, "address" | "entries"> | undefined {
  const address = bankedPosition(rom, wpcAddress, wpcPage);
  if (address === undefined) {
    return undefined;
  }
  const count = rom.wordAt(address);
  if (rom.byteAt(address + 2) !== ENTRY_LENGTH || count === 0 || count > MAX_STRINGS) {
    return undefined;
  }
  const entries: FoundString[] = [];
  for (let index = 0; index < count; index++) {
    const pointerAddress = address + HEADER_LENGTH + ENTRY_LENGTH * index;
    const start = bankedPosition(rom, rom.wordAt(pointerAddress), wpcPage);
    const bytes = start === undefined ? undefined : readString(rom, start, MAX_STRING_LENGTH);
    if (start === undefined || bytes === undefined) {
      return undefined;
    }
    entries.push({ index, address: start, bytes, pointerAddress });
  }
  // Nearly every string must be readable text.
  const unreadable = entries.filter(({ bytes }) => !isReadable(bytes)).length;
  return unreadable > count / 4 ? undefined : { address, entries };
}

function bankedPosition(rom: RomData, wpcAddress: number, wpcPage: number): number | undefined {
  return wpcAddress >= BANKED_ADDRESS && wpcAddress < FIXED_ADDRESS
    ? rom.addresses.toPosition(wpcAddress, wpcPage)
    : undefined;
}

function isReadable(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === LINE_FEED || byte >= 0x20);
}
