import type { RomData } from "../rom/RomData.js";
import type { RomStrings } from "../strings/RomStrings.js";
import type { StringTable } from "../strings/StringTable.js";
import type { Adjustment, DefaultCondition } from "./Adjustments.js";
import {
  findReplacements,
  readAdjustment,
  readGameAdjustments,
  readSystemAdjustments,
} from "./adjustmentEntries.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import type { GameDirectory } from "./directory.js";
import { findBackups, findScoreFormat, HIGH_SCORE_COUNT } from "./highScoreData.js";
import { countryPresets, runPresets } from "./presets.js";
import { plainText } from "./printFormat.js";
import { findFarCall } from "./showFunction.js";
import { valueFormat } from "./values.js";
import type { ValueHost } from "./values.js";

export interface AdjustmentData {
  readonly game: readonly Adjustment[];
  readonly standard: readonly Adjustment[];
}

/** Reads all adjustments, or gives undefined if the tables or the names can't be found. */
export function readAdjustments(
  rom: RomData,
  strings: RomStrings,
  directory: GameDirectory,
): AdjustmentData | undefined {
  const names = findNames(strings, directory);
  if (names === undefined) {
    return undefined;
  }
  const host = { rom, strings, farCall: findFarCall(rom), score: findScoreFormat(rom) };
  const replacements = findReplacements(rom);
  const standard = readSystemAdjustments(rom, directory).map((entry, number) => {
    const address = replacements.get(number);
    return address === undefined ? entry : readAdjustment(rom, address);
  });
  const presets = countryPresets(rom).map((numbers) => runPresets(rom, directory, numbers));
  const pricing = findPricing(rom, directory, standard);
  const read = (entries: readonly AdjustmentEntry[], isSystem: boolean, table: StringTable) =>
    entries.slice(1).map((entry, i) => {
      const number = i + 1;
      const values = presets.map((preset) => {
        const lines = preset.filter((v) => v.isSystem === isSystem && v.number === number);
        const last = lines[lines.length - 1];
        return last === undefined ? entry.defaultValue : rom.wordAt(last.address);
      });
      return {
        number,
        name: plainText(table.entries[number].bytes),
        ...describe(host, entry, values, isSystem && pricing.has(number)),
      };
    });
  return {
    game: read(readGameAdjustments(rom, directory), false, names.game),
    standard: read(standard, true, names.standard),
  };
}

/** `values` are the default values for the USA and for other countries. */
function describe(
  host: ValueHost,
  entry: AdjustmentEntry,
  values: readonly number[],
  isPricing: boolean,
): Omit<Adjustment, "number" | "name"> {
  const { toNumber, choices, format } = valueFormat(host, entry);
  const [defaultValue, ...others] = [...new Set(values)].map(toNumber);
  const condition: DefaultCondition | undefined = others.length > 0 ? "country" : undefined;
  return {
    defaultValue,
    defaultVariants: others,
    defaultDependsOn: isPricing ? "pricing" : condition,
    min: toNumber(entry.lowest),
    max: toNumber(entry.highest),
    step: toNumber(entry.step),
    choices,
    format,
  };
}

/**
 * The names of the game's adjustments and of the ones all games have are two
 * tables after each other, with as many strings as there are adjustments.
 */
export function findNames(
  strings: RomStrings,
  { adjustments, gameAdjustments }: GameDirectory,
): Record<keyof AdjustmentData, StringTable> | undefined {
  const tables = strings.tables().filter((t) => t.source === "game" && t.language === 0);
  const first = tables.findIndex(
    ({ entries }, i) =>
      entries.length === gameAdjustments.count &&
      tables[i + 1]?.entries.length === adjustments.count,
  );
  return first < 0 ? undefined : { game: tables[first], standard: tables[first + 1] };
}

/**
 * The adjustments for prices and coins, which the game sets from the value
 * of GAME PRICING. That one comes right after the high scores, and most of
 * the others after it. Then some are only in newer games, so they are told
 * by their lowest and highest values.
 */
const PRICING_LENGTH = 16;
const LATER_PRICING: readonly (readonly [offset: number, lowest: number, highest: number])[] = [
  [19, 1, 0xffff], // BASE COIN SIZE
  [21, 0, 4], // DOLLAR BILL SLOT
  [24, 0, 1], // ALLOW HUNDREDTHS
  [25, 2, 14], // CREDIT FRACTION
  [27, 0, 0xffff], // L. SLOT CRED. VAL. and the three after it
  [28, 0, 0xffff],
  [29, 0, 0xffff],
  [30, 0, 0xffff],
];

function findPricing(
  rom: RomData,
  directory: GameDirectory,
  standard: readonly AdjustmentEntry[],
): ReadonlySet<number> {
  const backups = findBackups(rom, directory);
  if (backups === undefined) {
    return new Set();
  }
  const first = backups.first + HIGH_SCORE_COUNT;
  const later = LATER_PRICING.filter(([offset, lowest, highest]) => {
    const entry = standard[first + offset];
    return entry?.lowest === lowest && entry.highest === highest;
  });
  return new Set([
    ...Array.from({ length: PRICING_LENGTH }, (_, i) => first + i),
    ...later.map(([offset]) => first + offset),
  ]);
}
