/** rom.scores: the scores that the games give for hits and events. */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { hasRom, loadRom, readRom, romFiles } from "./helpers/roms.js";

const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

describe.each(romFiles)("%s", (name) => {
  test("has scores, all with decimal digits", () => {
    const { scores } = loadRom(name);
    const all = [...scores];
    expect(scores.count).toBeGreaterThan(10);
    expect(all.map(([number]) => number)).toEqual(all.map((_, i) => i + 1));
    expect(all.length).toBe(scores.count);
    expect(all.filter(([, score]) => !Number.isInteger(score))).toEqual([]);
    expect(scores.get(0)).toBeUndefined();
    expect(scores.get(scores.count + 1)).toBeUndefined();
    expect(scores.get(1.5)).toBeUndefined();
  });

  test("changes one score and nothing else, also when the ROM is saved", () => {
    const rom = loadRom(name);
    const before = [...rom.scores];
    const { count } = rom.scores;
    rom.scores.edit(1, 99_999_999);
    rom.scores.edit(count, 0);
    rom.scores.edit(2, 1_234_560);
    const expected = before.map(([number, score]) => [
      number,
      new Map([
        [1, 99_999_999],
        [2, 1_234_560],
        [count, 0],
      ]).get(number) ?? score,
    ]);
    expect([...rom.scores]).toEqual(expected);
    expect([...WPCEdit.load(rom.toBytes()).scores]).toEqual(expected);
    for (const number of [1, 2, count]) {
      rom.scores.edit(number, before[number - 1][1]);
    }
    expect(isSame(rom.toBytes(), readRom(name))).toBe(true);
  });

  test("the map of the ROM has the table", () => {
    const rom = loadRom(name);
    const [table, ...others] = rom.space.areas().filter(({ use }) => use === "scoreTable");
    expect(others).toEqual([]);
    expect(table).toMatchObject({ kind: "used" });
    expect(table.end - table.start).toBe(3 + 4 * (rom.scores.count + 1));
    expect(rom.readTable(table.start)).toMatchObject({ end: table.end, entryLength: 4 });
    expect(rom.scores.addressOf(1)).toBe(table.start + 3 + 4);
    expect(rom.scores.addressOf(rom.scores.count)).toBe(table.end - 4);
    expect(rom.scores.addressOf(0)).toBeUndefined();
  });

  test("refuses other scores and numbers", () => {
    const rom = loadRom(name);
    for (const score of [-1, 0.5, 100_000_000, NaN, Infinity]) {
      expect(() => rom.scores.edit(1, score)).toThrow(
        expect.objectContaining({ name: "WpcEditError", code: "invalid-score" }),
      );
    }
    for (const number of [0, -1, 1.5, rom.scores.count + 1]) {
      expect(() => rom.scores.edit(number, 10)).toThrow(
        expect.objectContaining({ name: "WpcEditError", code: "not-found" }),
      );
    }
    expect(rom.isModified).toBe(false);
  });
});

test.skipIf(!hasRom("jy_g11.1_2.rom"))("Junk Yard has 1,000,000 as score 68", () => {
  expect(loadRom("jy_g11.1_2.rom").scores.get(68)).toBe(1_000_000);
});
