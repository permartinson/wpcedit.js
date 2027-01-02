import type { RomData } from "../rom/RomData.js";
import type { RomStrings } from "../strings/RomStrings.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import { fromBcd, toBcd } from "./bcd.js";
import type { ScoreFormat } from "./highScoreData.js";
import { plainText, printFormat } from "./printFormat.js";
import type { PrintedText } from "./printFormat.js";
import { runShowFunction } from "./showFunction.js";
import type { FarCall } from "./showFunction.js";

/** What is needed to show values the way the game does. */
export interface ValueHost {
  readonly rom: RomData;
  readonly strings: RomStrings;
  readonly farCall: FarCall | undefined;
  readonly score: ScoreFormat | undefined;
}

/** What the values of an adjustment mean. */
export interface ValueFormat {
  /** The number that a value in the ROM stands for. */
  readonly toNumber: (value: number) => number;
  /** What the game calls the values, from the lowest to the highest. */
  readonly choices: readonly string[] | undefined;
  /** The text in the game's menu for a number. */
  readonly format: (number: number) => string;
}

/** Amounts of money can be as high as 2 bytes allow. No other adjustments are. */
const HIGHEST_AMOUNT = 0xffff;

/** Tells how to read and show the values of an adjustment. */
export function valueFormat(host: ValueHost, entry: AdjustmentEntry): ValueFormat {
  const { lowest, highest, defaultValue } = entry;
  if (entry.choices !== undefined) {
    return choiceFormat(host, entry, entry.choices);
  }
  const print = (value: number) => printValue(host, entry, value);
  if ([lowest, highest].every((value) => print(value)?.stringNumber === value)) {
    // COLLECTION TEXT: the value is the number of the text itself.
    const format = (value: number) => print(value)?.text ?? String(value);
    return { toNumber: (value) => value, choices: range(lowest, highest).map(format), format };
  }
  const unit = scoreUnit([highest, defaultValue, lowest], print);
  if (unit !== undefined) {
    return {
      toNumber: (value) => unit * fromBcd(value),
      choices: undefined,
      format: (number) => print(toBcd(number / unit))?.text ?? number.toLocaleString("en-US"),
    };
  }
  return {
    toNumber: (value) => value,
    choices: undefined,
    format: (number) => print(number)?.text ?? withoutFormat(number, highest),
  };
}

/** If the game shows the lowest and highest values only as numbers, without anything else. */
export function showsPlainNumber(host: ValueHost, entry: AdjustmentEntry): boolean {
  return (
    entry.choices === undefined &&
    [entry.lowest, entry.highest].every(
      (value) => printValue(host, entry, value)?.text === value.toLocaleString("en-US"),
    )
  );
}

function choiceFormat(
  { rom, strings }: ValueHost,
  { lowest, highest }: AdjustmentEntry,
  list: number,
): ValueFormat {
  const nameOf = (value: number) => {
    const entry = strings.get(rom.wordAt(list + 2 * (value - lowest)));
    return entry ? plainText(entry.bytes) : undefined;
  };
  const names = range(lowest, highest).map(nameOf);
  const choices = names.filter((name) => name !== undefined);
  return {
    toNumber: (value) => value,
    choices: choices.length === names.length ? choices : undefined,
    format: (value) => nameOf(value) ?? String(value),
  };
}

function printValue(
  { rom, strings, farCall, score }: ValueHost,
  { showFunction }: AdjustmentEntry,
  value: number,
): (PrintedText & { stringNumber: number }) | undefined {
  if (farCall === undefined || score === undefined || showFunction === undefined) {
    return undefined;
  }
  const printed = runShowFunction(rom, farCall, showFunction, value);
  const entry = printed && strings.get(printed.stringNumber);
  if (printed === undefined || !entry) {
    return undefined;
  }
  const { stringNumber, processor } = printed;
  return { ...printFormat(entry.bytes, processor, score.length), stringNumber };
}

/**
 * What 1 stands for in an adjustment that has its decimal digits as hex
 * digits, such as a score: 1, 100, 1000000 and so on. Undefined if the
 * game shows the values as they are, or in some other way.
 */
function scoreUnit(
  values: readonly number[],
  print: (value: number) => PrintedText | undefined,
): number | undefined {
  for (const value of values) {
    const { number, isBcd } = print(value) ?? {};
    const unit = isBcd && number ? number / fromBcd(value) : 0;
    if (unit > 0 && Number.isInteger(Math.log10(unit))) {
      return unit;
    }
  }
  return undefined;
}

/** Newer games look up how many decimals the country has. The factory setting is for the USA. */
function withoutFormat(value: number, highest: number): string {
  return highest === HIGHEST_AMOUNT ? (value / 100).toFixed(2) : String(value);
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
