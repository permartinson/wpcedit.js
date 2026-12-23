/** rom.game and rom.highScores: the name, number, version and high scores of every game. */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { makeBytes } from "./helpers/madeUpRom.js";
import { knownGames } from "./helpers/knownGames.js";
import { loadRom, readRom, romDir, romFiles, romId } from "./helpers/roms.js";

const PLACES = [0, 1, 2, 3, 4];
/** Room for a name that is longer than the one the game has. */
const LONG_NAME = "A NAME OF 16 CH.";

const scoresOf = (rom: Rom) => [...rom.highScores].map(({ score }) => score);
const initialsOf = (rom: Rom) => [...rom.highScores].map(({ initials }) => initials);
/** The ROM as another program would open it. */
const saved = (rom: Rom) => WPCEdit.load(rom.toBytes());
const sorted = (tables: readonly (readonly number[])[]) => tables.map((t) => t.join()).sort();

/** toEqual() is slow for a whole ROM. */
const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

/** Runs a change that must be refused with the code, and checks that nothing in the ROM changed. */
function expectRefused(rom: Rom, code: string, change: () => void) {
  const before = rom.toBytes();
  expect(change).toThrow(expect.objectContaining({ name: "WpcEditError", code }));
  expect(isSame(rom.toBytes(), before)).toBe(true);
}

