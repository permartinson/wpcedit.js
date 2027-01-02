/**
 * New adjustments in the service menu. Tests that need ROM files are skipped when they are missing.
 */
import { describe, expect, test } from "vitest";
import { checkAdjustment } from "../src/game/newAdjustment.js";
import type { NewAdjustment } from "../src/game/newAdjustment.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Adjustment, Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { makeTableRom, replaceTable, textsIn } from "./helpers/growingTable.js";
import { hasRom, loadRom, romFiles } from "./helpers/roms.js";

const words: NewAdjustment = { name: "NEW WORDS", choices: ["YES", "NO"], defaultValue: 1 };
const numbers: NewAdjustment = { name: "NEW NUMBER", min: 5, max: 30, step: 5, defaultValue: 10 };

const textsOf = (rom: Rom) =>
  rom.strings.tables().map(({ entries }) => entries.map(({ text }) => text));
const valuesOf = (list: readonly Adjustment[]) => JSON.parse(JSON.stringify(list)) as unknown;

/** Adds an adjustment, or gives the code of the error, and then nothing may have changed. */
function tryAdd(rom: Rom, adjustment: NewAdjustment): Adjustment | string | undefined {
  const before = Buffer.from(rom.toBytes());
  const code = codeOf(() => rom.adjustments.add(adjustment));
  if (code !== "no error") {
    expect(before.equals(rom.toBytes())).toBe(true);
    return code;
  }
  return rom.adjustments.game.at(-1);
}

describe.each(romFiles)("a new adjustment in %s", (name) => {
  test("is last in the menu, and leaves everything else as it was", () => {
    const rom = loadRom(name);
    const { free, game, standard } = rom.adjustments;
    const texts = textsOf(rom);
    const added = tryAdd(rom, words);
    if (typeof added === "string") {
      expect(added).toBe(
        game.length + standard.length === 0
          ? "not-found"
          : free === 0
            ? "too-many-adjustments"
            : "no-free-space",
      );
      return;
    }
    const loaded = WPCEdit.load(rom.toBytes());
    for (const { adjustments } of [rom, loaded]) {
      expect(adjustments.game.at(-1)).toMatchObject({ ...words, min: 0, max: 1, step: 1 });
      expect(adjustments.game.at(-1)?.number).toBe(game.length + 1);
      expect(valuesOf(adjustments.game.slice(0, -1))).toEqual(valuesOf(game));
      expect(valuesOf(adjustments.standard)).toEqual(valuesOf(standard));
      expect(adjustments.free).toBe(free - 1);
    }
    // One table in each language has the name last, and the others are as before.
    const grown = textsOf(loaded).filter((table, i) => {
      const isSame = JSON.stringify(table) === JSON.stringify(texts[i]);
      expect(isSame || JSON.stringify(table) === JSON.stringify([...texts[i], words.name])).toBe(
        true,
      );
      return !isSame;
    });
    expect(grown).toHaveLength(rom.strings.languages);
    rom.revert();
    expect(rom.adjustments.game).toHaveLength(game.length);
  });
});

describe.skipIf(!hasRom("jy_g11.1_2.rom"))("new adjustments in Junk Yard", () => {
  const load = () => loadRom("jy_g11.1_2.rom");

  test("can be numbers, and get the next place in the memory", () => {
    const rom = load();
    expect(rom.adjustments.add(words).number).toBe(18);
    const added = rom.adjustments.add(numbers);
    expect(added).toMatchObject({ ...numbers, number: 19, choices: undefined });
    expect(added.format(25)).toBe("25");
    expect(rom.adjustments.memoryAddress(18)).toBe(0x1c69);
    expect(rom.adjustments.memoryAddress(19)).toBe(0x1c6b);
    expect(rom.adjustments.memoryAddress(20)).toBeUndefined();
  });

  test("can have undefined for what is left out", () => {
    const added = load().adjustments.add({ ...words, min: undefined, max: undefined });
    expect(added).toMatchObject({ ...words, min: 0, max: 1 });
  });

  test("end when the memory is full", () => {
    const rom = load();
    const { free } = rom.adjustments;
    expect(free).toBe(4);
    for (let i = 1; i <= free; i++) {
      rom.adjustments.add({ ...words, name: `NEW WORDS ${i}` });
    }
    expect(tryAdd(rom, words)).toBe("too-many-adjustments");
  });

  test("need room for words that the game doesn't have", () => {
    expect(tryAdd(load(), { ...words, choices: ["ZEBRA", "QUUX"] })).toBe("no-free-space");
  });
});

