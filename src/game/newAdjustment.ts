import { WpcEditError } from "../WpcEditError.js";
import type { Adjustment } from "./Adjustments.js";

/** A new adjustment. See `Adjustments.add()`. */
export interface NewAdjustment {
  /** The name in the menu, in all languages, for example `BALL SAVER`. */
  readonly name: string;
  /** The value after a factory reset. With `choices`, the place in that list, from 0. */
  readonly defaultValue: number;
  /** What the values are called, from 0 and up. Without it they are numbers. */
  readonly choices?: readonly string[];
  /** The lowest and highest value, and the step between them, for numbers. 0 and 1 if left out. */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

/** The values that a new adjustment can have. */
export interface ValueRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

const FEWEST_CHOICES = 2;
/** No other adjustment with plain numbers is as high, and the highest of all are amounts of money. */
const HIGHEST_VALUE = 9999;
/** These are codes in the texts of the menu. */
const CODES = /[%\\#()]/;
const ALWAYS_SHOWN = /^[A-Z0-9 ]$/;

const invalid = (message: string) => new WpcEditError("invalid-adjustment", message);

/** Checks a new adjustment, and gives its values. `known` are those that the game has. */
export function checkAdjustment(added: NewAdjustment, known: readonly Adjustment[]): ValueRange {
  const { name, defaultValue, choices } = added;
  checkText(
    name,
    known.map((other) => other.name),
    known,
  );
  if (known.some((other) => other.name === name)) {
    throw invalid(`The game already has an adjustment with the name "${name}".`);
  }
  const range = choices === undefined ? numberRange(added) : choiceRange(added, choices);
  const names = known.flatMap((other) => other.choices ?? []);
  choices?.forEach((choice) => checkText(choice, names, known));
  const { min, max, step } = range;
  const isPossible =
    Number.isInteger(defaultValue) &&
    defaultValue >= min &&
    defaultValue <= max &&
    (defaultValue - min) % step === 0;
  if (!isPossible) {
    throw invalid(`The default value of "${name}" can't be ${defaultValue}.`);
  }
  return range;
}

function numberRange({ name, min = 0, max, step = 1 }: NewAdjustment): ValueRange {
  if (max === undefined) {
    throw invalid(`"${name}" must have choices, or a highest value.`);
  }
  const isRange =
    [min, max, step].every((value) => Number.isInteger(value) && value >= 0) &&
    min < max &&
    max <= HIGHEST_VALUE &&
    step > 0 &&
    (max - min) % step === 0;
  if (!isRange) {
    throw invalid(
      `"${name}" can't have values from ${min} to ${max} in steps of ${step}. They must be whole numbers up to ${HIGHEST_VALUE}.`,
    );
  }
  return { min, max, step };
}

function choiceRange({ name, min, max, step }: NewAdjustment, choices: readonly string[]) {
  if (min !== undefined || max !== undefined || step !== undefined) {
    throw invalid(`"${name}" has choices, so it can't also have min, max or step.`);
  }
  if (choices.length < FEWEST_CHOICES || new Set(choices).size !== choices.length) {
    throw invalid(`"${name}" must have at least ${FEWEST_CHOICES} choices, all different.`);
  }
  return { min: 0, max: choices.length - 1, step: 1 };
}

/** A text can't be longer than the longest one of its kind, or have characters that no other has. */
function checkText(text: string, kind: readonly string[], known: readonly Adjustment[]) {
  const longest = Math.max(0, ...kind.map(({ length }) => length));
  if (text.length === 0 || text.length > longest || text !== text.trim()) {
    throw invalid(
      `"${text}" can't be in the menu: it must have 1 to ${longest} characters, and no space first or last.`,
    );
  }
  const shown = new Set(
    known.flatMap(({ name, choices }) => [...name, ...(choices ?? []).join("")]),
  );
  const other = [...text].find(
    (one) => CODES.test(one) || !(ALWAYS_SHOWN.test(one) || shown.has(one)),
  );
  if (other !== undefined) {
    throw invalid(
      `"${text}" can't be in the menu: no adjustment in the game has the character ${other}`,
    );
  }
}
