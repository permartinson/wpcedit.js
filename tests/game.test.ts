/** rom.game and rom.highScores: the name, number, version and high scores of every game. */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { makeBytes } from "./helpers/madeUpRom.js";
import { knownGames } from "./helpers/knownGames.js";
import { loadRom, readRom, romDir, romFiles, romId } from "./helpers/roms.js";

const scoresOf = (rom: Rom) => [...rom.highScores].map(({ score }) => score);
const initialsOf = (rom: Rom) => [...rom.highScores].map(({ initials }) => initials);
const sorted = (tables: readonly (readonly number[])[]) => tables.map((t) => t.join()).sort();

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
});