test.skipIf(!hasRom("t2_l8.rom"))("Terminator 2 gets new words, in all languages", () => {
  const rom = loadRom("t2_l8.rom");
  expect(rom.adjustments.add({ ...words, choices: ["ZEBRA", "NO", "QUUX"] }).choices).toEqual([
    "ZEBRA",
    "NO",
    "QUUX",
  ]);
  const tables = textsOf(WPCEdit.load(rom.toBytes()));
  expect(tables.filter((table) => table.includes("ZEBRA"))).toHaveLength(rom.strings.languages);
});

describe("what a new adjustment can be", () => {
  const known = [
    { name: "BALLS-GAME+.", choices: ["EASY", "MEDIUM"] },
    { name: "EXTRA BALL", choices: undefined },
  ] as unknown as Adjustment[];
  const check = (adjustment: object) =>
    codeOf(() => checkAdjustment({ ...words, ...adjustment } as NewAdjustment, known));

  test.each([
    {},
    { name: "A-B 9" },
    { name: "SIXTEEN LETTERS." },
    { name: "F. M. + HARD LANES" },
    { choices: undefined, max: 9 },
    { ...numbers, choices: undefined },
  ])("%o is possible", (adjustment) => {
    expect(check(adjustment)).toBe("no error");
  });

  test.each([
    { name: "" },
    { name: " A" },
    { name: "SEVENTEEN LETTERS" },
    { name: "..." },
    { name: "Å" },
    { name: "small" },
    { name: "50%" },
    { name: "EXTRA BALL" },
    { choices: ["YES"] },
    { choices: ["YES", "YES"] },
    { choices: ["YES", "TOOLONG"] },
    { max: 1 },
    { defaultValue: 2 },
    { defaultValue: 0.5 },
    { choices: undefined },
    { ...numbers, choices: undefined, defaultValue: 12 },
    { ...numbers, choices: undefined, max: 31 },
    { ...numbers, choices: undefined, step: 0 },
    { ...numbers, choices: undefined, min: -5 },
    { choices: undefined, max: 10000 },
  ])("%o is refused", (adjustment) => {
    expect(check(adjustment)).toBe("invalid-adjustment");
  });
});

describe("a string table that may grow", () => {
  const refused = (texts: string[], growing: number | undefined) => {
    const rom = makeTableRom();
    const before = Buffer.from(rom.toBytes());
    const code = codeOf(() => replaceTable(rom, texts, growing));
    expect(code === "no error" || before.equals(rom.toBytes())).toBe(true);
    return code;
  };

  test("gets exactly as many strings as it should", () => {
    const rom = makeTableRom();
    expect(textsIn(rom)).toEqual(["ONE", "TWO", "THREE"]);
    replaceTable(rom, ["ONE", "TWO", "THREE", "FOUR"], 1);
    expect(textsIn(rom)).toEqual(["ONE", "TWO", "THREE", "FOUR"]);
  });

  test("is refused with too few or too many strings", () => {
    expect(refused(["ONE", "TWO", "THREE"], 1)).toBe("would-lose-data");
    expect(refused(["ONE", "TWO"], 1)).toBe("would-lose-data");
    expect(refused(["ONE", "TWO", "THREE", "FOUR", "FIVE"], 1)).toBe("would-lose-data");
  });

  test("is refused if an old string is another one", () => {
    expect(refused(["ONE", "TOO", "THREE", "FOUR"], 1)).toBe("would-lose-data");
    expect(refused(["TWO", "ONE", "THREE", "FOUR"], 1)).toBe("would-lose-data");
  });

  test("can't grow in any other change", () => {
    expect(refused(["ONE", "TWO", "THREE", "FOUR"], undefined)).toBe("would-lose-data");
  });
});

test("a ROM without adjustments has no room for more", () => {
  const rom = makeTableRom();
  expect(rom.adjustments.free).toBe(0);
  expect(rom.adjustments.memoryAddress(1)).toBeUndefined();
  expect(tryAdd(rom, words)).toBe("not-found");
});
