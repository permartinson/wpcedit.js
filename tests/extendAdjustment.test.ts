/** Another name and more choices for adjustments that a game has. Skipped without the ROM files. */
import { describe, expect, test } from "vitest";
import { checkExtension } from "../src/game/newAdjustment.js";
import type { AdjustmentExtension } from "../src/game/newAdjustment.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Adjustment, Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { makeTableRom } from "./helpers/growingTable.js";
import { hasRom, loadRom, romFiles } from "./helpers/roms.js";

const valuesOf = (list: readonly Adjustment[]) => JSON.parse(JSON.stringify(list)) as unknown;
const without = (list: readonly Adjustment[], number: number) =>
  valuesOf(list.filter((one) => one.number !== number));

/** Tries a change, which must be complete or not made at all. */
function tryExtend(rom: Rom, old: Adjustment, extension: AdjustmentExtension) {
  const { game, standard, free } = rom.adjustments;
  const before = Buffer.from(rom.toBytes());
  const code = codeOf(() => rom.adjustments.extend(old.number, extension));
  if (code !== "no error") {
    expect(before.equals(rom.toBytes())).toBe(true);
    return code;
  }
  const { adjustments } = WPCEdit.load(rom.toBytes());
  const { name = old.name, moreChoices = [] } = extension;
  const choices = old.choices && [...old.choices, ...moreChoices];
  const max = old.max + moreChoices.length;
  expect(valuesOf([adjustments.game[old.number - 1]])).toEqual(
    valuesOf([{ ...old, name, max, choices }]),
  );
  expect(without(adjustments.game, old.number)).toEqual(without(game, old.number));
  expect(valuesOf(adjustments.standard)).toEqual(valuesOf(standard));
  expect(adjustments.free).toBe(free);
  return code;
}

describe.each(romFiles)("an adjustment in %s", (file) => {
  const rom = loadRom(file);
  const { game, standard } = rom.adjustments;
  const old = game.find(({ choices }) => choices !== undefined);

  test.skipIf(old === undefined)("gets a choice that the game has the word for", () => {
    if (old === undefined) return;
    const words = [...game, ...standard].flatMap(({ choices }) => choices ?? []);
    const word = words.find((one) => /^[A-Z]+$/.test(one) && !old.choices?.includes(one)) ?? "";
    expect(tryExtend(loadRom(file), old, { moreChoices: [word] })).toBe("no error");
  });

  test.skipIf(old === undefined)("gets another name, in all languages", () => {
    if (old === undefined) return;
    const changed = loadRom(file);
    const code = tryExtend(changed, old, { name: "OLD AND NEW RULE" });
    if (code !== "no error") {
      expect(code).toBe("no-free-space");
      return;
    }
    const count = changed.strings
      .tables()
      .filter(({ entries }) => entries.some(({ text }) => text === "OLD AND NEW RULE")).length;
    expect(count).toBe(changed.strings.languages);
  });
});

test.skipIf(!hasRom("t2_l8.rom"))(
  "an adjustment gets new words and a name, and can go back",
  () => {
    const rom = loadRom("t2_l8.rom");
    const before = Buffer.from(rom.toBytes());
    const [, , old] = rom.adjustments.game;
    expect(tryExtend(rom, old, { name: "ZEBRA", moreChoices: ["QUUX", "MEDIUM"] })).toBe(
      "no error",
    );
    expect(tryExtend(rom, rom.adjustments.game[2], { moreChoices: ["FLAX"] })).toBe("no error");
    rom.revert();
    expect(before.equals(rom.toBytes())).toBe(true);
  },
);

test("a number that the game doesn't have isn't found", () => {
  const { adjustments } = makeTableRom();
  expect(codeOf(() => adjustments.extend(1, { name: "A" }))).toBe("not-found");
});

describe("what an adjustment can get", () => {
  const known = [
    { name: "FAMILY MODE", choices: ["NO", "YES"] },
    { name: "TIME", choices: undefined },
  ] as unknown as Adjustment[];
  const check = (extension: AdjustmentExtension, old = known[0]) =>
    codeOf(() => checkExtension(old, extension, known));

  test("is a name or choices", () => {
    expect(check({ name: "OTHER" })).toBe("no error");
    expect(check({ moreChoices: ["OLD"] })).toBe("no error");
    expect(check({ name: "OTHER" }, known[1])).toBe("no error");
  });

  test.each([
    {},
    { moreChoices: [] },
    { name: "TIME" },
    { name: "SEVENTEEN LETTERS" },
    { moreChoices: ["YES"] },
    { moreChoices: ["OLD", "OLD"] },
    { moreChoices: ["LONG"] },
  ])("can't be %o", (extension) => {
    expect(check(extension)).toBe("invalid-adjustment");
  });

  test("can't be choices if it has numbers", () => {
    expect(check({ moreChoices: ["OLD"] }, known[1])).toBe("invalid-adjustment");
  });
});
