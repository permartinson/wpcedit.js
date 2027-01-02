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

/** What an adjustment that the game has gets. See `Adjustments.extend()`. */
export interface AdjustmentExtension {
  /** Another name, in all languages. Without it the old one stays. */
  readonly name?: string;
  /** More choices, after those that it has. */
  readonly moreChoices?: readonly string[];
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
/** The display shows so many characters of a name, and the full stops and commas are between them. */
const NAME_LENGTH = 16;
const NO_WIDTH = /[.,]/g;
const ALWAYS_SHOWN = /^[A-Z0-9 ]$/;

const invalid = (message: string) => new WpcEditError("invalid-adjustment", message);

/** Checks a new adjustment, and gives its values. `known` are those that the game has. */
export function checkAdjustment(added: NewAdjustment, known: readonly Adjustment[]): ValueRange {
  const { name, defaultValue, choices } = added;
  checkName(name, known);
  const range = choices === undefined ? numberRange(added) : choiceRange(added, choices);
  checkChoices(choices ?? [], known);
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

/** Checks another name and more choices for an adjustment that the game has. */
export function checkExtension(
  old: Adjustment,
  { name, moreChoices = [] }: AdjustmentExtension,
  known: readonly Adjustment[],
) {
  if (name === undefined && moreChoices.length === 0) {
    throw invalid(`"${old.name}" must get another name, or more choices.`);
  }
  if (name !== undefined) {
    checkName(name, known);
  }
  if (moreChoices.length > 0 && old.choices === undefined) {
    throw invalid(`"${old.name}" has numbers, so it can't get choices.`);
  }
  const isTwice = moreChoices.some(
    (choice, i) => old.choices?.includes(choice) || moreChoices.indexOf(choice) !== i,
  );
  if (isTwice) {
    throw invalid(`"${old.name}" can't have the same choice twice.`);
  }
  checkChoices(moreChoices, known);
}

function checkName(name: string, known: readonly Adjustment[]) {
  checkText(name, NAME_LENGTH, known);
  if (known.some((other) => other.name === name)) {
    throw invalid(`The game already has an adjustment with the name "${name}".`);
  }
}

/** A choice can't be longer than the longest one that the game has. */
function checkChoices(choices: readonly string[], known: readonly Adjustment[]) {
  const lengths = known.flatMap((other) => (other.choices ?? []).map(shownLength));
  choices.forEach((choice) => checkText(choice, Math.max(0, ...lengths), known));
}

const shownLength = (text: string) => text.replace(NO_WIDTH, "").length;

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

/** A text must fit on the display, and can't have characters that no other adjustment has. */
function checkText(text: string, longest: number, known: readonly Adjustment[]) {
  const length = shownLength(text);
  if (length === 0 || length > longest || text !== text.trim()) {
    throw invalid(
      `"${text}" can't be in the menu: it must have 1 to ${longest} characters besides full stops and commas, and no space first or last.`,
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
