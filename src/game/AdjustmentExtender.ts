import type { RomWrite } from "../rom/RomData.js";
import { BlockPlan } from "../space/BlockPlan.js";
import { growTables } from "../strings/growTables.js";
import { tableKey } from "../strings/RomStrings.js";
import type { StringTable } from "../strings/StringTable.js";
import { unescapeText } from "../strings/text.js";
import { WpcEditError } from "../WpcEditError.js";
import { describe } from "./AdjustmentAdder.js";
import type { AdderHost, Plan } from "./AdjustmentAdder.js";
import { findNames } from "./adjustmentData.js";
import type { AdjustmentData } from "./adjustmentData.js";
import { readGameAdjustments } from "./adjustmentEntries.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import { inAllLanguages, planWithWords, word } from "./adjustmentWords.js";
import type { PlannedWords } from "./adjustmentWords.js";
import type { Adjustment } from "./Adjustments.js";
import { checkExtension } from "./newAdjustment.js";
import type { AdjustmentExtension } from "./newAdjustment.js";

/** Places in an adjustment. */
const HIGHEST = 4;
const CHOICES = 6;

/** Gives the game's own adjustments another name, and more choices. See `Adjustments.extend()`. */
export class AdjustmentExtender {
  constructor(private readonly host: AdderHost) {}

  public extend(number: number, extension: AdjustmentExtension): Adjustment {
    const { host } = this;
    const before = host.read();
    const directory = host.directory();
    const old = before.game.find((one) => one.number === number);
    const names = directory && findNames(host.strings, directory)?.game;
    if (directory === undefined || names === undefined || old === undefined) {
      throw new WpcEditError("not-found", `The game has no adjustment ${number} of its own.`);
    }
    const { name, moreChoices = [] } = extension;
    checkExtension(old, extension, [...before.game, ...before.standard]);
    const entry = readGameAdjustments(host.rom, directory)[number];
    if (moreChoices.length > 0 && entry.choices === undefined) {
      throw new WpcEditError(
        "invalid-adjustment",
        `"${old.name}" shows its texts by their numbers, so it can't get other choices.`,
      );
    }
    const plan = planWithWords(host, moreChoices, (words) =>
      this.plan({ entry, names, number, name }, moreChoices.length, words),
    );
    const check = () => this.check({ ...old, ...extended(old, extension) }, before);
    host.write(plan.writes, check, plan.growing);
    plan.added.forEach((write) => host.space.reserve(write));
    return host.read().game[number - 1];
  }

  private plan(target: Target, more: number, words: PlannedWords): Plan {
    const { rom, space } = this.host;
    const { entry, names, number, name } = target;
    const plan = new BlockPlan(rom, space);
    const renaming =
      name === undefined ? undefined : this.planName(plan, names, number, unescapeText(name));
    const { address, lowest, highest, choices = 0 } = entry;
    const old = Array.from({ length: highest - lowest + 1 }, (_, i) => rom.wordAt(choices + 2 * i));
    const list = more > 0 ? words.plan(plan, old) : undefined;
    const added = plan.writes();
    const row = list
      ? [
          { address: address + HIGHEST, bytes: new Uint8Array(word(highest + more)) },
          { address: address + CHOICES, bytes: new Uint8Array(plan.pointerTo(list.part)) },
        ]
      : [];
    return {
      writes: [...added, ...(renaming?.() ?? []), ...(list?.pointers() ?? []), ...row],
      added,
      growing: {
        strings: new Map(list?.growing),
        renamed: name === undefined ? undefined : this.renamed(names, number, name),
      },
    };
  }

  /**
   * Plans the new name in the page of each table of names, which has to have it. If the page is
   * full, the table is moved, with all its names.
   */
  private planName(plan: BlockPlan, names: StringTable, number: number, name: Uint8Array) {
    const { rom, strings } = this.host;
    const writes: (() => readonly RomWrite[])[] = [];
    const languages = inAllLanguages(strings.tables(), names);
    // Languages without texts of their own use the same table as another one
    for (const table of languages.filter((one, i) => firstWith(languages, one.address) === i)) {
      const page = rom.addresses.pageOf(table.address);
      const { pointerAddress } = table.entries[number];
      if (plan.roomIn(page) > name.length) {
        const part = plan.add(page, name.length + 1, () => [...name, 0]);
        const pointer = () => new Uint8Array(plan.pointerTo(part).slice(0, 2));
        writes.push(() => [{ address: pointerAddress, bytes: pointer() }]);
      } else {
        const tables = languages.filter(({ address }) => address === table.address);
        const replaced = new Map([[number, name]]);
        writes.push(growTables(rom, plan, { tables, texts: [], canMove: true, replaced }));
      }
    }
    return () => writes.flatMap((write) => write());
  }

  private renamed(names: StringTable, index: number, text: string) {
    const tables = inAllLanguages(this.host.strings.tables(), names);
    return new Map(
      tables.map(({ source, group, language }) => [
        tableKey(source, group, language),
        { index, text },
      ]),
    );
  }

  /** Throws unless the adjustment is as it should be, and the others as before. */
  private check(expected: Adjustment, before: AdjustmentData) {
    const { game, standard } = this.host.read();
    const at = expected.number - 1;
    const others = ({ game: list }: Pick<AdjustmentData, "game">) =>
      list.filter((_, i) => i !== at);
    const isSame =
      describe([...others({ game }), ...standard]) ===
      describe([...others(before), ...before.standard]);
    if (!isSame || JSON.stringify(game[at]) !== JSON.stringify(expected)) {
      throw new WpcEditError(
        "would-lose-data",
        `The adjustment "${expected.name}" didn't come out as written, so nothing was changed.`,
      );
    }
  }
}

const firstWith = (tables: readonly StringTable[], address: number) =>
  tables.findIndex((one) => one.address === address);

function extended(old: Adjustment, { name, moreChoices = [] }: AdjustmentExtension) {
  return {
    name: name ?? old.name,
    max: old.max + moreChoices.length,
    choices: old.choices && [...old.choices, ...moreChoices],
  };
}

interface Target {
  readonly entry: AdjustmentEntry;
  /** The names of the game's adjustments, in the first language. */
  readonly names: StringTable;
  readonly number: number;
  readonly name: string | undefined;
}
