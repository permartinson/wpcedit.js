import type { RomData, RomWrite } from "../rom/RomData.js";
import type { TableGrowth } from "../rom/tableGrowth.js";
import { BlockPlan } from "../space/BlockPlan.js";
import type { PlannedPart } from "../space/BlockPlan.js";
import type { RomSpace } from "../space/RomSpace.js";
import type { RomStrings } from "../strings/RomStrings.js";
import type { StringTable } from "../strings/StringTable.js";
import { WpcEditError } from "../WpcEditError.js";
import { findNames } from "./adjustmentData.js";
import type { AdjustmentData } from "./adjustmentData.js";
import { findAdjustmentMemory } from "./adjustmentMemory.js";
import type { Adjustment } from "./Adjustments.js";
import { ADJUSTMENT_LENGTH } from "./directory.js";
import type { GameDirectory } from "./directory.js";
import { findScoreFormat } from "./highScoreData.js";
import { growWith, menuEntries, planWithWords, word } from "./adjustmentWords.js";
import type { PlannedWords } from "./adjustmentWords.js";
import { checkAdjustment } from "./newAdjustment.js";
import type { NewAdjustment, ValueRange } from "./newAdjustment.js";
import { findFarCall } from "./showFunction.js";
import { showsPlainNumber } from "./values.js";

const HEADER_LENGTH = 3;
/** The pointer to the function that shows the value is last in an adjustment. */
const SHOW_FUNCTION = 9;
const POINTER_LENGTH = 3;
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
export interface Plan {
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
    const parts = { directory, range, names: names.game, gamePointer };
    const plan = planWithWords(host, added.choices ?? [], (words) =>
      this.plan(added, parts, words),
    );
    host.write(plan.writes, () => this.check(added, range, before), plan.growing);
    plan.added.forEach((write) => host.space.reserve(write));
    const { game } = host.read();
    return game[game.length - 1];
  }

  private plan(
    added: NewAdjustment,
    { directory, range, names, gamePointer }: PlanParts,
    words: PlannedWords,
  ): Plan {
    const { rom, space } = this.host;
    const plan = new BlockPlan(rom, space);
    const name = growWith(this.host, plan, names, { texts: [added.name], canMove: true });
    const list = added.choices && words.plan(plan);
    const table = this.planTable(plan, directory, { ...added, ...range, list: list?.part });
    const blocks = plan.writes();
    const pointer = { address: gamePointer, bytes: new Uint8Array(plan.pointerTo(table)) };
    return {
      writes: [...blocks, ...name.pointers(), ...(list?.pointers() ?? []), pointer],
      added: blocks,
      growing: { strings: new Map([...name.growing, ...(list?.growing ?? [])]) },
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
    const pointers = menuEntries(this.host)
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

/** Everything about some adjustments, to compare before and after a change. */
export const describe = (adjustments: readonly Adjustment[]) =>
  JSON.stringify(adjustments.map((one) => [one, one.format(one.min), one.format(one.max)]));
