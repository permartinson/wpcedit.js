import type { RomData, RomWrite } from "../rom/RomData.js";
import type { TableGrowth } from "../rom/tableGrowth.js";
import { BlockPlan } from "../space/BlockPlan.js";
import type { PlannedPart } from "../space/BlockPlan.js";
import type { RomSpace } from "../space/RomSpace.js";
import { growTables } from "../strings/growTables.js";
import { tableKey } from "../strings/RomStrings.js";
import type { RomStrings } from "../strings/RomStrings.js";
import type { StringTable } from "../strings/StringTable.js";
import { unescapeText } from "../strings/text.js";
import { WpcEditError } from "../WpcEditError.js";
import { findNames } from "./adjustmentData.js";
import type { AdjustmentData } from "./adjustmentData.js";
import { readGameAdjustments, readSystemAdjustments } from "./adjustmentEntries.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import { findAdjustmentMemory } from "./adjustmentMemory.js";
import type { Adjustment } from "./Adjustments.js";
import { ADJUSTMENT_LENGTH } from "./directory.js";
import type { GameDirectory } from "./directory.js";
import { findScoreFormat } from "./highScoreData.js";
import { checkAdjustment } from "./newAdjustment.js";
import type { NewAdjustment, ValueRange } from "./newAdjustment.js";
import { plainText } from "./printFormat.js";
import { findFarCall } from "./showFunction.js";
import { showsPlainNumber } from "./values.js";

const HEADER_LENGTH = 3;
/** The pointer to the function that shows the value is last in an adjustment. */
const SHOW_FUNCTION = 9;
const POINTER_LENGTH = 3;
/** Where the string numbers of each list start. */
const FIRST_NUMBERS = { game: 0, menu: 0x8000, diag: 0xc000 } as const;

/** Where new words can go, in the order that they are tried. */
const WORD_PLACES = [false, true].flatMap((canMove) =>
  (["game", "menu", "diag"] as const).map((source) => ({ source, canMove })),
);
type WordPlace = (typeof WORD_PLACES)[number];

/** What is needed to add an adjustment. */
export interface AdderHost {
  readonly rom: RomData;
  readonly space: RomSpace;
  readonly strings: RomStrings;
  directory(): GameDirectory | undefined;
  /** The adjustments as they are now. */
  read(): AdjustmentData;
  write(writes: readonly RomWrite[], verify: () => void, growing: TableGrowth): void;
}

/** What to write, and which string tables get more strings. */
interface Plan {
  readonly writes: readonly RomWrite[];
  /** The new data, in free space. */
  readonly added: readonly RomWrite[];
  readonly growing: TableGrowth;
}

/** Adds adjustments after the game's own. See `Adjustments.add()`. */
export class AdjustmentAdder {
  constructor(private readonly host: AdderHost) {}

  /** The number of adjustments that can be added, or 0 if the tables or the memory isn't found. */
  public get free(): number {
    const { rom } = this.host;
    const directory = this.host.directory();
    const memory = findAdjustmentMemory(rom);
    return directory === undefined || memory === undefined
      ? 0
      : Math.max(0, memory.most - directory.adjustments.count - directory.gameAdjustments.count);
  }

  public add(added: NewAdjustment): Adjustment {
    const { host } = this;
    const directory = host.directory();
    const names = directory && findNames(host.strings, directory);
    const gamePointer = findAdjustmentMemory(host.rom)?.gamePointer;
    if (directory === undefined || names === undefined || gamePointer === undefined) {
      throw new WpcEditError("not-found", "The adjustments can't be found in this ROM.");
    }
    const before = host.read();
    const range = checkAdjustment(added, [...before.game, ...before.standard]);
    if (this.free === 0) {
      throw new WpcEditError(
        "too-many-adjustments",
        "The game has no room in its memory for more adjustments.",
      );
    }
    const plan = this.plan(added, { directory, range, names: names.game, gamePointer });
    host.write(plan.writes, () => this.check(added, range, before), plan.growing);
    plan.added.forEach((write) => host.space.reserve(write));
    const { game } = host.read();
    return game[game.length - 1];
  }

