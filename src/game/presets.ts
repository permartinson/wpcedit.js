import { FIXED_PAGE } from "../rom/layout.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { SYSTEM_ADJUSTMENT } from "./adjustmentEntries.js";
import { PRESET_POINTER_LENGTH } from "./directory.js";
import type { DirectoryTable, GameDirectory } from "./directory.js";

/** One line in a preset: a new value for an adjustment. */
export interface PresetValue {
  /** True for an adjustment that all games have, false for one of the game's own. */
  readonly isSystem: boolean;
  /** The number of the adjustment. */
  readonly number: number;
  /** The position of the value (2 bytes). */
  readonly address: number;
}

/** A line in a preset is 3 bytes, and 0x00 ends the preset. */
const LINE_LENGTH = 3;
const MOST_LINES = 200;
/** A line with this number runs another preset: its number is the next byte. */
const RUN_PRESET = 0xff;

/** The first two rows of the table of countries, which are the same in all games that have it. */
// prettier-ignore
const COUNTRY_TABLE: BytePattern = [
  0x00, 0x00, 0x01, 0x87,
  0x02, 0x03, 0x00, 0x89,
];
/** There is a row for every setting of the 4 switches on the CPU board. */
const COUNTRY_COUNT = 16;
const COUNTRY_LENGTH = 4;
/** Where the number of the preset, with the highest bit set, is in the row. */
const COUNTRY_PRESET = 3;

/** The preset that the system code runs before the one for the country. */
const COMMON_PRESET = 1;
/** What the two oldest system versions, without the table, run: USA, France, Germany and Europe. */
const OLDEST_COUNTRY_PRESETS: readonly number[] = [7, 8, 9, 10];
/** With two of the settings for Germany, the system code runs one more preset. */
const GERMAN_PRESET = 9;
const SECOND_GERMAN_PRESET = 32;
/**
 * In newer system versions, a bit in the game's directory turns the German
 * presets off: CMPA #$89; BNE; LDB [pointer]; BITB #bit; BNE
 */
const GERMAN_CHECK: BytePattern = [
  0x81,
  0x89,
  0x26,
  0x08,
  0xe6,
  0x9f,
  null,
  null,
  0xc5,
  null,
  0x26,
];
const GERMAN_CHECK_POINTER = 6;
const GERMAN_CHECK_BIT = 9;

/**
 * The presets that the system code runs, in order, at a factory reset, for
 * each group of countries. The first one is for the USA.
 */
export function countryPresets(rom: RomData): number[][] {
  const { value: table } = findPattern(rom, COUNTRY_TABLE, rom.addresses.fixedStart).next();
  const numbers =
    table === undefined
      ? OLDEST_COUNTRY_PRESETS
      : Array.from(
          { length: COUNTRY_COUNT },
          (_, country) =>
            rom.byteAt(table + COUNTRY_LENGTH * country + COUNTRY_PRESET) & ~SYSTEM_ADJUSTMENT,
        );
  if (!hasGermanPresets(rom)) {
    const others = numbers.filter((number) => number !== GERMAN_PRESET);
    return [...[...new Set(others)].map((number) => [COMMON_PRESET, number]), [COMMON_PRESET]];
  }
  return [
    ...[...new Set(numbers)].map((number) => [COMMON_PRESET, number]),
    [COMMON_PRESET, GERMAN_PRESET, SECOND_GERMAN_PRESET],
  ];
}

function hasGermanPresets(rom: RomData): boolean {
  const { value: check } = findPattern(rom, GERMAN_CHECK).next();
  if (check === undefined) {
    return true;
  }
  const pointer = rom.addresses.toPosition(rom.wordAt(check + GERMAN_CHECK_POINTER), FIXED_PAGE);
  const flags =
    pointer === undefined
      ? undefined
      : rom.addresses.toPosition(rom.wordAt(pointer), rom.byteAt(pointer + 2));
  return flags === undefined || (rom.byteAt(flags) & rom.byteAt(check + GERMAN_CHECK_BIT)) === 0;
}

/** The values that some presets, run in order, give to adjustments. */
export function runPresets(
  rom: RomData,
  { systemPresets, gamePresets }: GameDirectory,
  numbers: readonly number[],
): PresetValue[] {
  const values: PresetValue[] = [];
  const running = new Set<number>();
  const run = (table: DirectoryTable, number: number) => {
    const start = presetPosition(rom, table, number);
    if (start === undefined || running.has(start)) {
      return;
    }
    running.add(start);
    for (let line = 0; line < MOST_LINES; line++) {
      const position = start + LINE_LENGTH * line;
      const target = rom.byteAt(position);
      if (target === 0) {
        break;
      }
      if (target === RUN_PRESET) {
        const next = rom.byteAt(position + 1);
        const isSystem = (next & SYSTEM_ADJUSTMENT) !== 0;
        run(isSystem ? systemPresets : gamePresets, next & ~SYSTEM_ADJUSTMENT);
      } else {
        values.push({
          isSystem: (target & SYSTEM_ADJUSTMENT) !== 0,
          number: target & ~SYSTEM_ADJUSTMENT,
          address: position + 1,
        });
      }
    }
    running.delete(start);
  };
  for (const number of numbers) {
    run(systemPresets, number);
    run(gamePresets, number);
  }
  return values;
}

/** Entry 0 of the table is preset 0. The pointers are 2 bytes, in the same page as the table. */
function presetPosition(
  rom: RomData,
  { entries, count }: DirectoryTable,
  number: number,
): number | undefined {
  if (number >= count) {
    return undefined;
  }
  const wpcAddress = rom.wordAt(entries + PRESET_POINTER_LENGTH * number);
  return rom.addresses.toPosition(wpcAddress, rom.addresses.toPointer(entries).page);
}
