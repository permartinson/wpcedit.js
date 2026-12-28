import { SOLENOID_LENGTH, SWITCH_LENGTH } from "../game/directory.js";
import type { DirectoryTable, HardwareTables } from "../game/directory.js";
import { plainText } from "../game/printFormat.js";
import type { RomData } from "../rom/RomData.js";
import type { Range } from "../space/ranges.js";
import type { RomStrings } from "../strings/RomStrings.js";
import { followPointer } from "../tables/pointers.js";
import { readTableLayout } from "../tables/romTable.js";
import type { HardwareLists, IlluminationString, Lamp, Solenoid, Switch } from "./Hardware.js";
import { LAMP_ORDER_LENGTH, MATRIX_SIZE, matrixNumber } from "./matrix.js";

/** Entry 0 of the switches isn't used, 1-8 are in the coin door, and then comes the matrix. */
const COIN_DOOR_SWITCHES = 8;
const FLIPPER_SWITCHES = 8;

/** An entry for a switch: 2 bytes, a pointer to its code, and what the code gets and flags among the rest. */
const HANDLER_OFFSET = 2;
const PARAMETER_OFFSET = 6;
const FLAGS_OFFSET = 7;
const NORMALLY_CLOSED = 0x10;

/** Where the names are in the game's list of string tables. */
const SOLENOID_NAMES = 1;
const FLASHER_NAMES = 2;
const SWITCH_NAMES = 3;
/**
 * Later games have the names of the flippers' switches and solenoids next.
 * Entry 0 of them is a text such as "INVALID FL. SW. NUM.", and that is how
 * they are told from the lamps, which come after them.
 */
const INVALID = /^INV/i;
const INVALID_SWITCH = /^INV.*SW/i;
/** Entry 0, 5 strings of lamps, and one name for all of them. */
const ILLUMINATION_NAMES = 7;

type Names = readonly string[];

interface AllNames {
  readonly solenoids: Names;
  readonly flashers: Names;
  readonly switches: Names;
  readonly flipperSwitches: Names;
  readonly lamps: Names;
  readonly illumination: Names;
}

/** Reads the lists, or gives undefined if the tables and the names don't belong together. */
export function readHardware(
  rom: RomData,
  strings: RomStrings,
  tables: HardwareTables,
): HardwareLists | undefined {
  const names = findNames(strings);
  const isSame =
    names.solenoids.length === tables.solenoids.count &&
    names.flashers.length === tables.flashers.count &&
    names.switches.length === tables.switches.count &&
    names.lamps.length > MATRIX_SIZE;
  return isSame
    ? {
        lamps: readLamps(rom, tables.lampOrder, names.lamps),
        switches: readSwitches(rom, tables.switches, names),
        solenoids: readSolenoids(rom, tables, names),
        illumination: readIllumination(names.illumination),
      }
    : undefined;
}

/** What the tables take in the ROM. */
export function hardwareAreas(
  rom: RomData,
  { solenoids, flashers, switches, lampOrder }: HardwareTables,
): Range[] {
  return [
    ...[solenoids, flashers, switches].map(({ start }) => ({
      start,
      end: readTableLayout(rom, start).end,
    })),
    { start: lampOrder, end: lampOrder + LAMP_ORDER_LENGTH },
  ];
}

function findNames(strings: RomStrings): AllNames {
  const groups = strings
    .tables()
    .filter(({ source, language }) => source === "game" && language === 0)
    .map(({ entries }) => entries.map(({ bytes }) => plainText(bytes)));
  const later = groups.slice(SWITCH_NAMES + 1);
  const lamps = later.findIndex(([first]) => !INVALID.test(first));
  const flippers = later.slice(0, Math.max(0, lamps));
  return {
    solenoids: groups[SOLENOID_NAMES] ?? [],
    flashers: groups[FLASHER_NAMES] ?? [],
    switches: groups[SWITCH_NAMES] ?? [],
    flipperSwitches: flippers.find(([first]) => INVALID_SWITCH.test(first)) ?? [],
    lamps: later[lamps] ?? [],
    illumination: later.slice(lamps + 1).find(({ length }) => length === ILLUMINATION_NAMES) ?? [],
  };
}

/**
 * The game has its own order for the lamps. A list tells which place in the
 * matrix each of them has, from 1. Entry 0 isn't used.
 */
function readLamps(rom: RomData, order: number, names: Names): Lamp[] {
  const inMatrix = Array.from({ length: MATRIX_SIZE }, (_, i) => ({
    number: matrixNumber(rom.byteAt(order + i + 1)),
    name: names[i + 1],
  }));
  const others = names.slice(MATRIX_SIZE + 1).map((name) => ({ number: undefined, name }));
  return [...inMatrix.sort((a, b) => a.number - b.number), ...others];
}

/** Some games have entries after the matrix, which no game uses. */
function readSwitches(
  rom: RomData,
  { entries, count }: DirectoryTable,
  { switches, flipperSwitches }: AllNames,
): Switch[] {
  const handlerAt = (entry: number) =>
    followPointer(rom, entries + entry * SWITCH_LENGTH + HANDLER_OFFSET);
  // Switches without code of their own share a function that does nothing, also with entry 0.
  const nothing = handlerAt(0);
  const last = Math.min(count - 1, COIN_DOOR_SWITCHES + MATRIX_SIZE);
  const inTable = Array.from({ length: last }, (_, i): Switch => {
    const entry = i + 1;
    const handler = handlerAt(entry);
    const start = entries + entry * SWITCH_LENGTH;
    const flags = rom.byteAt(start + FLAGS_OFFSET);
    return {
      id: switchId(entry),
      name: switches[entry],
      isNormallyClosed: (flags & NORMALLY_CLOSED) !== 0,
      handlerAddress: handler === nothing ? undefined : handler,
      handlerParameter: rom.byteAt(start + PARAMETER_OFFSET),
    };
  });
  const ofFlippers = flipperSwitches.slice(1, FLIPPER_SWITCHES + 1).map((name, i) => ({
    id: `F${i + 1}`,
    name,
    isNormallyClosed: undefined,
    handlerAddress: undefined,
    handlerParameter: undefined,
  }));
  return [...inTable, ...ofFlippers];
}

function switchId(entry: number): string {
  return entry <= COIN_DOOR_SWITCHES
    ? `D${entry}`
    : String(matrixNumber(entry - COIN_DOOR_SWITCHES));
}

/**
 * The tests of the solenoids and of the flashers have a table each. Some
 * flashers are in both, and are then only listed as flashers.
 */
function readSolenoids(rom: RomData, tables: HardwareTables, names: AllNames): Solenoid[] {
  const read = ({ entries, count }: DirectoryTable, texts: Names, isFlasher: boolean) =>
    Array.from({ length: count - 1 }, (_, i) => ({
      number: rom.byteAt(entries + (i + 1) * SOLENOID_LENGTH),
      name: texts[i + 1],
      isFlasher,
    }));
  const flashers = read(tables.flashers, names.flashers, true);
  const flasherNumbers = new Set(flashers.map(({ number }) => number));
  const others = read(tables.solenoids, names.solenoids, false).filter(
    ({ number }) => !flasherNumbers.has(number),
  );
  return [...others, ...flashers];
}

function readIllumination(names: Names): IlluminationString[] {
  return names.slice(1, -1).map((name, i) => ({ number: i + 1, name }));
}