  /** Tries the places for new words, until there is room for everything. */
  private plan(added: NewAdjustment, parts: PlanParts): Plan {
    const words = this.numbersOf(added.choices ?? []);
    const unknown = words.filter(({ number }) => number === undefined).map(({ text }) => text);
    if (unknown.length === 0) {
      return this.planWith(added, parts, { words, place: WORD_PLACES[0] });
    }
    for (const place of WORD_PLACES) {
      try {
        return this.planWith(added, parts, { words, place });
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

  private planWith(
    added: NewAdjustment,
    { directory, range, names, gamePointer }: PlanParts,
    { words, place }: { words: readonly Word[]; place: WordPlace },
  ): Plan {
    const { rom, space, strings } = this.host;
    const plan = new BlockPlan(rom, space);
    const growing = new Map<string, number>();
    const grow = (table: StringTable, texts: readonly string[], canMove: boolean) => {
      const tables = strings
        .tables()
        .filter(({ source, group }) => source === table.source && group === table.group);
      tables.forEach((one) =>
        growing.set(tableKey(one.source, one.group, one.language), texts.length),
      );
      return growTables(rom, plan, { tables, texts: texts.map(unescapeText), canMove });
    };
    const pointers = [grow(names, [added.name], true)];
    const unknown = words.filter(({ number }) => number === undefined).map(({ text }) => text);
    const wordTable = strings.table(place.source, 0);
    const firstNew = FIRST_NUMBERS[place.source] + (wordTable?.entries.length ?? 0);
    if (unknown.length > 0 && wordTable) {
      pointers.push(grow(wordTable, unknown, place.canMove));
    }
    const numbers = words.map(({ text, number }) => number ?? firstNew + unknown.indexOf(text));
    const list =
      numbers.length > 0
        ? plan.add(plan.largestPage, 2 * numbers.length, () => numbers.flatMap(word))
        : undefined;
    const table = this.planTable(plan, directory, { ...added, ...range, list });
    const blocks = plan.writes();
    const pointer = {
      address: gamePointer,
      bytes: new Uint8Array(plan.pointerTo(table)),
    };
    return {
      writes: [...blocks, ...pointers.flatMap((write) => write()), pointer],
      added: blocks,
      growing: { strings: growing },
    };
  }

  /** The table with the game's adjustments, with the new one last. */
  private planTable(
    plan: BlockPlan,
    { gameAdjustments }: GameDirectory,
    added: ValueRange & { defaultValue: number; list: PlannedPart | undefined },
  ): PlannedPart {
    const { rom } = this.host;
    const { entries, count } = gameAdjustments;
    const old = [...rom.data.subarray(entries, entries + ADJUSTMENT_LENGTH * count)];
    const { defaultValue, min, max, step, list } = added;
    const show = this.showFunction(list !== undefined);
    const length = HEADER_LENGTH + old.length + ADJUSTMENT_LENGTH;
    return plan.add(plan.largestPage, length, () => [
      ...word(count + 1),
      ADJUSTMENT_LENGTH,
      ...old,
      ...[defaultValue, min, max].flatMap(word),
      ...(list === undefined ? [...word(step), 0] : plan.pointerTo(list)),
      ...show,
    ]);
  }

  /** The pointer to the function that most of the other adjustments with words, or numbers, have. */
  private showFunction(hasChoices: boolean): readonly number[] {
    const { rom, strings } = this.host;
    const host = { rom, strings, farCall: findFarCall(rom), score: findScoreFormat(rom) };
    const pointers = this.entries()
      .filter((entry) => (hasChoices ? entry.choices !== undefined : showsPlainNumber(host, entry)))
      .map(({ address }) => address + SHOW_FUNCTION)
      .map((address) => [...rom.data.subarray(address, address + POINTER_LENGTH)]);
    const counts = new Map<string, number>();
    pointers.forEach((pointer) => counts.set(`${pointer}`, (counts.get(`${pointer}`) ?? 0) + 1));
    const most = Math.max(...counts.values());
    const found = pointers.find((pointer) => counts.get(`${pointer}`) === most);
    if (found === undefined) {
      throw new WpcEditError(
        "not-found",
        "The function that shows such a value can't be found in this ROM.",
      );
    }
    return found;
  }

  /** The numbers of the strings that have the words. Those that the menu has now come first. */
  private numbersOf(words: readonly string[]): Word[] {
    if (words.length === 0) {
      return [];
    }
    const { rom, strings } = this.host;
    const numbers = new Map<string, number>();
    const learn = (number: number, text: string) => {
      if (!numbers.has(text)) {
        numbers.set(text, number);
      }
    };
    for (const { choices, lowest, highest } of this.entries()) {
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
    return words.map((text) => ({ text, number: numbers.get(text) }));
  }

  private entries(): AdjustmentEntry[] {
    const { rom } = this.host;
    const directory = this.host.directory();
    return directory === undefined
      ? []
      : [
          ...readSystemAdjustments(rom, directory).slice(1),
          ...readGameAdjustments(rom, directory).slice(1),
        ];
  }

  /** Throws unless the new adjustment is there, in all languages, and the others are as before. */
  private check(added: NewAdjustment, range: ValueRange, before: AdjustmentData) {
    const { host } = this;
    const { game, standard } = host.read();
    const isSame =
      describe([...game.slice(0, -1), ...standard]) ===
      describe([...before.game, ...before.standard]);
    const last: Adjustment | undefined = game[game.length - 1];
    const isRight =
      game.length === before.game.length + 1 &&
      last.name === added.name &&
      last.defaultValue === added.defaultValue &&
      last.min === range.min &&
      last.max === range.max &&
      last.step === range.step &&
      String(last.choices) === String(added.choices);
    if (!isSame || !isRight) {
      throw new WpcEditError(
        "would-lose-data",
        `The adjustment "${added.name}" didn't come out as written, so nothing was changed.`,
      );
    }
  }
}

interface PlanParts {
  readonly directory: GameDirectory;
  readonly range: ValueRange;
  /** The names of the game's adjustments, in the first language. */
  readonly names: StringTable;
  /** The position of the pointer to the game's adjustments. */
  readonly gamePointer: number;
}

/** A word, and the number of a string in the game that has it. */
interface Word {
  readonly text: string;
  readonly number: number | undefined;
}

const word = (value: number): number[] => [value >> 8, value & 0xff];

const describe = (adjustments: readonly Adjustment[]) =>
  JSON.stringify(adjustments.map((one) => [one, one.format(one.min), one.format(one.max)]));
