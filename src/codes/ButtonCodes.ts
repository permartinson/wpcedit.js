import type { RomData } from "../rom/RomData.js";
import type { Range } from "../space/ranges.js";
import type { CodeTable } from "./codeTable.js";
import { findComparedCodes } from "./comparedCodes.js";
import { findDigitCodes } from "./digitCodes.js";
import { findPointerCodes } from "./pointerCodes.js";
import { findRowCodes } from "./rowCodes.js";

/**
 * How a code is stored, which also tells how it is entered.
 *
 * - `pointers`: a table with a function for each code. The numbers are
 *   entered one after the other.
 * - `digits`: 4 digits, 0-9.
 * - `rows`: a row with a number for each button.
 * - `compares`: the numbers are a part of the game's code.
 */
export type ButtonCodeForm = "pointers" | "digits" | "rows" | "compares";

/** A code that the player can enter with the buttons of the machine. */
export interface ButtonCode {
  /** How many times to press, for each of the numbers. */
  readonly numbers: readonly number[];
  readonly form: ButtonCodeForm;
  /**
   * The numbers as letters, 1 as A, if all of them can be. Zeros at the end
   * are left out. Undefined for digits.
   */
  readonly letters: string | undefined;
  /** The ROM position of the numbers. For `compares`, of the first instruction with one. */
  readonly address: number;
  /**
   * The ROM position that the game's code comes to when it has recognized
   * the code. Only `pointers` and `compares` have one for each code. The
   * others have the same for all codes in a table.
   */
  readonly handlerAddress: number;
  /**
   * For `rows` and `compares`: the addresses in the game's memory ($0000-$3FFF)
   * that the numbers are compared with, one for each. They count how many
   * times a button is pressed, or are copies of such a counter.
   */
  readonly counters?: readonly number[];
}

const SEARCHES: Readonly<Record<ButtonCodeForm, (rom: RomData) => CodeTable[]>> = {
  pointers: findPointerCodes,
  digits: findDigitCodes,
  rows: findRowCodes,
  compares: findComparedCodes,
};
const FORMS = Object.keys(SEARCHES) as ButtonCodeForm[];

/** Finds the button codes when they are asked for, and keeps them until the ROM changes. */
export class ButtonCodes {
  private tables: readonly (CodeTable & { form: ButtonCodeForm })[] | undefined;

  constructor(private readonly rom: RomData) {}

  public invalidate() {
    this.tables = undefined;
  }

  /** All codes, in the order they are in the ROM. */
  public all(): ButtonCode[] {
    return this.read()
      .flatMap(({ form, codes }) =>
        codes.map((code) => ({
          ...code,
          form,
          letters: form === "digits" ? undefined : lettersOf(code.numbers),
        })),
      )
      .sort((a, b) => a.address - b.address);
  }

  /** What the tables take in the ROM. */
  public areas(): Range[] {
    return this.read().flatMap(({ area }) => area ?? []);
  }

  private read() {
    this.tables ??= FORMS.flatMap((form) =>
      SEARCHES[form](this.rom).map((table) => ({ ...table, form })),
    );
    return this.tables;
  }
}

function lettersOf(numbers: readonly number[]): string | undefined {
  const text = numbers
    .map((number) => (number === 0 ? " " : String.fromCharCode(0x40 + number)))
    .join("")
    .trimEnd();
  return text === "" || text.includes(" ") ? undefined : text;
}
