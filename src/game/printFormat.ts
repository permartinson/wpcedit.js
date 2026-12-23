import type { ByteRegister, Processor, WordRegister } from "../processor/Processor.js";
import { fromBcd } from "./bcd.js";

/**
 * A number in a text that the game prints: `%`, how to write it, and the
 * register it is in. How to write it: `I` means that the register has the
 * address of the number, `X` that the hex digits are the decimal ones, `O`
 * two digits, and `R` or `L` with a number that many digits. What the
 * others mean doesn't show in the text. `\\%` is only a `%`.
 */
const NUMBER = /(?<!\\)%((?:[ogpxiz]|[rl]\d+)*)([uyabd])/gi;
/** The ending of a word after a number that isn't 1. */
const PLURAL = /\((s)\)/i;
/** The two parts of the sign for percent, in the font of the menu. */
const PERCENT_SIGN = "#6308#/#5C08#";
/** The dates in the menu are of today. This is what stands there instead. */
const DATE_PARTS: readonly (readonly [string, string])[] = [
  ["%my", "MONTH"],
  ["%b", "DAY"],
  ["%pr2u", "YEAR"],
];

type Register = ByteRegister | WordRegister;

/** A text with its numbers, the way the game prints it. */
export interface PrintedText {
  readonly text: string;
  /** The last number in the text, and if its hex digits are the decimal ones. */
  readonly number?: number;
  readonly isBcd: boolean;
}

/** The text of a string, without the codes in the names of adjustments and values. */
export function plainText(bytes: Uint8Array): string {
  return withoutCodes(String.fromCharCode(...bytes));
}

function withoutCodes(text: string): string {
  return text
    .replace(PERCENT_SIGN, "%")
    .replace(/(\d) %/, "$1%")
    .replace(/\\(.)/g, "$1")
    .trim();
}

/** Puts the values of the registers in a text from the game. `scoreLength` is the bytes of a score. */
export function printFormat(
  bytes: Uint8Array,
  processor: Processor,
  scoreLength: number,
): PrintedText {
  const format = String.fromCharCode(...bytes);
  if (DATE_PARTS.every(([part]) => format.includes(part))) {
    const text = DATE_PARTS.reduce((date, [part, name]) => date.replace(part, name), format);
    return { text, isBcd: false };
  }
  let number: number | undefined;
  let isBcd = false;
  const text = format.replace(NUMBER, (_, style: string, register: string, position: number) => {
    isBcd = /x/i.test(style);
    number = readNumber(processor, register.toLowerCase() as Register, style, scoreLength);
    return numberText(number, style, ".:".includes(format[position - 1] ?? " "));
  });
  return { text: withoutCodes(text.replace(PLURAL, number === 1 ? "" : "$1")), number, isBcd };
}

function readNumber(
  processor: Processor,
  register: Register,
  style: string,
  scoreLength: number,
): number {
  const value = processor[register];
  const isBcd = /x/i.test(style);
  if (!/i/i.test(style)) {
    return isBcd ? fromBcd(value) : value;
  }
  const bytes = Array.from({ length: scoreLength }, (_, i) => processor.read(value + i));
  return bytes.reduce(
    (number, byte) => (isBcd ? 100 * number + fromBcd(byte) : 0x100 * number + byte),
    0,
  );
}

/**
 * Only the parts of an amount or a time have their zeros before the number:
 * the game has 03 also for a number on its own, where they only look odd.
 */
function numberText(value: number, style: string, isAfterPoint: boolean): string {
  if (isAfterPoint) {
    const width = /[rl](\d+)/i.exec(style)?.[1] ?? (/o/i.test(style) ? 2 : 1);
    return String(value).padStart(Number(width), "0");
  }
  return value.toLocaleString("en-US");
}
