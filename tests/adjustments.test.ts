/** rom.adjustments: the adjustments in the service menu of every game. */
import { describe, expect, test } from "vitest";
import {
  findReplacements,
  readAdjustment,
  readGameAdjustments,
  readSystemAdjustments,
} from "../src/game/adjustmentEntries.js";
import type { AdjustmentEntry } from "../src/game/adjustmentEntries.js";
import { findDirectory } from "../src/game/directory.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Adjustment, Rom } from "../src/WPCEdit.js";
import { printWithGameCode } from "./helpers/gameCode.js";
import { knownAdjustments } from "./helpers/knownAdjustments.js";
import { makeBytes } from "./helpers/madeUpRom.js";
import { loadRom, readRom, romDir, romFiles, romId } from "./helpers/roms.js";

const all = (rom: Rom) => [...rom.adjustments.game, ...rom.adjustments.standard];

/** The entries in the ROM of all adjustments, in the same order. */
function entriesOf(rom: Rom): AdjustmentEntry[] {
  const { rom: data } = rom.context;
  const directory = findDirectory(data)!;
  const replacements = findReplacements(data);
  const standard = readSystemAdjustments(data, directory).map((entry, number) =>
    replacements.has(number) ? readAdjustment(data, replacements.get(number)!) : entry,
  );
  return [...readGameAdjustments(data, directory).slice(1), ...standard.slice(1)];
}

/** The text in the menu, written as the library writes it. */
const asLibrary = (text: string | undefined) =>
  text
    ?.replace(/ ?#6308#\/#5C08#/, "%")
    .replace(/^0+(?=\d)/, "")
    .trim();

/** How many values of an adjustment are compared. */
const SAMPLE = 12;

/** Amounts depend on the country in the memory, and dates on the clock. */
const dependsOnMemory = ({ min, max, format }: Adjustment) =>
  max === 0xffff || format(min).includes("MONTH");
/** These need more in the memory than the tests have, or show no text in the menu. */
const NOT_PRINTED: Readonly<Record<string, RegExp>> = {
  "90094d207d": /^(Dispenser|level. Runs)/, // Slugfest
  b33baabf4f: /^BUY IN COUNT$/, // Cirqus Voltaire
  ce7ba5a6d3: /^GOLF EB AT HOLE$/, // No Good Gofers
};

if (romFiles.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(romFiles)("the adjustments of %s", (name) => {
  const id = romId(readRom(name));
  const rom = loadRom(name);
  const { game, standard } = rom.adjustments;

  test("have numbers, names and values", () => {
    for (const adjustments of [game, standard]) {
      expect(adjustments.map(({ number }) => number)).toEqual(adjustments.map((_, i) => i + 1));
    }
    for (const adjustment of all(rom)) {
      const { defaultValue, defaultVariants, defaultDependsOn, min, max, step } = adjustment;
      expect(adjustment.name).toMatch(/^[!-~][ -~]*[!-~]$/);
      expect([defaultValue, ...defaultVariants, min, max, step].every(Number.isInteger)).toBe(true);
      expect(min).toBeLessThanOrEqual(max);
      expect(defaultVariants).not.toContain(defaultValue);
      expect(defaultVariants.length === 0 || defaultDependsOn !== undefined).toBe(true);
      expect(adjustment.choices?.length ?? max - min + 1).toBe(max - min + 1);
      for (const value of [defaultValue, ...defaultVariants, min, max]) {
        expect(adjustment.format(value)).toMatch(/^[!-~][ -~]*$/);
      }
    }
  });

  test("have a name for each choice", () => {
    for (const { choices, min, format } of all(rom)) {
      expect(choices?.map((_, i) => format(min + i))).toEqual(choices);
    }
  });

  test("are shown as the game's own code shows them", () => {
    const entries = entriesOf(rom);
    for (const [i, adjustment] of all(rom).entries()) {
      const { choices, showFunction, lowest, highest, step } = entries[i];
      const isPrinted = !NOT_PRINTED[id]?.test(adjustment.name) && !dependsOnMemory(adjustment);
      if (choices !== undefined || adjustment.choices !== undefined || !isPrinted) {
        continue;
      }
      const { min, max, format } = adjustment;
      const print = (value: number) => asLibrary(printWithGameCode(rom, showFunction!, value));
      expect([min, max].map(format), adjustment.name).toEqual([lowest, highest].map(print));
      if (max === highest) {
        const values = Array.from({ length: SAMPLE }, (_, n) => lowest + step * n);
        const possible = values.filter((value) => value <= highest);
        expect(possible.map(format), adjustment.name).toEqual(possible.map(print));
      }
    }
  });

  test("have the same high scores as rom.highScores", () => {
    const first = standard.findIndex((adjustment) => adjustment.name === "BACKUP CHAMPION");
    const backups = standard.slice(first, first + 5);
    const [champion, ...others] = backups.map(({ defaultValue }) => defaultValue);
    const inOrder = [champion, ...others.sort((a, b) => b - a)];
    expect(inOrder).toEqual([...rom.highScores].map(({ score }) => score));
    expect(backups.map(({ max }) => max)).toEqual([...rom.highScores].map((s) => s.maxScore));
  });

  test("follow a change of a text, and a change back", () => {
    const changed = loadRom(name);
    const texts = changed.strings
      .tables()
      .filter(({ source, language }) => source === "game" && language === 0)
      .flatMap(({ entries }) => entries);
    const entry = texts.find(({ text }) => text === "BALLS PER GAME")!;
    changed.strings.edit(entry, "BALLS");
    expect(changed.adjustments.standard[0].name).toBe("BALLS");
    changed.revert();
    expect(changed.adjustments.standard[0].name).toBe("BALLS PER GAME");
  });
});

describe("known adjustments", () => {
  const roms = new Map(romFiles.map((name) => [romId(readRom(name)), name]));

  test.each(knownAdjustments)("$game: $name", ({ id, name, ...expected }) => {
    const file = roms.get(id);
    if (file === undefined) {
      return;
    }
    const adjustment = all(loadRom(file)).find((a) => a.name === name)!;
    const { defaultValue, defaultVariants, defaultDependsOn, min, max, choices } = adjustment;
    const { format } = adjustment;
    expect({
      default: format(defaultValue),
      variants: defaultVariants.map(format),
      dependsOn: defaultDependsOn,
      values: choices ?? [format(min), format(max)],
    }).toEqual({
      default: expected.default,
      variants: expected.variants ?? [],
      dependsOn: expected.dependsOn,
      values: expected.values,
    });
  });
});

describe("a ROM where the adjustments can't be found", () => {
  // The function that looks up strings is what makes it a WPC ROM.
  // prettier-ignore
  const lookup = [
    0x1f, 0x10, 0x4d, 0x2b, 5, 0x8e, 0x82, 0x00, 0x20, 0, 0x8e, 0x82, 0x00,
    0x85, 0x40, 0x26, 0, 0x8e, 0x82, 0x00, 0x84, 0x3f, 0x8d, 0,
  ];

  test("has none", () => {
    const rom = WPCEdit.load(makeBytes([[0x38100, lookup]]));
    expect(all(rom)).toEqual([]);
  });
});
