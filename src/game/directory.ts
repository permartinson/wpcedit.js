import { FIXED_PAGE } from "../rom/layout.js";
import { LAMP_ORDER_LENGTH, MATRIX_SIZE } from "../hardware/matrix.js";
import type { RomData } from "../rom/RomData.js";
import { findLookupFunction } from "../strings/lookupFunction.js";
import { followPointer, POINTER_LENGTH } from "../tables/pointers.js";
import { readTableLayout } from "../tables/romTable.js";

/**
 * Where the game's directory leads. The directory is a list of 3-byte
 * pointers in the fixed area, through which the system code, the same in all
 * games, finds what belongs to the game. The pointers to the string tables
 * are its last part. The rest comes before them, but system versions have
 * different numbers of pointers there. All values are ROM positions.
 */
export interface GameDirectory {
  /** The pointer to the name of the game. */
  readonly namePointer: number;
  readonly name: number;
  /** The number of the game: 5 digits. */
  readonly number: number;
  /** The initials of high scores 1-4: 12 letters. */
  readonly initials: number;
  /** The initials of the champion: 3 letters. */
  readonly championInitials: number;
  /** The adjustments that all games have. */
  readonly adjustments: DirectoryTable;
  /** The game's own adjustments. */
  readonly gameAdjustments: DirectoryTable;
  /** The lists of adjustments that a preset sets: the system's, and the game's own. */
  readonly systemPresets: DirectoryTable;
  readonly gamePresets: DirectoryTable;
  /** The scores that the game gives. Entry 0 isn't used. */
  readonly scores: DirectoryTable;
  /** What is connected to the machine. Undefined if any part of it isn't as expected. */
  readonly hardware: HardwareTables | undefined;
}

/** The tables of the lamps, switches and solenoids. Entry 0 of each isn't used. */
export interface HardwareTables {
  /** The solenoids and the flashers, in the order of their tests. The first byte is the number. */
  readonly solenoids: DirectoryTable;
  readonly flashers: DirectoryTable;
  /** The position of the list with the place of each lamp in the matrix. */
  readonly lampOrder: number;
  readonly switches: DirectoryTable;
}

/** A table that the directory leads to. See `RomTable`. */
export interface DirectoryTable {
  /** The position of the table. */
  readonly start: number;
  /** The position of entry 0. */
  readonly entries: number;
  readonly count: number;
}

/** The bytes of an adjustment, and of an entry in a table of presets. */
export const ADJUSTMENT_LENGTH = 12;
export const PRESET_POINTER_LENGTH = 2;
/** A score is 8 decimal digits, two in each byte. */
export const SCORE_LENGTH = 4;
export const SOLENOID_LENGTH = 2;
export const SWITCH_LENGTH = 11;

/** The texts that have a fixed length, and no 0x00 after them. */
export const NUMBER_LENGTH = 5;
export const CHAMPION_INITIALS_LENGTH = 3;
const INITIALS_LENGTH = 4 * CHAMPION_INITIALS_LENGTH;

const FEWEST_ENTRIES = 2;
/** Entry 0 isn't used, so a game without flashers or its own adjustments has tables with only that. */
const ONLY_ENTRY_0 = 1;
const MOST_ENTRIES = 200;

/** Where the pointers can be, counted from the pointers to the string tables. */
const FIRST_NAME_OFFSET = -300;
const LAST_NAME_OFFSET = -190;
const ADJUSTMENTS_OFFSETS: readonly number[] = [-54, -42];
/** Counted from the pointer to the adjustments. */
const GAME_ADJUSTMENTS_OFFSET = POINTER_LENGTH;
const SYSTEM_PRESETS_OFFSET = 2 * POINTER_LENGTH;
const GAME_PRESETS_OFFSET = 3 * POINTER_LENGTH;
const SCORES_OFFSET = -6 * POINTER_LENGTH;
const SWITCHES_OFFSET = -39;
const LAMP_ORDER_OFFSET = -54;
const FLASHERS_OFFSET = -65;
const SOLENOIDS_OFFSET = -68;
/** The pointer to the initials comes 6-9 pointers after the one to the number. */
const FIRST_INITIALS_OFFSET = 6 * POINTER_LENGTH;
const LAST_INITIALS_OFFSET = 9 * POINTER_LENGTH;

const NUMBER = /^\d{5}$/;
const INITIALS = /^[A-Z ]{12}$/;
const CHAMPION_INITIALS = /^[A-Z ]{3}$/;

/** Finds the directory, or gives undefined if anything in it isn't as expected. */
export function findDirectory(rom: RomData): GameDirectory | undefined {
  const lookup = findLookupFunction(rom);
  const strings = lookup && rom.addresses.toPosition(lookup.lists.game.wpcAddress, FIXED_PAGE);
  if (strings === undefined) {
    return undefined;
  }
  const identity = findIdentity(rom, strings);
  const tables = findAdjustments(rom, strings);
  return identity && tables && { ...identity, ...tables };
}

type Identity = Pick<
  GameDirectory,
  "namePointer" | "name" | "number" | "initials" | "championInitials"
>;

