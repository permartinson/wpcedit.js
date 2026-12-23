import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { SYSTEM_ADJUSTMENT } from "./adjustments.js";
import { PRESET_POINTER_LENGTH } from "./directory.js";
import type { DirectoryTable, GameDirectory } from "./directory.js";

/** One line in a preset: a new value for an adjustment that all games have. */
export interface PresetValue {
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
const SECOND_GERMAN_PRESET = 47;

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
  return [
    ...[...new Set(numbers)].map((number) => [COMMON_PRESET, number]),
    [COMMON_PRESET, GERMAN_PRESET, SECOND_GERMAN_PRESET],
  ];
}

/** The values that some presets, run in order, give to the adjustments all games have. */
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
      } else if (target & SYSTEM_ADJUSTMENT) {
        values.push({ number: target & ~SYSTEM_ADJUSTMENT, address: position + 1 });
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
