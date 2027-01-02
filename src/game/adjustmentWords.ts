import type { RomWrite } from "../rom/RomData.js";
import type { BlockPlan, PlannedPart } from "../space/BlockPlan.js";
import { growTables } from "../strings/growTables.js";
import type { Growth } from "../strings/growTables.js";
import { tableKey } from "../strings/RomStrings.js";
import type { StringTable } from "../strings/StringTable.js";
import { unescapeText } from "../strings/text.js";
import { WpcEditError } from "../WpcEditError.js";
import type { AdderHost } from "./AdjustmentAdder.js";
import { readGameAdjustments, readSystemAdjustments } from "./adjustmentEntries.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import { plainText } from "./printFormat.js";

/** Where the string numbers of each list start. */
const FIRST_NUMBERS = { game: 0, menu: 0x8000, diag: 0xc000 } as const;

/** Where new words can go, in the order that they are tried. */
const WORD_PLACES = [false, true].flatMap((canMove) =>
  (["game", "menu", "diag"] as const).map((source) => ({ source, canMove })),
);

type StringHost = Pick<AdderHost, "rom" | "strings" | "directory">;

/** Something in a plan that also gives some string tables more strings. */
interface Grown {
  /** What to write when everything in the plan has its place. */
  readonly pointers: () => readonly RomWrite[];
  /** How many strings each table gets, by its key. */
  readonly growing: ReadonlyMap<string, number>;
}

/** The choices of an adjustment: words that the game has, and new ones. */
export interface PlannedWords {
  /** Plans the list of them, after some that are there already, and the new words. */
  plan(plan: BlockPlan, before?: readonly number[]): Grown & { readonly part: PlannedPart };
}

/**
 * Makes a plan with some words. Those that the game has are used again. The places for the others
 * are tried one after another, until there is room for everything in the plan.
 */
export function planWithWords<T>(
  host: StringHost,
  texts: readonly string[],
  action: (words: PlannedWords) => T,
): T {
  const known = numbersIn(host);
  const unknown = texts.filter((text) => !known.has(text));
  const wordsIn = (place: (typeof WORD_PLACES)[number]): PlannedWords => ({
    plan: (plan, before = []) => {
      const table = host.strings.table(place.source, 0);
      const first = FIRST_NUMBERS[place.source] + (table?.entries.length ?? 0);
      const numbers = [
        ...before,
        ...texts.map((text) => known.get(text) ?? first + unknown.indexOf(text)),
      ];
      const grown: Grown =
        unknown.length > 0 && table
          ? growWith(host, plan, table, { texts: unknown, canMove: place.canMove })
          : { pointers: () => [], growing: new Map() };
      const part = plan.add(plan.largestPage, 2 * numbers.length, () => numbers.flatMap(word));
      return { ...grown, part };
    },
  });
  if (unknown.length === 0) {
    return action(wordsIn(WORD_PLACES[0]));
  }
  for (const place of WORD_PLACES) {
    try {
      return action(wordsIn(place));
    } catch (error) {
      if (!(error instanceof WpcEditError && error.code === "no-free-space")) {
        throw error;
      }
    }
  }
  throw new WpcEditError(
    "no-free-space",
    `There is no free space for the new words ${unknown.join(", ")}. Words that the game has in its menus, such as YES and NO, need less.`,
  );
}

/** Plans more strings in a table, in all languages. */
export function growWith(
  { rom, strings }: StringHost,
  plan: BlockPlan,
  table: StringTable,
  { texts, canMove }: Pick<Growth, "canMove"> & { readonly texts: readonly string[] },
): Grown {
  const tables = inAllLanguages(strings.tables(), table);
  const keys = tables.map(({ source, group, language }) => tableKey(source, group, language));
  return {
    pointers: growTables(rom, plan, { tables, texts: texts.map(unescapeText), canMove }),
    growing: new Map(keys.map((key) => [key, texts.length])),
  };
}

export const inAllLanguages = (tables: readonly StringTable[], one: StringTable) =>
  tables.filter(({ source, group }) => source === one.source && group === one.group);

/** The numbers of the strings with each text. Those that the menu has now come first. */
function numbersIn(host: StringHost): ReadonlyMap<string, number> {
  const { rom, strings } = host;
  const numbers = new Map<string, number>();
  const learn = (number: number, text: string) => {
    if (!numbers.has(text)) {
      numbers.set(text, number);
    }
  };
  for (const { choices, lowest, highest } of menuEntries(host)) {
    for (let i = 0; choices !== undefined && i <= highest - lowest; i++) {
      const number = rom.wordAt(choices + 2 * i);
      const entry = strings.get(number);
      if (entry) {
        learn(number, plainText(entry.bytes));
      }
    }
  }
  for (const source of ["menu", "game", "diag"] as const) {
    const entries = strings.table(source, 0)?.entries ?? [];
    entries.forEach(({ index, text }) => learn(FIRST_NUMBERS[source] + index, text));
  }
  return numbers;
}

/** All adjustments in the tables of the ROM, first the system's. */
export function menuEntries({
  rom,
  directory,
}: Pick<AdderHost, "rom" | "directory">): AdjustmentEntry[] {
  const found = directory();
  return found === undefined
    ? []
    : [...readSystemAdjustments(rom, found).slice(1), ...readGameAdjustments(rom, found).slice(1)];
}

export const word = (value: number): number[] => [value >> 8, value & 0xff];