if (romFiles.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(romFiles)("%s", (name) => {
  const known = knownGames.get(romId(readRom(name)));

  test.skipIf(known === undefined)("has the name, number and version that the game shows", () => {
    const { game } = loadRom(name);
    expect(game.name).toBe(known?.name);
    expect(game.number).toBe(known?.number);
    expect(game.version).toBe(known?.version);
    expect(game.versionStyle).toBe(known?.version.includes(".") ? "decimal" : "number");
  });

  test.skipIf(known === undefined)("has the high scores that the game starts with", () => {
    const rom = loadRom(name);
    expect(initialsOf(rom)).toEqual(known?.initials);
    expect(scoresOf(rom)).toEqual(known?.scores);
    expect(sorted(rom.highScores.variants)).toEqual(sorted(known?.variants ?? []));
  });

  test("changes all high scores, in every country", () => {
    const rom = loadRom(name);
    const { highScores } = rom;
    const unit = highScores.unit!;
    const changes = PLACES.map((i) => ({ initials: `${"ABCDE"[i]} Z`, score: (90 - i) * unit }));
    highScores.editAll(changes);
    for (const changed of [rom, saved(rom)]) {
      expect(initialsOf(changed)).toEqual(changes.map(({ initials }) => initials));
      expect(scoresOf(changed)).toEqual(changes.map(({ score }) => score));
      expect(changed.highScores.variants).toEqual([]);
    }
    rom.revert();
    expect(isSame(rom.toBytes(), readRom(name))).toBe(true);
    expect(scoresOf(rom)).toEqual(scoresOf(loadRom(name)));
  });

  test("allows the highest and the lowest score in every place, but nothing outside", () => {
    const rom = loadRom(name);
    const { highScores } = rom;
    const unit = highScores.unit!;
    const limits = [...highScores];
    for (const limit of ["maxScore", "minScore"] as const) {
      const scores = limits.map((highScore) => highScore[limit]);
      highScores.editAll(scores.map((score) => ({ score })));
      expect(scoresOf(rom)).toEqual(scores);
    }
    for (const [i, { minScore, maxScore }] of limits.entries()) {
      for (const score of [minScore - unit, maxScore + unit, minScore + 0.5, NaN, Infinity]) {
        expectRefused(rom, "invalid-score", () => highScores.edit(i, { score }));
      }
    }
  });

  test("changes the name where it is, or moves a longer one to free space", () => {
    const rom = loadRom(name);
    const original = rom.game.name!;
    const strings = JSON.stringify(rom.strings);
    rom.game.editName("ME");
    expect(saved(rom).game.name).toBe("ME");
    rom.game.editName(original);
    expect(isSame(rom.toBytes(), readRom(name))).toBe(true);
    rom.game.editName(LONG_NAME);
    expect(rom.game.name).toBe(LONG_NAME);
    expect(saved(rom).game.name).toBe(LONG_NAME);
    // The name leads to the other texts, so they are all found only if nothing was overwritten.
    const withoutSha1 = (json: string) => ({ ...JSON.parse(json), rom: undefined });
    expect(withoutSha1(JSON.stringify(rom.strings))).toEqual(withoutSha1(strings));
    rom.revert();
    expect(isSame(rom.toBytes(), readRom(name))).toBe(true);
  });

  test("changes the version, and writes a checksum for it", () => {
    const rom = loadRom(name);
    const { game } = rom;
    const isDecimal = game.versionStyle === "decimal";
    const versions = isDecimal ? ["1.09", "0.5", "12.34", "2.0"] : ["0", "7", "12", "99"];
    for (const version of versions) {
      game.editVersion(version);
      expect(game.version).toBe(version);
      expect(rom.checksum.isValid).toBe(true);
      expect(saved(rom).game.version).toBe(version);
    }
    game.editVersion(isDecimal ? "3.10" : "07");
    expect(game.version).toBe(isDecimal ? "3.1" : "7");
    for (const version of ["", "A", "-1", "1.234", "100", isDecimal ? "5" : "1.0"]) {
      expectRefused(rom, "invalid-version", () => game.editVersion(version));
    }
  });
});

describe.skipIf(romFiles.length === 0)("a change that isn't possible", () => {
  const [name] = romFiles;

  test("is refused for initials that aren't three letters or spaces", () => {
    const rom = loadRom(name);
    for (const initials of ["", "AB", "ABCD", "abc", "A1B", "ÅÄÖ"]) {
      expectRefused(rom, "invalid-text", () => rom.highScores.edit(1, { initials }));
    }
  });

  test("is refused for scores in the wrong order, also when the initials are right", () => {
    const rom = loadRom(name);
    const [champion, first] = scoresOf(rom);
    const unit = rom.highScores.unit!;
    const change = { initials: "PER", score: champion + unit };
    expectRefused(rom, "invalid-score", () => rom.highScores.edit(1, change));
    expectRefused(rom, "invalid-score", () => rom.highScores.edit(0, { score: first - unit }));
    rom.highScores.edit(1, { score: champion });
    expect(scoresOf(rom)[1]).toBe(champion);
  });

  test("is refused for a high score that doesn't exist", () => {
    const rom = loadRom(name);
    for (const index of [-1, 5, 0.5]) {
      expectRefused(rom, "not-found", () => rom.highScores.edit(index, { initials: "PER" }));
    }
    const six = Array.from({ length: 6 }, () => ({}));
    expectRefused(rom, "not-found", () => rom.highScores.editAll(six));
  });

  test("is refused for a name that the game can't show", () => {
    const rom = loadRom(name);
    for (const text of ["", "   ", "MORE THAN 16 CHARS", "50% OFF", "NO #1", "A\\B", "RÄKA"]) {
      expectRefused(rom, "invalid-text", () => rom.game.editName(text));
    }
  });
});

describe("a ROM where the high scores and the name can't be found", () => {
  // The function that looks up strings is what makes it a WPC ROM.
  // prettier-ignore
  const lookup = [
    0x1f, 0x10, 0x4d, 0x2b, 5, 0x8e, 0x82, 0x00, 0x20, 0, 0x8e, 0x82, 0x00,
    0x85, 0x40, 0x26, 0, 0x8e, 0x82, 0x00, 0x84, 0x3f, 0x8d, 0,
  ];
  const rom = WPCEdit.load(makeBytes([[0x38100, lookup]]));

  test("can be loaded, and says that it has none", () => {
    const { game, highScores } = rom;
    expect([game.name, game.number, game.version, game.versionStyle]).toEqual(
      Array(4).fill(undefined),
    );
    expect([highScores.count, highScores.unit, highScores.get(0)]).toEqual([
      0,
      undefined,
      undefined,
    ]);
    expect([...highScores]).toEqual([]);
    expect(highScores.variants).toEqual([]);
  });

  test("refuses changes", () => {
    expectRefused(rom, "not-found", () => rom.game.editName("NAME"));
    expectRefused(rom, "not-found", () => rom.game.editVersion("1.0"));
    expectRefused(rom, "not-found", () => rom.highScores.edit(0, { initials: "PER" }));
    expectRefused(rom, "not-found", () => rom.highScores.editAll([]));
  });
});