/** The number of the game is what shows where the name is, since any text can be a name. */
function findIdentity(rom: RomData, strings: number): Identity | undefined {
  const found: Identity[] = [];
  for (let offset = FIRST_NAME_OFFSET; offset <= LAST_NAME_OFFSET; offset++) {
    const namePointer = strings + offset;
    const name = followPointer(rom, namePointer);
    const numberPointer = namePointer + POINTER_LENGTH;
    const number = matchingText(rom, numberPointer, NUMBER_LENGTH, NUMBER);
    const initials = number === undefined ? undefined : findInitials(rom, numberPointer);
    if (name !== undefined && number !== undefined && initials !== undefined) {
      found.push({ namePointer, name, number, ...initials });
    }
  }
  return found.length === 1 ? found[0] : undefined;
}

function findInitials(
  rom: RomData,
  numberPointer: number,
): Pick<Identity, "initials" | "championInitials"> | undefined {
  for (
    let offset = FIRST_INITIALS_OFFSET;
    offset <= LAST_INITIALS_OFFSET;
    offset += POINTER_LENGTH
  ) {
    const pointer = numberPointer + offset;
    const initials = matchingText(rom, pointer, INITIALS_LENGTH, INITIALS);
    const championInitials = matchingText(
      rom,
      pointer + POINTER_LENGTH,
      CHAMPION_INITIALS_LENGTH,
      CHAMPION_INITIALS,
    );
    if (initials !== undefined && championInitials !== undefined) {
      return { initials, championInitials };
    }
  }
  return undefined;
}

/** The position that a pointer refers to, if the text there is as expected. */
function matchingText(
  rom: RomData,
  pointer: number,
  length: number,
  expected: RegExp,
): number | undefined {
  const position = followPointer(rom, pointer);
  return position !== undefined && expected.test(asciiAt(rom, position, length))
    ? position
    : undefined;
}

/** Text of a fixed length, which has no 0x00 after it. */
export function asciiAt(rom: RomData, position: number, length: number): string {
  return String.fromCharCode(...rom.data.subarray(position, position + length));
}

type Tables = Pick<
  GameDirectory,
  "adjustments" | "gameAdjustments" | "systemPresets" | "gamePresets" | "scores" | "hardware"
>;

function findAdjustments(rom: RomData, strings: number): Tables | undefined {
  for (const offset of ADJUSTMENTS_OFFSETS) {
    const pointer = strings + offset;
    const adjustments = readTable(rom, pointer, ADJUSTMENT_LENGTH);
    const gameAdjustments = readTable(
      rom,
      pointer + GAME_ADJUSTMENTS_OFFSET,
      ADJUSTMENT_LENGTH,
      ONLY_ENTRY_0,
    );
    const systemPresets = readTable(rom, pointer + SYSTEM_PRESETS_OFFSET, PRESET_POINTER_LENGTH);
    const gamePresets = readTable(rom, pointer + GAME_PRESETS_OFFSET, PRESET_POINTER_LENGTH);
    const scores = readTable(rom, pointer + SCORES_OFFSET, SCORE_LENGTH);
    if (adjustments && gameAdjustments && systemPresets && gamePresets && scores) {
      const hardware = findHardware(rom, pointer);
      return { adjustments, gameAdjustments, systemPresets, gamePresets, scores, hardware };
    }
  }
  return undefined;
}

/** The tables that belong to the hardware. `adjustments` is the pointer to the adjustments. */
function findHardware(rom: RomData, adjustments: number): HardwareTables | undefined {
  const solenoids = readTable(rom, adjustments + SOLENOIDS_OFFSET, SOLENOID_LENGTH);
  const flashers = readTable(rom, adjustments + FLASHERS_OFFSET, SOLENOID_LENGTH, ONLY_ENTRY_0);
  const switches = readTable(rom, adjustments + SWITCHES_OFFSET, SWITCH_LENGTH);
  const lampOrder = followPointer(rom, adjustments + LAMP_ORDER_OFFSET);
  return solenoids && flashers && switches && lampOrder !== undefined && isLampOrder(rom, lampOrder)
    ? { solenoids, flashers, lampOrder, switches }
    : undefined;
}

/** The list has 0 first, and then every place in the matrix once. */
function isLampOrder(rom: RomData, position: number): boolean {
  const [first, ...places] = rom.data.subarray(position, position + LAMP_ORDER_LENGTH);
  const isInMatrix = places.every((place) => place >= 1 && place <= MATRIX_SIZE);
  return first === 0 && isInMatrix && new Set(places).size === MATRIX_SIZE;
}

function readTable(
  rom: RomData,
  pointer: number,
  entryLength: number,
  fewestEntries = FEWEST_ENTRIES,
): DirectoryTable | undefined {
  const position = followPointer(rom, pointer);
  if (position === undefined) {
    return undefined;
  }
  const table = readTableLayout(rom, position);
  const { count, firstEntry } = table;
  const isTable =
    table.entryLength === entryLength && count >= fewestEntries && count < MOST_ENTRIES;
  return isTable ? { start: position, entries: firstEntry, count } : undefined;
}
